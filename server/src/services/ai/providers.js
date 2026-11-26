'use strict';
const { shuffle, drawIdeas } = require('../../lib/random');

async function postJson(url, headers, body, signal) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
  if (!res.ok) {
    const err = new Error(`ai_http_${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

const claude = {
  async generate({ system, user, signal, maxTokens }) {
    const data = await postJson(
      'https://api.anthropic.com/v1/messages',
      { 'x-api-key': process.env.AI_API_KEY, 'anthropic-version': '2023-06-01' },
      { model: process.env.AI_MODEL || 'claude-haiku-5-5', max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] },
      signal,
    );
    return {
      text: (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(''),
      usage: { input: data.usage?.input_tokens, output: data.usage?.output_tokens },
    };
  },
};

const gemini = {
  async generate({ system, user, signal, maxTokens }) {
    const model = process.env.AI_MODEL;
    if (!model) throw new Error('AI_MODEL is required for gemini');
    const data = await postJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { 'x-goog-api-key': process.env.AI_API_KEY },
      {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: maxTokens, temperature: 0.4 },
      },
      signal,
    );
    return {
      text: (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join(''),
      usage: { input: data.usageMetadata?.promptTokenCount, output: data.usageMetadata?.candidatesTokenCount },
    };
  },
};

const openai = {
  async generate({ system, user, signal, maxTokens }) {
    const model = process.env.AI_MODEL;
    if (!model) throw new Error('AI_MODEL is required for openai');
    const data = await postJson(
      'https://api.openai.com/v1/chat/completions',
      { authorization: `Bearer ${process.env.AI_API_KEY}` },
      {
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        response_format: { type: 'json_object' },
        max_completion_tokens: maxTokens,
      },
      signal,
    );
    return {
      text: data.choices?.[0]?.message?.content || '',
      usage: { input: data.usage?.prompt_tokens, output: data.usage?.completion_tokens },
    };
  },
};

// 실제 AI 호출 없이 응답 형식을 흉내 낸다. 매번 같은 결과가 나오지 않도록
// 취약 유형·복습 단원·진도 낮은 과목 중에서 가중치 무작위로 주제를 고르고 자료도 섞어서 붙인다.
const mock = {
  async generate({ user, rng = Math.random }) {
    if (process.env.AI_MOCK_FAIL === 'true') throw new Error('mock_failure');
    const { state = {}, candidates = [] } = JSON.parse(user);
    const subjects = state.subjects || [];
    const ideas = [
      ...(state.weakTypes || []).map((w, i) => ({
        primary: true,
        weight: 3 - i,
        match: w.type,
        titles: [`${w.type} 유형 다시 잡기`, `${w.type} 약점 보완하기`],
        reason: `${w.subject} 과목 '${w.type}' 취약도가 ${w.score}%입니다.`,
        subjectId: w.subjectId,
        tag: w.type,
      })),
      ...(state.reviewUnits || []).map((label) => {
        const s = subjects.find((x) => label.startsWith(`${x.name} · `));
        const unit = s ? label.slice(s.name.length + 3) : label;
        return { weight: 1.5, match: unit, titles: [`${unit} 복습하기`], reason: `'${label}' 단원을 복습 필요로 표시했습니다.`, subjectId: s?.id || null };
      }),
      ...subjects
        .slice()
        .sort((a, b) => a.progress - b.progress)
        .slice(0, 3)
        .map((s) => ({ weight: (100 - s.progress) / 50 + 0.5, match: s.name, titles: [`${s.name} 진도 보강`], reason: `${s.name} 과목 진도율이 ${Math.round(s.progress)}%로 낮은 편입니다.`, subjectId: s.id })),
    ];
    const shuffled = shuffle(candidates, rng);
    const used = new Set();
    const topics = drawIdeas(ideas, { n: 3, rng, previousTitles: state.previousTopics || [] }).map((idea) => {
      const fit = (c) => !used.has(c.id) && (c.subjectId === idea.subjectId || (idea.tag && c.tags?.includes(idea.tag)));
      const picked = shuffled.filter(fit).slice(0, 2);
      // 맞는 과목 자료가 없으면 다른 과목 자료 대신 공통 자료(기출 CBT·공식 안내)만 붙인다.
      if (!picked.length) picked.push(...shuffled.filter((c) => !used.has(c.id) && !c.subjectId).slice(0, 1));
      picked.forEach((c) => used.add(c.id));
      return { title: idea.title, reason: idea.reason, subjectId: idea.subjectId, materialIds: picked.map((c) => c.id) };
    });
    return { text: JSON.stringify({ topics }), usage: { input: user.length / 2, output: 200 } };
  },
};

const PROVIDERS = { claude, gemini, openai, mock };

function getProvider() {
  const name = (process.env.AI_PROVIDER || 'mock').toLowerCase();
  const provider = PROVIDERS[name];
  if (!provider) throw new Error(`unknown AI_PROVIDER: ${name}`);
  if (name !== 'mock' && !process.env.AI_API_KEY) throw new Error('AI_API_KEY is not set');
  return { name, provider };
}

module.exports = { getProvider };
