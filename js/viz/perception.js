// js/viz/perception.js: Figure 6 (Table S14), prostate removal.
// What it explains: seeing the video is the weak point. Replace the 8 frames
// by the model's own description and the score falls; give a correct
// description and it rises above the dashed line of the simple rule.
// Three lanes (one per input type), the same score along each, for two models.
// Lanes appear step by step (ghost lanes show what comes); state is a
// function of the step; one progress value per bar (kit bar).
import { figure, html, bar, ruleLine, fmt, spriteMarkup, crossfade, art } from './kit.js';

const STEPS = 3;

/* ---------------- data: Table S14 (RARP) MicroF1; CopyLast from S4 / S14 ---------------- */
const RULE = 0.610;
const MODELS = [
  { name: 'Qwen3.5-27B', hue: 'b', frames: 0.500, own: 0.264, correct: 0.691 },
  { name: 'Gemini 3.6 Flash', hue: 'a', frames: 0.598, own: 0.499, correct: 0.684 },
];
const LANES = ['frames', 'own', 'correct'];
const MAX = 1;

const STRINGS = {
  en: {
    summary: 'On prostate removal, replacing the frames with the model’s own description lowers scores; a correct description lifts them above the rule.',
    steps: [
      { title: 'With 8 frames', text: 'On prostate removal, Qwen3.5-27B scores 0.500 and Gemini 3.6 Flash 0.598, both below the rule.' },
      { title: 'With the model’s own description', text: 'Each model writes what it sees, then answers from that text. Scores drop to 0.264 and 0.499.' },
      { title: 'With a correct description', text: 'Given the true actions in the frames as text, they rise to 0.691 and 0.684, above the rule’s 0.610.' },
    ],
    prost: 'Prostate',
    lanes: ['8 video frames', 'The model’s own description', 'A correct description'],
    rule: 'repeat the last step: <b>0.610</b>',
    unit: 'score (MicroF1)',
  },
  zh: {
    summary: '前列腺切除中，用模型自己的描述代替画面会让得分下降；用正确的描述则让得分超过规则。',
    steps: [
      { title: '用 8 帧画面', text: '前列腺切除中，Qwen3.5-27B 得 0.500，Gemini 3.6 Flash 得 0.598，都低于规则。' },
      { title: '用模型自己的描述', text: '模型先写下自己看到的内容，再据此作答。得分降到 0.264 和 0.499。' },
      { title: '用正确的描述', text: '把画面中真实的动作写成文字给它，两者升到 0.691 和 0.684，超过规则的 0.610。' },
    ],
    prost: '前列腺切除',
    lanes: ['8 帧视频画面', '模型自己的描述', '正确的描述'],
    rule: '重复上一步：<b>0.610</b>',
    unit: '得分（MicroF1）',
  },
};

export default {
  init(root, ctx) {
    const gsap = ctx.gsap;
    const rm = ctx.reducedMotion;
    const f = figure(root, ctx, { strings: STRINGS, illustration: false, steps: STEPS });
    let lang = ctx.lang;
    let step = 0;
    const S = () => STRINGS[lang] || STRINGS.en;

    const wrap = html('div', { class: 'pe' });
    const body = html('div', { class: 'pe__body' });
    const host = html('div', { class: 'pe__rulehost' });
    const rule = ruleLine({ max: MAX, value: RULE, label: '', side: 'top' });
    host.append(rule.el);
    const unit = html('span', { class: 'pe__unit' });
    const prost = html('span', { class: 'pe__prost' });
    const top = html('div', { class: 'pe__top' }, html('span', { class: 'pe__tl' }, prost, unit));
    body.append(top);
    const inner = html('div', { class: 'pe__in' }, body, host);
    wrap.append(inner);
    f.stage.append(wrap);

    // pictures: no real frame here (prostate removal only); a tick glyph sits beside the notebook, never on it
    const arts = [];
    const pic = (name, cls = '') => { const p = art(name, { size: 'var(--pe-art)', lang, cls: `pe__art ${cls}` }); arts.push(p); return p.el; };
    const picsFor = (k) => {
      if (k === 0) return html('div', { class: 'pe__pics' }, pic('video'));
      if (k === 1) return html('div', { class: 'pe__pics' }, pic('robot'), pic('logbook', 'pe__art--2nd'));
      return html('div', { class: 'pe__pics' }, pic('logbook'), html('span', { class: 'pe__tick', html: spriteMarkup('tick', { size: 24 }) }));
    };

    const bars = [];
    const lanes = LANES.map((key, k) => {
      const label = html('span', { class: 'pe__lname' });
      const head = html('div', { class: 'pe__head' }, label);
      const rows = html('div', { class: 'pe__rows' });
      const items = MODELS.map((m) => {
        const b = bar({ max: MAX, value: 0, format: fmt.f3, tone: k === 2 ? 'fix' : '' });
        bars.push(b);
        const delta = html('span', { class: 'pe__delta', 'data-dir': 'none', style: 'opacity:0' });
        const nm = html('span', { class: 'pe__name' }, html('span', { class: `pe__hue pe__hue--${m.hue}`, 'aria-hidden': 'true' }), m.name);
        rows.append(html('div', { class: 'pe__row' }, html('div', { class: 'pe__who' }, nm), html('div', { class: 'pe__track' }, b.el), delta));
        return { m, b, delta };
      });
      const el = html('div', { class: 'pe__lane', 'data-on': 'false' }, picsFor(k), html('div', { class: 'pe__main' }, head, rows));
      body.append(el);
      return { key, el, label, rows, items };
    });

    // the chip owns its box from the first frame (fixed size); only its opacity changes
    const setDelta = (el, d, show = true) => {
      if (gsap) gsap.killTweensOf(el);
      const up = d > 0;
      el.dataset.dir = d === 0 ? 'none' : up ? 'up' : 'down';
      el.innerHTML = d === 0 ? '' : `<span class="pe__tri" aria-hidden="true"></span><span class="pe__dv keep-px" lang="en">${fmt.d3(d)}</span>`;
      el.style.opacity = show && d !== 0 ? '1' : '0';
    };
    const fadeIn = (el) => { if (gsap) gsap.to(el, { opacity: 1, duration: 0.35, ease: 'power2.out' }); else el.style.opacity = '1'; };

    const writeText = () => {
      const s = S();
      unit.textContent = s.unit;
      prost.innerHTML = `${s.prost} <span class="pe__lc keep-px" lang="en">RARP</span>`;
      rule.setLabel(s.rule);
      lanes.forEach((l, k) => { l.label.innerHTML = s.lanes[k] + (k === 0 ? ` <span class="pe__lunit">· ${s.unit}</span>` : ''); });
    };

    const dcs = [];
    const killAll = () => {
      dcs.splice(0).forEach((d) => d.kill());
      bars.forEach((b) => b.kill());
      if (gsap) { gsap.killTweensOf(wrap); lanes.forEach((l) => { gsap.killTweensOf(l.rows); l.items.forEach((it) => gsap.killTweensOf(it.delta)); }); }
    };

    const render = (i, { animate = false, from = null } = {}) => {
      step = i;
      f.setStep(i);
      writeText();
      killAll();
      const mo = animate && gsap && !rm;
      if (gsap) gsap.set(wrap, { opacity: 1 });
      if (animate && gsap && rm) crossfade(gsap, wrap);
      lanes.forEach((l, k) => {
        const on = k <= i;
        l.el.dataset.on = String(on);
        // a lane that appears on this step (forward) animates; every other lane is set
        const appearing = mo && on && (from == null ? k === 0 && i === 0 : k === i && from < i);
        l.items.forEach((it, n) => {
          const target = it.m[l.key];
          const d = k === 0 ? 0 : target - it.m.frames;
          if (!on) { it.b.set(0); setDelta(it.delta, 0); return; }
          if (appearing) {
            it.b.set(k === 0 ? 0 : it.m.frames);
            setDelta(it.delta, d, false);
            it.b.tweenTo(target, { gsap, animate: true, delay: 0.25 + n * 0.18, duration: 1.1 });
            if (d) dcs.push(gsap.delayedCall(1.2 + n * 0.18, () => fadeIn(it.delta)));
          } else { it.b.set(target); setDelta(it.delta, d); }
        });
      });
    };

    writeText();
    render(0);

    return {
      steps: STEPS,
      enter({ direction, step: s, immediate }) {
        const fromStart = !immediate && direction > 0 && s === 0 && gsap && !rm;
        render(s, fromStart ? { animate: true } : {});
      },
      goToStep(i, { immediate } = {}) {
        const near = !immediate && Math.abs(i - step) === 1;
        render(i, { animate: near, from: step });
      },
      leave() { render(step); },
      setLang(next) { lang = next; f.setLang(next); arts.forEach((p) => p.setLang(next)); render(step); },
      destroy() { killAll(); rule.kill(); f.destroy(); },
    };
  },
};
