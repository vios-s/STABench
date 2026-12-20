// js/viz/lineup.js: the three ingredients of the benchmark.
// What it explains: STABench is built from 7,120 questions (two operations),
// 15 AI models in three groups, and 3 simple rules that never see the video.
// Three steps, three scenes. Each scene has ONE progress value that drives
// everything that grows in it (counters, bar, dots / tiles / cards), so a
// number and its picture can never drift apart.
import { figure, html, spriteMarkup, crossfade, fmt, swatch, art, tripletChip } from './kit.js';

const STEPS = 3;
const STRINGS = {
  en: {
    summary: 'The benchmark: 7,120 questions from two operations, 15 AI models in three groups and 3 simple rules.',
    steps: [
      { title: 'Two operations, 7,120 questions', text: 'Gallbladder removal: 4,193 questions from 50 videos. Prostate removal: 2,927 from 21 videos.' },
      { title: '15 AI models', text: '5 commercial and 6 open general-purpose models, and 4 open medical models.' },
      { title: '3 rules that never watch the video', text: 'Guess at random, repeat the last step, or say what most often came next in other operations.' },
    ],
    total: 'questions in total',
    questions: 'questions',
    videos: '{n} videos',
    models: 'AI models',
    ops: [
      { name: 'Gallbladder removal', tag: 'LC', data: 'CholecT50' },
      { name: 'Prostate removal', tag: 'RARP', data: 'ProstaTD v2' },
    ],
    groups: ['Commercial · general-purpose', 'Open · general-purpose', 'Open · medical'],
    novideo: 'Never look at the video',
    lastStep: 'The last step',
    guess: 'Its guess',
    rules: [
      { name: 'Random', text: 'Guess at random.' },
      { name: 'CopyLast', text: 'Repeat the last step.' },
      { name: 'History-frequency', text: 'Say what most often came next in other operations.' },
    ],
  },
  zh: {
    summary: '题库：两种手术共 7,120 道题，15 个 AI 模型分三组，另有 3 条简单规则。',
    steps: [
      { title: '两种手术，7,120 道题', text: '胆囊切除：50 段视频，4,193 道题。前列腺切除：21 段视频，2,927 道题。' },
      { title: '15 个 AI 模型', text: '5 个商用通用模型、6 个开源通用模型和 4 个开源医学模型。' },
      { title: '3 条不看视频的规则', text: '随机猜；重复上一步；或者说出在其他手术中这一步之后最常出现的动作。' },
    ],
    total: '道题，合计',
    questions: '道题',
    videos: '{n} 段视频',
    models: '个 AI 模型',
    ops: [
      { name: '胆囊切除', tag: 'LC', data: 'CholecT50' },
      { name: '前列腺切除', tag: 'RARP', data: 'ProstaTD v2' },
    ],
    groups: ['商用 · 通用', '开源 · 通用', '开源 · 医学'],
    novideo: '从不看视频',
    lastStep: '上一步',
    guess: '它的猜测',
    rules: [
      { name: 'Random', text: '随机猜一个。' },
      { name: 'CopyLast', text: '重复上一步。' },
      { name: 'History-frequency', text: '说出其他手术里这一步之后最常出现的动作。' },
    ],
  },
};

// Facts (brief section 3, facts.md section 6): never edit without checking the paper
const OPS = [
  { key: 'lc', n: 4193, videos: 50, cols: 10, art: 'op-keyhole' },
  { key: 'rarp', n: 2927, videos: 21, cols: 7, art: 'op-robot' },
];
const TOTAL = 7120;
const MODELS = [
  ['Gemini 3.5 Flash', 'Gemini 3.6 Flash', 'Claude Sonnet 5', 'GPT-5.6 Luna', 'GPT-5.6 Terra'],
  ['Qwen3.5-4B', 'Qwen3.5-9B', 'Qwen3.5-27B', 'InternVL3.5-8B', 'Molmo2-O-7B', 'Qwen2.5-VL-7B'],
  ['Hulu-Med-27B', 'MedGemma-27B', 'MedGRPO-7B', 'Qwen2.5-VL-7B-Surg'],
];
const GROUP_KEYS = ['a', 'b', 'c'];

const BLANK = ['\u00a0', '\u00a0', '\u00a0']; // empty slot keeps the chip's full height
const LAST = ['grasper', 'retract', 'gallbladder'];
const COPY_GUESS = LAST;
const HIST_GUESS = ['hook', 'dissect', 'cystic duct'];
// Random: a few arbitrary actions, the last one is where it lands (vocabulary words only)
const SHUFFLE = [['hook', 'clip', 'fluid'], ['scissors', 'grasp', 'cystic duct'], ['clipper', 'dissect', 'gallbladder'], ['grasper', 'cut', 'fluid'], ['hook', 'retract', 'cystic duct'], ['scissors', 'cut', 'fluid']];
// History-frequency: schematic bar lengths (no numbers), the longest is picked
const BARS = [1, 0.62, 0.36];

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

export default {
  init(root, ctx) {
    const gsap = ctx.gsap;
    const rm = ctx.reducedMotion;
    const flow = ctx.mode === 'flow';
    const f = figure(root, ctx, { strings: STRINGS, illustration: true, steps: STEPS });
    let lang = ctx.lang;
    let step = 0;
    let tl = null;
    let idle = null;
    const S = () => STRINGS[lang] || STRINGS.en;
    const arts = [];

    /* ------------------------------ DOM ------------------------------ */
    const lu = html('div', { class: 'lu' });
    f.stage.append(lu);
    const mkScene = (cls) => { const el = html('div', { class: `lu__scene ${cls}` }); lu.append(el); return el; };
    const sceneOps = mkScene('lu__ops');
    const sceneModels = mkScene('lu__models');
    const sceneRules = mkScene('lu__rules');
    const scenes = [sceneOps, sceneModels, sceneRules];

    // Scene 1: totals and the two operations
    const totNum = html('span', { class: 'lu__totnum lu__totnum--big kv-num' });
    const totLab = html('span', { class: 'lu__totlab' });
    const segLc = html('span', { class: 'lu__seg lu__seg--lc' });
    const segRarp = html('span', { class: 'lu__seg lu__seg--rarp' });
    sceneOps.append(
      html('div', { class: 'lu__total' }, totNum, totLab),
      html('div', { class: 'lu__split', 'aria-hidden': 'true' }, segLc, segRarp),
    );
    const opCards = OPS.map((o) => {
      const name = html('span', { class: 'lu__opname' });
      const tag = html('span', { class: 'lu__optag micro keep-px', lang: 'en' });
      const data = html('span', { class: 'lu__opdata micro keep-px', lang: 'en' });
      const num = html('span', { class: 'lu__opnum kv-num' });
      const qLab = html('span', { class: 'lu__oplab' });
      const dots = Array.from({ length: o.videos }, () => html('span', { class: 'lu__dot' }));
      const grid = html('span', { class: 'lu__dots', style: `--cols:${o.cols}`, 'aria-hidden': 'true' }, dots);
      const vLab = html('span', { class: 'lu__oplab' });
      const pic = art(o.art, { size: 'var(--lu-op-pic)', lang, alt: '', eager: true });
      arts.push(pic);
      const el = html('div', { class: `lu__op lu__op--${o.key}` },
        html('div', { class: 'lu__ophead' }, html('span', { class: 'lu__opwho' }, name, tag), data),
        html('div', { class: 'lu__opbody' }, pic.el,
          html('div', { class: 'lu__opright' },
            html('div', { class: 'lu__opcount' }, num, qLab),
            html('div', { class: 'lu__opvids' }, grid, vLab))));
      sceneOps.append(el);
      return { el, name, tag, data, num, qLab, dots, vLab, on: -1, o };
    });

    // Scene 2: the roster
    const modNum = html('span', { class: 'lu__totnum kv-num' });
    const modLab = html('span', { class: 'lu__totlab' });
    const bot = art('robot', { size: 'var(--lu-bot)', lang, alt: '', eager: true });
    arts.push(bot);
    sceneModels.append(html('div', { class: 'lu__total lu__total--bot' }, bot.el, modNum, modLab));
    const tiles = [];
    const groupHeads = [];
    MODELS.forEach((names, g) => {
      const head = html('div', { class: 'lu__ghead' });
      const cnt = html('span', { class: 'lu__gcount kv-num' }, String(names.length));
      const sw = swatch(GROUP_KEYS[g], '');
      const lab = sw.querySelector('.kv-swatch__label') || html('span', { class: 'kv-swatch__label' });
      if (!lab.isConnected) sw.append(lab);
      head.append(sw, cnt);
      groupHeads.push(lab);
      const grid = html('div', { class: 'lu__tiles' });
      names.forEach((n) => {
        const t = html('span', { class: `lu__tile lu__tile--${GROUP_KEYS[g]}`, lang: 'en', 'data-on': '0' }, html('span', { class: 'lu__tilename' }, n));
        tiles.push(t);
        grid.append(t);
      });
      sceneModels.append(html('div', { class: 'lu__group' }, head, grid));
    });

    // Scene 3: the rules. One shared example runs through all three cards.
    const mkChip = (w, state = 'plain') => tripletChip({ tool: w[0], verb: w[1], target: w[2], state, lang, size: 'sm' });
    const chips = [];
    const lastChip = mkChip(LAST);
    chips.push(lastChip);
    lastChip.el.classList.add('lu__lastchip');
    const vid = art('video', { size: 'var(--lu-vid)', lang, alt: '', eager: true });
    arts.push(vid);
    const novid = html('div', { class: 'lu__novid' });
    novid.innerHTML = `<span class="lu__noglyph">${spriteMarkup('cross', { size: 16 })}</span>`;
    const noVidLab = html('span', { class: 'lu__novidlab' });
    novid.append(noVidLab);
    const lastLab = html('span', { class: 'lu__rlabel kv-label' });
    const rhead = html('div', { class: 'lu__rhead' },
      html('div', { class: 'lu__rsee' }, vid.el, novid),
      html('div', { class: 'lu__rlast' }, lastLab, lastChip.el));
    sceneRules.append(rhead);
    const clone = mkChip(LAST);
    chips.push(clone);
    clone.el.classList.add('lu__clone');
    sceneRules.append(clone.el);
    const RULE_ART = ['dice', 'copy', 'tally'];
    const ruleCards = [0, 1, 2].map((k) => {
      const pic = art(RULE_ART[k], { size: 'var(--lu-rule-pic)', lang, alt: '', eager: true });
      arts.push(pic);
      const name = html('span', { class: 'lu__rname pixel keep-px', lang: 'en' });
      const text = html('span', { class: 'lu__rtext' });
      const glab = html('span', { class: 'lu__rlabel kv-label' });
      const guess = mkChip(BLANK, 'ghost');
      chips.push(guess);
      let bars = null;
      const slot = html('div', { class: 'lu__rslot' }, glab);
      if (k === 2) {
        bars = html('div', { class: 'lu__bars', 'aria-hidden': 'true' }, BARS.map(() => html('span', { class: 'lu__btrack' }, html('span', { class: 'lu__bfill' }))));
      }
      slot.append(guess.el);
      const el = html('div', { class: `lu__rule lu__rule--${k}` }, pic.el, html('div', { class: 'lu__rbody' }, name, text, ...(bars ? [bars] : [])), slot);
      sceneRules.append(el);
      return { el, pic, name, text, glab, guess, bars, fills: bars ? [...bars.querySelectorAll('.lu__bfill')] : [] };
    });

    // Fixed boxes: every guess chip keeps the same cell widths whatever words it shows
    // (widest word per position over everything that can appear, in the current language).
    const probe = mkChip(LAST);
    probe.el.classList.add('lu__probe');
    sceneRules.append(probe.el);
    const KEYS = ['tool', 'verb', 'target'];
    const measure = () => {
      const all = SHUFFLE.concat([HIST_GUESS, COPY_GUESS, LAST]);
      const w = [0, 0, 0];
      all.forEach((ws) => {
        probe.setWords({ tool: ws[0], verb: ws[1], target: ws[2] });
        KEYS.forEach((k, j) => { w[j] = Math.max(w[j], Math.ceil(probe.cells[k].getBoundingClientRect().width)); });
      });
      [lastChip, clone, ...ruleCards.map((c) => c.guess)].forEach((c) => {
        KEYS.forEach((k, j) => { const el = c.cells[k]; el.style.boxSizing = 'border-box'; el.style.flex = 'none'; el.style.width = `${w[j]}px`; });
      });
      // the flying copy keeps the same width as the chip it leaves
      const a = lastChip.el.getBoundingClientRect();
      clone.el.style.width = `${Math.ceil(a.width)}px`;
    };
    let mt = 0;
    const scheduleMeasure = () => { clearTimeout(mt); mt = setTimeout(() => { measure(); if (step === 2) measureClone(); }, 60); };
    if (document.fonts?.ready) document.fonts.ready.then(scheduleMeasure);
    if (typeof ResizeObserver !== 'undefined') { const ro = new ResizeObserver(scheduleMeasure); ro.observe(root); }

    /* --------------- one progress value per scene --------------- */
    const st = { t: 1, n: 15, r: 3, d1: 1, d2: 1, b: 1 };
    const cloneAt = { dx: 0, dy: 0, left: 0, top: 0, w: 0 };
    let lastIdx = -2;
    const applyOps = () => {
      const t = clamp(st.t);
      totNum.textContent = fmt.int(TOTAL * t);
      segLc.style.width = `${(OPS[0].n / TOTAL) * 100 * t}%`;
      segRarp.style.width = `${(OPS[1].n / TOTAL) * 100 * t}%`;
      opCards.forEach((c) => {
        c.num.textContent = fmt.int(c.o.n * t);
        const on = Math.round(c.o.videos * t);
        if (on !== c.on) { c.dots.forEach((d, k) => { d.dataset.on = k < on ? '1' : '0'; }); c.on = on; }
      });
    };
    const applyModels = () => {
      const n = Math.floor(clamp(st.n, 0, 15) + 1e-6);
      modNum.textContent = String(n);
      tiles.forEach((t, k) => { const v = k < n ? '1' : '0'; if (t.dataset.on !== v) t.dataset.on = v; });
    };
    const setChip = (c, w, state) => { c.setWords({ tool: w[0], verb: w[1], target: w[2] }); c.setState(state); };
    const applyRules = () => {
      ruleCards.forEach((c, k) => {
        const p = clamp(st.r - k);
        c.el.style.opacity = p > 0.001 ? '1' : '0';
        c.el.style.transform = p >= 1 ? '' : `translate(${(-(1 - p) * 28).toFixed(1)}px, 0)`;
      });
      const hp = clamp(st.r);
      rhead.style.opacity = hp > 0.001 ? '1' : '0';
      // Random: dice tumble in quarter turns, the guess shuffles through words and lands
      const d1 = clamp(st.d1);
      const idx = d1 <= 0 ? -1 : Math.min(SHUFFLE.length - 1, Math.floor(d1 * SHUFFLE.length));
      if (idx !== lastIdx) {
        lastIdx = idx;
        if (idx < 0) setChip(ruleCards[0].guess, BLANK, 'ghost'); else setChip(ruleCards[0].guess, SHUFFLE[idx], 'plain');
      }
      ruleCards[0].pic.el.style.transform = d1 > 0 && d1 < 1 ? `rotate(${(Math.floor(d1 * 4) % 4) * 90}deg)` : '';
      // CopyLast: a copy of the last step drops into the guess slot
      const d2 = clamp(st.d2);
      const g2 = ruleCards[1].guess;
      if (d2 >= 1) { if (g2.el.dataset.state !== 'plain') setChip(g2, COPY_GUESS, 'plain'); } else if (g2.el.dataset.state !== 'ghost') setChip(g2, BLANK, 'ghost');
      const flying = d2 > 0 && d2 < 1 && !flow;
      clone.el.style.opacity = flying ? '1' : '0';
      clone.el.style.transform = `translate(${(cloneAt.dx * d2).toFixed(1)}px, ${(cloneAt.dy * d2).toFixed(1)}px)`;
      // History-frequency: bars grow one after another, the longest is picked and its action lands
      const b = clamp(st.b);
      const g3 = ruleCards[2].guess;
      ruleCards[2].fills.forEach((fl, j) => {
        const pj = clamp((b - j * 0.2) / 0.6);
        fl.style.transform = `scaleX(${(BARS[j] * pj).toFixed(3)})`;
      });
      ruleCards[2].bars.dataset.hi = b >= 1 ? '1' : '0';
      if (b >= 1) { if (g3.el.dataset.state !== 'plain') setChip(g3, HIST_GUESS, 'plain'); } else if (g3.el.dataset.state !== 'ghost') setChip(g3, BLANK, 'ghost');
    };
    const measureClone = () => {
      const sr = sceneRules.getBoundingClientRect();
      const a = lastChip.el.getBoundingClientRect();
      const t = ruleCards[1].guess.el.getBoundingClientRect();
      Object.assign(cloneAt, { left: a.left - sr.left, top: a.top - sr.top, w: a.width, dx: t.left - a.left, dy: t.top - a.top });
      clone.el.style.left = `${cloneAt.left}px`;
      clone.el.style.top = `${cloneAt.top}px`;
      clone.el.style.width = `${cloneAt.w}px`;
    };
    const applyAll = () => { applyOps(); applyModels(); applyRules(); };

    /* ------------------------------ text ------------------------------ */
    const writeText = () => {
      const s = S();
      totLab.textContent = s.total;
      modLab.textContent = s.models;
      opCards.forEach((c, k) => {
        c.name.textContent = s.ops[k].name;
        c.tag.textContent = s.ops[k].tag;
        c.data.textContent = s.ops[k].data;
        c.qLab.textContent = s.questions;
        c.vLab.textContent = s.videos.replace('{n}', c.o.videos);
      });
      groupHeads.forEach((l, g) => { l.textContent = s.groups[g]; });
      noVidLab.textContent = s.novideo;
      lastLab.textContent = s.lastStep;
      ruleCards.forEach((c, k) => { c.name.textContent = s.rules[k].name; c.text.textContent = s.rules[k].text; c.glab.textContent = s.guess; });
      chips.forEach((c) => c.setLang(lang));
      if (typeof scheduleMeasure === 'function') scheduleMeasure();
    };

    /* ----------------------------- render ----------------------------- */
    const SETTLED = { t: 1, n: 15, r: 3, d1: 1, d2: 1, b: 1 };
    const render = (i, { animate = false, from = i } = {}) => {
      step = i;
      f.setStep(i);
      const tag = f.head.querySelector('[data-kv-tag]');
      if (tag) tag.style.visibility = i === 2 ? '' : 'hidden';
      tl?.kill();
      tl = null;
      Object.assign(st, SETTLED);
      lastIdx = -2;
      applyAll();
      scenes.forEach((s, k) => { if (gsap) gsap.set(s, { autoAlpha: k === i ? 1 : 0, opacity: k === i ? 1 : 0 }); else { s.style.opacity = k === i ? 1 : 0; s.style.visibility = k === i ? '' : 'hidden'; } });
      if (!gsap || !animate) return;
      if (rm) { tl = crossfade(gsap, scenes[i]); return; }
      tl = gsap.timeline();
      const key = ['t', 'n', 'r'][i];
      const to = [1, 15, 3][i];
      const dur = [1.5, 1.7, 1.0][i];
      const ease = ['power3.out', 'power1.out', 'power2.out'][i];
      st[key] = 0;
      if (i === 2) { Object.assign(st, { d1: 0, d2: 0, b: 0 }); lastIdx = -2; measureClone(); }
      applyAll();
      if (from !== i && scenes[from]) {
        gsap.set(scenes[from], { autoAlpha: 1, opacity: 1 });
        tl.to(scenes[from], { autoAlpha: 0, duration: 0.22, ease: 'power1.in' }, 0);
      }
      gsap.set(scenes[i], { autoAlpha: 0, opacity: 0 });
      tl.to(scenes[i], { autoAlpha: 1, duration: 0.3, ease: 'power1.out' }, from !== i ? 0.15 : 0);
      tl.to(st, { [key]: to, duration: dur, ease, onUpdate: applyAll }, 0.2);
      if (i === 2) {
        // three demos, one after another, then they rest
        tl.to(st, { d1: 1, duration: 0.8, ease: 'none', onUpdate: applyAll }, 0.5);
        tl.to(st, { d2: 1, duration: 0.9, ease: 'power2.inOut', onUpdate: applyAll }, 1.5);
        tl.to(st, { b: 1, duration: 0.9, ease: 'power2.out', onUpdate: applyAll }, 2.5);
      }
    };

    // Between enter and leave the dice roll again now and then (deck only)
    const startIdle = () => {
      stopIdle();
      if (!gsap || rm || flow || step !== 2) return;
      idle = gsap.timeline({ delay: 7, repeat: -1, repeatDelay: 6 });
      idle.fromTo(st, { d1: 0.001 }, { d1: 1, duration: 0.8, ease: 'none', onUpdate: applyAll, immediateRender: false });
    };
    const stopIdle = () => { if (idle) { idle.kill(); idle = null; st.d1 = 1; applyAll(); } };

    writeText();
    render(0);

    return {
      steps: STEPS,
      enter({ direction, step: s, immediate }) {
        stopIdle();
        const fromStart = !immediate && direction > 0 && s === 0 && gsap && !rm;
        render(s, { animate: fromStart });
        startIdle();
      },
      goToStep(i, { immediate } = {}) {
        stopIdle();
        const prev = step;
        render(i, { animate: !immediate && Math.abs(i - prev) === 1, from: prev });
        startIdle();
      },
      leave() { stopIdle(); tl?.progress(1); },
      setLang(next) { lang = next; f.setLang(next); arts.forEach((a) => a.setLang(next)); writeText(); },
      destroy() { stopIdle(); tl?.kill(); f.destroy(); },
    };
  },
};
