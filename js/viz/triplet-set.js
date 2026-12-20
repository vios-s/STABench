// js/viz/triplet-set.js
// What it explains: an "action" is tool + verb + target, and the thing a model
// must predict is a whole SET of such actions, because several tools work at
// once. Step 1 joins three parts into one chip; step 2 adds a second chip and
// groups both as one moment; step 3 shows how many actions an answer holds.
import { figure, html, tripletChip, art, photo, bar, fmt, crossfade } from './kit.js';

const STEPS = 3;
const STRINGS = {
  en: {
    summary: 'An action is tool, verb and target; one moment of surgery is a set of actions.',
    steps: [
      { title: 'One action, three parts', text: 'Tool, verb and target together name one action: grasper, retract, gallbladder.' },
      { title: 'Two tools, two actions', text: 'A hook dissects the cystic duct at the same time. One moment is one set of actions.' },
      { title: 'The answer must name them all', text: 'Gallbladder removal: 55.3% of answers hold more than one action (1.63 on average). Prostate removal: 91.3% (2.54 on average).' },
    ],
    gloss: { tool: 'the instrument', verb: 'what it does', target: 'what it works on' },
    one: 'One moment = one set',
    conn: 'Written down as',
    lead: 'of answers hold more than one action',
    avg: 'on average',
    max: 'at most',
    procs: [
      { name: 'Gallbladder', code: 'LC' },
      { name: 'Prostate', code: 'RARP' },
    ],
  },
  zh: {
    summary: '一个动作由器械、动作、目标组成；手术的某一时刻是一组动作。',
    steps: [
      { title: '一个动作，三个部分', text: '器械、动作、目标合起来就是一个动作：抓钳、牵拉、胆囊。' },
      { title: '两件器械，两个动作', text: '同一时刻，电钩在分离胆囊管。一个时刻对应一组动作。' },
      { title: '答案要把它们说全', text: '胆囊切除：55.3% 的答案不止一个动作（平均 1.63 个）。前列腺切除：91.3%（平均 2.54 个）。' },
    ],
    gloss: { tool: '用的器械', verb: '做的事', target: '作用的部位' },
    one: '一个时刻 = 一组动作',
    conn: '记作',
    lead: '的答案含有不止一个动作',
    avg: '平均',
    max: '最多',
    procs: [
      { name: '胆囊切除', code: 'LC' },
      { name: '前列腺切除', code: 'RARP' },
    ],
  },
};

// Dataset statistics (supp. Table S2): share of answers with more than one
// action, mean actions per answer, maximum per answer.
const STATS = [
  { pct: 55.3, avg: 1.63, max: 3 },
  { pct: 91.3, avg: 2.54, max: 5 },
];

const WORDS = {
  a: { tool: 'grasper', verb: 'retract', target: 'gallbladder' },
  b: { tool: 'hook', verb: 'dissect', target: 'cystic duct' },
};
const PARTS = ['tool', 'verb', 'target'];

export default {
  init(root, ctx) {
    const gsap = ctx.gsap;
    const rm = ctx.reducedMotion;
    const f = figure(root, ctx, { strings: STRINGS, illustration: true, steps: STEPS });
    let lang = ctx.lang;
    let step = 0;
    let tl = null;

    /* ------------------------------ DOM ------------------------------ */
    const scene = html('div', { class: 'ts__scene' });
    f.stage.append(scene);

    const mkChip = (w, size, cls) => {
      const c = tripletChip({ ...WORDS[w], lang, size });
      c.el.classList.add('ts__chip');
      if (cls) c.el.classList.add(cls);
      return c;
    };
    const arts = [];
    const mkArt = (name, cls, size = '100%') => {
      const a = art(name, { size, lang, cls: `ts__art ${cls || ''}` });
      arts.push(a);
      return a;
    };

    // Scene A (steps 1 and 2): the real frame on top, its words below
    const frame = photo(3, { lang });
    const frameBox = html('div', { class: 'ts__frame' }, frame.el);
    const conn = html('div', { class: 'ts__conn kv-label' });
    // step 1: pictures above their cells, three cells, one gloss under each
    const chip1 = mkChip('a', 'md', 'ts__c1');
    const gloss = {};
    PARTS.forEach((p) => { gloss[p] = html('span', { class: 'ts__gloss', 'data-part': p }); });
    const s1 = html('div', { class: 'ts__s1' },
      html('span', { class: 'ts__pic ts__pic--l' }, mkArt('tool-grasper').el),
      html('span', { class: 'ts__pic ts__pic--r' }, mkArt('organ-gallbladder').el),
      chip1.el, gloss.tool, gloss.verb, gloss.target);
    // step 2: one dashed set holding both actions, each with its pictures
    const chip2a = mkChip('a', 'md', 'ts__c2a');
    const chip2b = mkChip('b', 'md', 'ts__c2b');
    const setLab = html('span', { class: 'ts__setlab kv-label' });
    const s2 = html('div', { class: 'ts__s2' }, setLab,
      html('span', { class: 'ts__pic ts__pic--l1' }, mkArt('tool-grasper').el),
      html('span', { class: 'ts__pic ts__pic--r1' }, mkArt('organ-gallbladder').el),
      html('span', { class: 'ts__pic ts__pic--l2' }, mkArt('tool-hook').el),
      chip2a.el, chip2b.el);
    const lower = html('div', { class: 'ts__lower' }, s1, s2);
    const A = html('div', { class: 'ts__a' }, frameBox, conn, lower);

    // Scene B (step 3): the set again, small, above the two statistics cards
    const miniA = mkChip('a', 'sm');
    const miniB = mkChip('b', 'sm');
    const setLabB = html('span', { class: 'ts__setlab kv-label' });
    const miniSet = html('div', { class: 'ts__mini' }, setLabB, html('div', { class: 'ts__minichips' }, miniA.el, miniB.el));
    const cards = STATS.map((s, k) => {
      const b = bar({ max: 100, value: 0, tone: 'accent', showValue: false });
      b.el.classList.add('ts__bar');
      const name = html('b', { class: 'ts__pname' });
      const code = html('span', { class: 'ts__pcode kv-label', lang: 'en' });
      const val = html('span', { class: 'ts__val kv-num', lang: 'en' }, '0.0%');
      const lead = html('span', { class: 'ts__lead' });
      const facts = html('div', { class: 'ts__facts' });
      const fAvg = html('b', { class: 'kv-num', lang: 'en' }, '0.00');
      const fMax = html('b', { class: 'kv-num', lang: 'en' }, String(s.max));
      const tAvg = html('span');
      const tMax = html('span');
      facts.append(fAvg, ' ', tAvg, html('span', { class: 'ts__sep', 'aria-hidden': 'true' }, '·'), fMax, ' ', tMax);
      const pic = mkArt(k === 0 ? 'op-keyhole' : 'op-robot');
      const el = html('div', { class: 'ts__card' },
        html('span', { class: 'ts__cardpic' }, pic.el),
        html('div', { class: 'ts__body' },
          html('div', { class: 'ts__head' }, name, code),
          html('div', { class: 'ts__main' }, val, lead),
          b.el, facts));
      return { el, b, name, code, val, lead, fAvg, tAvg, tMax, s, k };
    });
    const B = html('div', { class: 'ts__b' }, miniSet, ...cards.map((c) => c.el));
    scene.append(A, B);

    /* ------------------------------ counts ----------------------------- */
    const st = { k1: 0, k2: 0 };
    const apply = () => {
      cards.forEach((c, i) => {
        const k = i === 0 ? st.k1 : st.k2;
        c.val.textContent = fmt.pct1(c.s.pct * k);
        c.b.set(c.s.pct * k);
        c.fAvg.textContent = fmt.fixed(c.s.avg * k, 2);
      });
    };

    // Complete state of each step: [element, opacity per step, delay]
    const LAYERS = [
      [frameBox, [1, 1, 0], 0],
      [conn, [1, 1, 0], 0],
      [s1, [1, 0, 0], 0.15],
      [s2, [0, 1, 0], 0.25],
      [B, [0, 0, 1], 0.1],
    ];
    const setO = (el, o) => { if (gsap) gsap.set(el, { autoAlpha: o }); else { el.style.opacity = o; el.style.visibility = o ? '' : 'hidden'; } };

    /* ------------------------------ text ------------------------------ */
    const writeText = () => {
      const s = STRINGS[lang];
      [chip1, chip2a, chip2b, miniA, miniB].forEach((c) => c.setLang(lang));
      arts.forEach((a) => a.setLang(lang));
      frame.setLang(lang);
      PARTS.forEach((p) => { gloss[p].textContent = s.gloss[p]; });
      conn.textContent = s.conn;
      setLab.textContent = s.one;
      setLabB.textContent = s.one;
      cards.forEach((c, i) => {
        c.name.textContent = s.procs[i].name;
        c.code.textContent = s.procs[i].code;
        c.lead.textContent = s.lead;
        c.tAvg.textContent = s.avg;
        c.tMax.textContent = s.max;
      });
    };

    /* ----------------------------- render ----------------------------- */
    const render = (i, { animate = false, intro = false } = {}) => {
      const prev = step;
      step = i;
      f.setStep(i);
      tl?.kill();
      tl = null;
      if (gsap) gsap.set(scene, { opacity: 1 });
      const k = i === 2 ? 1 : 0;
      if (!gsap || (!animate && !intro) || rm) {
        st.k1 = st.k2 = k;
        apply();
        LAYERS.forEach(([el, o]) => setO(el, o[i]));
        if (animate && gsap && rm) tl = crossfade(gsap, scene);
        return;
      }
      const fwd = i > prev;
      tl = gsap.timeline();
      if (intro) {
        st.k1 = st.k2 = 0;
        apply();
        LAYERS.forEach(([el]) => setO(el, 0));
      }
      LAYERS.forEach(([el, o, d]) => {
        const cur = Number(gsap.getProperty(el, 'opacity'));
        const showing = o[i] > cur;
        if (o[i] === cur && !intro) return;
        tl.to(el, { autoAlpha: o[i], duration: showing ? 0.45 : 0.25, ease: 'power2.out' }, showing ? (fwd || intro ? d : 0.2) : 0);
      });
      if (i === 2) {
        tl.to(st, { k1: 1, duration: 1.1, ease: 'power3.out', onUpdate: apply }, 0.45);
        tl.to(st, { k2: 1, duration: 1.1, ease: 'power3.out', onUpdate: apply }, 0.6);
      } else if (prev === 2) {
        tl.to(st, { k1: 0, k2: 0, duration: 0.3, ease: 'none', onUpdate: apply }, 0);
      }
    };

    writeText();
    render(0);

    return {
      steps: STEPS,
      enter({ direction, step: s, immediate }) {
        const fromStart = !immediate && direction > 0 && gsap && !rm && s === 0;
        step = s;
        if (fromStart) { f.setStep(0); render(0, { intro: true }); } else render(s);
      },
      goToStep(i, { immediate } = {}) { render(i, { animate: !immediate && Math.abs(i - step) === 1 }); },
      leave() { tl?.progress(1); },
      setLang(next) { lang = next; f.setLang(next); writeText(); },
      destroy() { tl?.kill(); f.destroy(); },
    };
  },
};
