// js/viz/scoring.js: one worked example, marked three ways.
// What it explains: AnyHit rewards one right action, ExactAcc needs the whole
// answer right, MicroF1 gives partial credit. The example (truth, answer and
// the three score rows) stays on screen; each step lights one score.
// Objects: the chips (state per cell), the lamps (stepped), one gauge whose
// fill and number come from the kit bar's single value.
import { figure, html, tripletChip, lamp, bar, spriteMarkup, crossfade } from './kit.js';

const STEPS = 3;
const STRINGS = {
  en: {
    summary: 'Illustration of one worked example. The true next step is grasper retract gallbladder and hook dissect cystic duct; the answer is grasper retract gallbladder and hook dissect gallbladder. At least one action is right, so AnyHit counts it. The second action has the wrong target, so ExactAcc does not. MicroF1 gives partial credit: 0.5 for this example, on a scale from 0 to 1.',
    steps: [
      { title: 'At least one action right (AnyHit)', text: 'One predicted action matches the truth, so AnyHit counts this answer.' },
      { title: 'The whole answer right (ExactAcc)', text: 'The second action names the wrong target. One wrong word and the whole answer does not count.' },
      { title: 'Partial credit (MicroF1)', text: 'One of two actions right gives 0.5 in this example. MicroF1 is the main score on this page; 1 is perfect.' },
    ],
    truth: 'Real next step',
    answer: 'The answer',
    any: 'At least one action right',
    exact: 'Whole answer right',
    micro: 'Partial credit',
    yes: 'Counts',
    no: 'Does not count',
    tallyTitle: 'This example',
    right: '1 right',
    wrong: '1 wrong guess',
    missed: '1 missed',
    zero: '0',
    one: '1 = perfect',
  },
  zh: {
    summary: '示意图：同一个例子用三种方式打分。真实的下一步是 grasper retract gallbladder 和 hook dissect cystic duct；模型答案是 grasper retract gallbladder 和 hook dissect gallbladder。至少有一个动作答对，所以 AnyHit 算对；第二个动作目标错了，所以 ExactAcc 不算；MicroF1 给部分得分：这个例子是 0.5，满分为 1。',
    steps: [
      { title: '至少对一个（AnyHit）', text: '有一个预测动作与真实情况一致，AnyHit 就算答对。' },
      { title: '整组全对（ExactAcc）', text: '第二个动作的目标错了。错一个词，整组答案就不算对。' },
      { title: '部分得分（MicroF1）', text: '两个动作对了一个，这个例子得 0.5。MicroF1 是本页的主要得分，满分为 1。' },
    ],
    truth: '真实的下一步',
    answer: '模型的答案',
    any: '至少对一个动作',
    exact: '整组动作全对',
    micro: '部分得分',
    yes: '算对',
    no: '不算对',
    tallyTitle: '这个例子',
    right: '对 1 个',
    wrong: '猜错 1 个',
    missed: '漏掉 1 个',
    zero: '0',
    one: '1 = 满分',
  },
};

// The brief's worked example (schematic). Order: action 1, action 2.
const TRUTH = [
  { tool: 'grasper', verb: 'retract', target: 'gallbladder' },
  { tool: 'hook', verb: 'dissect', target: 'cystic duct' },
];
const ANSWER = [
  { tool: 'grasper', verb: 'retract', target: 'gallbladder' },
  { tool: 'hook', verb: 'dissect', target: 'gallbladder' },
];
const MICRO = 0.5; // TP 1, FP 1, FN 1: precision 0.5, recall 0.5, F1 0.5

export default {
  init(root, ctx) {
    const gsap = ctx.gsap;
    const rm = ctx.reducedMotion;
    const f = figure(root, ctx, { strings: STRINGS, illustration: true, steps: STEPS });
    let lang = ctx.lang;
    let step = 0;
    let tl = null;
    const S = () => STRINGS[lang] || STRINGS.en;

    /* ------------------------------ DOM ------------------------------ */
    const sc = html('div', { class: 'sc' });
    f.stage.append(sc);

    const mkSet = (kind, items) => {
      const lab = html('span', { class: `sc__setlab kv-label` });
      const chips = items.map((it) => tripletChip({ ...it, lang, size: 'md' }));
      const el = html('div', { class: `sc__set sc__set--${kind}` }, lab, html('div', { class: 'sc__chips' }, chips.map((c) => c.el)));
      return { el, lab, chips };
    };
    const truth = mkSet('truth', TRUTH);
    const answer = mkSet('answer', ANSWER);
    sc.append(html('div', { class: 'sc__sets' }, truth.el, answer.el));

    // Both verdicts live in the DOM from the first frame, stacked in one grid cell: the box is the
    // larger of the two in either language and never changes; only visibility switches.
    const mkVerdict = () => {
      const opt = (k, icon) => {
        const ico = html('span', { class: 'sc__vico' });
        ico.innerHTML = spriteMarkup(icon, { size: 16 });
        const txt = html('span', { class: 'sc__vtxt' });
        return { el: html('span', { class: 'sc__vopt', 'data-k': k }, ico, txt), txt };
      };
      const yes = opt('yes', 'tick');
      const no = opt('no', 'cross');
      const el = html('span', { class: 'sc__verdict', 'data-v': 'idle' }, yes.el, no.el);
      return { el, yes, no };
    };
    const mkRow = (key, marker) => {
      const name = html('span', { class: 'sc__rname', lang: 'en' }, key);
      const desc = html('span', { class: 'sc__rdesc' });
      const verdict = mkVerdict();
      const el = html('div', { class: `sc__row sc__row--${key}`, 'data-v': 'idle' },
        marker, html('span', { class: 'sc__rtext' }, name, desc), verdict.el);
      return { el, desc, verdict };
    };
    const lampAny = lamp({ label: '' });
    const lampExact = lamp({ label: '' });
    const rowAny = mkRow('AnyHit', lampAny.el);
    const rowExact = mkRow('ExactAcc', lampExact.el);
    const ruler = html('span', { class: 'sc__marker', 'aria-hidden': 'true' }, html('span', { class: 'sc__mini' }));
    const rowMicro = mkRow('MicroF1', ruler);
    rowMicro.verdict.el.remove();

    const gauge = bar({ max: 1, value: 0, format: (v) => (v < 0.005 ? '' : v.toFixed(1)), tone: 'accent' });
    const gaugeBox = html('div', { class: 'sc__gauge' }, gauge.el, ...[25, 50, 75].map((p) => html('span', { class: 'sc__tick', style: `left:${p}%`, 'aria-hidden': 'true' })));
    const axis0 = html('span', { class: 'sc__axis kv-small keep-px' });
    const axis1 = html('span', { class: 'sc__axis kv-small' });
    const gaugeWrap = html('div', { class: 'sc__gaugewrap' }, gaugeBox, html('div', { class: 'sc__axes' }, axis0, axis1));

    const tallyTitle = html('span', { class: 'sc__tallytitle kv-label' });
    const mkTally = (kind, icon) => {
      const t = html('span', { class: `sc__tally sc__tally--${kind}` });
      t.innerHTML = icon;
      const txt = html('span', { class: 'sc__tallytxt' });
      t.append(txt);
      return { el: t, txt };
    };
    const tRight = mkTally('right', spriteMarkup('tick', { size: 16 }));
    const tWrong = mkTally('wrong', spriteMarkup('cross', { size: 16 }));
    const tMissed = mkTally('missed', '<span class="sc__dash" aria-hidden="true"></span>');
    const tally = html('div', { class: 'sc__tallies' }, tRight.el, tWrong.el, tMissed.el);
    rowMicro.el.append(tallyTitle, gaugeWrap, tally);
    const tallyEls = [tallyTitle, tally];

    sc.append(html('div', { class: 'sc__scores' }, rowAny.el, rowExact.el, rowMicro.el));

    /* ------------------------------ text ------------------------------ */
    const writeText = () => {
      const s = S();
      truth.lab.textContent = s.truth;
      answer.lab.textContent = s.answer;
      rowAny.desc.textContent = s.any;
      rowExact.desc.textContent = s.exact;
      rowMicro.desc.textContent = s.micro;
      [rowAny, rowExact].forEach((r) => { r.verdict.yes.txt.textContent = s.yes; r.verdict.no.txt.textContent = s.no; });
      axis0.textContent = s.zero;
      axis1.textContent = s.one;
      tallyTitle.textContent = s.tallyTitle;
      tRight.txt.textContent = s.right;
      tWrong.txt.textContent = s.wrong;
      tMissed.txt.textContent = s.missed;
      [...truth.chips, ...answer.chips].forEach((c) => c.setLang(lang));
    };

    /* ----------------------- the state of each piece ----------------------- */
    const setVerdict = (row, v) => {
      row.verdict.el.dataset.v = v;
      row.el.dataset.v = v;
    };
    const setFocus = (k) => {
      [truth, answer].forEach((set) => set.chips.forEach((c, j) => { if (j === k) c.el.dataset.focus = '1'; else delete c.el.dataset.focus; }));
    };
    const part2 = (stage) => {
      // stage 0: not compared yet, 1..3: cells compared one by one, 4: verdict on the chip
      const a2 = answer.chips[1];
      a2.markParts({ tool: stage >= 1 ? 'ok' : null, verb: stage >= 2 ? 'ok' : null, target: stage >= 3 ? 'wrong' : null });
      a2.setState(stage >= 4 ? 'wrong' : 'plain');
    };
    // Settled state of step i (everything a transition touches)
    const settle = (i) => {
      answer.chips[0].setState('ok');
      answer.chips[0].markParts({});
      lampAny.on(true);
      setVerdict(rowAny, 'yes');
      part2(i >= 1 ? 4 : 0);
      lampExact.on(false);
      setVerdict(rowExact, i >= 1 ? 'no' : 'idle');
      gauge.set(i >= 2 ? MICRO : 0);
      setFocus(i === 0 ? 0 : i === 1 ? 1 : -1);
      const showTally = i >= 2 ? 1 : 0;
      if (gsap) gsap.set(tallyEls, { autoAlpha: showTally, opacity: showTally }); else tallyEls.forEach((e) => { e.style.opacity = showTally; e.style.visibility = showTally ? '' : 'hidden'; });
      rowMicro.el.dataset.v = i >= 2 ? 'yes' : 'idle';
      if (gsap) gsap.set(sc, { opacity: 1 });
    };

    /* ----------------------------- render ----------------------------- */
    const render = (i, { animate = false, from = i - 1 } = {}) => {
      step = i;
      f.setStep(i);
      tl?.kill();
      tl = null;
      gauge.kill();
      settle(i);
      if (!gsap || !animate) return;
      if (rm) { tl = crossfade(gsap, sc); return; }
      // Only a step reached from its predecessor (or the entrance) plays its own change
      if (from !== i - 1) return;
      tl = gsap.timeline();
      if (i === 0) {
        answer.chips[0].setState('plain');
        lampAny.on(false);
        setVerdict(rowAny, 'idle');
        tl.call(() => answer.chips[0].setState('ok'), null, 0.55);
        tl.call(() => { lampAny.on(true); setVerdict(rowAny, 'yes'); }, null, 1.0);
      } else if (i === 1) {
        part2(0);
        setVerdict(rowExact, 'idle');
        tl.call(() => part2(1), null, 0.4);
        tl.call(() => part2(2), null, 0.85);
        tl.call(() => part2(3), null, 1.3);
        tl.call(() => { part2(4); setVerdict(rowExact, 'no'); }, null, 1.8);
      } else {
        gauge.set(0);
        gsap.set(tallyEls, { autoAlpha: 0, opacity: 0 });
        rowMicro.el.dataset.v = 'idle';
        tl.call(() => { rowMicro.el.dataset.v = 'yes'; }, null, 0.2);
        tl.call(() => gauge.tweenTo(MICRO, { gsap, duration: 1.1, ease: 'power3.out' }), null, 0.2);
        tl.to(tallyEls, { autoAlpha: 1, opacity: 1, duration: 0.45, ease: 'power2.out' }, 1.3);
      }
    };

    writeText();
    render(0);

    return {
      steps: STEPS,
      enter({ direction, step: s, immediate }) {
        const intro = !immediate && direction > 0 && s === 0 && gsap && !rm;
        render(s, { animate: intro, from: -1 });
      },
      goToStep(i, { immediate } = {}) {
        const prev = step;
        render(i, { animate: !immediate && Math.abs(i - prev) === 1, from: prev });
      },
      leave() { tl?.progress(1); gauge.set(step >= 2 ? MICRO : 0); },
      setLang(next) {
        lang = next;
        f.setLang(next);
        writeText();
      },
      destroy() { tl?.kill(); gauge.kill(); f.destroy(); },
    };
  },
};
