'use strict';

const { userRef, userCol, metaRef } = require('../lib/refs');
const { getSubjects } = require('./masters');
const { scoresFromStats } = require('./weakness');
const { subjectRate, remainingMinutes, round1 } = require('./progressCalc');
const { diffDays } = require('../lib/dates');
const { paceFactor } = require('./scheduler');

function achievementOf(subject, progress, levelTest, weakShare = 0) {
  const understanding = { 1: 0, 2: 0, 3: 0 };
  subject.units.forEach((u) => {
    const v = progress[u.id]?.understanding;
    if (understanding[v] !== undefined) understanding[v]++;
  });
  return {
    levelTest: levelTest ? { correct: levelTest.correct, total: levelTest.total } : null,
    understanding,
    understandingCount: understanding[1] + understanding[2] + understanding[3],
    weakShare: round1((weakShare || 0) * 100),
  };
}

async function getLearningSummary(uid, { today, examType: examTypeArg, withPlan = false } = {}) {
  const userSnap = await userRef(uid).get();
  const user = userSnap.exists ? userSnap.data() : {};
  const profile = user.profile || null;
  const examType = examTypeArg || profile?.examType || 'written';

  const [subjects, progSnap, statsSnap, planSnap, paceSnap] = await Promise.all([
    getSubjects(examType),
    userCol(uid, 'progress').get(),
    metaRef(uid, 'wrongStats').get(),
    withPlan && user.activePlanId ? userCol(uid, 'plans').doc(user.activePlanId).get() : Promise.resolve(null),
    metaRef(uid, 'pace').get(),
  ]);

  const progress = {};
  progSnap.forEach((d) => (progress[d.id] = d.data()));
  const rateOf = (u) => (typeof progress[u.id]?.rate === 'number' ? progress[u.id].rate : profile?.subjectProgress?.[u.subjectId] ?? 0);

  const allUnits = subjects.flatMap((s) => s.units);
  const weak = scoresFromStats(statsSnap.exists ? statsSnap.data().tags : {}, today);
  const levelBySubject = user.levelTest?.bySubject || {};

  // rate(진도율): 학습 완료 기록 기준, "얼마나 다뤘나"
  // achievement(성취도 근거): 레벨테스트·이해도·오답 비중을 합치지 않고 그대로, "얼마나 알고 있나"
  const subjectsOut = subjects.map((s) => ({
    id: s.id,
    name: s.name,
    order: s.order,
    tags: s.tags || [],
    rate: round1(subjectRate(s.units, rateOf)),
    remainingMinutes: Math.round(remainingMinutes(s.units, rateOf)),
    units: s.units.map((u) => ({
      id: u.id,
      name: u.name,
      standardHours: u.standardHours,
      core: !!u.core,
      rate: round1(rateOf(u)),
      needsReview: !!progress[u.id]?.needsReview,
      understanding: progress[u.id]?.understanding ?? null,
    })),
    achievement: achievementOf(s, progress, levelBySubject[s.id], weak.bySubject[s.id]),
  }));
  const nameOf = (id) => subjects.find((s) => s.id === id)?.name || id;
  weak.rows.forEach((r) => (r.subjectName = nameOf(r.subjectId)));

  return {
    user,
    profile,
    examType,
    dday: profile?.examDate ? diffDays(today, profile.examDate) : null,
    subjects: subjectsOut,
    overall: round1(subjectRate(allUnits, rateOf)),
    remainingMinutes: Math.round(remainingMinutes(allUnits, rateOf)),
    weak,
    pace: paceFactor(paceSnap.exists ? paceSnap.data() : null),
    plan: planSnap?.exists ? { id: planSnap.id, ...planSnap.data() } : null,
  };
}

module.exports = { getLearningSummary };
