// js/viz/leaderboard.js: Figure 2 of the paper, redrawn (panel `results`).
// What it shows: none of the 15 AI models scores above the simple rule
// "repeat the last step" (CopyLast), on either operation; the best model gets
// at least one action right often, but the whole answer right rarely.
// Data: Supplementary Table S4 (MicroF1, ExactAcc, AnyHit). Embedded below;
// verified against docs/reference/supp-tables.md by tools-free script (see report).
//
// Steps: 0 Random only · 1 + 15 models, sorted · 2 CopyLast line drops, History-
// frequency marker, counter · 3 same for prostate removal (rows re-sort) ·
// 4 paired readouts for Gemini 3.6 Flash.
// Objects with one progress value each: a row (y, opacity), a bar (value, drives
// fill + number: kit bar), the line set (CopyLast value, History-frequency value,
// drop), the pair bars.
import { figure, html, bar, ruleLine, fmt, crossfade, observe, card, art } from './kit.js';

const STEPS = 5;
const AXIS_MAX = 0.8;
const TICKS = [0, 0.2, 0.4, 0.6, 0.8];
const FLOW_TOP = 6; // phones: rule rows + the best 6 models + one summary row

// MicroF1 (Table S4). g: r = simple rule, a = commercial general-purpose,
// b = open general-purpose, c = open medical.
const ROWS = [
  { id: 'random', name: 'Random', g: 'r', lc: 0.018, rarp: 0.032 },
  { id: 'copylast', name: 'CopyLast', g: 'r', lc: 0.564, rarp: 0.610 },
  { id: 'histfreq', name: 'History-frequency', g: 'r', lc: 0.574, rarp: 0.575 },
  { id: 'gem35', name: 'Gemini 3.5 Flash', g: 'a', lc: 0.459, rarp: 0.518 },
  { id: 'gem36', name: 'Gemini 3.6 Flash', g: 'a', lc: 0.550, rarp: 0.598 },
  { id: 'sonnet', name: 'Claude Sonnet 5', g: 'a', lc: 0.454, rarp: 0.565 },
  { id: 'luna', name: 'GPT-5.6 Luna', g: 'a', lc: 0.395, rarp: 0.573 },
  { id: 'terra', name: 'GPT-5.6 Terra', g: 'a', lc: 0.508, rarp: 0.600 },
  { id: 'q4', name: 'Qwen3.5-4B', g: 'b', lc: 0.166, rarp: 0.236 },
  { id: 'q9', name: 'Qwen3.5-9B', g: 'b', lc: 0.296, rarp: 0.382 },
  { id: 'q27', name: 'Qwen3.5-27B', g: 'b', lc: 0.482, rarp: 0.500 },
  { id: 'ivl', name: 'InternVL3.5-8B', g: 'b', lc: 0.510, rarp: 0.350 },
  { id: 'molmo', name: 'Molmo2-O-7B', g: 'b', lc: 0.312, rarp: 0.325 },
  { id: 'qvl', name: 'Qwen2.5-VL-7B', g: 'b', lc: 0.147, rarp: 0.270 },
  { id: 'hulu', name: 'Hulu-Med-27B', g: 'c', lc: 0.418, rarp: 0.487 },
  { id: 'medg', name: 'MedGemma-27B', g: 'c', lc: 0.186, rarp: 0.087 },
  { id: 'medgrpo', name: 'MedGRPO-7B', g: 'c', lc: 0.264, rarp: 0.139 },
  { id: 'surg', name: 'Qwen2.5-VL-7B-Surg', g: 'c', lc: 0.448, rarp: 0.316 },
];
const MORE = { id: 'more', name: '', g: 'm', lc: 0, rarp: 0 };
const byId = (id) => ROWS.find((r) => r.id === id);

// Gemini 3.6 Flash and CopyLast, ExactAcc and AnyHit in % (Table S4)
const PAIR = {
  lc: { any: 72.9, exact: 21.7, rule: 23.6 },
  rarp: { any: 81.8, exact: 21.5, rule: 20.4 },
};

const STRINGS = {
  en: {
    summary: 'Scores (MicroF1, 0 to 1) of 15 AI models and three simple rules on two operations; no model is above the rule ‘repeat the last step’.',
    steps: [
      { title: 'The floor: guessing', text: 'Guessing at random scores 0.018 on gallbladder removal. A perfect answer scores 1.' },
      { title: '15 AI models', text: 'The best, Gemini 3.6 Flash, scores 0.550. The rest score lower.' },
      { title: 'The rule sets the bar', text: 'Repeating the last step (CopyLast) scores 0.564. None of the 15 models is above it.' },
      { title: 'Same story for prostate removal', text: 'The rule scores 0.610; the best models reach 0.600 and 0.598. Still none is above it.' },
      { title: 'Partly right, rarely all right', text: 'Gemini 3.6 Flash gets at least one action right in 72.9% (gallbladder) and 81.8% (prostate) of questions, but the whole answer in only 21.7% and 21.5%. The rule manages 23.6% and 20.4%.' },
    ],
    legend: { a: 'Commercial general-purpose', b: 'Open general-purpose', c: 'Open medical', r: 'Simple rule' },
    legendShort: { a: 'Commercial', b: 'Open general', c: 'Open medical', r: 'Simple rule' },
    op: { lc: 'Gallbladder', rarp: 'Prostate' },
    axis: 'Score (MicroF1)',
    flagRule: 'repeat the last step',
    flagHf: 'History-frequency',
    counterOf: 'of 15 above the line',
    hintLabel: 'How to read it',
    hintText: 'Score (MicroF1) runs from 0 to 1, where 1 means every action is right. A longer bar is a better answer.',
    more: (n) => `${n} more (best)`,
    pairBest: 'Gemini 3.6 Flash, the best model',
    pairAny: 'At least one action right',
    pairExact: 'Whole answer right',
    pairRule: 'Repeat the last step',
  },
  zh: {
    summary: '15 个 AI 模型和三条简单规则在两种手术上的得分（MicroF1，0 到 1）；没有模型超过“重复上一步”。',
    steps: [
      { title: '底线：随机猜', text: '在胆囊切除上，随机猜只得 0.018，满分是 1。' },
      { title: '15 个 AI 模型', text: '最好的是 Gemini 3.6 Flash，得 0.550，其余模型都更低。' },
      { title: '规则划出及格线', text: '“重复上一步”（CopyLast）得 0.564，15 个模型没有一个超过它。' },
      { title: '前列腺切除也一样', text: '规则得 0.610，最好的两个模型是 0.600 和 0.598，仍然没有超过。' },
      { title: '常对一部分，少有全对', text: 'Gemini 3.6 Flash 在胆囊和前列腺两类手术中，至少答对一个动作的题占 72.9% 和 81.8%，整组全对只有 21.7% 和 21.5%。规则是 23.6% 和 20.4%。' },
    ],
    legend: { a: '商用通用模型', b: '开源通用模型', c: '开源医学模型', r: '简单规则' },
    legendShort: { a: '商用', b: '开源通用', c: '开源医学', r: '简单规则' },
    op: { lc: '胆囊切除', rarp: '前列腺切除' },
    axis: '得分（MicroF1）',
    flagRule: '重复上一步',
    flagHf: 'History-frequency',
    counterOf: '/ 15 个模型高于这条线',
    hintLabel: '怎么看',
    hintText: '得分（MicroF1）从 0 到 1，1 表示每个动作都答对。条越长，答得越好。',
    more: (n) => `其余 ${n} 个（最高）`,
    pairBest: '最好的模型 Gemini 3.6 Flash',
    pairAny: '至少答对一个动作',
    pairExact: '整组全对',
    pairRule: '重复上一步',
  },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const opOf = (i) => (i >= 3 ? 'rarp' : 'lc');

export default {
  init(root, ctx) {
    const gsap = ctx.gsap;
    const flow = ctx.mode === 'flow';
    const rm = ctx.reducedMotion;
    root.dataset.mode = flow ? 'flow' : 'deck';
    const f = figure(root, ctx, { strings: STRINGS, illustration: false, steps: STEPS });
    // short phones (360 x 740: figure box 414px) show one model fewer so every row keeps its air
    const flowTop = flow && Math.min(460, window.innerHeight * 0.56) < 440 ? FLOW_TOP - 1 : FLOW_TOP;
    const SLOTS = flow ? flowTop + 4 : ROWS.length;
    let step = 0;
    let op = 'lc';
    let tl = null;
    let pitch = 20;
    const S = () => f.s();

    /* ------------------------------ DOM ------------------------------ */
    const chart = html('div', { class: 'lb__chart' });
    const plot = html('div', { class: 'lb__plot' });
    const rowsEl = html('div', { class: 'lb__rows' });
    const axis = html('div', { class: 'lb__axis', 'aria-hidden': 'true' });
    TICKS.forEach((t) => {
      axis.append(html('span', { class: 'lb__gl', style: `--p:${(t / AXIS_MAX).toFixed(4)}` }));
    });
    TICKS.forEach((t) => {
      axis.append(html('span', { class: 'lb__tick kv-num', lang: 'en', style: `--p:${(t / AXIS_MAX).toFixed(4)}` }, t === 0 ? '0' : t.toFixed(1)));
    });
    const rule = ruleLine({ max: AXIS_MAX, value: byId('copylast').lc, label: '', side: 'top' });
    rule.el.classList.add('lb__rule');
    const clNum = html('span', { class: 'kv-num', lang: 'en' });
    const clText = html('span');
    rule.label.replaceChildren(clText, ' ', clNum);
    const hf = html('div', { class: 'lb__hf' });
    const hfText = html('span');
    const hfNum = html('span', { class: 'kv-num', lang: 'en' });
    hf.append(html('span', { class: 'lb__hf-line' }), html('span', { class: 'lb__hf-flag' }, hfText, ' ', hfNum));
    axis.append(hf, rule.el);
    const axTitle = html('span', { class: 'lb__axtitle kv-note' });
    const opBadge = html('div', { class: 'lb__op' });
    const opName = html('span', { class: 'lb__op-name' });
    const opTag = html('span', { class: 'lb__op-tag kv-label keep-px', lang: 'en' });
    opBadge.append(opName, opTag);

    // rows
    const rows = ROWS.concat(flow ? [MORE] : []).map((def) => {
      const tone = def.g === 'r' ? 'ghost' : def.g === 'm' ? '' : def.g;
      const b = bar({ max: AXIS_MAX, value: 0, format: fmt.f3, tone });
      const sw = html('span', { class: `lb__sw lb__sw--${def.g}`, 'aria-hidden': 'true' });
      const nm = html('span', { class: 'lb__nm' }, def.name);
      const name = html('span', { class: 'lb__name' }, nm, sw);
      const trk = html('span', { class: 'lb__trk' }, b.el);
      const band = html('span', { class: 'lb__band', 'aria-hidden': 'true' });
      const el = html('div', { class: `lb__row lb__row--${def.g}`, 'data-id': def.id }, band, name, trk);
      rowsEl.append(el);
      return { def, el, nm, bar: b, st: { y: 0, o: 0 } };
    });
    const rowOf = new Map(rows.map((r) => [r.def.id, r]));

    // legend + counter
    const key = html('div', { class: 'lb__key' });
    const legend = html('div', { class: 'lb__legend' });
    const legItems = ['a', 'b', 'c', 'r'].map((g) => {
      const sw = html('span', { class: `lb__sw lb__sw--${g}`, 'aria-hidden': 'true' });
      const tx = html('span', { class: 'lb__legend-t' });
      legend.append(html('span', { class: 'lb__legend-i' }, sw, tx));
      return { g, tx };
    });
    const picSize = flow ? 64 : 'calc(var(--lb-font) * 6.4)'; // deck: grows with the row font (80px at 12.5px)
    const robotArt = art('robot', { size: picSize, lang: ctx.lang, cls: 'lb__pic lb__pic--robot' });
    const copyArt = art('copy', { size: picSize, lang: ctx.lang, cls: 'lb__pic lb__pic--copy' });
    const diceArt = art('dice', { size: picSize, lang: ctx.lang, cls: 'lb__pic lb__pic--dice' });
    const pics = [robotArt, copyArt, diceArt];
    const legendList = html('div', { class: 'lb__legend-l' });
    while (legend.firstChild) legendList.append(legend.firstChild);
    legend.append(legendList);
    const counter = html('div', { class: 'lb__counter' });
    const counterNum = html('span', { class: 'lb__counter-n kv-num', lang: 'en' }, '0');
    const counterTx = html('span', { class: 'lb__counter-t' });
    counter.append(html('div', { class: 'lb__counter-b' }, counterNum, counterTx));
    if (flow) {
      // phones: one picture slot at the right of the header, robot then copy
      key.append(robotArt.el, copyArt.el, legend, counter);
    } else {
      legend.prepend(robotArt.el);
      counter.prepend(copyArt.el);
      key.append(legend, counter);
    }

    // step 0 hint
    const hint = card({ label: '', tone: '' });
    hint.el.classList.add('lb__hint');
    const hintText = html('p', { class: 'lb__hint-t' });
    hint.body.append(html('div', { class: 'lb__hint-r' }, diceArt.el, hintText));

    plot.append(axis, rowsEl, axTitle, opBadge, hint.el, key);
    chart.append(plot);

    // pair panel (step 4)
    const pair = html('div', { class: 'lb__pair' });
    const pairCards = ['lc', 'rarp'].map((o) => {
      const head = html('div', { class: 'lb__pc-head' });
      const hName = html('span', { class: 'lb__pc-op' });
      const hTag = html('span', { class: 'kv-label keep-px', lang: 'en' }, o === 'lc' ? 'LC' : 'RARP');
      head.append(hName, hTag);
      const model = html('div', { class: 'lb__pc-model' }, html('span', { class: 'lb__sw lb__sw--a', 'aria-hidden': 'true' }), html('span'));
      const mk = (kind) => {
        const b = bar({ max: 100, value: 0, format: fmt.pct1, tone: kind === 'rule' ? 'ghost' : 'a' });
        const tag = kind === 'rule' ? html('span', { class: 'lb__pc-tag' }) : null;
        const row = html('div', { class: `lb__pc-row lb__pc-row--${kind}` }, tag, html('span', { class: 'lb__pc-trk' }, b.el));
        return { kind, b, tag, row };
      };
      const any = mk('any');
      const exact = mk('exact');
      const rl = mk('rule');
      const subAny = html('div', { class: 'lb__pc-sub' });
      const subExact = html('div', { class: 'lb__pc-sub' });
      const c = html('div', { class: 'lb__pc' }, head, model, subAny, any.row, subExact, exact.row, rl.row);
      return { o, el: c, hName, model: model.lastChild, any, exact, rl, subAny, subExact };
    });
    pairCards.forEach((c) => pair.append(c.el));

    f.stage.append(chart, pair);

    /* ---------------------- state and one-progress objects ------------ */
    const L = { cl: byId('copylast').lc, hf: byId('histfreq').lc, drop: 0 };
    const applyLine = () => {
      rule.set(L.cl);
      hf.style.setProperty('--p', (clamp(L.hf / AXIS_MAX, 0, 1)).toFixed(5));
      clNum.textContent = fmt.f3(L.cl);
      hfNum.textContent = fmt.f3(L.hf);
      const d = clamp(L.drop, 0, 1);
      axis.style.setProperty('--lb-drop', d.toFixed(4));
      const fo = clamp((d - 0.6) / 0.4, 0, 1);
      rule.label.style.opacity = fo;
      hf.querySelector('.lb__hf-flag').style.opacity = fo;
      axis.dataset.lines = d > 0.001 ? 'on' : 'off';
    };
    const applyRow = (r) => {
      r.el.style.top = `${(r.st.y * pitch).toFixed(2)}px`;
      r.el.style.height = `${pitch.toFixed(2)}px`;
      r.el.style.opacity = r.st.o.toFixed(3);
      r.el.style.visibility = r.st.o > 0.01 ? 'visible' : 'hidden';
    };
    const P = { chart: 1, pair: 0 }; // group visibility (one value each)
    const applyGroups = () => {
      chart.style.opacity = P.chart.toFixed(3);
      chart.style.visibility = P.chart > 0.01 ? 'visible' : 'hidden';
      pair.style.opacity = P.pair.toFixed(3);
      pair.style.visibility = P.pair > 0.01 ? 'visible' : 'hidden';
      pair.style.setProperty('--lb-rise', `${((1 - P.pair) * 14).toFixed(2)}px`);
    };
    const A = { hint: 0, key: 0, counter: 0 }; // small groups
    const applyMisc = () => {
      hint.el.style.opacity = A.hint.toFixed(3);
      hint.el.style.visibility = A.hint > 0.01 ? 'visible' : 'hidden';
      legend.style.opacity = A.key.toFixed(3);
      legend.style.visibility = A.key > 0.01 ? 'visible' : 'hidden';
      counter.style.opacity = A.counter.toFixed(3);
      counter.style.visibility = A.counter > 0.01 ? 'visible' : 'hidden';
      key.dataset.on = A.key > 0.01 || A.counter > 0.01 ? '1' : '0';
      if (flow) {
        robotArt.el.style.opacity = clamp(A.key * (1 - A.counter), 0, 1).toFixed(3);
        copyArt.el.style.opacity = clamp(A.counter, 0, 1).toFixed(3);
      }
    };

    /* ----------------------------- layout ----------------------------- */
    const measure = () => {
      const h = rowsEl.clientHeight;
      if (!h) return;
      pitch = h / SLOTS;
      const barH = flow ? clamp(pitch - 17, 10, 15) : clamp(pitch * 0.64, 11, 32);
      const font = flow ? 12.5 : clamp(pitch * 0.64, 12.5, 20);
      const valFont = flow ? 13 : clamp(pitch * 0.68, 12.5, 23);
      plot.style.setProperty('--kv-bar-h', `${barH.toFixed(1)}px`);
      plot.style.setProperty('--lb-font', `${font.toFixed(2)}px`);
      plot.style.setProperty('--kv-bar-font', `${valFont.toFixed(2)}px`);
      rows.forEach(applyRow);
    };
    const disconnect = observe(rowsEl, measure);

    /* ------------------------------ text ------------------------------ */
    const writeText = () => {
      const s = S();
      legItems.forEach((l) => { l.tx.textContent = (flow ? s.legendShort : s.legend)[l.g]; });
      axTitle.textContent = `${s.axis} →`;
      clText.textContent = s.flagRule;
      hfText.textContent = s.flagHf;
      counterTx.textContent = s.counterOf;
      hint.setLabel(s.hintLabel);
      hintText.textContent = s.hintText;
      rowOf.get('more')?.nm && (rowOf.get('more').nm.textContent = s.more(ROWS.length - 3 - flowTop));
      writeOp();
      pairCards.forEach((c) => {
        c.hName.textContent = s.op[c.o];
        c.subAny.textContent = s.pairAny;
        c.subExact.textContent = s.pairExact;
        c.model.textContent = s.pairBest;
        c.rl.tag.textContent = s.pairRule;
      });
    };
    // The name and tag keep one box across steps: the visible text sits in a
    // grid cell shared with hidden copies of every variant in both languages.
    const stable = (el, cur, ghosts) => {
      el.replaceChildren(html('span', { class: 'lb__stab-c' }, cur),
        ...ghosts.map(([t, l]) => html('span', { class: 'lb__stab-g', 'aria-hidden': 'true', lang: l }, t)));
    };
    const writeOp = () => {
      const ghN = [];
      ['en', 'zh'].forEach((l) => Object.values(STRINGS[l].op).forEach((t) => ghN.push([t, l])));
      stable(opName, S().op[op], ghN);
      stable(opTag, op === 'lc' ? 'LC' : 'RARP', [['RARP', 'en']]);
    };

    /* ----------------------------- the plan ---------------------------- */
    // One complete state per step: where every row sits, whether it shows,
    // and the value its bar reaches. Rows keep their slot in the full sorted
    // order of the operation, so nothing shifts when the rule rows appear.
    const plan = (i) => {
      const o = opOf(i);
      const entries = ROWS.map((r) => ({ id: r.id, v: r[o], g: r.g }));
      let list = entries;
      let rest = [];
      if (flow) {
        const models = entries.filter((e) => e.g !== 'r').sort((a, b) => b.v - a.v);
        const keep = new Set(models.slice(0, flowTop).map((e) => e.id));
        rest = models.slice(flowTop);
        list = entries.filter((e) => e.g === 'r' || keep.has(e.id));
        list.push({ id: 'more', v: rest[0].v, g: 'm' });
      }
      list = list.slice().sort((a, b) => b.v - a.v);
      const out = new Map();
      list.forEach((e, k) => {
        const show = e.id === 'random' ? true
          : e.g === 'r' ? i >= 2
            : e.id === 'more' ? i >= 1
              : i >= 1;
        out.set(e.id, { slot: k, v: e.v, show });
      });
      if (flow) {
        const mslot = out.get('more').slot;
        rest.forEach((e) => out.set(e.id, { slot: mslot, v: 0, show: false }));
      }
      if (i === 0) out.get('random').slot = 0;
      const hl = new Set(i === 0 ? ['random'] : (o === 'rarp' ? ['terra', 'gem36'] : ['gem36']));
      const cl = byId('copylast')[o];
      const above = ROWS.filter((r) => r.g !== 'r' && r[o] > cl).length;
      return {
        o, out, hl, above,
        cl, hf: byId('histfreq')[o],
        drop: i >= 2 && i <= 4 ? 1 : 0,
        chart: i <= 3 ? 1 : 0,
        pair: i === 4 ? 1 : 0,
        hint: i === 0 ? 1 : 0,
        key: i >= 1 && i <= 3 ? 1 : 0,
        counter: i >= 2 && i <= 3 ? 1 : 0,
      };
    };

    /* ----------------------------- render ----------------------------- */
    const killAll = () => {
      tl?.kill();
      tl = null;
      if (!gsap) return;
      gsap.killTweensOf([L, P, A, f.stage, pair, ...rows.map((r) => r.st), ...pairCards.flatMap((c) => [c.rl.b, c.exact.b, c.any.b].map((x) => x.el))]);
      rows.forEach((r) => r.bar.kill());
      pairCards.forEach((c) => [c.any, c.exact, c.rl].forEach((x) => x.b.kill()));
    };

    const render = (i, { animate = false } = {}) => {
      const prev = step;
      step = i;
      f.setStep(i);
      killAll();
      if (gsap) {
        gsap.killTweensOf([counterNum, opBadge]);
        gsap.set(f.stage, { opacity: 1 });
        gsap.set(counterNum, { scale: 1 });
        gsap.set(opBadge, { y: 0, opacity: 1 });
      } else f.stage.style.opacity = 1;
      const T = plan(i);
      const opChanged = T.o !== op;
      op = T.o;
      writeOp();
      rowsEl.dataset.step = String(i);
      rows.forEach((r) => { r.el.dataset.hl = T.hl.has(r.def.id) ? '1' : '0'; });
      counterNum.textContent = String(T.above);
      const motion = animate && gsap && !rm;

      // mode: 'grow' (bars grow in), 'now' (set at once), 'later' (zeroed once the group has faded)
      const setPair = (on, mode) => {
        pairCards.forEach((c) => {
          const v = PAIR[c.o];
          const tgt = { any: v.any, exact: v.exact, rl: v.rule };
          [['any', c.any], ['exact', c.exact], ['rl', c.rl]].forEach(([k, x], n) => {
            if (on && mode === 'grow') x.b.tweenTo(tgt[k], { gsap, animate: true, duration: 0.9, delay: 0.25 + n * 0.12 + (c.o === 'rarp' ? 0.1 : 0) });
            else if (!on && mode === 'later') tl.call(() => x.b.set(0), null, 0.8);
            else x.b.set(on ? tgt[k] : 0);
          });
        });
      };

      if (!motion) {
        // settled state, set at once
        rows.forEach((r) => {
          const t = T.out.get(r.def.id);
          if (!t) return;
          r.st.y = t.slot;
          r.st.o = t.show ? 1 : 0;
          r.bar.set(t.show ? t.v : 0);
          applyRow(r);
        });
        L.cl = T.cl; L.hf = T.hf; L.drop = T.drop;
        applyLine();
        P.chart = T.chart; P.pair = T.pair;
        A.hint = T.hint; A.key = T.key; A.counter = T.counter;
        applyGroups(); applyMisc();
        setPair(T.pair === 1, 'now');
        if (animate && gsap && rm) crossfade(gsap, f.stage);
        return;
      }

      // ---- animated: one authored transition from the previous step ----
      tl = gsap.timeline();
      const ease = 'power3.out';
      const appearing = [];
      rows.forEach((r) => {
        const t = T.out.get(r.def.id);
        if (!t) return;
        const visible = r.st.o > 0.5;
        if (t.show && !visible) appearing.push({ r, t });
        else if (t.show) {
          tl.to(r.st, { y: t.slot, o: 1, duration: 1.0, ease, onUpdate: () => applyRow(r) }, 0);
          r.bar.tweenTo(t.v, { gsap, animate: true, duration: 1.0, ease });
        } else if (visible) {
          r.bar.tweenTo(0, { gsap, animate: true, duration: 0.45, ease: 'power2.in' });
          tl.to(r.st, { o: 0, duration: 0.2, ease: 'none', onUpdate: () => applyRow(r) }, 0.4);
          tl.set(r.st, { y: t.slot }, 0.62);
        } else {
          r.st.y = t.slot; r.st.o = 0; r.bar.set(0); applyRow(r);
        }
      });
      appearing.sort((a, b) => a.t.slot - b.t.slot).forEach(({ r, t }, k) => {
        const d = 0.12 + k * 0.035;
        r.st.y = t.slot; r.st.o = 0; r.bar.set(0); applyRow(r);
        tl.to(r.st, { o: 1, duration: 0.2, ease: 'none', onUpdate: () => applyRow(r) }, d);
        r.bar.tweenTo(t.v, { gsap, animate: true, duration: 0.95, delay: d, ease });
      });
      // line set: from nothing it drops (CopyLast + History-frequency), later it moves
      const linesWereOn = L.drop > 0.5;
      if (!linesWereOn && T.drop === 1) { L.cl = T.cl; L.hf = T.hf; }
      tl.to(L, { cl: T.cl, hf: T.hf, drop: T.drop, duration: T.drop === 1 && !linesWereOn ? 1.1 : 1.0, ease, delay: T.drop === 1 && !linesWereOn ? 0.15 : 0, onUpdate: applyLine }, 0);
      // groups
      if (T.chart !== P.chart || T.pair !== P.pair) {
        const toPair = T.pair === 1;
        tl.to(P, { chart: T.chart, duration: 0.4, ease: 'power2.out', delay: toPair ? 0 : 0.35, onUpdate: applyGroups }, 0);
        tl.to(P, { pair: T.pair, duration: 0.7, ease, delay: toPair ? 0.3 : 0, onUpdate: applyGroups }, 0);
      }
      setPair(T.pair === 1, T.pair === 1 ? (prev !== 4 ? 'grow' : 'now') : 'later');
      // small groups
      tl.to(A, { hint: T.hint, key: T.key, counter: T.counter, duration: 0.4, ease: 'power2.out', delay: T.counter ? 0.9 : 0, onUpdate: applyMisc }, 0);
      if (opChanged) {
        gsap.fromTo(opBadge, { y: -6, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, ease });
      }
      if (T.counter && !(prev === 2 || prev === 3)) {
        gsap.fromTo(counterNum, { scale: 1.35 }, { scale: 1, duration: 0.5, ease, delay: 0.9 });
      }
    };

    /* ------------------------------ init ------------------------------ */
    const blank = () => {
      rows.forEach((r) => { r.st.o = 0; r.bar.set(0); applyRow(r); });
      L.drop = 0; applyLine();
      A.hint = 0; A.key = 0; A.counter = 0; applyMisc();
    };
    writeText();
    measure();
    render(0);

    return {
      steps: STEPS,
      enter({ direction, step: s, immediate } = {}) {
        measure();
        const fromStart = !immediate && direction > 0 && gsap && !rm && s === 0;
        if (fromStart) {
          killAll();
          blank();
          render(0, { animate: true });
        } else {
          render(s ?? 0);
        }
      },
      goToStep(i, { immediate } = {}) {
        render(i, { animate: !immediate && Math.abs(i - step) === 1 });
      },
      leave() {
        tl?.progress(1);
      },
      setLang(next) {
        f.setLang(next);
        pics.forEach((p) => p.setLang(next));
        writeText();
        render(step);
      },
      destroy() {
        killAll();
        disconnect();
        f.destroy();
      },
    };
  },
};
