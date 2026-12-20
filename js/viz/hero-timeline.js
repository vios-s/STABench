// js/viz/hero-timeline.js: the question in one picture.
//
// What it explains: the first thing a visitor sees. An operating theatre
// (picture), the latest video frames (real frames, in time order), and a big
// NEXT tile: a "?" that, every few seconds, resolves into the action
// "grasper, retract, gallbladder" with the grasper picture, then resets.
//
// One step. The idle loop (deck, full motion) is a single gsap timeline that
// drives ONE state record, st = { p, r }: p = how many latest frames have
// lit up (0..1), r = how far the "?" has resolved into the action. Reduced
// motion and flow mode show the settled composition (the "?") and no loop.
// Nothing is ever drawn over a frame or a picture.
import { figure, html, spriteMarkup, tripletChip, art, photo, observe } from './kit.js';

const STEPS = 1;
const STRINGS = {
  en: {
    summary: 'Illustration: an operating theatre, the latest video frames from the operation, and a question mark for the next step that, every few seconds, turns into an example action: grasper, retract, gallbladder.',
    steps: [{ title: '', text: '' }],
    lab2: 'Latest frames',
    next: 'Next',
  },
  zh: {
    summary: '示意图：一间手术室、手术中最新的几帧视频画面，以及代表下一步的问号；它每隔几秒就变成一个示例动作：抓钳、牵拉、胆囊。',
    steps: [{ title: '', text: '' }],
    lab2: '最新画面',
    next: '下一步',
  },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export default {
  init(root, ctx) {
    const gsap = ctx.gsap;
    const rm = ctx.reducedMotion;
    const flow = ctx.mode === 'flow';
    const live = !!gsap && !rm && !flow; // the idle loop exists only here
    const f = figure(root, ctx, { strings: STRINGS, illustration: true, steps: STEPS });
    root.classList.add('ht');
    let lang = ctx.lang;
    let loop = null;
    let L = null;
    const S = () => STRINGS[lang] || STRINGS.en;

    /* ------------------------------ DOM ------------------------------ */
    const box = html('div', { class: 'ht__box' });
    f.stage.append(box);
    const theatre = art('scene-theatre', { size: 200, lang, plate: 'auto', eager: true });
    theatre.el.classList.add('ht__scene');
    const lab2 = html('div', { class: 'ht__lab kv-label' });
    let nf = 2; // how many latest frames are shown; 3 only if each stays >= 150px
    const shots = Array.from({ length: 3 }, (_, k) => {
      const p = photo(1 + k, { lang, width: '100%' }); // lc-2..4, in time order
      const cell = html('div', { class: 'ht__shot' }, p.el);
      cell._p = p;
      return cell;
    });
    const arrow = html('div', { class: 'ht__down', 'aria-hidden': 'true', html: spriteMarkup('down', { size: 16 }) });
    const q = html('span', { class: 'ht__q pixel keep-px', lang: 'en' }, '?');
    const nlab = html('span', { class: 'ht__nl kv-label' });
    const grasper = art('tool-grasper', { size: 84, lang, plate: 'always' });
    grasper.el.classList.add('ht__tool');
    const chipHost = html('div', { class: 'ht__chip' });
    const res = html('div', { class: 'ht__res' }, grasper.el, chipHost);
    const next = html('div', { class: 'ht__next' }, nlab, q, res);
    box.append(theatre.el, lab2, ...shots, arrow, next);

    let chip = null;
    const buildChip = (size) => {
      chip = tripletChip({ tool: 'grasper', verb: 'retract', target: 'gallbladder', lang, size });
      chipHost.replaceChildren(chip.el);
      chip.el._size = size;
    };

    /* ------------------------------ text ------------------------------ */
    const writeText = () => {
      const s = S();
      root.setAttribute('aria-label', s.summary);
      lab2.textContent = s.lab2;
      nlab.textContent = s.next;
      if (chip) { chip.setState('plain'); chip.setLang(lang); }
      theatre.setLang(lang);
      grasper.setLang(lang);
      shots.forEach((c) => c._p.setLang(lang));
    };

    /* ------------------------------ layout ------------------------------ */
    const layout = () => {
      const r = f.stage.getBoundingClientRect();
      // keep room right/bottom for the hard shadows
      const W = Math.max(1, Math.round(r.width) - 8);
      const H = Math.max(1, Math.round(r.height) - 6);
      const g = 8;
      nf = !flow && Math.floor((W - 2 * g) / 3) >= 150 ? 3 : 2;
      const fw = Math.min(Math.floor((W - (nf - 1) * g) / nf), nf === 2 ? 180 : 999);
      const gx = Math.round((W - (nf * fw + (nf - 1) * g)) / 2);
      const fh = Math.round((fw * 9) / 16);
      const labH = 18;
      const arrH = 22;
      const nextMin = 112;
      const fixed = labH + 4 + fh + 4 + arrH;
      let th = clamp(H - fixed - nextMin - 8, 0, Math.round(H * 0.32));
      if (th < 72) th = 0; // no room for the theatre picture at a readable size
      const tw = Math.round((th * 16) / 9);
      const used = (th ? th + 8 : 0) + fixed + nextMin;
      const nextH = Math.max(nextMin, H - (th ? th + 8 : 0) - fixed);
      const total = (th ? th + 8 : 0) + fixed + nextH;
      const top = Math.max(0, Math.round((H - total) / 2));
      return { W, H, g, gx, fw, fh, labH, arrH, th, tw, nextH, top, used };
    };

    const place = () => {
      L = layout();
      const { W, H, g, gx, fw, fh, labH, arrH, th, tw, nextH, top } = L;
      box.style.width = `${W}px`;
      box.style.height = `${H}px`;
      const at = (el, x, y, w, h) => {
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
        if (w != null) el.style.width = `${w}px`;
        if (h != null) el.style.height = `${h}px`;
      };
      let y = top;
      if (th) {
        theatre.setSize(tw);
        theatre.el.style.display = '';
        at(theatre.el, Math.round((W - tw) / 2), y);
        y += th + 8;
      } else theatre.el.style.display = 'none';
      at(lab2, gx, y, W - gx, labH);
      y += labH + 4;
      shots.forEach((c, k) => {
        // with two frames, show the last two of the three (closest to now)
        const slot = nf === 3 ? k : k - 1;
        c.style.display = slot < 0 ? 'none' : '';
        if (slot >= 0) at(c, gx + slot * (fw + g), y, fw, fh);
      });
      y += fh + 4;
      at(arrow, 0, y, W, arrH);
      y += arrH;
      at(next, 0, y, W, nextH);
      q.style.fontSize = `${Math.round(nextH * 0.5)}px`; // the "?" is about half the tile height
      // the action row: picture (>= 72px deck, 64px phone) + chip
      const artSz = flow ? (W < 330 ? 64 : 72) : 84;
      grasper.setSize(artSz);
      const avail = W - 16 - artSz - 8;
      const want = avail >= 330 ? 'md' : 'sm';
      if (!chip || chip.el._size !== want) buildChip(want);
      writeText();
    };

    /* ------------------------------ state ------------------------------ */
    const st = { p: 1, r: 1 };
    const apply = () => {
      const p = st.p;
      shots.forEach((c, k) => { const slot = nf === 3 ? k : k - 1; c.classList.toggle('is-done', slot >= 0 && p >= (slot + 1) / nf - 1e-6); });
      arrow.classList.toggle('is-on', p >= 1 - 1e-6 && live);
      const r = clamp(st.r, 0, 1);
      // crossfade: the two opacities always sum to 1, so the tile is never empty
      q.style.opacity = String(1 - r);
      res.style.opacity = String(r);
      res.style.visibility = r < 0.01 ? 'hidden' : 'visible';
      next.classList.toggle('is-resolved', r >= 0.5);
    };
    // settled composition (flow, reduced motion, before/after the loop): the resolved
    // answer, because a static "?" explains less than "grasper, retract, gallbladder"
    const settle = () => { st.p = 1; st.r = 1; apply(); };

    /* ------------------------------ loop ------------------------------ */
    const startLoop = () => {
      stopLoop();
      if (!live) return;
      root.classList.add('is-live');
      loop = gsap.timeline({ repeat: -1 });
      const upd = { onUpdate: apply };
      loop
        .set(st, { p: 0, r: 0 })
        .call(apply)
        .to(st, { p: 1, duration: 1.8, ease: `steps(${nf})`, ...upd })
        .to({}, { duration: 1.5 }) // the "?" pulses (CSS): the answer is unknown
        .to(st, { r: 1, duration: 0.5, ease: 'steps(4)', ...upd })
        .to({}, { duration: 3.2 }) // the example action holds
        .to(st, { r: 0, duration: 0.4, ease: 'steps(3)', ...upd })
        .to({}, { duration: 0.6 });
    };
    const stopLoop = () => {
      loop?.kill();
      loop = null;
      root.classList.remove('is-live');
      settle();
    };

    /* ------------------------------ init ------------------------------ */
    place();
    settle();
    const stopObs = observe(f.stage, () => {
      const r = f.stage.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const was = loop != null;
      const keep = loop ? loop.time() : 0;
      place();
      apply();
      if (was) { startLoop(); loop.time(keep); }
    });

    return {
      steps: STEPS,
      enter() { place(); startLoop(); if (!live) settle(); },
      goToStep() { /* one step */ },
      leave() { stopLoop(); },
      setLang(next) {
        lang = next;
        f.setLang(next);
        writeText();
        place();
        apply();
      },
      destroy() { stopLoop(); stopObs?.(); f.destroy(); },
    };
  },
};
