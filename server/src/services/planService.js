'use strict';
// 스케줄 생성·재생성·재배분·조정
const { db, FieldValue } = require('../config/firebase');
const { userRef, userCol, metaRef, commitInChunks } = require('../lib/refs');
const { HttpError } = require('../lib/httpError');
const { getSubjects, getMaterials } = require('./masters');
const { buildPlan, estimateLoad, redistribute, listStudyDates, floorStep, paceFactor, MIN_CHUNK, MIN_PREP_DAYS } = require('./scheduler');
const { scoresFromStats } = require('./weakness');
const { pickForTask } = require('./materialLogic');
const { subjectRate } = require('./progressCalc');
const { dayOfWeek } = require('../lib/dates');

function taskRecord(t, planId, materials, stage) {
  return {
    planId,
    date: t.date,
    type: t.type,
    subjectId: t.subjectId,
    subjectName: t.subjectName,
    unitId: t.unitId || null,
    unitName: t.unitName || null,
    title: t.title,
    minutes: t.minutes,
    unitPlanMinutes: t.unitPlanMinutes ?? null,
    baseRate: t.baseRate ?? null,
    priorityRank: t.priorityRank ?? null,
    reason: t.reason ?? null,
    checklist: t.checklist,
    materialIds: pickForTask(t, materials, stage),
    done: false,
    doneAt: null,
    actualMinutes: null,
    understanding: null,
    needsReview: false,
    carriedOver: false,
  };
}

function addTo(map, key, v) {
  map[key] = (map[key] || 0) + v;
  if (map[key] <= 0) delete map[key];
}

// 새 시험일이 최소 준비 기간(30일)보다 가까울 때
function examTooSoon(dday) {
  return new HttpError(
    400,
    'EXAM_TOO_SOON',
    `시험까지 ${dday}일 남았습니다. 최소 ${MIN_PREP_DAYS}일의 준비 기간이 필요해요. 다음 회차를 선택하거나 시험일을 다시 입력해 주세요.`,
  );
}

// 회원의 단원별 진도·오답 취약 비중·개인 학습 속도 계수 (스케줄 생성·하루 필요 시간 추천에서 같이 사용)
async function loadLearningState(uid, today) {
  if (!uid) return { unitRates: {}, weakShareBySubject: {}, pace: paceFactor(null) };
  const [progSnap, statsSnap, paceSnap] = await Promise.all([userCol(uid, 'progress').get(), metaRef(uid, 'wrongStats').get(), metaRef(uid, 'pace').get()]);
  const unitRates = {};
  progSnap.forEach((d) => {
    if (typeof d.data().rate === 'number') unitRates[d.id] = d.data().rate;
  });
  const weak = scoresFromStats(statsSnap.exists ? statsSnap.data().tags : {}, today);
  return { unitRates, weakShareBySubject: weak.bySubject, pace: paceFactor(paceSnap.exists ? paceSnap.data() : null) };
}

// 남은 학습량과 학습일 수로 하루 필요 시간 계산 (비회원은 입력한 과목별 진도만 사용)
async function estimateForProfile({ uid, profile, today }) {
  const [subjects, state] = await Promise.all([getSubjects(profile.examType), loadLearningState(uid, today)]);
  if (!subjects.length) throw new HttpError(500, 'MASTER_MISSING', '과목 마스터 데이터가 없습니다. 관리자에게 문의해 주세요.');
  return estimateLoad({
    today,
    examDate: profile.examDate,
    dailyHours: profile.dailyHours,
    studyDays: profile.studyDays,
    stage: profile.stage,
    subjects,
    unitRates: state.unitRates,
    subjectProgress: profile.subjectProgress,
    subjectConfidence: profile.subjectConfidence,
    weakShareBySubject: state.weakShareBySubject,
    pace: state.pace.factor,
  });
}

async function computePlan({ profile, today, unitRates = {}, weakShareBySubject = {}, pace = null }) {
  const [subjects, materials] = await Promise.all([getSubjects(profile.examType), getMaterials()]);
  if (!subjects.length) throw new HttpError(500, 'MASTER_MISSING', '과목 마스터 데이터가 없습니다. 관리자에게 문의해 주세요.');
  const result = buildPlan({
    today,
    examDate: profile.examDate,
    dailyHours: profile.dailyHours,
    studyDays: profile.studyDays,
    subjects,
    unitRates,
    subjectProgress: profile.subjectProgress,
    subjectConfidence: profile.subjectConfidence,
    stage: profile.stage,
    weakShareBySubject,
    pace: pace?.factor ?? 1,
  });
  if (!result.error) result.stats.paceDetail = pace || paceFactor(null);
  if (result.error) {
    throw new HttpError(400, 'NO_STUDY_DAYS', '시험일 전까지 선택한 학습 요일이 없습니다. 학습 요일을 다시 선택해 주세요.');
  }
  const rateOf = (u) => (typeof unitRates[u.id] === 'number' ? unitRates[u.id] : profile.subjectProgress?.[u.subjectId] ?? 0);
  const baseOverallRate = Math.round(subjectRate(subjects.flatMap((s) => s.units), rateOf) * 10) / 10;
  return { result, subjects, materials, baseOverallRate };
}

async function generatePlan(uid, { today, confirmOverwrite = false }) {
  const userSnap = await userRef(uid).get();
  const user = userSnap.exists ? userSnap.data() : {};
  const profile = user.profile;
  if (!profile) throw new HttpError(400, 'PROFILE_REQUIRED', '먼저 시험 정보와 학습 조건을 입력해 주세요.');
  if (profile.examDate <= today) throw new HttpError(400, 'EXAM_PASSED', '시험일이 지났습니다. 다음 회차 시험 정보를 입력해 주세요.');
  if (user.activePlanId && !confirmOverwrite) {
    throw new HttpError(409, 'PLAN_EXISTS', '이미 만든 스케줄이 있습니다. 오늘 이후 일정을 새로 만들까요? (완료한 과제는 유지됩니다)');
  }

  const { unitRates, weakShareBySubject, pace } = await loadLearningState(uid, today);
  const { result, materials, baseOverallRate } = await computePlan({ profile, today, unitRates, weakShareBySubject, pace });

  const ops = [];
  if (user.activePlanId) {
    const oldRef = userCol(uid, 'plans').doc(user.activePlanId);
    const old = await userCol(uid, 'tasks').where('planId', '==', user.activePlanId).where('date', '>=', today).get();
    old.docs.filter((d) => !d.data().done).forEach((d) => ops.push((b) => b.delete(d.ref)));
    ops.push((b) => b.update(oldRef, { status: 'archived', archivedAt: FieldValue.serverTimestamp() }));
  }

  const planRef = userCol(uid, 'plans').doc();
  const usage = {};
  const studyMinutes = {};
  result.tasks.forEach((t) => {
    addTo(usage, t.date, t.minutes);
    if (t.type === 'study') addTo(studyMinutes, t.date, t.minutes);
  });
  const plan = {
    createdDate: today,
    examType: profile.examType,
    examDate: profile.examDate,
    capacityMinutes: result.capacity,
    studyDays: profile.studyDays,
    totalHours: result.stats.totalHours,
    reviewStartDate: result.reviewStartDate,
    status: 'active',
    usage,
    studyMinutes,
    baseOverallRate,
    warnings: result.warnings,
    stats: result.stats,
    redistributedOn: today,
  };
  ops.push((b) => b.set(planRef, { ...plan, createdAt: FieldValue.serverTimestamp() }));
  result.tasks.forEach((t) => {
    const ref = userCol(uid, 'tasks').doc();
    ops.push((b) => b.set(ref, { ...taskRecord(t, planRef.id, materials, profile.stage), createdAt: FieldValue.serverTimestamp() }));
  });
  ops.push((b) => b.set(userRef(uid), { activePlanId: planRef.id }, { merge: true }));
  await commitInChunks(ops);

  return { planId: planRef.id, plan, taskCount: result.tasks.length };
}

async function claimRedistribution(planRef, today) {
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(planRef);
    if (!snap.exists || snap.data().redistributedOn === today) return false;
    tx.update(planRef, { redistributedOn: today });
    return true;
  });
}

async function redistributeOverdue(uid, planId, plan, today) {
  const tasksCol = userCol(uid, 'tasks');
  const overdueSnap = await tasksCol.where('planId', '==', planId).where('done', '==', false).where('date', '<', today).get();
  if (overdueSnap.empty) return null;

  const overdue = overdueSnap.docs.map((d) => ({ id: d.id, ref: d.ref, ...d.data() }));
  const study = overdue.filter((t) => t.type === 'study');
  const pastReview = overdue.filter((t) => t.type === 'review');
  const studyDates = listStudyDates(today, plan.examDate, plan.studyDays);

  const reviewTasksByDate = {};
  if (study.length && plan.reviewStartDate) {
    const rs = await tasksCol.where('planId', '==', planId).where('type', '==', 'review').where('date', '>=', today).get();
    rs.docs
      .filter((d) => !d.data().done)
      .forEach((d) => (reviewTasksByDate[d.data().date] ||= []).push({ id: d.id, minutes: d.data().minutes }));
  }

  const usage = { ...(plan.usage || {}) };
  const studyMinutes = { ...(plan.studyMinutes || {}) };
  overdue.forEach((t) => {
    addTo(usage, t.date, -t.minutes);
    if (t.type === 'study') addTo(studyMinutes, t.date, -t.minutes);
  });

  const res = redistribute({
    overdue: study,
    today,
    studyDates,
    reviewStartDate: plan.reviewStartDate,
    capacity: plan.capacityMinutes,
    usage,
    reviewTasksByDate,
    rankOf: (t) => t.priorityRank ?? null,
  });

  const byId = new Map(study.map((t) => [t.id, t]));
  const ops = [];
  res.moves.forEach((mv) => {
    const t = byId.get(mv.id);
    ops.push((b) => b.update(t.ref, { date: mv.date, minutes: mv.minutes, carriedOver: true, originalDate: t.originalDate || t.date }));
    addTo(studyMinutes, mv.date, mv.minutes);
  });
  res.creates.forEach((c) => {
    const t = byId.get(c.fromId);
    const { id: _id, ref: _ref, ...rest } = t;
    const ref = tasksCol.doc();
    ops.push((b) => b.set(ref, { ...rest, date: c.date, minutes: c.minutes, carriedOver: true, originalDate: t.originalDate || t.date, createdAt: FieldValue.serverTimestamp() }));
    addTo(studyMinutes, c.date, c.minutes);
  });
  res.reviewUpdates.forEach((r) => ops.push((b) => b.update(tasksCol.doc(r.id), { minutes: r.minutes })));
  res.reviewDeletes.forEach((id) => ops.push((b) => b.delete(tasksCol.doc(id))));
  pastReview.forEach((t) => ops.push((b) => b.delete(t.ref)));
  ops.push((b) => b.update(userCol(uid, 'plans').doc(planId), { usage: res.usage, studyMinutes }));
  await commitInChunks(ops);

  return {
    movedCount: res.moves.length,
    splitCount: res.creates.length,
    mergedReviewCount: pastReview.length,
    replacedReviewCount: res.reviewUpdates.length + res.reviewDeletes.length,
    unplacedCount: res.unplaced.length,
  };
}

// 진도 화면에서 단원 진도를 올렸을 때 오늘 이후 해당 단원 과제를 줄이거나 삭제
async function adjustFutureTasksForUnit(uid, planId, unitId, oldRate, newRate, today) {
  if (newRate <= oldRate) return { adjusted: 0, deleted: 0 };
  const planRef = userCol(uid, 'plans').doc(planId);
  const [planSnap, snap] = await Promise.all([
    planRef.get(),
    userCol(uid, 'tasks').where('planId', '==', planId).where('unitId', '==', unitId).where('date', '>=', today).get(),
  ]);
  if (!planSnap.exists) return { adjusted: 0, deleted: 0 };
  const plan = planSnap.data();
  const usage = { ...(plan.usage || {}) };
  const studyMinutes = { ...(plan.studyMinutes || {}) };
  const factor = oldRate >= 100 ? 0 : (100 - newRate) / (100 - oldRate);
  let adjusted = 0;
  let deleted = 0;
  const ops = [];
  snap.docs
    .filter((d) => !d.data().done)
    .forEach((d) => {
      const t = d.data();
      const next = floorStep(t.minutes * factor);
      const diff = t.minutes - (next < MIN_CHUNK ? 0 : next);
      addTo(usage, t.date, -diff);
      addTo(studyMinutes, t.date, -diff);
      if (next < MIN_CHUNK) {
        ops.push((b) => b.delete(d.ref));
        deleted++;
      } else if (next !== t.minutes) {
        ops.push((b) => b.update(d.ref, { minutes: next }));
        adjusted++;
      }
    });
  if (ops.length) {
    ops.push((b) => b.update(planRef, { usage, studyMinutes }));
    await commitInChunks(ops);
  }
  return { adjusted, deleted };
}

function nextStudyDate(plan, today) {
  return listStudyDates(today, plan.examDate, plan.studyDays).find((d) => d > today) || null;
}
function isStudyDay(plan, today) {
  return plan.studyDays.includes(dayOfWeek(today));
}

module.exports = { examTooSoon, computePlan, estimateForProfile, generatePlan, claimRedistribution, redistributeOverdue, adjustFutureTasksForUnit, nextStudyDate, isStudyDay, taskRecord };
