'use strict';
// 추천 다양화용 무작위 도구 — rng를 주입하면 테스트에서 결과를 고정할 수 있다.

function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// items: [{ weight, ... }] 중 가중치에 비례해 하나를 고른다. 비어 있으면 null.
function weightedPick(items, rng = Math.random) {
  const pool = items.filter((it) => it.weight > 0);
  if (!pool.length) return null;
  const total = pool.reduce((s, it) => s + it.weight, 0);
  let r = rng() * total;
  for (const it of pool) {
    r -= it.weight;
    if (r < 0) return it;
  }
  return pool[pool.length - 1];
}

const pickOne = (arr, rng = Math.random) => arr[Math.floor(rng() * arr.length)];

// 추천 주제 후보(ideas)에서 n개를 겹치지 않게 가중치 무작위로 고른다.
// - idea: { weight, match, titles: [...], primary? }
// - 첫 주제는 primary 후보(취약 유형 등)가 있으면 그중에서 고른다.
// - 직전 추천 제목(previousTitles)에 match 문자열이 들어 있던 후보는 가중치를 크게 낮춰 되풀이를 피한다.
function drawIdeas(ideas, { n = 3, rng = Math.random, previousTitles = [] } = {}) {
  const repeated = (idea) => idea.match && previousTitles.some((t) => String(t).includes(idea.match));
  let left = ideas.map((idea) => ({ ...idea, weight: repeated(idea) ? idea.weight * 0.1 : idea.weight }));
  const chosen = [];
  while (chosen.length < n && left.length) {
    const primaries = chosen.length === 0 ? left.filter((i) => i.primary) : [];
    const pick = weightedPick(primaries.length ? primaries : left, rng);
    if (!pick) break;
    chosen.push({ ...pick, title: pickOne(pick.titles, rng) });
    left = left.filter((i) => i !== pick);
  }
  return chosen;
}

module.exports = { shuffle, weightedPick, pickOne, drawIdeas };
