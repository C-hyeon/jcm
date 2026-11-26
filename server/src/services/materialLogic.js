'use strict';
// 자료 선택·학습 경로·규칙 기반 추천 — 순수 로직
const { shuffle, pickOne, drawIdeas } = require('../lib/random');
const STAGE_ORDER = ['intro', 'concept', 'practice', 'final'];
const STAGE_LABEL = { intro: '입문', concept: '개념 학습', practice: '문제 풀이', final: '총정리' };

const usable = (m) => m.visible !== false && m.linkStatus !== 'broken';
const stageDist = (a, b) => {
  const i = STAGE_ORDER.indexOf(a);
  const j = STAGE_ORDER.indexOf(b);
  return i < 0 || j < 0 ? 1 : Math.abs(i - j);
};

function pickForTask(task, materials, userStage = 'concept', max = 3) {
  const scored = materials.filter(usable).map((m) => {
    let s = 0;
    if (task.unitId && m.unitIds?.includes(task.unitId)) s += 5;
    if (m.subjectId && m.subjectId === task.subjectId) s += 3;
    if (task.type === 'review' && (m.type === 'cbt' || m.type === 'official')) s += 3;
    if (task.type === 'study' && m.tags?.some((t) => task.tags?.includes(t))) s += 2;
    if (!m.subjectId && task.type === 'review' && m.type === 'cbt') s += 1;
    s -= stageDist(m.stage, task.type === 'review' ? 'final' : userStage) * 0.5;
    return [m, s];
  });
  return scored
    .filter(([, s]) => s >= 2.5)
    .sort((a, b) => b[1] - a[1] || a[0].title.localeCompare(b[0].title))
    .slice(0, max)
    .map(([m]) => m.id);
}

function selectCandidates({ materials, weakTop = [], subjects = [], max = 20 }) {
  const subjectIds = new Set(subjects.map((s) => s.id));
  const weakSubjects = new Map(weakTop.map((w, i) => [w.subjectId, 3 - i]));
  const weakTags = new Set(weakTop.map((w) => w.typeTag));
  const rateBySubject = new Map(subjects.map((s) => [s.id, s.rate]));
  return materials
    .filter(usable)
    .filter((m) => !m.subjectId || subjectIds.has(m.subjectId))
    .map((m) => {
      let s = 0;
      if (m.subjectId && weakSubjects.has(m.subjectId)) s += 2 + weakSubjects.get(m.subjectId);
      if (m.tags?.some((t) => weakTags.has(t))) s += 3;
      if (m.subjectId && rateBySubject.has(m.subjectId)) s += (100 - rateBySubject.get(m.subjectId)) / 25;
      if (m.type === 'cbt' || m.type === 'official') s += 1;
      return [m, s];
    })
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([m]) => m);
}

// 규칙 기반 추천: 취약 유형·복습 필요 단원·진도 낮은 과목·기출 회독 후보 중에서 가중치 무작위로 3개를 고른다.
// 버튼을 누를 때마다 다른 조합이 나오도록 하되, 첫 주제는 항상 취약 유형(있다면)에서 고른다.
// rng를 넘기면 결과를 고정할 수 있다(테스트용). previousTitles는 직전 추천 제목으로, 되풀이를 줄이는 데 쓴다.
function ruleBasedRecommend({ weakTop = [], subjects = [], materials = [], rng = Math.random, previousTitles = [] }) {
  const pool = shuffle(materials.filter(usable), rng);
  const used = new Set();
  const subjectName = (id) => subjects.find((s) => s.id === id)?.name || '';
  const take = (pred, n = 2) => {
    const out = pool.filter((m) => !used.has(m.id) && pred(m)).slice(0, n);
    out.forEach((m) => used.add(m.id));
    return out.map((m) => m.id);
  };
  // 앞선 조건으로 2개를 못 채우면 다음 조건으로 채운다.
  const fill = (...preds) => preds.reduce((ids, pred) => (ids.length >= 2 ? ids : ids.concat(take(pred, 2 - ids.length))), []);
  const ofSubject = (sid, tag, stages) => (m) => m.subjectId === sid && (!tag || m.tags?.includes(tag)) && (!stages || stages.includes(m.stage));
  const ofUnit = (uid) => (m) => m.unitIds?.includes(uid);
  const pct = (v) => `${Math.round(v * 100)}%`;

  const ideas = [];
  weakTop.forEach((w, i) => {
    ideas.push({
      primary: true,
      weight: 3 - i,
      match: w.typeTag,
      titles: [`${w.typeTag} 유형 집중 복습`, `${w.typeTag} 오답 다시 풀기`, `${w.typeTag} 개념부터 다시 잡기`],
      build: () => ({
        reason: pickOne(
          [
            `오답 기록에서 '${w.typeTag}' 유형의 취약도가 ${pct(w.score)}로 높습니다. 개념을 다시 보고 같은 유형 문제를 풀어 보세요.`,
            `'${w.typeTag}' 유형 취약도가 ${pct(w.score)}입니다. 틀린 문제를 다시 풀고 연결 자료로 개념을 확인해 보세요.`,
          ],
          rng,
        ),
        subjectId: w.subjectId,
        materialIds: fill(ofSubject(w.subjectId, w.typeTag), ofSubject(w.subjectId, null, ['practice', 'concept'])),
      }),
    });
  });

  subjects
    .flatMap((s) => s.units.filter((u) => u.needsReview || u.understanding === 1).map((u) => ({ s, u })))
    .forEach(({ s, u }) => {
      ideas.push({
        weight: 1.5,
        match: u.name,
        titles: [`${u.name} 다시 보기`, `${u.name} 복습하기`],
        build: () => ({
          reason: `학습 기록에서 '${u.name}' 단원을 복습 필요로 표시했습니다.`,
          subjectId: s.id,
          materialIds: fill(ofUnit(u.id), ofSubject(s.id, null, ['concept'])),
        }),
      });
    });

  subjects
    .slice()
    .sort((a, b) => a.rate - b.rate)
    .slice(0, 3)
    .forEach((s, i) => {
      // 진도 낮은 단원 2개 중 하나를 고른다.
      const unit = pickOne(s.units.slice().sort((a, b) => a.rate - b.rate).slice(0, 2), rng);
      ideas.push({
        weight: (100 - s.rate) / 50 + 0.5,
        match: s.name,
        titles: [`${s.name}${unit ? ` · ${unit.name}` : ''} 진도 올리기`],
        build: () => ({
          reason: `${s.name} 과목 진도율이 ${Math.round(s.rate)}%로 ${i === 0 ? '가장 낮습니다' : '낮은 편입니다'}.`,
          subjectId: s.id,
          materialIds: fill(...(unit ? [ofUnit(unit.id)] : []), ofSubject(s.id, null, ['intro', 'concept'])),
        }),
      });
    });

  const cbtSubject = pickOne(weakTop, rng)?.subjectId || subjects.slice().sort((a, b) => a.rate - b.rate)[0]?.id || null;
  ideas.push({
    weight: 0.8,
    match: '기출',
    titles: ['공개 기출 회독', '기출 실전 점검'],
    build: () => ({
      reason: `${cbtSubject ? `${subjectName(cbtSubject)} 중심으로 ` : ''}공개된 기출을 풀어 실전 감각을 점검해 보세요.`,
      subjectId: cbtSubject,
      materialIds: take((m) => m.type === 'cbt' || m.type === 'official', 2),
    }),
  });

  const topics = drawIdeas(ideas, { n: 3, rng, previousTitles }).map((idea) => ({ title: idea.title, ...idea.build() }));
  return { topics };
}

function buildLearningPath(subject, materials) {
  const list = materials.filter(usable).filter((m) => m.subjectId === subject.id || (!m.subjectId && m.type === 'cbt'));
  return STAGE_ORDER.map((stage) => ({
    stage,
    label: STAGE_LABEL[stage],
    materials: list.filter((m) => m.stage === stage).sort((a, b) => a.title.localeCompare(b.title)),
  }))
    .filter((s) => s.materials.length)
    .map((s, i) => ({ step: i + 1, ...s }));
}

function pickFocusSubject(subjects, weakBySubject = {}) {
  return subjects
    .map((s) => ({ s, score: (weakBySubject[s.id] || 0) * 60 + (100 - s.rate) * 0.4 }))
    .sort((a, b) => b.score - a.score)[0]?.s;
}

module.exports = { STAGE_ORDER, STAGE_LABEL, pickForTask, selectCandidates, ruleBasedRecommend, buildLearningPath, pickFocusSubject };
