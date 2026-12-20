// js/viz/why-next.js
// What it explains: what a correct prediction of the next surgical action
// could be used for, with the paper's own gallbladder-removal example.
// Three rows read top to bottom: NOW (a real frame, the hook, the action),
// NEXT (the predicted action as a tool picture and a chip) and the response
// it could trigger (a nurse prepares the clip applier, or an assistant raises
// a warning). Nothing is ever drawn over a frame or a picture.
import { figure, html, tripletChip, art, photo, spriteMarkup, crossfade } from './kit.js';

const STEPS = 3;
const STRINGS = {
  en: {
    summary: 'Illustration of the paper’s gallbladder removal example: what knowing the next action would be useful for.',
    steps: [
      { title: 'Now: the duct is being freed', text: 'The surgeon is dissecting the cystic duct.' },
      { title: 'If clipping is next', text: 'The scrub nurse could have the clip applier ready.' },
      { title: 'If cutting is next, too early', text: 'If no clip is on yet, the assistant could raise a warning.' },
    ],
    now: 'Now',
    next: 'Next',
    team: 'Team',
    nurse: 'Scrub nurse',
    assistant: 'Assistant',
    waiting: 'Waiting for a prediction',
    ready: 'Clip applier ready',
    warn: 'Warning: no clip on yet',
    clips: 'Clips applied',
  },
  zh: {
    summary: '示意图，取自论文中胆囊切除的例子：知道下一步动作有什么用。',
    steps: [
      { title: '此刻：正在分离胆囊管', text: '医生正在分离胆囊管。' },
      { title: '如果下一步是上夹', text: '器械护士就能提前备好施夹钳。' },
      { title: '如果下一步就剪断，太早了', text: '如果还没上夹，助手可以及时发出提醒。' },
    ],
    now: '此刻',
    next: '下一步',
    team: '团队',
    nurse: '器械护士',
    assistant: '助手',
    waiting: '等待预测',
    ready: '施夹钳已备好',
    warn: '提醒：还没上夹',
    clips: '已上夹',
  },
};

const WORDS = {
  now: { tool: 'hook', verb: 'dissect', target: 'cystic duct' },
  clip: { tool: 'clipper', verb: 'clip', target: 'cystic duct' },
  cut: { tool: 'scissors', verb: 'cut', target: 'cystic duct' },
  ghost: { tool: '?', verb: '?', target: '?' },
};

export default {
  init(root, ctx) {
    const gsap = ctx.gsap;
    const rm = ctx.reducedMotion;
    const f = figure(root, ctx, { strings: STRINGS, illustration: true, steps: STEPS });
    let lang = ctx.lang;
    let step = 0;
    let tl = null;

    /* ------------------------------ DOM ------------------------------ */
    const scene = html('div', { class: 'wn__scene' });
    const inner = html('div', { class: 'wn__inner' });
    scene.append(inner);
    f.stage.append(scene);

    const chips = {};
    Object.entries(WORDS).forEach(([k, w]) => {
      chips[k] = tripletChip({ ...w, state: k === 'ghost' ? 'ghost' : 'plain', lang, size: 'sm' });
    });
    const arts = [];
    const mkArt = (name, size, cls) => {
      const a = art(name, { size, lang, cls: `wn__art ${cls || ''}` });
      arts.push(a);
      return a;
    };
    const lab = () => html('span', { class: 'wn__lab kv-label' });
    const labels = { now: lab(), next: lab(), team: lab(), nurse: lab(), assistant: lab() };

    // Row 1: NOW. A real frame (uncovered), the tool picture, the chip.
    const frame = photo(0, { lang });
    const frameBox = html('div', { class: 'wn__frame' }, frame.el);
    const hookArt = mkArt('tool-hook', 'var(--wn-pic)');
    const countLab = html('span', { class: 'wn__countlab' });
    const countNum = html('span', { class: 'wn__countnum kv-num' }, '0');
    const count = html('span', { class: 'wn__count' }, countLab, countNum);
    const sideHead = html('div', { class: 'wn__sidehead' }, labels.now, count);
    const side = html('div', { class: 'wn__side' }, sideHead,
      html('div', { class: 'wn__mid' },
        html('div', { class: 'wn__hook' }, hookArt.el),
        html('div', { class: 'wn__chip' }, chips.now.el)));
    const rowNow = html('div', { class: 'wn__row wn__row--now' }, frameBox, side);

    // Row 2: NEXT. Picture and chip, three states stacked in one place.
    const signArt = mkArt('signpost', 'var(--wn-art)');
    const clipArt = mkArt('tool-clipper', 'var(--wn-art)');
    const cutArt = mkArt('tool-scissors', 'var(--wn-art)');
    const visNext = html('div', { class: 'wn__vis wn__stack' }, signArt.el, clipArt.el, cutArt.el);
    const slotNext = html('div', { class: 'wn__slot wn__stack' }, chips.ghost.el, chips.clip.el, chips.cut.el);
    const rowNext = html('div', { class: 'wn__row wn__row--next' }, visNext,
      html('div', { class: 'wn__body' }, labels.next, slotNext));

    // Row 3: the response.
    const vGhost = html('span', { class: 'wn__ghostbox' });
    const nurseArt = mkArt('nurse-clip', 'var(--wn-nurse)');
    const warnArt = mkArt('warning', 'var(--wn-warn)');
    const visHelp = html('div', { class: 'wn__vis wn__stack' }, vGhost, nurseArt.el, warnArt.el);
    const msgWait = html('span', { class: 'wn__msg wn__msg--wait' });
    const readyTick = html('span', { class: 'wn__tick', html: spriteMarkup('tick', { size: 16 }) });
    const readyText = html('span');
    const msgReady = html('span', { class: 'wn__msg wn__msg--ready' }, readyTick, readyText);
    const msgWarn = html('span', { class: 'wn__msg wn__msg--warn' });
    const mkVar = (label, msg) => html('div', { class: 'wn__var' }, label, msg);
    const varWait = mkVar(labels.team, msgWait);
    const varReady = mkVar(labels.nurse, msgReady);
    const varWarn = mkVar(labels.assistant, msgWarn);
    const slotHelp = html('div', { class: 'wn__slot wn__stack' }, varWait, varReady, varWarn);
    const rowHelp = html('div', { class: 'wn__row wn__row--help' }, visHelp, html('div', { class: 'wn__body' }, slotHelp));

    // Arrows between the rows: one progress value (--p) drives shaft and head
    const mkLink = () => {
      const a = html('span', { class: 'wn__arrow', 'aria-hidden': 'true' }, html('span', { class: 'wn__shaft' }), html('span', { class: 'wn__head' }));
      return { el: html('div', { class: 'wn__link' }, a), a };
    };
    const link1 = mkLink();
    const link2 = mkLink();
    inner.append(rowNow, link1.el, rowNext, link2.el, rowHelp);

    /* --------------------- one progress value, one object ---------------- */
    const st = { a1: 0, a2: 0 };
    const apply = () => {
      link1.a.style.setProperty('--p', st.a1.toFixed(4));
      link2.a.style.setProperty('--p', st.a2.toFixed(4));
    };

    // Complete state of each step: [element, opacity per step, delay group]
    const G_NEXT = 0.3;
    const G_HELP = 0.85;
    const LAYERS = [
      [chips.ghost.el, [1, 0, 0], 0],
      [signArt.el, [1, 0, 0], 0],
      [chips.clip.el, [0, 1, 0], G_NEXT],
      [clipArt.el, [0, 1, 0], G_NEXT],
      [chips.cut.el, [0, 0, 1], G_NEXT],
      [cutArt.el, [0, 0, 1], G_NEXT],
      [vGhost, [1, 0, 0], 0],
      [varWait, [1, 0, 0], 0],
      [nurseArt.el, [0, 1, 0], G_HELP],
      [varReady, [0, 1, 0], G_HELP],
      [warnArt.el, [0, 0, 1], G_HELP],
      [varWarn, [0, 0, 1], G_HELP],
      [count, [0, 0, 1], G_NEXT],
    ];
    const setO = (el, o) => { if (gsap) gsap.set(el, { autoAlpha: o }); else { el.style.opacity = o; el.style.visibility = o ? '' : 'hidden'; } };

    /* ------------------------------ text ------------------------------ */
    const writeText = () => {
      const s = STRINGS[lang];
      labels.now.textContent = s.now;
      labels.next.textContent = s.next;
      labels.team.textContent = s.team;
      labels.nurse.textContent = s.nurse;
      labels.assistant.textContent = s.assistant;
      msgWait.textContent = s.waiting;
      readyText.textContent = s.ready;
      msgWarn.textContent = s.warn;
      countLab.textContent = s.clips;
      Object.values(chips).forEach((c) => c.setLang(lang));
      arts.forEach((a) => a.setLang(lang));
      frame.setLang(lang);
    };

    /* ----------------------------- render ----------------------------- */
    const render = (i, { animate = false } = {}) => {
      const prev = step;
      step = i;
      f.setStep(i);
      tl?.kill();
      tl = null;
      if (gsap) gsap.set(scene, { opacity: 1 });
      rowNow.dataset.focus = String(i === 0);
      rowHelp.dataset.focus = String(i > 0);
      rowHelp.dataset.tone = i === 2 ? 'warn' : i === 1 ? 'ok' : 'wait';
      rowNext.dataset.ghost = String(i === 0);
      rowHelp.dataset.ghost = String(i === 0);
      const target = i >= 1 ? 1 : 0;
      if (!gsap || !animate || rm) {
        st.a1 = st.a2 = target;
        apply();
        LAYERS.forEach(([el, o]) => setO(el, o[i]));
        if (animate && gsap && rm) tl = crossfade(gsap, scene);
        return;
      }
      tl = gsap.timeline();
      const forward = i > prev;
      tl.to(st, { a1: target, duration: 0.5, ease: 'power3.out', onUpdate: apply }, forward ? 0.05 : 0);
      tl.to(st, { a2: target, duration: 0.5, ease: 'power3.out', onUpdate: apply }, forward ? G_HELP - 0.3 : 0);
      LAYERS.forEach(([el, o, d]) => {
        const showing = o[i] > Number(gsap.getProperty(el, 'opacity'));
        tl.to(el, { autoAlpha: o[i], duration: showing ? 0.45 : 0.25, ease: 'power2.out' }, showing ? (forward ? d : 0.2) : 0);
      });
    };

    writeText();
    render(0);

    return {
      steps: STEPS,
      enter({ step: s }) { render(s); },
      goToStep(i, { immediate } = {}) { render(i, { animate: !immediate && Math.abs(i - step) === 1 }); },
      leave() { tl?.progress(1); },
      setLang(next) { lang = next; f.setLang(next); writeText(); },
      destroy() { tl?.kill(); f.destroy(); },
    };
  },
};
