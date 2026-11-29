'use strict';
const { buildPlan, redistribute, allocate, listStudyDates, subjectWeight, subjectPriorities, subjectSlots, paceFactor, estimateLoad, REVIEW_RATIO } = require('../src/services/scheduler');
const { addDays } = require('../src/lib/dates');
const { subjects } = require('./helpers');

const TODAY = '2026-10-12';
const WEEKDAYS = [1, 2, 3, 4, 5];

function sumByDate(tasks) {
  const m = {};
  tasks.forEach((t) => (m[t.date] = (m[t.date] || 0) + t.minutes));
  return m;
}

describe('UC-03 스케줄 생성 — 시험일까지 30·90·180일 예시 데이터', () => {
  test.each([30, 90, 180])('%i일: 일별 배정 ≤ 가용시간, 시험 전날까지 종료, 미학습 단원 누락 0건', (days) => {
    const examDate = addDays(TODAY, days);
    const subs = subjects('written');
    const plan = buildPlan({ today: TODAY, examDate, dailyHours: 2, studyDays: WEEKDAYS, subjects: subs, subjectProgress: { w1: 50 } });
    expect(plan.error).toBeUndefined();

    const byDate = sumByDate(plan.tasks);
    Object.values(byDate).forEach((m) => expect(m).toBeLessThanOrEqual(120));
    const lastDate = plan.tasks.map((t) => t.date).sort().pop();
    expect(lastDate <= addDays(examDate, -1)).toBe(true);
    plan.tasks.forEach((t) => expect(WEEKDAYS).toContain(new Date(`${t.date}T00:00:00Z`).getUTCDay()));

    const scheduledUnits = new Set(plan.tasks.filter((t) => t.type === 'study').map((t) => t.unitId));
    subs.flatMap((s) => s.units).forEach((u) => expect(scheduledUnits.has(u.id)).toBe(true));
    expect(plan.warnings.find((w) => w.code === 'UNSCHEDULED_UNITS')).toBeUndefined();

    plan.tasks.filter((t) => t.date >= plan.reviewStartDate && t.type === 'review').forEach((t) => expect(t.title).toMatch('총정리'));
    expect(plan.tasks.some((t) => t.type === 'review')).toBe(true);
  });

  test('완료(100%) 단원은 다시 배정하지 않는다(선행 학습 중복 배정 방지)', () => {
    const plan = buildPlan({
      today: TODAY,
      examDate: addDays(TODAY, 90),
      dailyHours: 2,
      studyDays: WEEKDAYS,
      subjects: subjects('written'),
      unitRates: { 'w3-u1': 100, 'w3-u2': 100 },
    });
    expect(plan.tasks.some((t) => t.unitId === 'w3-u1' || t.unitId === 'w3-u2')).toBe(false);
  });

  test('가용 시간이 60% 미만이면 부족 경고와 핵심 단원 우선 배분', () => {
    const plan = buildPlan({ today: TODAY, examDate: addDays(TODAY, 14), dailyHours: 1, studyDays: WEEKDAYS, subjects: subjects('written') });
    expect(plan.warnings.map((w) => w.code)).toContain('TIME_SHORTAGE');
    const minutesOf = (id) => plan.tasks.filter((t) => t.unitId === id).reduce((a, t) => a + t.minutes, 0);
    expect(minutesOf('w1-u1')).toBeGreaterThan(minutesOf('w2-u4') * 0.9);
  });

  test('남은 기간 7일 미만이면 총정리 안내', () => {
    const plan = buildPlan({ today: TODAY, examDate: addDays(TODAY, 5), dailyHours: 3, studyDays: [0, 1, 2, 3, 4, 5, 6], subjects: subjects('practical') });
    expect(plan.warnings.map((w) => w.code)).toContain('SHORT_PERIOD');
  });

  test('학습 요일이 없으면 오류', () => {
    const plan = buildPlan({ today: TODAY, examDate: addDays(TODAY, 3), dailyHours: 2, studyDays: [6], subjects: subjects('written') });
    // 10/12(월)~10/14(수) 사이에 토요일 없음
    expect(plan.error).toBe('NO_STUDY_DAYS');
  });

  test('allocate: 공식 T_i = T × need_i / Σneed (60%~100% 구간)', () => {
    const needs = [
      { unitId: 'a', need: 300, core: false },
      { unitId: 'b', need: 100, core: false },
    ];
    const { minutes, level } = allocate(needs, 320); // ratio 0.8
    expect(level).toBe('tight');
    expect(minutes.get('a')).toBe(240);
    expect(minutes.get('b')).toBe(80);
  });

  test('subjectWeight는 1.0~1.5 범위', () => {
    expect(subjectWeight(3, 0)).toBe(1);
    expect(subjectWeight(1, 1)).toBe(1.5);
    expect(subjectWeight(2, 0.2)).toBeCloseTo(1.2);
  });

  test('listStudyDates: 시험 당일은 제외', () => {
    const d = listStudyDates('2026-10-12', '2026-10-15', [0, 1, 2, 3, 4, 5, 6]);
    expect(d).toEqual(['2026-10-12', '2026-10-13', '2026-10-14']);
  });
});

describe('UC-04 미완료 과제 재배분', () => {
  const plan = buildPlan({ today: TODAY, examDate: addDays(TODAY, 60), dailyHours: 2, studyDays: WEEKDAYS, subjects: subjects('written') });
  const tasks = plan.tasks.map((t, i) => ({ ...t, id: `t${i}` }));
  const later = addDays(TODAY, 3); // 3일 뒤 접속했다고 가정

  test('미완료 3건을 남은 학습일에 재배분: 누락 0건, 일별 가용시간 초과 없음', () => {
    const overdue = tasks.filter((t) => t.date < later && t.type === 'study').slice(0, 3);
    expect(overdue).toHaveLength(3);
    const future = tasks.filter((t) => t.date >= later);
    const usage = {};
    future.forEach((t) => (usage[t.date] = (usage[t.date] || 0) + t.minutes));
    const reviewTasksByDate = {};
    future.filter((t) => t.type === 'review').forEach((t) => (reviewTasksByDate[t.date] ||= []).push({ id: t.id, minutes: t.minutes }));

    const res = redistribute({ overdue, today: later, studyDates: plan.studyDates, reviewStartDate: plan.reviewStartDate, capacity: 120, usage, reviewTasksByDate });
    expect(res.unplaced).toHaveLength(0);
    expect(res.moves.map((m) => m.id).sort()).toEqual(overdue.map((t) => t.id).sort());
    res.moves.forEach((m) => expect(m.date >= later).toBe(true));
    Object.values(res.usage).forEach((m) => expect(m).toBeLessThanOrEqual(120));
    const placed = res.moves.reduce((a, m) => a + m.minutes, 0) + res.creates.reduce((a, c) => a + c.minutes, 0);
    expect(placed + res.lostMinutes).toBe(overdue.reduce((a, t) => a + t.minutes, 0));
  });

  test('학습 기간이 가득 차면 총정리 기간 일부를 대체', () => {
    const reviewDates = plan.studyDates.filter((d) => d >= plan.reviewStartDate);
    const usage = {};
    plan.studyDates.forEach((d) => (usage[d] = 120)); // 모든 날 가득
    const reviewTasksByDate = {};
    reviewDates.forEach((d, i) => (reviewTasksByDate[d] = [{ id: `r${i}`, minutes: 120 }]));
    const overdue = [{ id: 'x', date: addDays(TODAY, -1), minutes: 60 }];
    const res = redistribute({ overdue, today: TODAY, studyDates: plan.studyDates, reviewStartDate: plan.reviewStartDate, capacity: 120, usage, reviewTasksByDate });
    expect(res.moves[0].date).toBe(reviewDates[0]);
    expect(res.reviewUpdates[0]).toEqual({ id: 'r0', minutes: 60 });
  });
});

describe('UC-03 현재 학습 단계 반영', () => {
  const base = { today: TODAY, examDate: addDays(TODAY, 90), dailyHours: 2, studyDays: WEEKDAYS, subjects: subjects('written') };
  const plans = Object.fromEntries(['intro', 'concept', 'practice', 'final'].map((s) => [s, buildPlan({ ...base, stage: s })]));
  const studyMinutes = (p) => p.tasks.filter((t) => t.type === 'study').reduce((a, t) => a + t.minutes, 0);

  test('단계가 뒤로 갈수록 총정리 기간이 길어진다 (10% → 15% → 25% → 40%)', () => {
    const days = plans.intro.stats.studyDayCount;
    expect(plans.intro.stats.reviewDayCount).toBe(Math.ceil(days * 0.1));
    expect(plans.concept.stats.reviewDayCount).toBe(Math.ceil(days * REVIEW_RATIO));
    expect(plans.practice.stats.reviewDayCount).toBe(Math.ceil(days * 0.25));
    expect(plans.final.stats.reviewDayCount).toBe(Math.ceil(days * 0.4));
    expect(plans.final.reviewStartDate < plans.concept.reviewStartDate).toBe(true);
  });

  test('단원 학습 시간: 입문 > 개념 > 문제 풀이 > 총정리', () => {
    expect(plans.intro.stats.requiredMinutes).toBeGreaterThan(plans.concept.stats.requiredMinutes);
    expect(plans.concept.stats.requiredMinutes).toBeGreaterThan(plans.practice.stats.requiredMinutes);
    expect(plans.practice.stats.requiredMinutes).toBeGreaterThan(plans.final.stats.requiredMinutes);
    expect(studyMinutes(plans.practice)).toBeLessThan(studyMinutes(plans.concept));
  });

  test('모든 단계에서 일별 가용시간 초과 없음·미학습 단원 누락 없음', () => {
    const units = subjects('written').flatMap((s) => s.units);
    Object.values(plans).forEach((p) => {
      Object.values(sumByDate(p.tasks)).forEach((m) => expect(m).toBeLessThanOrEqual(120));
      const scheduled = new Set(p.tasks.filter((t) => t.type === 'study').map((t) => t.unitId));
      units.forEach((u) => expect(scheduled.has(u.id)).toBe(true));
    });
  });

  test('총정리 단계는 핵심 단원을 먼저 배치한다', () => {
    const study = plans.final.tasks.filter((t) => t.type === 'study');
    const coreIds = new Set(subjects('written').flatMap((s) => s.units).filter((u) => u.core).map((u) => u.id));
    const firstNonCore = study.findIndex((t) => !coreIds.has(t.unitId));
    expect(firstNonCore).toBeGreaterThan(0);
    expect(study.slice(firstNonCore).some((t) => coreIds.has(t.unitId))).toBe(false);
  });

  test('시간이 빠듯할 때 총정리 단계는 핵심 단원에 더 많은 시간을 준다', () => {
    const needs = [
      { unitId: 'core', need: 200, core: true },
      { unitId: 'etc', need: 200, core: false },
    ];
    const normal = allocate(needs, 320);
    const final = allocate(needs, 320, { corePriority: true });
    expect(normal.minutes.get('core')).toBe(normal.minutes.get('etc'));
    expect(final.minutes.get('core')).toBeGreaterThan(final.minutes.get('etc'));
  });

  test('단계별 체크 항목과 안내 문구', () => {
    const first = (p) => p.tasks.find((t) => t.type === 'study').checklist[0].text;
    expect(first(plans.intro)).toMatch('기본 용어');
    expect(first(plans.concept)).toMatch('핵심 개념 정리');
    expect(first(plans.practice)).toMatch('기출·예상 문제 풀이');
    expect(first(plans.final)).toMatch('핵심 요약 회독');
    Object.entries(plans).forEach(([stage, p]) => {
      expect(p.warnings[0]).toMatchObject({ code: 'STAGE_APPLIED', stage });
      expect(p.stats.stage).toBe(stage);
    });
  });

  test('단계 값이 없거나 잘못되면 개념 학습 단계로 처리 (기존 동작 유지)', () => {
    const none = buildPlan(base);
    expect(none.stats.stage).toBe('concept');
    expect(none.stats.reviewDayCount).toBe(plans.concept.stats.reviewDayCount);
    expect(none.tasks).toEqual(plans.concept.tasks);
    expect(buildPlan({ ...base, stage: 'unknown' }).stats.stage).toBe('concept');
  });
});

// 피드백 1: 진도가 가장 낮은 과목보다 다른 과목이 먼저 배정되던 문제 (데모 계정 재현)
describe('UC-03 과목 우선순위·교차 배치', () => {
  const demo = {
    today: TODAY,
    examDate: addDays(TODAY, 90),
    dailyHours: 2,
    studyDays: WEEKDAYS,
    subjects: subjects('written'),
    subjectProgress: { w1: 40, w2: 20, w3: 10, w4: 30, w5: 0 },
    subjectConfidence: { w1: 3, w2: 2, w3: 1, w4: 2, w5: 1 },
    weakShareBySubject: { w3: 0.5, w5: 0.27, w2: 0.08, w4: 0.15 },
  };
  const plan = buildPlan(demo);
  const study = plan.tasks.filter((t) => t.type === 'study');
  const learnDates = [...new Set(study.map((t) => t.date))].sort();
  const minutesBy = (list) => list.reduce((m, t) => ((m[t.subjectId] = (m[t.subjectId] || 0) + t.minutes), m), {});

  test('우선순위 P = (1 − 진도율) × w: 진도가 낮고 취약한 과목이 위', () => {
    const rank = Object.fromEntries(plan.stats.subjects.map((s) => [s.subjectId, s.rank]));
    expect(rank.w3).toBeLessThan(rank.w2);
    expect(rank.w5).toBeLessThan(rank.w4);
    expect(rank.w1).toBe(5);
    plan.stats.subjects.forEach((s) => expect(s.priority).toBeCloseTo((1 - s.rate / 100) * s.w, 1));
  });

  test('첫 학습일부터 우선순위 1·2위 과목을 배정한다 (과목 마스터 순서와 무관)', () => {
    const top2 = plan.stats.subjects.slice(0, 2).map((s) => s.subjectId);
    const first = study.filter((t) => t.date === learnDates[0]).map((t) => t.subjectId);
    expect(first).toEqual(top2);
    expect(first).not.toContain('w1');
  });

  test('처음 3주: 진도가 낮은 과목에 시간을 몰아 주고, 진도가 가장 높은 과목은 다른 과목이 따라온 뒤에 배정', () => {
    const m = minutesBy(study.filter((t) => t.date < addDays(TODAY, 21)));
    expect(m.w3).toBeGreaterThan(0);
    expect(m.w5).toBeGreaterThan(0);
    expect(m.w3 + m.w5).toBeGreaterThan((m.w1 || 0) * 3);
  });

  // 계획대로 학습했을 때 시점별 과목 예상 진도율
  const projectedAt = (date) => {
    const total = minutesBy(study);
    const done = minutesBy(study.filter((t) => t.date < date));
    return plan.stats.subjects.map((s) => s.rate + (100 - s.rate) * ((done[s.subjectId] || 0) / total[s.subjectId]));
  };
  const spread = (xs) => Math.max(...xs) - Math.min(...xs);

  test('최저 진도 우선(max-min): 과목 간 예상 진도 격차가 학습 기간 1/3 시점에 시작(40%p)의 절반 이하로 줄어든다', () => {
    const start = plan.stats.subjects.map((s) => s.rate);
    expect(spread(start)).toBe(40);
    const third = learnDates[Math.floor(learnDates.length / 3)];
    expect(spread(projectedAt(third))).toBeLessThanOrEqual(20);
    // 시작 시 가장 낮던 과목의 예상 진도가 최저 과목 기준선을 끌어올린다
    expect(Math.min(...projectedAt(third))).toBeGreaterThan(Math.min(...start) + 30);
  });

  test('과목 마스터 순서대로 배치했을 때보다 학습 기간 중간 최저 과목 진도가 높다 (기존 방식 대비)', () => {
    const mid = learnDates[Math.floor(learnDates.length / 2)];
    const total = minutesBy(study);
    // 기존 방식: 과목 순서대로 한 과목씩 끝냄 → 같은 총시간을 앞 과목부터 채운다
    const order = ['w1', 'w2', 'w3', 'w4', 'w5'];
    let budget = study.filter((t) => t.date < mid).reduce((a, t) => a + t.minutes, 0);
    const seq = order.map((id) => {
      const s = plan.stats.subjects.find((x) => x.subjectId === id);
      const take = Math.min(budget, total[id]);
      budget -= take;
      return s.rate + (100 - s.rate) * (take / total[id]);
    });
    expect(Math.min(...projectedAt(mid))).toBeGreaterThan(Math.min(...seq) + 20);
  });

  test('학습 기간이 끝나면 모든 과목이 배분량을 다 쓴다(예상 진도 100%)', () => {
    projectedAt(addDays(plan.reviewStartDate, 0)).forEach((r) => expect(r).toBeCloseTo(100, 5));
  });

  test('과목 안의 단원 순서(선수 학습 순서)는 유지한다', () => {
    demo.subjects.forEach((s) => {
      const firstDate = s.units.map((u) => study.find((t) => t.unitId === u.id)?.date).filter(Boolean);
      expect(firstDate).toEqual([...firstDate].sort());
    });
  });

  test('하루에 다루는 과목 수는 하루 시간 ÷ 50분 블록 수 이내(단원이 끝나 바뀌는 경우 +1)', () => {
    expect(subjectSlots(60)).toBe(1);
    expect(subjectSlots(120)).toBe(2);
    expect(subjectSlots(180)).toBe(3);
    expect(subjectSlots(600)).toBe(3);
    learnDates.forEach((d) => {
      const n = new Set(study.filter((t) => t.date === d).map((t) => t.subjectId)).size;
      expect(n).toBeLessThanOrEqual(subjectSlots(120) + 1);
    });
  });

  test('과제마다 배정 근거(우선순위·진도·자신감·오답 비중)가 붙는다', () => {
    const t = study.find((x) => x.subjectId === 'w3');
    expect(t.priorityRank).toBe(plan.stats.subjects.find((s) => s.subjectId === 'w3').rank);
    expect(t.reason).toMatch(/^우선순위 \d\/5 · 과목 진도 10% · 자신감 낮음 · 오답 비중 50%$/);
    expect(plan.warnings.find((w) => w.code === 'PRIORITY_APPLIED').message).toMatch('데이터베이스 구축');
  });

  test('민감도: 한 과목의 진도만 낮추면 그 과목의 순위·배정 시간이 내려가지 않는다', () => {
    const lower = buildPlan({ ...demo, subjectProgress: { ...demo.subjectProgress, w4: 0 } });
    const r = (p) => p.stats.subjects.find((s) => s.subjectId === 'w4');
    expect(r(lower).rank).toBeLessThanOrEqual(r(plan).rank);
    expect(r(lower).plannedMinutes).toBeGreaterThan(r(plan).plannedMinutes);
  });

  test('subjectPriorities는 진도 입력이 없으면 자신감 낮은 과목을 앞에 둔다', () => {
    const rows = subjectPriorities(subjects('written'), { subjectConfidence: { w4: 1 } });
    expect(rows.find((x) => x.rank === 1).subjectId).toBe('w4');
  });

  test('재배분: 밀린 과제는 우선순위가 높은 과목부터 빈 시간을 차지한다', () => {
    const overdue = [
      { id: 'low', date: addDays(TODAY, -2), minutes: 60, priorityRank: 5 },
      { id: 'high', date: addDays(TODAY, -1), minutes: 60, priorityRank: 1 },
    ];
    const usage = { [TODAY]: 60 };
    const res = redistribute({ overdue, today: TODAY, studyDates: [TODAY, addDays(TODAY, 1)], reviewStartDate: null, capacity: 120, usage, rankOf: (t) => t.priorityRank });
    expect(res.moves.find((m) => m.id === 'high').date).toBe(TODAY);
    expect(res.moves.find((m) => m.id === 'low').date).toBe(addDays(TODAY, 1));
  });
});

// 피드백 2·3: 표준 학습 시간을 개인 실제 학습 기록으로 보정
describe('개인 학습 속도 계수', () => {
  test('기록이 없으면 1.0', () => {
    expect(paceFactor(null)).toEqual({ factor: 1, raw: null, count: 0 });
    expect(paceFactor({ count: 0, plannedMinutes: 0, actualMinutes: 0 }).factor).toBe(1);
  });

  test('기록이 적으면 1.0 쪽으로 수축: 5건 1.5배 → (5×1.5 + 10×1) / 15 ≈ 1.17', () => {
    expect(paceFactor({ count: 5, plannedMinutes: 300, actualMinutes: 450 })).toEqual({ factor: 1.17, raw: 1.5, count: 5 });
  });

  test('기록이 많을수록 실측값에 가까워지고 0.7~1.5로 제한', () => {
    expect(paceFactor({ count: 90, plannedMinutes: 6000, actualMinutes: 7200 }).factor).toBeCloseTo(1.18, 2);
    expect(paceFactor({ count: 200, plannedMinutes: 1000, actualMinutes: 5000 }).factor).toBe(1.5);
    expect(paceFactor({ count: 200, plannedMinutes: 1000, actualMinutes: 100 }).factor).toBe(0.7);
  });

  test('속도 계수만큼 필요 학습량이 비례해서 늘어난다', () => {
    const base = { today: TODAY, examDate: addDays(TODAY, 90), dailyHours: 2, studyDays: WEEKDAYS, subjects: subjects('written') };
    const a = estimateLoad(base);
    const b = estimateLoad({ ...base, pace: 1.2 });
    expect(b.learnMinutes / a.learnMinutes).toBeCloseTo(1.2, 2);
    expect(buildPlan({ ...base, pace: 1.2 }).stats.requiredMinutes / buildPlan(base).stats.requiredMinutes).toBeCloseTo(1.2, 2);
  });
});
