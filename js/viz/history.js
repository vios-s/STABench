// js/viz/history.js: Figures 4 and 5 (Tables S12, S13).
// What it explains: most next actions repeat the last few logged steps; models
// find the repeats but miss the new actions; taking the log away collapses the
// score, taking the video away changes little (for Qwen3.5-27B it even rises).
// Three scenes (strips / found / ablation); steps 3 and 4 share the same two
// bar slots. State is a function of the step; one progress value per object.
import { figure, html, bar, fmt, swatch, spriteMarkup, crossfade, art, photo } from './kit.js';

const STEPS = 4;

/* ---------------- data: copied from data.json / supp-tables.md ---------------- */
const D = {
  // Fig. 4 text: share of next actions already in the 4 logged steps (paper prints whole numbers)
  inLog: { lc: 71, rarp: 78 },
  // Table S12, Gemini 3.6 Flash: history recall / non-history recall (%)
  gem: { lc: { rep: 71.1, nw: 15.2 }, rarp: { rep: 68.0, nw: 8.1 } },
  // Table S12 best non-history recall over all predictors
  best: { lc: { v: 22.0, who: 'Claude Sonnet 5' }, rarp: { v: 12.8, who: 'Hulu-Med-27B' } },
  // Table S13 MicroF1: default / M = 0 (no log) / N = 0 (no frames)
  abl: {
    lc: { who: 'InternVL3.5-8B', base: 0.510, noLog: 0.056, noVid: 0.474 },
    rarp: { who: 'Qwen3.5-27B', base: 0.500, noLog: 0.125, noVid: 0.613 },
  },
};

const STRINGS = {
  en: {
    summary: 'Most next actions repeat recent steps; models find the repeats, miss new actions, and depend on the log more than on the video.',
    steps: [
      { title: 'Most next actions are repeats', text: '71% of next actions in gallbladder removal and 78% in prostate removal already appear in the 4 logged steps.' },
      { title: 'Repeats found, new actions missed', text: 'Gemini 3.6 Flash finds 71.1% of the repeats but 15.2% of the new actions in gallbladder removal; for prostate, 68.0% and 8.1%.' },
      { title: 'Take the log away: scores collapse', text: 'Without the 4 logged steps, InternVL3.5-8B drops from 0.510 to 0.056 and Qwen3.5-27B from 0.500 to 0.125.' },
      { title: 'Take the video away: little changes', text: 'Without frames, InternVL3.5-8B still scores 0.474. Qwen3.5-27B rises, from 0.500 to 0.613.' },
    ],
    lc: 'LC', rarp: 'RARP', gall: 'Gallbladder', pros: 'Prostate',
    note0: 'Share of next actions already in the log',
    tlLog: 'the 4 logged steps', tlNext: 'next',
    inLogL: 'in the log', newL: 'new',
    rep: 'Repeats found', nw: 'New actions found',
    best: 'Best of 15 models', bestFmt: (v, w) => `${v}: <b>${fmt.pct1(w.v)}</b> ${w.who}`,
    both: 'With log and video', noLog: 'Without the log', noVid: 'Without the video', noLogE: 'no log', noVidE: 'no video',
    logL: 'step log', vidL: 'video frames', gone: 'removed',
    higher: 'higher', unit: 'share of each kind found', unit2: 'score (MicroF1), 0 to 1',
  },
  zh: {
    summary: '下一步动作大多重复最近的步骤；模型能找回重复动作、漏掉新动作，而且更依赖步骤记录而不是视频。',
    steps: [
      { title: '下一步大多是重复', text: '胆囊切除 71%、前列腺切除 78% 的下一步动作，已在记录的 4 步中出现过。' },
      { title: '重复的找得到，新的会漏掉', text: 'Gemini 3.6 Flash 在胆囊切除中找回 71.1% 的重复动作，新动作只找回 15.2%；前列腺切除为 68.0% 和 8.1%。' },
      { title: '拿掉记录：得分骤降', text: '没有前 4 步记录，InternVL3.5-8B 从 0.510 降到 0.056，Qwen3.5-27B 从 0.500 降到 0.125。' },
      { title: '拿掉视频：变化不大', text: '没有画面，InternVL3.5-8B 仍得 0.474；Qwen3.5-27B 反而从 0.500 升到 0.613。' },
    ],
    lc: 'LC', rarp: 'RARP', gall: '胆囊切除', pros: '前列腺切除',
    note0: '下一步动作中，已在记录里出现过的占比',
    tlLog: '记录的 4 步', tlNext: '下一步',
    inLogL: '已在记录中', newL: '新动作',
    rep: '找回的重复动作', nw: '找回的新动作',
    best: '15 个模型中最好', bestFmt: (v, w) => `${v}：<b>${fmt.pct1(w.v)}</b> ${w.who}`,
    both: '有记录、有视频', noLog: '去掉记录', noVid: '去掉视频', noLogE: '无记录', noVidE: '无视频',
    logL: '步骤记录', vidL: '视频画面', gone: '已移除',
    higher: '更高', unit: '各类动作被找回的比例', unit2: '得分（MicroF1），0 到 1',
  },
};

// one progress value -> one object (apply writes every visual of the object)
const prog = (v0, apply) => {
  const st = { v: v0 };
  let tw = null;
  apply(v0);
  return {
    get: () => st.v,
    set(v) { tw?.kill(); tw = null; st.v = v; apply(v); },
    to(v, { gsap, animate, duration = 0.9, delay = 0, ease = 'power3.out' } = {}) {
      tw?.kill(); tw = null;
      if (!gsap || !animate) { st.v = v; apply(v); return; }
      tw = gsap.to(st, { v, duration, delay, ease, onUpdate: () => apply(st.v) });
    },
    kill() { tw?.kill(); tw = null; },
  };
};

export default {
  init(root, ctx) {
    const gsap = ctx.gsap;
    const rm = ctx.reducedMotion;
    const flow = ctx.mode === 'flow';
    const f = figure(root, ctx, { strings: STRINGS, illustration: false, steps: STEPS });
    let lang = ctx.lang;
    let step = 0;
    const S = () => STRINGS[lang] || STRINGS.en;
    const relabel = []; // fns rewriting text for the current language
    const bars = [];    // every kit bar (killed on each render)
    const progs = [];

    const wrap = html('div', { class: 'hi' });
    f.stage.append(wrap);
    const scenes = [0, 1, 2].map((k) => { const el = html('div', { class: `hi__scene hi__scene--${k}` }); wrap.append(el); return el; });

    const mkBar = (opts) => { const b = bar(opts); bars.push(b); return b; };
    const txt = (cls, fn, tag = 'span', attrs = {}) => { const el = html(tag, { class: cls, ...attrs }); relabel.push(() => { el.innerHTML = fn(S()); }); return el; };
    const laneHead = (kind, extra) => {
      const left = html('span', { class: 'hi__lname' }, txt('', (s) => (kind === 'lc' ? s.gall : s.pros)), html('span', { class: 'hi__lc keep-px', lang: 'en' }, kind === 'lc' ? 'LC' : 'RARP'));
      return html('div', { class: 'hi__lhead' }, left, extra || null);
    };

    /* ---------- scene 0: two strips ---------- */
    const s0 = scenes[0];
    const arts = []; // every art() / photo() (setLang)
    const pic = (kind, name, opts = {}) => { const p = kind === 'photo' ? photo(name, { lang, ...opts }) : art(name, { size: 'var(--hi-art)', lang, ...opts }); arts.push(p); return p; };
    s0.append(html('div', { class: 'hi__tl' },
      html('div', { class: 'hi__tl-row' },
        html('div', { class: 'hi__pic' }, pic('art', 'logbook').el, txt('hi__pic-l', (s) => s.tlLog)),
        html('span', { class: 'kv-harrow', style: '--kv-len:24px' }),
        html('div', { class: 'hi__pic' }, pic('art', 'signpost').el, txt('hi__pic-l', (s) => s.tlNext)))),
      html('p', { class: 'hi__note' }, txt('', (s) => s.note0)));
    const strips = {};
    ['lc', 'rarp'].forEach((k) => {
      const b = mkBar({ max: 100, value: 0, format: fmt.pct0, tone: 'accent', valueInside: true });
      b.el.classList.add('hi__strip-bar');
      const nw = txt('hi__new', (s) => s.newL);
      const track = html('div', { class: 'hi__strip' }, nw, b.el);
      strips[k] = b;
      const key = html('span', { class: 'hi__key' }, html('span', { class: 'hi__key-box', 'aria-hidden': 'true' }), txt('', (s) => s.inLogL));
      s0.append(html('div', { class: 'hi__lane' }, laneHead(k, key), track));
    });

    /* ---------- scene 1: repeats found vs new found ---------- */
    const s1 = scenes[1];
    s1.append(html('div', { class: 'hi__model' }, swatch('a', 'Gemini 3.6 Flash'), txt('hi__unit', (s) => s.unit)));
    const found = {};
    ['lc', 'rarp'].forEach((k) => {
      const rep = mkBar({ max: 100, value: 0, format: fmt.pct1, tone: 'ok' });
      const nw = mkBar({ max: 100, value: 0, format: fmt.pct1, tone: 'ok' });
      const pin = html('div', { class: 'hi__pin', style: `--hi-x:${D.best[k].v}%` }, html('span', { class: 'hi__pin-tick', 'aria-hidden': 'true' }), txt('hi__pin-text', (s) => s.bestFmt(s.best, D.best[k])));
      const row = (label, b, extra) => html('div', { class: 'hi__row' },
        html('div', { class: 'hi__rlabel' }, html('span', { class: 'hi__tickico', html: spriteMarkup('tick', { size: 16 }) }), txt('', (s) => s[label])),
        html('div', { class: 'hi__track' }, b.el, extra || null));
      found[k] = { rep, nw, pin };
      s1.append(html('div', { class: 'hi__lane' }, laneHead(k), row('rep', rep), row('nw', nw, pin)));
    });

    /* ---------- scene 2: the same two bar slots for "log removed" / "video removed" ---------- */
    const s2 = scenes[2];
    const slots = {};
    s2.append(html('div', { class: 'hi__model hi__model--end' }, txt('hi__unit', (s) => s.unit2)));
    // an input slot: the picture (log / video) or, once removed, a dashed empty slot with a plain label
    const mkSlot = (p, key, emptyKey, wide) => {
      const empty = txt('hi__empty', (s) => s[emptyKey]);
      const box = html('span', { class: `hi__slotbox${wide ? ' hi__slotbox--wide' : ''}` }, empty, html('span', { class: 'hi__slotpic' }, p.el));
      const el = html('div', { class: 'hi__slot' }, box, txt('hi__slot-l', (s) => s[key]));
      const pr = prog(0, (v) => {
        const slotpic = box.lastElementChild;
        slotpic.style.transform = `translateY(${(-v * 16).toFixed(2)}px)`;
        slotpic.style.opacity = String(Math.max(0, 1 - v * 1.25).toFixed(3));
        empty.style.opacity = String(Math.max(0, Math.min(1, (v - 0.3) * 1.43)).toFixed(3));
        el.dataset.off = v > 0.5 ? 'true' : 'false';
      });
      progs.push(pr);
      return { el, p: pr };
    };
    ['lc', 'rarp'].forEach((k) => {
      const a = D.abl[k];
      const ref = mkBar({ max: 1, value: a.base, format: fmt.f3, tone: '' });
      const live = mkBar({ max: 1, value: a.base, format: fmt.f3, tone: 'danger' });
      const logChip = mkSlot(pic('art', 'logbook'), 'logL', 'noLogE', false);
      // the real frames are from gallbladder removal only: the prostate lane gets the generic video picture
      const vidChip = mkSlot(k === 'lc' ? pic('photo', 1, { width: 'var(--hi-vid)' }) : pic('art', 'video'), 'vidL', 'noVidE', true);
      const delta = html('span', { class: 'hi__delta', 'data-dir': 'none', style: 'opacity:0' });
      // both variants stay in the DOM stacked in one grid cell: the box always has the longest one's size
      const liveLog = txt('', (s) => s.noLog); const liveVid = txt('', (s) => s.noVid);
      const liveLabel = html('span', { class: 'hi__live-l' }, liveLog, liveVid);
      const lane = html('div', { class: 'hi__lane hi__lane--abl' },
        html('div', { class: 'hi__top' },
          html('div', { class: 'hi__idn' }, laneHead(k), html('span', { class: 'hi__who' }, swatch('b', a.who))),
          html('div', { class: 'hi__inputs' }, logChip.el, vidChip.el)),
        html('div', { class: 'hi__row' }, html('div', { class: 'hi__rlabel' }, txt('', (s) => s.both)), html('div', { class: 'hi__track' }, ref.el)),
        html('div', { class: 'hi__row' }, html('div', { class: 'hi__rlabel hi__rlabel--live' }, liveLabel, delta), html('div', { class: 'hi__track' }, live.el)));
      slots[k] = { ref, live, logChip, vidChip, delta, liveLog, liveVid, a };
      s2.append(lane);
    });

    // the chip owns its box from the first frame (fixed height, reserved width); only its opacity changes
    const setDelta = (el, d, up, word, show) => {
      if (gsap) gsap.killTweensOf(el);
      el.dataset.dir = d === 0 ? 'none' : up ? 'up' : 'down';
      el.innerHTML = d === 0 ? '' : `<span class="hi__tri" aria-hidden="true"></span><span class="hi__dv">${fmt.d3(d)}</span>${word ? `<span class="hi__dw">${word}</span>` : ''}`;
      el.style.opacity = show ? '1' : '0';
    };
    const fadeIn = (el) => { if (gsap) gsap.to(el, { opacity: 1, duration: 0.35, ease: 'power2.out' }); else el.style.opacity = '1'; };

    /* ----------------------------- text ----------------------------- */
    const writeText = () => { relabel.forEach((fn) => fn()); };

    /* ----------------------------- render ----------------------------- */
    const dcs = [];
    const killAll = () => {
      dcs.splice(0).forEach((d) => d.kill());
      bars.forEach((b) => b.kill());
      progs.forEach((p) => p.kill());
      if (gsap) { Object.values(slots).forEach((x) => gsap.killTweensOf(x.delta)); scenes.forEach((el) => gsap.killTweensOf(el)); gsap.killTweensOf(wrap); Object.values(found).forEach((x) => gsap.killTweensOf(x.pin)); }
    };

    const render = (i, { animate = false, from = null } = {}) => {
            step = i;
      f.setStep(i);
      writeText();
      killAll();
      const mo = animate && gsap && !rm;       // travel allowed
      const sceneOf = [0, 1, 2, 2][i];
      const enter = animate && from != null && [0, 1, 2, 2][from] !== sceneOf; // scene changes
      if (gsap) gsap.set(wrap, { opacity: 1 });
      scenes.forEach((el, k) => { if (gsap) gsap.set(el, { autoAlpha: k === sceneOf ? 1 : 0 }); else { el.style.visibility = k === sceneOf ? '' : 'hidden'; } });
      if (animate && gsap && rm) crossfade(gsap, wrap);
      if (mo && enter) gsap.fromTo(scenes[sceneOf], { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.45, ease: 'power2.out' });
      const o = (delay) => ({ gsap, animate: mo, delay, duration: 0.9 });

      // scene 0
      ['lc', 'rarp'].forEach((k, n) => {
        if (sceneOf === 0 && mo) { strips[k].set(0); strips[k].tweenTo(D.inLog[k], { gsap, animate: true, delay: 0.15 + n * 0.12, duration: 1.1 }); }
        else strips[k].set(D.inLog[k]);
      });
      // scene 1
      ['lc', 'rarp'].forEach((k, n) => {
        const fb = found[k];
        if (sceneOf === 1) {
          if (mo && enter) { fb.rep.set(0); fb.nw.set(0); }
          fb.rep.tweenTo(D.gem[k].rep, { ...o(0.15 + n * 0.25) });
          fb.nw.tweenTo(D.gem[k].nw, { ...o(0.4 + n * 0.25) });
          if (gsap) { gsap.killTweensOf(fb.pin); if (mo) gsap.fromTo(fb.pin, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5, delay: 1.1 + n * 0.2, ease: 'power2.out' }); else gsap.set(fb.pin, { autoAlpha: 1 }); }
        } else { fb.rep.set(D.gem[k].rep); fb.nw.set(D.gem[k].nw); if (gsap) gsap.set(fb.pin, { autoAlpha: 1 }); }
      });
      // scene 2 (steps 2 and 3 share the slots)
      ['lc', 'rarp'].forEach((k, n) => {
        const sl = slots[k];
        const a = sl.a;
        const logOff = i === 2 ? 1 : 0;
        const vidOff = i === 3 ? 1 : 0;
        const target = i === 2 ? a.noLog : a.noVid;
        const d = target - a.base;
        sl.ref.set(a.base);
        sl.live.setTone(i === 2 ? 'danger' : 'accent');
        sl.liveLog.style.visibility = i === 2 ? '' : 'hidden';
        sl.liveVid.style.visibility = i === 3 ? '' : 'hidden';
        const word = d > 0 ? S().higher : '';
        const animDelta = sceneOf === 2 && mo;
        setDelta(sl.delta, sceneOf === 2 ? d : 0, d > 0, word, sceneOf === 2 && !animDelta);
        const showDelta = () => fadeIn(sl.delta);
        if (sceneOf === 2) {
          if (mo) {
            if (enter) { sl.live.set(a.base); sl.logChip.p.set(0); sl.vidChip.p.set(0); }
            sl.live.tweenTo(target, { ...o(0.3 + n * 0.2), duration: 1.1 });
            sl.logChip.p.to(logOff, { gsap, animate: true, delay: 0.1 + n * 0.2, duration: 0.8 });
            sl.vidChip.p.to(vidOff, { gsap, animate: true, delay: 0.1 + n * 0.2, duration: 0.8 });
            dcs.push(gsap.delayedCall(1.0 + n * 0.2, showDelta));
          } else { sl.live.set(target); sl.logChip.p.set(logOff); sl.vidChip.p.set(vidOff); }
        } else { sl.live.set(a.base); sl.logChip.p.set(0); sl.vidChip.p.set(0); }
      });
    };
    writeText();
    render(0);

    return {
      steps: STEPS,
      enter({ direction, step: s, immediate }) {
        const fromStart = !immediate && direction > 0 && s === 0 && gsap && !rm;
        if (fromStart) { render(s, { animate: true, from: null }); } else render(s);
      },
      goToStep(i, { immediate } = {}) {
        const near = !immediate && Math.abs(i - step) === 1;
        render(i, { animate: near, from: step });
      },
      leave() { render(step); },
      setLang(next) { lang = next; f.setLang(next); arts.forEach((p) => p.setLang(next)); writeText(); render(step); },
      destroy() { killAll(); f.destroy(); },
    };
  },
};
