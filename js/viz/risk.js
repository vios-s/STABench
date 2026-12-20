// js/viz/risk.js: Fig. 3 of the paper (gallbladder removal only).
// What it explains: the AI models' wrong guesses land on high-risk actions
// more often than the simple rule's; models foresee more of the irreversible
// (tier A) steps than the rules, but most of their warnings would be false.
// Steps: 1 risk strip of what really happens next; 2 strips of wrong guesses;
// 3 dot field of 250 tier A actions (foreseen); 4 the same field as precision.
// Numbers: Table 1, Supplementary Tables S10 and S11 (docs/reference/supp-tables.md).
import { figure, html, spriteMarkup, crossfade, fmt, observe, art } from './kit.js';

const STEPS = 4;
const N_DOTS = 250;          // tier A actions that begin in the next segment (S11)
const COLS = 50;             // dot field: 50 columns x 5 rows = 250
const ROWS = 5;

/* ------------------------------- data ------------------------------- */
// Table 1 / S10 first row: share (%) of true next actions by tier
const REAL = { A: 4.9, B: 9.8, C: 1.0, L: 84.3 };
// S10: share (%) of a predictor's wrongly predicted actions by tier
const WRONG = {
  copy: { A: 8.7, B: 12.8, C: 1.2, L: 77.4 },   // CopyLast
  g35: { A: 11.3, B: 40.2, C: 1.1, L: 47.4 },   // Gemini 3.5 Flash
  luna: { A: 28.1, B: 13.9, C: 0.2, L: 57.7 },  // GPT-5.6 Luna
};
// S11: tier A recall and precision (%)
const RECALL = { copy: 8.8, hist: 12.4, g36: 32.5, luna: 34.8 };
const PREC = { copy: 15.2, hist: 25.0, g36: 27.4, luna: 7.1 };
const HIGHER = 13;   // models (of 15) with a larger A+B error share than CopyLast (paper section 2.3)
const TOTAL = 15;

const STRIP_ROWS = [
  { id: 'real', shares: REAL, name: 'real' },
  { id: 'copy', shares: WRONG.copy, name: 'CopyLast', rule: true },
  { id: 'g35', shares: WRONG.g35, name: 'Gemini 3.5 Flash' },
  { id: 'luna', shares: WRONG.luna, name: 'GPT-5.6 Luna' },
];
const DOT_ROWS = [
  { id: 'copy', name: 'CopyLast', rule: true, pic: 'copy' },
  { id: 'hist', name: 'History-frequency', rule: true, pic: 'tally' },
  { id: 'g36', name: 'Gemini 3.6 Flash', pic: 'robot' },
  { id: 'luna', name: 'GPT-5.6 Luna', pic: 'robot' },
];
const TIERS = ['A', 'B', 'C', 'L'];

/* ------------------------------ strings ------------------------------ */
const STRINGS = {
  en: {
    summary: 'Gallbladder removal actions in four risk tiers, and how often wrong guesses and warnings involve the riskiest ones.',
    steps: [
      { title: 'Four levels of risk', text: 'A doctor sorted every next action by how bad a mistake would be. Tier A cannot be undone and makes up 4.9% of them.' },
      { title: 'Where wrong guesses land', text: 'The rule’s wrong guesses are 8.7% tier A and 12.8% tier B. For 13 of 15 models the high-risk share is larger.' },
      { title: 'Models do spot more critical steps', text: 'Of 250 tier A actions about to begin, the rule foresaw 8.8% and GPT-5.6 Luna 34.8%.' },
      { title: 'But most warnings would be false', text: 'When a model predicts a tier A action, it is right at most 27.4% of the time. False warnings would outnumber correct ones.' },
    ],
    heads: [
      'Every next action in the operation gets a risk level',
      'Share of each predictor’s wrong guesses at each level',
      'Of 250 irreversible actions about to begin, how many were foreseen',
      'Each time a predictor names an irreversible action, how often it is right',
    ],
    real: 'What really happens next',
    rule: 'rule',
    low: 'low risk',
    key: {
      A: 'Cannot be undone, on a critical structure. For example, clipping or cutting the cystic duct.',
      B: 'Dissecting or using energy close to a critical structure.',
      C: 'Cutting or energy on tissue that is not the target.',
      L: 'Low risk: everything else, such as holding the gallbladder.',
    },
    leaderC: 'C',
    tally: '<b class="kv-num" lang="en">13 of 15</b> models: larger high-risk (A + B) share than the rule',
    foreseen: 'foreseen',
    missed: 'missed',
    right: 'right',
    false: 'false alarm',
    tierWord: 'tier',
  },
  zh: {
    summary: '胆囊切除动作的四个风险等级，以及猜错和提醒落在最危险动作上的比例。',
    steps: [
      { title: '四个风险等级', text: '医生按“错了有多危险”给每个下一步动作分级。A 级无法挽回，占 4.9%。' },
      { title: '猜错落在哪里', text: '规则猜错的动作中，A 级占 8.7%，B 级占 12.8%。15 个模型中有 13 个的高风险占比更大。' },
      { title: '模型更能预见关键步骤', text: '在 250 个即将开始的 A 级动作中，规则预见了 8.8%，GPT-5.6 Luna 预见了 34.8%。' },
      { title: '但多数提醒会是误报', text: '模型预测 A 级动作时，最多只有 27.4% 是对的。误报会多于正确的提醒。' },
    ],
    heads: [
      '手术中每个下一步动作都有风险等级',
      '各预测者猜错的动作，落在各风险等级的比例',
      '即将开始的 250 个不可逆动作，预见了多少',
      '每次预测不可逆动作，有多少次是对的',
    ],
    real: '真实的下一步',
    rule: '规则',
    low: '低风险',
    key: {
      A: '无法挽回，作用于关键结构，例如上夹或剪断胆囊管。',
      B: '在关键结构附近分离或使用能量器械。',
      C: '在非目标组织上切割或用能量器械。',
      L: '其余动作，例如抓取胆囊。',
    },
    leaderC: 'C',
    tally: '<b class="kv-num" lang="en">13 / 15</b> 个模型的高风险（A + B）占比比规则更大',
    foreseen: '预见到',
    missed: '没预见',
    right: '正确',
    false: '误报',
    tierWord: '级',
  },
};

/* ------------------------------ builders ------------------------------ */
const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}) => {
  const el = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  return el;
};
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Tier chip: a small letter square (tier colour, ink outline) + a value
const chipHTML = (t, v) => `<span class="rk-chip rk-chip--${t}"><i class="keep-px" lang="en">${t}</i><b class="keep-px" lang="en">${fmt.pct1(v)}</b></span>`;

// Strip: one progress value p (0..1) drives the width of every segment
function mkStrip(shares) {
  const sum = TIERS.reduce((a, t) => a + shares[t], 0);
  const el = html('div', { class: 'rk-strip', role: 'img' });
  let cum = 0;
  const segs = TIERS.map((t) => {
    const share = shares[t] / sum;
    const seg = html('span', { class: `rk-seg rk-seg--${t}`, lang: 'en' });
    const o = { t, el: seg, text: seg, from: cum, share, pct: shares[t] };
    cum += share;
    el.append(seg);
    return o;
  });
  const st = { p: 0 };
  let fullW = 0;
  const apply = () => {
    const p = clamp01(st.p);
    segs.forEach((s) => {
      s.el.style.left = `${(s.from * p * 100).toFixed(4)}%`;
      s.el.style.width = `${(s.share * p * 100).toFixed(4)}%`;
    });
  };
  // Letter always; value too when the full-size segment is wide enough
  const fit = (w, lowWord) => {
    fullW = w;
    segs.forEach((s) => {
      const px = s.share * w;
      if (s.t === 'L') {
        s.text.setAttribute('lang', '');
        s.text.textContent = px >= 130 ? `${lowWord} ${fmt.pct1(s.pct)}` : px >= 60 ? lowWord : '';
      } else {
        s.text.setAttribute('lang', 'en');
        s.text.textContent = px >= 74 ? `${s.t} ${fmt.pct1(s.pct)}` : px >= 18 ? s.t : '';
      }
    });
  };
  apply();
  return { el, st, apply, segs, fit, get fullW() { return fullW; } };
}

// Field: 250 dots (column-major). One value v (percent) drives the ok count
// and the number; w (0..250) is the wave front where the rest turns to flag.
function mkField() {
  const svgEl = sv('svg', { class: 'rk-field', viewBox: `0 0 ${COLS} ${ROWS}`, preserveAspectRatio: 'xMinYMid meet', 'aria-hidden': 'true', focusable: 'false' });
  const dots = [];
  for (let i = 0; i < N_DOTS; i += 1) {
    const c = Math.floor(i / ROWS);
    const r = i % ROWS;
    const d = sv('rect', { x: c + 0.1, y: r + 0.1, width: 0.8, height: 0.8, class: 'rk-dot rk-dot--miss' });
    d.__c = 'miss';
    dots.push(d);
    svgEl.append(d);
  }
  const num = html('span', { class: 'rk-val__n kv-num keep-px', lang: 'en' });
  const val = html('span', { class: 'rk-val' });
  val.innerHTML = spriteMarkup('tick', { size: 16 });
  val.append(num);
  const st = { v: 0, w: 0 };
  const apply = () => {
    const nOk = Math.round(Math.max(0, st.v) * N_DOTS / 100);
    const w = st.w;
    for (let i = 0; i < N_DOTS; i += 1) {
      const c = i < nOk ? 'ok' : i < w ? 'flag' : 'miss';
      if (dots[i].__c !== c) { dots[i].__c = c; dots[i].setAttribute('class', `rk-dot rk-dot--${c}`); }
    }
    num.textContent = fmt.pct1(st.v);
  };
  apply();
  return { el: svgEl, val, st, apply, dots };
}

export default {
  init(root, ctx) {
    const gsap = ctx.gsap;
    const rm = ctx.reducedMotion;
    const f = figure(root, ctx, { strings: STRINGS, illustration: false, steps: STEPS });
    let step = 0;
    let tl = null;
    let lang = ctx.lang;

    /* ----------------------------- DOM ----------------------------- */
    const rk = html('div', { class: 'rk' });
    const headEl = html('div', { class: 'rk__head' });
    const board = html('div', { class: 'rk__board' });
    const foot = html('div', { class: 'rk__foot' });
    rk.append(headEl, board, foot);
    f.stage.append(rk);

    // Layer S: strips (steps 1, 2). Row 0 persists across both steps.
    const layerS = html('div', { class: 'rk__layer rk__layer--s' });
    const layerD = html('div', { class: 'rk__layer rk__layer--d' });
    board.append(layerS, layerD);

    const rowPics = [];
    const pics = []; // every art() picture: setLang + size from fit()
    const texts = []; // [el, fn(strings) -> string]
    const setT = (el, fn) => { texts.push([el, fn]); return el; };

    const strips = {};
    const stripRows = {};
    STRIP_ROWS.forEach((r, k) => {
      const strip = mkStrip(r.shares);
      strips[r.id] = strip;
      const name = setT(html('span', { class: 'rk-name' }), (s) => (r.name === 'real' ? s.real : r.name));
      const tag = r.rule ? setT(html('span', { class: 'rk-tag' }), (s) => s.rule) : null;
      const chips = html('span', { class: 'rk-chips' });
      chips.innerHTML = TIERS.filter((t) => t !== 'L').map((t) => chipHTML(t, r.shares[t])).join('');
      const top = html('div', { class: 'rk-top' }, name, tag, chips);
      const row = html('div', { class: 'rk-row', style: `grid-row:${k + 1}` }, html('div', { class: 'rk-main' }, top, html('div', { class: 'rk-body' }, strip.el)));
      stripRows[r.id] = { row, chips };
      layerS.append(row);
    });
    // Leader for the thin C segment (step 1 only)
    const leader = html('span', { class: 'rk-leader' });
    leader.innerHTML = `<span class="rk-leader__line"></span>${chipHTML('C', REAL.C)}`;
    leader.style.left = `${((REAL.A + REAL.B + REAL.C / 2) / 100) * 100}%`;
    stripRows.real.row.querySelector('.rk-body').append(leader);
    // Key list (step 1): what each level means
    const keyList = html('div', { class: 'rk-key', style: 'grid-row:2 / 5' });
    const keyItems = {};
    const keyPics = [];
    ['A', 'B', 'C', 'L'].forEach((t) => {
      const item = html('div', { class: `rk-key__item rk-key__item--${t}` });
      item.innerHTML = `<span class="rk-key__mark keep-px" lang="en">${t === 'L' ? '' : t}</span><span class="rk-key__body"><span class="rk-key__pct kv-num keep-px" lang="en">${fmt.pct1(REAL[t])}</span><span class="rk-key__txt"></span></span>`;
      keyItems[t] = item.querySelector('.rk-key__txt');
      if (t === 'A') { const pic = art('tool-clipper', { size: 72, lang }); keyPics.push(pic); pics.push(pic); item.append(pic.el); }
      keyList.append(item);
    });
    layerS.append(keyList);

    // Layer D: dot fields (steps 3, 4)
    const fields = {};
    const dotRows = {};
    DOT_ROWS.forEach((r, k) => {
      const field = mkField();
      fields[r.id] = field;
      const name = html('span', { class: 'rk-name' }, r.name);
      const tag = r.rule ? setT(html('span', { class: 'rk-tag' }), (s) => s.rule) : null;
      const top = html('div', { class: 'rk-top' }, name, tag, field.val);
      const pic = art(r.pic, { size: 68, lang });
      pics.push(pic);
      rowPics.push(pic);
      const row = html('div', { class: 'rk-row rk-row--pic', style: `grid-row:${k + 1}` }, html('span', { class: 'rk-pic' }, pic.el), html('div', { class: 'rk-main' }, top, html('div', { class: 'rk-body' }, field.el)));
      dotRows[r.id] = row;
      layerD.append(row);
    });

    // Foot: tally (step 2) and legends (steps 3, 4)
    const tallyEl = html('div', { class: 'rk-tally' });
    const squares = [];
    const sqWrap = html('span', { class: 'rk-tally__sq', 'aria-hidden': 'true' });
    for (let i = 0; i < TOTAL; i += 1) { const q = html('i', { class: 'rk-sq' }); squares.push(q); sqWrap.append(q); }
    const tallyText = setT(html('span', { class: 'rk-tally__txt' }), (s) => s.tally);
    tallyEl.append(sqWrap, tallyText);
    const leg3 = html('div', { class: 'rk-leg' });
    const leg4 = html('div', { class: 'rk-leg' });
    const legItem = (cls, txtFn) => { const i = html('span', { class: 'rk-leg__i' }, html('i', { class: `rk-leg__sw rk-leg__sw--${cls}` }), setT(html('span'), txtFn)); return i; };
    leg3.append(legItem('ok', (s) => s.foreseen), legItem('miss', (s) => s.missed));
    let warnPic = null;
    const warn = art('warning', { size: 72, lang });
    pics.push(warn);
    warnPic = warn;
    const legCol = html('span', { class: 'rk-leg__col' }, legItem('ok', (s) => s.right), legItem('flag', (s) => s.false));
    leg4.append(warn.el, legCol);
    foot.append(tallyEl, leg3, leg4);

    const tally = { st: { t: 0 }, apply() { const t = this.st.t; squares.forEach((q, i) => { q.dataset.on = i < t - 0.001 ? (i < HIGHER ? '1' : '0') : '0'; q.dataset.ex = i >= HIGHER ? '1' : '0'; }); } };
    tally.apply();

    /* ----------------------------- text ----------------------------- */
    const writeText = () => {
      const s = f.s();
      texts.forEach(([el, fn]) => { el.innerHTML = fn(s); });
      TIERS.forEach((t) => { keyItems[t].textContent = s.key[t]; });
      headEl.textContent = s.heads[step];
      fit();
    };

    // Layout fit: body height from the board rows, segment labels from strip width
    const fit = () => {
      // Everything is sized from the stage (1% of its shorter side = u), as the kit's units do
      const sr = f.stage.getBoundingClientRect();
      const W = sr.width;
      const H = sr.height;
      if (!W || !H) return;
      const u = Math.min(W, H) / 100;
      const fs = Math.max(12, Math.min(20, 5.6 + 1.54 * Math.min(W / 100, 1.19 * H / 100)));
      const narrow = W < 400;
      const P = narrow ? 64 : Math.max(72, 15 * u);          // warning picture, foot height
      const KP = narrow ? 64 : Math.max(P, 17 * u);          // tier A picture
      const top = Math.round(fs * 1.9);
      const gap = Math.round(Math.max(6, u * 1.4));
      const rowGap = Math.round(Math.max(8, u * 1.5));
      const colGap = Math.round(u * 2.2);
      const set = (k, v) => rk.style.setProperty(k, `${Math.round(v * 100) / 100}px`);
      set('--rk-fs', fs); set('--rk-u', u); set('--rk-top', top); set('--rk-gap', gap);
      set('--rk-mark', Math.round(fs * 1.6)); set('--rk-foot-h', P);
      const b = board.getBoundingClientRect();
      const rowH = b.height / 4;
      const RP = narrow ? 64 : Math.min(Math.max(72, 16 * u), rowH - 4);   // row pictures: fill the row
      set('--rk-rp', RP);
      const withPics = !narrow && b.width >= 460 && rowH >= 68;
      rk.classList.toggle('is-narrow', narrow);
      rk.classList.toggle('has-pics', withPics);
      const bodyS = Math.max(24, rowH - top - gap - rowGap);
      const avail = b.width - (withPics ? RP + colGap : 0);
      const bodyD = Math.max(24, Math.min(bodyS + rowGap, avail / (COLS / ROWS)));
      set('--rk-body-s', bodyS); set('--rk-body-d', bodyD);
      rowPics.forEach((p) => p.setSize(Math.round(RP)));
      keyPics.forEach((p) => p.setSize(Math.round(KP)));
      warnPic.setSize(Math.round(P));
      const w = strips.real.el.getBoundingClientRect().width;
      const s = f.s();
      Object.values(strips).forEach((st) => st.fit(w, s.low));
    };
    const stopObs = observe(board, fit);

    /* ----------------------------- render ----------------------------- */
    // Visibility and targets per step (state is a function of the step)
    const vis = {
      layerS: (i) => i <= 1,
      layerD: (i) => i >= 2,
      key: (i) => i === 0,
      leader: (i) => i === 0,
      chipsReal: (i) => i === 1,
      rowsS: (i) => i === 1,
      tally: (i) => i === 1,
      leg3: (i) => i === 2,
      leg4: (i) => i === 3,
    };
    const was = {}; // visibility at the last render
    const groups = {
      layerS, layerD, key: keyList, leader, chipsReal: stripRows.real.chips,
      tally: tallyEl, leg3, leg4,
    };
    const rowsS = ['copy', 'g35', 'luna'];

    const setOpacity = (el, o) => { if (gsap) gsap.set(el, { autoAlpha: o }); else { el.style.opacity = o; el.style.visibility = o ? '' : 'hidden'; } };

    const render = (i, { animate = false, fresh = false } = {}) => {
      step = i;
      f.setStep(i);
      tl?.kill();
      tl = null;
      if (gsap) gsap.set([headEl, board], { opacity: 1 });
      const s = f.s();
      const headChanged = headEl.textContent !== s.heads[i];
      headEl.textContent = s.heads[i];
      if (fresh) Object.keys(was).forEach((k) => { was[k] = false; });
      const anim = animate && gsap && !rm;
      tl = anim ? gsap.timeline() : null;
      const D = 0.9;

      // group opacity
      const groupOpacity = (key, el, on, delay = 0) => {
        const o = on ? 1 : 0;
        const nowVis = !!on;
        if (!anim) { setOpacity(el, o); }
        else {
          if (nowVis && !was[key]) gsap.set(el, { autoAlpha: 0 });
          tl.to(el, { autoAlpha: o, duration: on ? 0.5 : 0.25, ease: on ? 'power2.out' : 'power1.in' }, on ? delay : 0);
        }
        was[key] = nowVis;
      };
      // value objects
      const tweenObj = (key, nowVis, st, from, to, applyFn, delay, dur = D, ease = 'power3.out') => {
        if (!nowVis) { was[key] = false; return; }
        const newly = !was[key];
        if (!anim) { Object.assign(st, to); applyFn(); }
        else {
          if (newly) { Object.assign(st, from); applyFn(); }
          tl.to(st, { ...to, duration: dur, ease, delay, onUpdate: applyFn }, 0);
        }
        was[key] = true;
      };

      // Layers
      groupOpacity('layerS', layerS, vis.layerS(i), vis.layerS(i) ? 0.15 : 0);
      groupOpacity('layerD', layerD, vis.layerD(i), vis.layerD(i) ? 0.15 : 0);
      // Layer S contents
      groupOpacity('key', keyList, vis.key(i), 0.5);
      groupOpacity('leader', leader, vis.leader(i), 1.0);
      groupOpacity('chipsReal', stripRows.real.chips, vis.chipsReal(i), 0.3);
      tweenObj('strip:real', vis.layerS(i), strips.real.st, { p: 0 }, { p: 1 }, strips.real.apply, 0.15, 1.1);
      rowsS.forEach((id, k) => {
        const on = vis.rowsS(i);
        groupOpacity(`row:${id}`, stripRows[id].row, on, 0.2 + k * 0.14);
        tweenObj(`strip:${id}`, on, strips[id].st, { p: 0 }, { p: 1 }, strips[id].apply, 0.3 + k * 0.14, 1.0);
      });
      groupOpacity('tally', tallyEl, vis.tally(i), 0.9);
      tweenObj('tally:t', vis.tally(i), tally.st, { t: 0 }, { t: HIGHER }, () => tally.apply(), 1.0, 0.8, `steps(${HIGHER})`);
      // Layer D contents
      DOT_ROWS.forEach((r, k) => {
        const on = vis.layerD(i);
        const to = i === 3 ? { v: PREC[r.id], w: N_DOTS } : { v: RECALL[r.id], w: 0 };
        tweenObj(`field:${r.id}`, on, fields[r.id].st, { v: 0, w: 0 }, to, fields[r.id].apply, 0.3 + k * 0.12, 1.2);
      });
      groupOpacity('leg3', leg3, vis.leg3(i), 0.9);
      groupOpacity('leg4', leg4, vis.leg4(i), 0.4);

      if (headChanged && anim) tl.fromTo(headEl, { opacity: 0 }, { opacity: 1, duration: 0.45, ease: 'power2.out' }, 0.1);
      if (rm && animate && gsap) tl = crossfade(gsap, board);
    };

    writeText();
    render(0);

    return {
      steps: STEPS,
      enter({ direction, step: s, immediate }) {
        const fromStart = !immediate && direction > 0 && s === 0;
        render(s, { animate: fromStart, fresh: fromStart });
        if (!fromStart) { /* settled */ }
      },
      goToStep(i, { immediate } = {}) {
        const adj = Math.abs(i - step) === 1;
        render(i, { animate: !immediate });
        // jumps settle at once
        if (!immediate && !adj) { tl?.progress(1); }
      },
      leave() { tl?.progress(1); },
      setLang(next) {
        lang = next;
        f.setLang(next);
        pics.forEach((p) => p.setLang(next));
        writeText();
        render(step);
      },
      destroy() { tl?.kill(); stopObs(); f.destroy(); },
    };
  },
};
