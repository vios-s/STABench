// js/viz/pipeline.js: the test (paper Figure 1), redrawn step by step.
//
// What it explains: what goes into the AI model (a text log of the last 4
// steps + the last 8 video frames, plus the phase for gallbladder removal)
// and what must come out (the complete set of the next step's actions).
//
// How it works: every object is an absolutely positioned element with ONE
// state record {x, y, w, h, o, sc, r}. layout() returns, for any step, the
// target record of every object; render(i) tweens (or sets) each record to
// its target. So every step is a complete composition reachable from any
// other. Deck and phone (flow) have their own geometry; the code is shared.
//
// No layout movement: each object's layout box is fixed once (the largest
// size it ever has, see refs) and the record only drives transform (translate,
// scale) and opacity. Nothing already on screen reflows when something
// arrives. Containers that hold content and change size (the timeline tiles,
// the NEXT tile) are split: an empty shell that scales, and separate picture,
// text and "?" objects that only translate, scale uniformly and fade. From
// step 2 on the INPUT card has its final size, with the frames area shown as
// an empty dashed placeholder until step 3; later cards fade in at their place.
//
// The timeline is the spine of all five steps. Alone (step 1) it is large:
// four earlier-step tiles, each with the picture of the tool used and the
// action written under it; a strip of real video frames (t-8, t-7, ..., t-2,
// t-1); and the "?" tile for the step to come. From step 2 it shrinks to a
// strip while the cards arrive. The log in the INPUT card writes the same
// four actions down, in order. Nothing is drawn over a frame or a picture.
import { figure, html, svg, tripletChip, art, photo, word, crossfade, observe } from './kit.js';

const STEPS = 5;
const STRINGS = {
  en: {
    summary: 'Illustration of the test: the model reads the last 4 steps as text and the last 8 frames, and must list every action of the next step.',
    steps: [
      { title: 'Surgery is a chain of steps', text: 'Each tile is a stretch of video in which the same actions continue.' },
      { title: 'Memory: last 4 steps, as text', text: 'The actions of the 4 most recent steps go into the question as text.' },
      { title: 'Eyes: the last 8 frames', text: 'The 8 frames just before now go in too. For gallbladder removal, so does the current phase.' },
      { title: 'The model reads both', text: 'The AI model takes the log and the frames together.' },
      { title: 'Answer: every next action', text: 'It must list the whole set, which is then compared with what the surgeon really did.' },
    ],
    hist: 'Earlier steps', frames: 'Last 8 frames', next: 'Next step', nextShort: 'Next',
    input: 'Input', output: 'Output', model: 'AI model',
    secLog: 'Log of the last 4 steps', framesLab: '8 frames',
    sumLog: 'Log: 4 steps + 8 frames', phase: 'Phase: Calot triangle dissection', link: 'compared with what the surgeon did',
  },
  zh: {
    summary: '考题示意图：模型读入前 4 步的文字记录和最后 8 帧画面，要列出下一步的全部动作。',
    steps: [
      { title: '手术是一连串步骤', text: '每个格子是一段视频，期间进行的动作保持不变。' },
      { title: '记忆：前 4 步的文字记录', text: '最近 4 步的动作以文字形式放进题目。' },
      { title: '眼睛：最后 8 帧画面', text: '紧挨着此刻的 8 帧画面也放进去。胆囊切除还会附上当前所处的手术阶段。' },
      { title: '模型同时读两者', text: 'AI 模型把步骤记录和画面一起读进去。' },
      { title: '答案：下一步的全部动作', text: '它要列出整组动作，再与医生实际所做的对照。' },
    ],
    hist: '之前的步骤', frames: '最后 8 帧', next: '下一步', nextShort: '下一步',
    input: '输入', output: '输出', model: 'AI 模型',
    secLog: '最近 4 步的记录', framesLab: '8 帧',
    sumLog: '记录 4 步 + 画面 8 帧', phase: '阶段：Calot 三角解剖', link: '与医生实际所做的对照',
  },
};

// The four earlier steps (illustrative): tool, verb, target, tool picture.
// The log in the INPUT card writes exactly these down, in this order.
const HIST = [
  ['grasper', 'grasp', 'gallbladder', 'tool-grasper'],
  ['grasper', 'retract', 'gallbladder', 'tool-grasper'],
  ['hook', 'dissect', 'cystic duct', 'tool-hook'],
  ['grasper', 'retract', 'gallbladder', 'tool-grasper'],
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const R = (x, y, w = 0, h = 0, o = 1, sc = 1, r = 0) => ({ x, y, w, h, o, sc, r });
const hid = (x, y, w, h, sc = 1) => R(x, y, w, h, 0, sc);
const GLYPH = 76; // the "?" is laid out at this font size and only scaled
const LBLW = 100; // width of the NEXT label box (centred)

export default {
  init(root, ctx) {
    const gsap = ctx.gsap;
    const rm = ctx.reducedMotion;
    const flow = ctx.mode === 'flow';
    const f = figure(root, ctx, { strings: STRINGS, illustration: true, steps: STEPS });
    root.classList.add('pl');
    let lang = ctx.lang;
    let step = 0;
    let tl = null;
    let idle = null;
    let LAY = null;
    const S = () => STRINGS[lang] || STRINGS.en;
    const artRef = flow ? 72 : 104; // the earlier-step pictures are laid out at this size

    /* ---------------------------- objects ---------------------------- */
    const canvas = html('div', { class: `pl__canvas${flow ? ' is-phone' : ''}` });
    f.stage.append(canvas);
    const ov = svg('svg', { class: 'pl__ov', 'aria-hidden': 'true', focusable: 'false' });
    const linkPath = svg('path', { class: 'pl__link', fill: 'none', pathLength: 1000 });
    const linkEnd = svg('rect', { class: 'pl__linkend', width: 8, height: 8 });
    ov.append(linkPath, linkEnd);
    canvas.append(ov);

    const O = {};
    const add = (id, el, flags = {}) => {
      el.classList.add('pl__o');
      canvas.append(el);
      O[id] = { id, el, cur: R(0, 0, 0, 0, 0), ref: null, ...flags };
      return O[id];
    };
    const div = (cls, inner = '') => { const d = html('div', { class: cls }); if (inner) d.innerHTML = inner; return d; };

    add('axis', div('pl__axis'), { size: true });
    add('axh', div('pl__ah'));
    // earlier steps: an empty shell (scales), the tool picture (translates, scales
    // uniformly) and the action written under it (translates, fades)
    const hist = HIST.map((row, k) => add(`h${k}`, div('pl__hist'), { size: true }));
    const harts = HIST.map((row, k) => {
      const a = art(row[3], { size: artRef, lang, plate: 'auto', alt: '' });
      add(`ha${k}`, a.el);
      return a;
    });
    const htx = HIST.map((row, k) => add(`ht${k}`, div('pl__htx'), { size: true, row }));
    add('mk', div('pl__tell kv-num', '+2'), { size: true });
    // the last 8 frames: four real frames (t-8, t-7, t-2, t-1) around an ellipsis
    const strip = [0, 1, 2, 3].map((k) => {
      const p = photo(k, { lang, width: '100%' });
      const o = add(`f${k}`, div('pl__tfr'), { size: true, ph: p });
      o.el.append(p.el);
      return o;
    });
    add('tell', div('pl__tell kv-num', '\u2026'), { size: true });
    const nx = add('nx', div('pl__next'), { size: true });
    const nq = add('nq', div('pl__nq pixel keep-px', '?'), { size: true });
    nq.el.lang = 'en';
    const nl = add('nl', div('pl__nl'), { size: true });
    add('lbHist', div('pl__lbl'));
    add('lbF0', div('pl__lbl pl__mark kv-num', 't\u22128'));
    add('lbFc', div('pl__lbl'));
    add('lbF1', div('pl__lbl pl__mark kv-num', 't\u22121'));
    const inCard = add('inCard', div('pl__card'), { size: true });
    const tabIn = add('tabIn', div('pl__tab kv-label'));
    const bookArt = art('logbook', { size: 72, lang, plate: 'auto' });
    add('lbk', bookArt.el);
    add('secLog', div('kv-label pl__sec'), { wonly: true });
    add('dv1', div('pl__dv'), { size: true });
    const lns = HIST.map((row, k) => add(`l${k}`, div('pl__ln'), { row }));
    // card frames: the first and the last of the 8 (lc-1 and lc-4 of the paper's Fig. 1);
    // until step 3 their place is an empty dashed slot
    const photos = [photo(0, { lang, width: '100%' }), photo(3, { lang, width: '100%' })];
    photos.forEach((p, k) => add(`p${k}`, div('pl__pf'), { size: true }).el.append(p.el));
    add('s0', div('pl__pslot'), { size: true });
    add('s1', div('pl__pslot'), { size: true });
    add('pell', div('pl__ell', '\u2026'), { wonly: true });
    add('tlab', div('pl__lbl pl__lbl--between', '<span class="pl__mark kv-num" lang="en">t\u22128</span><span class="pl__lt"></span><span class="pl__mark kv-num" lang="en">t\u22121</span>'), { wonly: true });
    add('ph', div('pl__phase'), { size: true });
    add('sum', div('pl__sum'));
    const robotArt = art('robot', { size: flow ? 64 : 96, lang, plate: 'auto' });
    const mdl = add('mdl', div('pl__mdl'), { size: true });
    mdl.el.append(robotArt.el);
    mdl.el.append(html('span', { class: 'pl__mt' }, html('b', { class: 'pl__mn' }), html('i', { class: 'pl__mv', lang: 'en' }, 'VLM')));
    add('a1', div('pl__arr'), { size: true });
    add('a2', div('pl__arr'), { size: true });
    add('ah1', div('pl__ah pl__ah--a'));
    add('ah2', div('pl__ah pl__ah--a'));
    add('pk1', div('pl__pk'));
    add('pk2', div('pl__pk'));
    const outCard = add('outCard', div('pl__card pl__card--out'), { size: true });
    const tabOut = add('tabOut', div('pl__tab pl__tab--out kv-label'));
    add('ob0', div('pl__brace pixel keep-px', '{'));
    add('ob1', div('pl__brace pixel keep-px', '}'));
    const chipDefs = [['grasper', 'grasp', 'gallbladder'], ['irrigator', 'aspirate', 'fluid']];
    const chips = chipDefs.map((d, k) => {
      const c = tripletChip({ tool: d[0], verb: d[1], target: d[2], lang, size: 'sm' });
      add(`oc${k}`, c.el);
      return c;
    });
    add('pen', div('pl__pen'));
    O.pen.el.append(html('span', { class: 'pl__pent' }));

    /* ---------------------------- text ---------------------------- */
    const triple = (row) => row.slice(0, 3).map((k) => word(k, lang));
    const writeLines = () => {
      lns.forEach((o) => {
        const [a, b, c] = triple(o.row);
        o.el.innerHTML = `<span class="pl__br">{</span><span class="pl__t1">${a}</span><span class="pl__br">, </span><span class="pl__t2">${b}</span><span class="pl__br">, </span><span class="pl__t3">${c}</span><span class="pl__br">}</span>`;
      });
      htx.forEach((o) => {
        const [a, b, c] = triple(o.row);
        o.el.innerHTML = `<span class="pl__t1">${a}</span><span class="pl__t2">${b}</span><span class="pl__t3">${c}</span>`;
      });
    };
    const nextText = (i) => (flow && i >= 1 ? S().nextShort : S().next);
    const writeText = () => {
      const s = S();
      root.setAttribute('aria-label', s.summary);
      O.lbHist.el.textContent = s.hist;
      O.lbFc.el.textContent = s.frames;
      O.tlab.el.querySelector('.pl__lt').textContent = s.framesLab;
      nl.el.textContent = nextText(step);
      tabIn.el.textContent = s.input;
      tabOut.el.textContent = s.output;
      O.secLog.el.textContent = s.secLog;
      O.ph.el.textContent = s.phase;
      O.sum.el.textContent = s.sumLog;
      mdl.el.querySelector('.pl__mn').textContent = s.model;
      O.pen.el.querySelector('.pl__pent').textContent = s.link;
      writeLines();
      chips.forEach((c) => { c.setState('plain'); c.setLang(lang); });
      photos.forEach((p) => p.setLang(lang));
      strip.forEach((o) => o.ph.setLang(lang));
      harts.forEach((a) => a.setLang(lang));
      bookArt.setLang(lang);
      robotArt.setLang(lang);
    };

    /* ---------------------------- apply ---------------------------- */
    // transform and opacity only: the layout box of every object is fixed
    const apply = (o) => {
      const c = o.cur;
      const s = o.el.style;
      let t = `translate(${c.x}px,${c.y}px)`;
      if (c.r) t += ` rotate(${c.r}deg)`;
      let sx = c.sc;
      let sy = c.sc;
      if (o.size && o.ref) {
        sx *= o.ref.w ? c.w / o.ref.w : 1;
        sy *= o.ref.h ? c.h / o.ref.h : 1;
      }
      if (sx !== 1 || sy !== 1) t += ` scale(${sx},${sy})`;
      s.transform = t;
      s.opacity = c.o;
      s.visibility = c.o < 0.01 ? 'hidden' : 'visible';
    };
    const st = { link: 0 };
    const applyLink = () => {
      const p = clamp(st.link, 0, 1);
      linkPath.setAttribute('stroke-dasharray', `${p * 1000} 1000`);
      linkPath.style.opacity = p > 0.001 ? 1 : 0;
      const e = LAY?.linkEnd;
      if (e) {
        linkEnd.setAttribute('x', e.x - 4);
        linkEnd.setAttribute('y', e.y - 4);
        linkEnd.style.opacity = p > 0.98 ? 1 : 0;
      }
    };

    /* ---------------------------- layout ---------------------------- */
    const measureW = (o) => o.el.offsetWidth || 0;

    const layout = () => {
      const r = f.stage.getBoundingClientRect();
      // 6px / 4px kept free at the right and bottom for the hard shadows
      const W = Math.max(1, Math.round(r.width) - 6);
      const H = Math.max(1, Math.round(r.height) - 4);
      return flow ? layoutPhone(W, H) : layoutLand(W, H);
    };

    // the "?" tile content: glyph and label, centred in the tile at its current size
    const nextParts = (m, tx, ty, tw, th, gs) => {
      const sc = gs / GLYPH;
      const cx = tx + tw / 2;
      const top = ty + th / 2 - (gs + 2 + 17) / 2;
      m.nq = R(cx - (60 * sc) / 2, top, 60, GLYPH, 1, sc);
      m.nl = R(cx - LBLW / 2, top + gs + 2, LBLW, 17);
    };

    function layoutLand(W, H) {
      const s = clamp(Math.min(W / 1090, H / 268), 1, 1.75);
      const DW = W / s;
      const DH = H / s;
      const extra = Math.max(0, DH - 264);
      const cT = 68; // compact timeline tile height
      const outW = Math.round(DW * 0.3);
      const outX = Math.round(DW - outW);
      const cardTop = 104 + Math.round(extra * 0.12);
      const cardH = Math.round(DH - cardTop);
      const mdlW = 112;
      const arrW = 26;
      const mdlX = outX - arrW - mdlW;
      const inW = mdlX - arrW;
      const colAw = 226;
      const colBx = 12 + colAw + 14;
      const fw = Math.floor(clamp((inW - colBx - 12 - 30) / 2, 150, 200));
      const fh = Math.round((fw * 9) / 16);
      const blockH = fh + 4 + 16 + 6 + 26;
      const fy = cardTop + Math.max(10, Math.round((cardH - blockH) / 2));
      const tlabY = fy + fh + 4;
      const phY = tlabY + 22;
      const blkW = 2 * fw + 30;
      const rowH = Math.floor(clamp((cardH - 84 - 4) / 4, 18, 30));
      const lnSc = 12 / 15;
      const midY = cardTop + Math.round(cardH / 2);
      const mdlH = Math.min(cardH - 12, 140);
      const chipW = Math.max(measureW(O.oc0), measureW(O.oc1)) || 200;
      const chipBlockW = chipW + 8 + 24;
      const chipX = outX + Math.round((outW - chipBlockW) / 2) + 24;
      const chipY = cardTop + Math.round((cardH - 64) / 2) + 4;
      const penW = measureW(O.pen) || 230;
      const lcx = outX + Math.round(outW / 2);
      const lw = (id) => measureW(O[id]) || 0;
      // big timeline (step 1)
      const BG = { tw: 110, tg: 6, fw: 104, ell: 24, fg: 4, nxw: 140 };
      const bth = clamp(Math.round(DH * 0.78), 200, 250);
      const bHistW = 4 * BG.tw + 3 * BG.tg;
      const bFrW = 4 * BG.fw + BG.ell + 4 * BG.fg;
      const bGap = Math.max(8, Math.floor((DW - bHistW - bFrW - BG.nxw) / 2));
      // compact timeline (steps 2 to 5)
      const CG = { tw: 70, tg: 6, fw: 96, ell: 24, fg: 4 };
      const cHistW = 4 * CG.tw + 3 * CG.tg;
      const cFrW = 4 * CG.fw + CG.ell + 4 * CG.fg;
      const cFx = outX - 8 - cFrW;

      const tlRects = (big) => {
        const m = {};
        const th = big ? bth : cT;
        const oy = big ? Math.max(0, Math.round((DH - (bth + 36)) / 2)) : 0;
        const ay = oy + th + (big ? 8 : 4);
        const ly = ay + 8;
        const g = big ? BG : CG;
        const axW = big ? DW - 2 : outX - 6;
        m.axis = R(0, ay, axW, 2);
        m.axh = R(axW - 8, ay - 5, 0, 0);
        const A = big ? 104 : 64;
        hist.forEach((o, k) => {
          const tx = k * (g.tw + g.tg);
          m[o.id] = R(tx, oy, g.tw, th);
          m[`ha${k}`] = R(tx + (g.tw - A) / 2, big ? oy + 12 : oy + (th - A) / 2, 0, 0, 1, A / artRef);
          m[`ht${k}`] = R(tx, oy + (big ? th - 70 : 4), BG.tw, 60, big ? 1 : 0);
        });
        m.mk = hid(0, oy, 18, th);
        const fx = big ? bHistW + bGap : cFx;
        const fwv = g.fw;
        const fhv = Math.round((fwv * 9) / 16);
        const fyv = oy + Math.round((th - fhv) / 2);
        const step4 = fwv + g.fg;
        m.f0 = R(fx, fyv, fwv, fhv);
        m.f1 = R(fx + step4, fyv, fwv, fhv);
        m.tell = R(fx + 2 * step4, fyv, g.ell, fhv);
        m.f2 = R(fx + 2 * step4 + g.ell + g.fg, fyv, fwv, fhv);
        m.f3 = R(fx + 3 * step4 + g.ell + g.fg, fyv, fwv, fhv);
        const nxX = big ? DW - BG.nxw : outX;
        const nxW = big ? BG.nxw : outW;
        m.nx = R(nxX, oy, nxW, th);
        nextParts(m, nxX, oy, nxW, th, clamp(Math.round(th * 0.42), 26, 76));
        const frW = big ? bFrW : cFrW;
        m.lbHist = R(0, ly, 0, 0);
        m.lbF0 = R(fx, ly, 0, 0);
        m.lbFc = R(fx + frW / 2 - lw('lbFc') / 2, ly, 0, 0);
        m.lbF1 = R(fx + frW - lw('lbF1'), ly, 0, 0);
        m._oy = oy;
        return m;
      };
      const T = (i) => {
        const m = tlRects(i === 0);
        const oy = m._oy;
        const th = i === 0 ? bth : cT;
        const f0 = m.f0;
        const f3 = m.f3;
        const on = i >= 1;
        // the INPUT card has its final size from the step it first appears
        m.inCard = on ? R(0, cardTop, inW, cardH) : hid(0, cardTop + 12, inW, cardH);
        m.tabIn = on ? R(96, cardTop - 13, 0, 0) : hid(96, cardTop - 1);
        m.lbk = on ? R(12, cardTop + 8, 72, 72) : hid(12, cardTop + 18, 72, 72);
        m.secLog = on ? R(94, cardTop + 12, colAw - 82) : hid(94, cardTop + 22, colAw - 82);
        m.dv1 = on ? R(colBx - 8, cardTop + 10, 2, cardH - 20) : hid(colBx - 8, cardTop + 10, 2, cardH - 20);
        lns.forEach((o, k) => {
          const h = m[`h${k}`];
          m[o.id] = on
            ? R(12, cardTop + 84 + k * rowH + Math.round((rowH - 16) / 2), 0, 0, 1, lnSc)
            : R(h.x + 6, oy + th - 40 + k * 4, 0, 0, 0, 0.35);
        });
        // frames area: dashed slots at step 2, the real frames fade in at step 3
        const p0 = [colBx, fy, fw, fh];
        const p1 = [colBx + fw + 30, fy, fw, fh];
        const slot = (a, o) => R(a[0], a[1] + (o ? 0 : 8), a[2], a[3], o);
        m.s0 = slot(p0, i === 1 ? 1 : 0);
        m.s1 = slot(p1, i === 1 ? 1 : 0);
        m.p0 = slot(p0, i >= 2 ? 1 : 0);
        m.p1 = slot(p1, i >= 2 ? 1 : 0);
        m.pell = R(colBx + fw, fy + Math.round(fh / 2) - 14, 30, 0, i >= 2 ? 1 : i === 1 ? 0.5 : 0);
        m.tlab = R(colBx, tlabY + (on ? 0 : 8), blkW, 0, i >= 2 ? 1 : i === 1 ? 0.5 : 0);
        m.ph = R(colBx, phY + (i >= 2 ? 0 : 8), blkW, 26, i >= 2 ? 1 : 0);
        m.sum = hid(0, 0);
        m.mdl = i >= 3 ? R(mdlX, midY - mdlH / 2, mdlW, mdlH) : hid(mdlX, midY - mdlH / 2 + 10, mdlW, mdlH);
        m.a1 = R(inW + 4, midY - 1, arrW - 8, 2, i >= 3 ? 1 : 0);
        m.a2 = R(mdlX + mdlW + 4, midY - 1, arrW - 8, 2, i >= 4 ? 1 : 0);
        if (i < 3) m.a1.w = 0;
        if (i < 4) m.a2.w = 0;
        m.ah1 = R(m.a1.x + arrW - 8 - 8, midY - 6, 0, 0, m.a1.o);
        m.ah2 = R(m.a2.x + arrW - 8 - 8, midY - 6, 0, 0, m.a2.o);
        m.pk1 = R(0, 0, 0, 0, 0);
        m.pk2 = R(0, 0, 0, 0, 0);
        m.outCard = i >= 4 ? R(outX, cardTop, outW, cardH) : hid(outX, cardTop + 12, outW, cardH);
        m.tabOut = i >= 4 ? R(outX + 10, cardTop - 13, 0, 0) : hid(outX + 10, cardTop - 1);
        m.ob0 = i >= 4 ? R(chipX - 24, chipY + 8, 0, 0) : hid(chipX - 24, chipY + 14);
        m.ob1 = i >= 4 ? R(chipX + chipW + 8, chipY + 8, 0, 0) : hid(chipX + chipW + 8, chipY + 14);
        m.oc0 = i >= 4 ? R(chipX, chipY, 0, 0) : hid(chipX, chipY + 10);
        m.oc1 = i >= 4 ? R(chipX, chipY + 36, 0, 0) : hid(chipX, chipY + 46);
        const penX = Math.round(DW - penW - 6);
        m.pen = i >= 4 ? R(penX, cardTop - 31, 0, 0) : hid(penX, cardTop - 21);
        return m;
      };
      const packets = (i) => {
        const out = [];
        if (i >= 3) out.push({ id: 'pk1', x1: inW + 4, y1: midY, x2: mdlX - 6, y2: midY });
        if (i >= 4) out.push({ id: 'pk2', x1: mdlX + mdlW + 4, y1: midY, x2: outX - 6, y2: midY });
        return out;
      };
      return { s, DW, DH, T, packets, linkD: `M${lcx} ${cardTop} V${cT + 4}`, linkEnd: { x: lcx, y: cT + 4 } };
    }

    function layoutPhone(W, H) {
      const DW = W;
      const DH = H;
      const cT = 68;
      // ---- big timeline (step 1): earlier steps, frames, next, stacked ----
      const mkW = 18;
      const tx0 = mkW + 6;
      const bw = Math.floor((W - tx0 - 6) / 2);
      const bhH = 150;
      const bfw = bw;
      const bfh = Math.round((bfw * 9) / 16);
      const nxH = 56;
      const labH = 16;
      const used = labH + 4 + bhH + labH + 4 + bfh + nxH;
      const gap = clamp((H - used) / 3, 8, 26);
      const top = Math.max(0, Math.round((H - (used + 2 * gap)) / 2));
      const yLH = top;
      const yH = yLH + labH + 4;
      const yLF = yH + bhH + gap;
      const yF = yLF + labH + 4;
      const yN = yF + bfh + gap;
      // ---- compact timeline (steps 2 to 5) ----
      const cw = 68;
      const cx2 = tx0;
      const cx3 = cx2 + cw + 6;
      const cNx = cx3 + cw + 6;
      const cNw = W - cNx;
      const cAxisY = cT + 4;
      const tlBottom = cAxisY + 2 + 4 + labH;
      const cardTop = tlBottom + 16;

      const pad = 8;
      const fw = Math.floor((W - 2 * pad - 16) / 2);
      const fh = Math.round((fw * 9) / 16);
      const Wb = W - 34;
      const penPx = clamp(W - 14 - 178 - 8, 80, 150);
      O.pen.el.style.width = `${penPx}px`;
      const lineX = W - 12;
      const rowH2 = 19;
      const sc2 = 0.84;
      const logY2 = cardTop + 26;
      const phoY = logY2 + 4 * rowH2 + 6;
      const tlabY = phoY + fh + 4;
      const phY = tlabY + 20;
      const card2H = phY + 26 + 8 - cardTop;
      const inY5 = cardTop;
      const inH5 = 40;
      const mdlB = { w: 178, h: 84 };
      const mdl5 = { x: 0, y: inY5 + inH5 + 12 };
      const out5Y = mdl5.y + mdlB.h + 12;
      const out5H = Math.min(104, Math.max(90, H - out5Y - 2));
      const inY4 = cardTop;
      const inH4 = 40;
      const a1Len4 = Math.round(clamp((H - inY4 - inH4 - mdlB.h) / 2 - 16, 24, 70));
      const mdl4 = { x: Math.round((W - mdlB.w) / 2), y: inY4 + inH4 + a1Len4 + 6 };
      const tabOutW = measureW(O.tabOut) || 60;

      const timeline = (big) => {
        const m = {};
        const A = big ? 72 : 64;
        const tile = (k, x, y, w, h, on) => {
          m[`h${k}`] = on ? R(x, y, w, h) : hid(x, y, w, h);
          m[`ha${k}`] = R(x + (w - A) / 2, big ? y + 12 : y + (h - A) / 2, 0, 0, on ? 1 : 0, A / artRef);
          m[`ht${k}`] = R(x, big ? y + h - 61 : y + 4, bw, 51, on && big ? 1 : 0);
        };
        if (big) {
          m.axis = hid(0, cAxisY, 168, 2);
          m.axh = hid(160, cAxisY - 5);
          tile(0, tx0, yH, bw, bhH, false);
          tile(1, tx0, yH, bw, bhH, false);
          tile(2, tx0, yH, bw, bhH, true);
          tile(3, tx0 + bw + 6, yH, bw, bhH, true);
          m.mk = R(0, yH + Math.round((bhH - cT) / 2), mkW, cT);
          m.f0 = hid(tx0, yF, bfw, bfh);
          m.f1 = hid(tx0, yF, bfw, bfh);
          m.tell = R(0, yF, mkW, bfh);
          m.f2 = R(tx0, yF, bfw, bfh);
          m.f3 = R(tx0 + bfw + 6, yF, bfw, bfh);
          m.nx = R(0, yN, W, nxH);
          nextParts(m, 0, yN, W, nxH, 26);
          m.lbHist = R(0, yLH);
          m.lbF0 = hid(0, yLF);
          m.lbFc = R(0, yLF);
          m.lbF1 = hid(0, yLF);
        } else {
          m.axis = R(0, cAxisY, 168, 2);
          m.axh = R(160, cAxisY - 5);
          tile(0, tx0, 0, bw, bhH, false);
          tile(1, tx0, 0, bw, bhH, false);
          tile(2, cx2, 0, cw, cT, true);
          tile(3, cx3, 0, cw, cT, true);
          m.mk = R(0, 0, mkW, cT);
          m.f0 = hid(cx2, 0, bfw, bfh);
          m.f1 = hid(cx2, 0, bfw, bfh);
          m.tell = hid(0, 0, mkW, bfh);
          m.f2 = hid(cx2, 0, bfw, bfh);
          m.f3 = hid(cx3, 0, bfw, bfh);
          m.nx = R(cNx, 0, cNw, cT);
          nextParts(m, cNx, 0, cNw, cT, 28);
          m.lbHist = R(0, cAxisY + 8);
          m.lbF0 = hid(0, cAxisY + 8);
          m.lbFc = hid(0, cAxisY + 8);
          m.lbF1 = hid(0, cAxisY + 8);
        }
        return m;
      };

      const T = (i) => {
        const m = timeline(i === 0);
        const early = i === 1 || i === 2; // card with log and frames area
        m.inCard = early ? R(0, cardTop, W, card2H) : i >= 3 ? R(0, i === 3 ? inY4 : inY5, i === 3 ? W : Wb, i === 3 ? inH4 : inH5) : hid(0, cardTop + 10, W, card2H);
        m.tabIn = i >= 1 ? R(10, cardTop - 13) : hid(10, cardTop - 3);
        m.lbk = hid(10, cardTop + 18, 72, 72);
        m.secLog = i >= 1 && early ? R(pad + 2, cardTop + 8, W - 2 * pad) : hid(pad + 2, cardTop + 12, W - 2 * pad);
        m.dv1 = hid(0, 0, 2, 2);
        lns.forEach((o, k) => {
          m[o.id] = R(pad + 2, logY2 + k * rowH2 + 1, 0, 0, early ? 1 : 0, sc2);
          if (i === 0) m[o.id].y = cardTop + 10;
        });
        const p0 = [pad, phoY, fw, fh];
        const p1 = [W - pad - fw, phoY, fw, fh];
        const slot = (a, o) => R(a[0], a[1] + (o ? 0 : 6), a[2], a[3], o);
        m.s0 = slot(p0, i === 1 ? 1 : 0);
        m.s1 = slot(p1, i === 1 ? 1 : 0);
        m.p0 = slot(p0, i === 2 ? 1 : 0);
        m.p1 = slot(p1, i === 2 ? 1 : 0);
        m.pell = R(W / 2 - 8, phoY + Math.round(fh / 2) - 14, 16, 0, i === 2 ? 1 : i === 1 ? 0.5 : 0);
        m.tlab = R(pad, tlabY + (early ? 0 : 6), W - 2 * pad, 0, i === 2 ? 1 : i === 1 ? 0.5 : 0);
        m.ph = R(pad, phY + (i === 2 ? 0 : 6), W - 2 * pad, 26, i === 2 ? 1 : 0);
        const inYs = i === 3 ? inY4 : inY5;
        const inHs = i === 3 ? inH4 : inH5;
        const wIn = i === 3 ? W : Wb;
        m.sum = i >= 3 ? R(12, inYs + Math.round((inHs - 20) / 2)) : hid(12, inY4 + 12);
        m.mdl = i === 3 ? R(mdl4.x, mdl4.y, mdlB.w, mdlB.h) : i === 4 ? R(mdl5.x, mdl5.y, mdlB.w, mdlB.h) : hid(mdl4.x, mdl4.y + 8, mdlB.w, mdlB.h);
        m.a1 = i === 3 ? R(Math.round(W / 2), inY4 + inH4 + 4, a1Len4, 2, 1, 1, 90) : i === 4 ? R(75, inY5 + inH5 + 2, 12, 2, 1, 1, 90) : R(Math.round(W / 2), inY4 + inH4 + 4, 0, 2, 0, 1, 90);
        m.a2 = i === 4 ? R(75, mdl5.y + mdlB.h + 2, 12, 2, 1, 1, 90) : R(75, mdl5.y + mdlB.h + 2, 0, 2, 0, 1, 90);
        const hd = (a) => R(a.x + 5, a.y + a.w - 8, 0, 0, a.o, 1, 90);
        m.ah1 = hd(m.a1);
        m.ah2 = hd(m.a2);
        m.pk1 = R(0, 0, 0, 0, 0);
        m.pk2 = R(0, 0, 0, 0, 0);
        m.outCard = i === 4 ? R(0, out5Y, Wb, out5H) : hid(0, out5Y + 10, Wb, out5H);
        m.tabOut = i === 4 ? R(Wb - 10 - tabOutW, out5Y - 13) : hid(Wb - 10 - tabOutW, out5Y - 3);
        if (i === 4) {
          const chipW = Math.max(measureW(O.oc0), measureW(O.oc1)) || 190;
          const cy = out5Y + 24 + Math.round((out5H - 24 - 64) / 2);
          const cx = Math.max(26, Math.round((Wb - chipW) / 2));
          m.oc0 = R(cx, cy, 0, 0);
          m.oc1 = R(cx, cy + 36, 0, 0);
          m.ob0 = R(cx - 18, cy + 8, 0, 0);
          m.ob1 = R(cx + chipW + 4, cy + 8, 0, 0);
          m.pen = R(lineX - 3 - penPx, mdl5.y + 4, 0, 0);
        } else {
          m.oc0 = hid(26, out5Y + 40);
          m.oc1 = hid(26, out5Y + 76);
          m.ob0 = hid(8, out5Y + 40);
          m.ob1 = hid(200, out5Y + 40);
          m.pen = hid(W - 14 - penPx, mdl5.y);
        }
        void wIn;
        return m;
      };
      const out5Mid = out5Y + Math.round(out5H / 2);
      const packets = (i) => {
        const out = [];
        if (i === 3) out.push({ id: 'pk1', x1: Math.round(W / 2), y1: inY4 + inH4 + 4, x2: Math.round(W / 2), y2: inY4 + inH4 + 4 + a1Len4 });
        if (i === 4) {
          out.push({ id: 'pk1', x1: 75, y1: inY5 + inH5 + 2, x2: 75, y2: inY5 + inH5 + 14 });
          out.push({ id: 'pk2', x1: 75, y1: mdl5.y + mdlB.h + 2, x2: 75, y2: mdl5.y + mdlB.h + 14 });
        }
        return out;
      };
      return { s: 1, DW, DH, T, packets, linkD: `M${Wb} ${out5Mid} H${lineX} V${cT + 4}`, linkEnd: { x: lineX, y: cT + 4 } };
    }

    /* ---------------------------- state ---------------------------- */
    const setClasses = (i) => {
      hist.forEach((o) => o.el.classList.toggle('is-lit', i >= 1));
      strip.forEach((o) => o.el.classList.toggle('is-lit', i >= 2));
      const lit = i >= 4;
      [nx, nq, nl].forEach((o) => o.el.classList.toggle('is-lit', lit));
      nl.el.textContent = nextText(i);
      root.dataset.step = String(i);
    };
    const buildLayout = () => {
      LAY = layout();
      canvas.style.width = `${LAY.DW}px`;
      canvas.style.height = `${LAY.DH}px`;
      canvas.style.transform = LAY.s !== 1 ? `scale(${LAY.s})` : '';
      ov.setAttribute('width', LAY.DW);
      ov.setAttribute('height', LAY.DH);
      linkPath.setAttribute('d', LAY.linkD);
      // fix every layout box once: the largest size an object ever has
      const Ts = [0, 1, 2, 3, 4].map((i) => LAY.T(i));
      Object.keys(O).forEach((id) => {
        const o = O[id];
        if (!o.size && !o.wonly) return;
        let w = 0;
        let h = 0;
        Ts.forEach((T) => { const t = T[id]; if (t) { w = Math.max(w, t.w || 0); h = Math.max(h, t.h || 0); } });
        o.ref = { w, h };
        o.el.style.width = `${w}px`;
        if (o.size) o.el.style.height = `${h}px`;
      });
      // art boxes keep their layout size; only transforms change
      harts.forEach((a) => a.setSize(artRef));
    };
    const settle = (i) => {
      const T = LAY.T(i);
      Object.keys(O).forEach((id) => { if (T[id]) Object.assign(O[id].cur, T[id]); apply(O[id]); });
      st.link = i >= 4 ? 1 : 0;
      applyLink();
    };

    const DELAY = {
      1: { inCard: 0.15, tabIn: 0.2, lbk: 0.3, secLog: 0.35, dv1: 0.35, l0: 0.45, l1: 0.57, l2: 0.69, l3: 0.81, s0: 0.5, s1: 0.6, pell: 0.7, tlab: 0.7 },
      2: { p0: 0.2, p1: 0.35, pell: 0.5, tlab: 0.5, ph: 0.7 },
      3: { mdl: 0.1, a1: 0.45, ah1: 0.9 },
      4: { a2: 0, ah2: 0.45, outCard: 0.35, tabOut: 0.4, ob0: 0.6, ob1: 0.6, oc0: 0.65, oc1: 0.9, pen: 1.4 },
    };

    const goal = (t) => ({ x: t.x, y: t.y, w: t.w, h: t.h, o: t.o, sc: t.sc, r: t.r });

    const play = (i, prev) => {
      const fwd = i > prev;
      const T = LAY.T(i);
      const Tp = LAY.T(prev);
      const dl = fwd ? (DELAY[i] || {}) : {};
      tl = gsap.timeline();
      Object.keys(O).forEach((id) => {
        const o = O[id];
        const t = T[id];
        if (!t) return;
        if (o.cur.o < 0.01 && t.o > 0.01) { Object.assign(o.cur, Tp[id]); apply(o); }
        tl.to(o.cur, {
          ...goal(t),
          duration: fwd ? (id.startsWith('a') && id.length === 2 ? 0.6 : (i === 1 ? 1.0 : 0.85)) : (prev === 1 || i === 0 ? 0.8 : 0.55),
          ease: 'power3.out',
          onUpdate: () => apply(o),
        }, dl[id] || 0);
      });
      const link = (i >= 4);
      tl.to(st, { link: link ? 1 : 0, duration: link ? 0.8 : 0.4, ease: 'power3.out', onUpdate: applyLink }, link && fwd ? (DELAY[4].pen - 0.5) : 0);
      if (i >= 4 && fwd) {
        [nx, nq, nl].forEach((o) => o.el.classList.remove('is-lit'));
        tl.call(() => [nx, nq, nl].forEach((o) => o.el.classList.add('is-lit')), null, 1.5);
      }
      return tl;
    };

    const intro = () => {
      const T = LAY.T(0);
      tl = gsap.timeline();
      Object.keys(O).forEach((id) => {
        const o = O[id];
        const t = T[id];
        if (!t) return;
        if (t.o < 0.01) { Object.assign(o.cur, t); apply(o); return; }
        Object.assign(o.cur, t, { o: 0, y: t.y + (id === 'axis' || id === 'axh' ? 0 : 8), w: id === 'axis' ? 0 : t.w });
        apply(o);
        let d = 0.1;
        const m = /^(h|f|ha|ht)(\d)$/.exec(id);
        if (id === 'axis' || id === 'axh') d = 0;
        else if (m) d = (m[1][0] === 'h' ? 0.25 : 0.7) + Number(m[2]) * 0.1;
        else if (id === 'nx' || id === 'nq' || id === 'nl') d = 1.3;
        else if (id.startsWith('lb') || id === 'tell' || id === 'mk') d = 0.9;
        tl.to(o.cur, { ...goal(t), duration: id === 'axis' ? 1.1 : 0.7, ease: 'power3.out', onUpdate: () => apply(o) }, d);
      });
      st.link = 0;
      applyLink();
    };

    const render = (i, { animate = false, mode: how = 'step' } = {}) => {
      const prev = step;
      step = i;
      f.setStep(i);
      tl?.kill();
      tl = null;
      if (gsap) gsap.set(canvas, { opacity: 1 });
      setClasses(i);
      if (!gsap || !animate) { settle(i); return; }
      if (rm) { settle(i); tl = crossfade(gsap, canvas); return; }
      if (how === 'intro') { intro(); return; }
      if (Math.abs(i - prev) !== 1) { settle(i); return; }
      play(i, prev);
    };

    /* ---------------------------- idle ---------------------------- */
    const pk = { q: 0 };
    const applyPk = () => {
      (LAY?.packets(step) || []).forEach((p) => {
        const o = O[p.id];
        const q = pk.q;
        o.cur.x = p.x1 + (p.x2 - p.x1) * q - 4;
        o.cur.y = p.y1 + (p.y2 - p.y1) * q - 4;
        o.cur.o = q > 0.02 && q < 0.98 ? 1 : 0;
        apply(o);
      });
    };
    const stopIdle = () => {
      idle?.kill();
      idle = null;
      O.pk1.cur.o = 0; apply(O.pk1);
      O.pk2.cur.o = 0; apply(O.pk2);
    };
    const startIdle = () => {
      stopIdle();
      if (!gsap || rm || flow || step < 3) return;
      pk.q = 0;
      idle = gsap.to(pk, { q: 1, duration: 1.5, ease: 'power2.inOut', repeat: -1, repeatDelay: 1.1, onUpdate: applyPk });
    };

    /* ---------------------------- init ---------------------------- */
    writeText();
    buildLayout();
    render(0);
    const relayout = () => {
      const r = f.stage.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const keep = idle != null;
      stopIdle();
      tl?.kill();
      tl = null;
      if (gsap) gsap.set(canvas, { opacity: 1 });
      buildLayout();
      settle(step);
      if (keep) startIdle();
    };
    const stopObs = observe(f.stage, relayout);

    return {
      steps: STEPS,
      enter({ direction, step: s, immediate }) {
        stopIdle();
        buildLayout();
        if (!immediate && direction > 0 && s === 0 && gsap && !rm) { step = 0; render(0, { animate: true, mode: 'intro' }); } else render(s, { animate: false });
        startIdle();
      },
      goToStep(i, { immediate } = {}) {
        stopIdle();
        render(i, { animate: !immediate });
        if (tl && !rm) tl.eventCallback('onComplete', startIdle); else startIdle();
      },
      leave() { stopIdle(); tl?.progress(1); },
      setLang(next) {
        lang = next;
        f.setLang(next);
        writeText();
        stopIdle();
        tl?.kill();
        tl = null;
        buildLayout();
        settle(step);
        setClasses(step);
      },
      destroy() { stopIdle(); tl?.kill(); stopObs?.(); f.destroy(); },
    };
  },
};
