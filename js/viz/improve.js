// js/viz/improve.js: Figure 7 of the paper, redrawn (panel `improve`).
// What it shows: for one open model (Qwen3.5-27B), reasoning step by step and
// worked examples help little (prostate removal even gets worse), while extra
// training on surgical examples lifts it clearly above the rule "repeat the
// last step". Data: Supplementary Table S15 (MicroF1, ExactAcc), embedded below.
//
// Steps: 0 default · 1 + reasoning · 2 + worked examples (best setting) ·
// 3 + fine-tuning, with the whole-answer readout.
// One progress value per object: each bar (kit bar: fill + number), the
// line set (drop), each note (n), the readout bars.
import { figure, html, bar, ruleLine, fmt, crossfade, sprite, art, observe } from './kit.js';

const STEPS = 4;
const AXIS_MAX = 0.8;
const TICKS = [0, 0.2, 0.4, 0.6, 0.8];

// MicroF1 in order: default, thinking on, ICL (best setting), fine-tuned.
// rule = CopyLast MicroF1; ft = fine-tuned ExactAcc (%), ruleExact = CopyLast ExactAcc (%). Table S15 / S4.
const DATA = {
  lc: { vals: [0.482, 0.501, 0.554, 0.647], rule: 0.564, ft: 35.0, ruleExact: 23.6, icl: 'mix' },
  rarp: { vals: [0.500, 0.408, 0.633, 0.684], rule: 0.610, ft: 32.1, ruleExact: 20.4, icl: 'frames' },
};
const OPS = ['lc', 'rarp'];
const PICS = ['robot', 'robot-thinking', 'examples', 'robot-study'];
const toneOf = (op, k) => (k === 1 && op === 'rarp' ? 'danger' : k === 3 ? 'fix' : 'b');

const STRINGS = {
  en: {
    summary: 'Three ways to improve Qwen3.5-27B: reasoning step by step, worked examples, and extra training on surgical examples; only training lifts it above both simple rules.',
    steps: [
      { title: 'Starting point', text: 'Qwen3.5-27B scores 0.482 on gallbladder removal and 0.500 on prostate removal, both below the rule.' },
      { title: 'Reason step by step', text: 'Letting it reason first gives 0.501 and 0.408. On prostate removal it gets worse.' },
      { title: 'Show worked examples', text: 'Three examples in the prompt give at best 0.554 and 0.633: just under the rule for gallbladder, just over it for prostate.' },
      { title: 'Train on surgical examples', text: 'Extra training gives 0.647 and 0.684, above both simple rules. The whole answer is right in 35.0% and 32.1% of questions, against 23.6% and 20.4% for the rule.' },
    ],
    rows: [
      { main: 'As it comes', sub: 'default' },
      { main: 'Reasoning step by step', sub: 'thinking on' },
      { main: 'Worked examples in the prompt', sub: 'best setting' },
      { main: 'Extra training on surgical examples', sub: 'fine-tuning' },
    ],
    op: { lc: 'Gallbladder', rarp: 'Prostate' },
    flag: 'repeat the last step',
    worse: 'worse than default',
    worseShort: 'worse',
    above: 'above the rule',
    roLabel: 'Whole answer right',
    roFt: 'fine-tuned',
    roRule: 'repeat the last step',
    axis: 'Score (MicroF1) →',
  },
  zh: {
    summary: '改进 Qwen3.5-27B 的三种办法：逐步推理、示范例题、用手术样例额外训练；只有训练让它超过两条简单规则。',
    steps: [
      { title: '起点', text: 'Qwen3.5-27B 在胆囊切除上得 0.482，在前列腺切除上得 0.500，都低于规则。' },
      { title: '逐步推理', text: '先推理再作答，得 0.501 和 0.408，前列腺切除反而变差。' },
      { title: '给出示范例题', text: '在提示中给三道示范例题，最好为 0.554 和 0.633：胆囊略低于规则，前列腺略高于规则。' },
      { title: '用手术样例训练', text: '额外训练后得 0.647 和 0.684，超过两条简单规则；整组全对为 35.0% 和 32.1%，规则只有 23.6% 和 20.4%。' },
    ],
    rows: [
      { main: '原样使用', sub: '默认' },
      { main: '逐步推理', sub: '开启思考' },
      { main: '提示中给示范例题', sub: '最佳设置' },
      { main: '用手术样例额外训练', sub: 'fine-tuning' },
    ],
    op: { lc: '胆囊切除', rarp: '前列腺切除' },
    flag: '重复上一步',
    worse: '比默认更差',
    worseShort: '更差',
    above: '超过规则',
    roLabel: '整组全对',
    roFt: '训练后',
    roRule: '重复上一步',
    axis: '得分（MicroF1）→',
  },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export default {
  init(root, ctx) {
    const gsap = ctx.gsap;
    const flow = ctx.mode === 'flow';
    const rm = ctx.reducedMotion;
    root.dataset.mode = flow ? 'flow' : 'deck';
    const f = figure(root, ctx, { strings: STRINGS, illustration: false, steps: STEPS });
    let step = 0;
    let tl = null;
    const S = () => f.s();

    /* ------------------------------ DOM ------------------------------ */
    const main = html('div', { class: 'im' });

    // left label column (deck only; on phones each row carries its own label)
    const labCol = html('div', { class: 'im__labcol' });
    const modelKey = html('div', { class: 'im__model' }, html('span', { class: 'im__sw', 'aria-hidden': 'true' }), html('span', { class: 'keep-px', lang: 'en' }, 'Qwen3.5-27B'));
    const labRows = html('div', { class: 'im__labrows' });
    const pics = [];
    const labs = [0, 1, 2, 3].map((k) => {
      const main_ = html('span', { class: 'im__lab-main' });
      const sub = html('span', { class: 'im__lab-sub' });
      const txt = html('span', { class: 'im__lab-t' }, main_, ' ', sub);
      // deck: one picture beside each strategy label (rows are 64px or more tall)
      const pic = flow ? null : art(PICS[k], { size: 'calc(var(--im-f) * 4.97)', lang: ctx.lang, cls: 'im__pic' });
      if (pic) pics.push(pic);
      const el = html('div', { class: 'im__lab', 'data-on': '0' }, ...(pic ? [pic.el] : []), txt);
      labRows.append(el);
      return { el, main: main_, sub };
    });
    // phones: one picture in a header band that changes with the step
    let band = null;
    if (flow) {
      // every strategy name sits in one grid cell; only the current one shows,
      // so the box is as large as the longest name and nothing moves
      const bi = PICS.map((_, k) => html('div', { class: 'im__band-i', 'data-k': String(k), 'data-cur': '0' }, html('span', { class: 'im__band-m' }), html('span', { class: 'im__band-s' })));
      const bt = html('div', { class: 'im__band-t' }, ...bi);
      const bp = html('div', { class: 'im__band-p' });
      PICS.forEach((n, k) => {
        const a = art(n, { size: 64, lang: ctx.lang, cls: 'im__pic' });
        a.el.dataset.k = String(k);
        pics.push(a);
        bp.append(a.el);
      });
      const bk = html('div', { class: 'im__band-k' }, html('span', { class: 'im__sw', 'aria-hidden': 'true' }), html('span', { class: 'keep-px', lang: 'en' }, 'Qwen3.5-27B'));
      band = { el: html('div', { class: 'im__band' }, html('div', { class: 'im__band-l' }, bk, bt), bp), items: bi, p: bp };
    }
    const roLab = html('div', { class: 'im__rolab' });
    const roLabHead = html('span', { class: 'im__rolab-h' });
    const roLabFt = html('span', { class: 'im__rolab-i' }, html('span', { class: 'im__rolab-sw im__rolab-sw--fix', 'aria-hidden': 'true' }), html('span'));
    const roLabRule = html('span', { class: 'im__rolab-i' }, html('span', { class: 'im__rolab-sw im__rolab-sw--rule', 'aria-hidden': 'true' }), html('span'));
    roLab.append(roLabHead, roLabFt, roLabRule);
    const axLab = html('div', { class: 'im__axlab kv-note' });
    labCol.append(modelKey, html('div', { class: 'im__flagrow' }), labRows, roLab, axLab);
    if (band) main.append(band.el);
    main.append(labCol);

    const L = { drop: 0 };
    const applyLine = () => {
      main.style.setProperty('--im-drop', clamp(L.drop, 0, 1).toFixed(4));
      const fo = clamp((L.drop - 0.6) / 0.4, 0, 1);
      groups.forEach((g) => { g.rule.label.style.opacity = fo; g.key.style.opacity = fo; });
    };

    const groups = OPS.map((op) => {
      const d = DATA[op];
      const el = html('section', { class: `im__grp im__grp--${op}`, 'data-op': op });
      const title = html('header', { class: 'im__title' });
      const tName = html('span', { class: 'im__t-name' });
      const tTag = html('span', { class: 'kv-label keep-px', lang: 'en' }, op === 'lc' ? 'LC' : 'RARP');
      const key = html('span', { class: 'im__rulekey' });
      const keyText = html('span');
      const keyNum = html('span', { class: 'kv-num', lang: 'en' }, fmt.f3(d.rule));
      key.append(html('span', { class: 'im__rulekey-line', 'aria-hidden': 'true' }), keyText, ' ', keyNum);
      title.append(tName, tTag, key);
      const flagRow = html('div', { class: 'im__flagrow' });
      const plot = html('div', { class: 'im__plot' });
      const axisbox = html('div', { class: 'im__axisbox', 'aria-hidden': 'true' });
      plot.append(axisbox);
      TICKS.forEach((t) => { if (t > 0) axisbox.append(html('span', { class: 'im__gl', style: `--p:${(t / AXIS_MAX).toFixed(4)}` })); });
      const rule = ruleLine({ max: AXIS_MAX, value: d.rule, label: '', side: 'top' });
      rule.el.classList.add('im__rule');
      const flagText = html('span');
      rule.label.replaceChildren(flagText, ' ', html('span', { class: 'kv-num', lang: 'en' }, fmt.f3(d.rule)));
      const cells = [0, 1, 2, 3].map((k) => {
        const b = bar({ max: AXIS_MAX, value: 0, format: fmt.f3, tone: toneOf(op, k) });
        // Notes sit inside the end of the bar and fade in from the bar's own value (--kv-p)
        let note = null;
        if (k === 1 && op === 'rarp') {
          const ic = html('span', { class: 'im__note-ic' });
          ic.append(sprite('down', { size: 16 }));
          note = html('span', { class: 'im__note im__note--danger' }, ic, html('span', { class: 'im__note-t' }, html('span', { class: 'im__long' }), html('span', { class: 'im__short' })));
        } else if (k === 2) {
          note = html('span', { class: 'im__note im__note--tag keep-px', lang: 'en' }, d.icl);
        } else if (k === 3) {
          note = html('span', { class: 'im__note im__note--fix' }, html('span', { class: 'im__note-t' }));
        }
        if (note) { note.style.setProperty('--im-t', (d.vals[k] / AXIS_MAX * 0.9).toFixed(4)); b.el.append(note); }
        const ilab = html('span', { class: 'im__ilab' });
        const slot = html('span', { class: 'im__slot', 'aria-hidden': 'true' });
        const row = html('div', { class: 'im__row', 'data-on': '0', 'data-k': String(k) }, ilab, html('span', { class: 'im__trk' }, slot, b.el));
        plot.append(row);
        return { op, k, row, bar: b, note, ilab };
      });
      axisbox.append(rule.el);
      // whole-answer readout: fine-tuned bar vs the rule's bar
      const ro = html('div', { class: 'im__ro', 'data-on': '0' });
      const roSlot = html('span', { class: 'im__roslot', 'aria-hidden': 'true' });
      const mkRo = (tone) => {
        const b = bar({ max: 50, value: 0, format: fmt.pct1, tone });
        const tag = html('span', { class: 'im__rolab-g' });
        return { b, tag };
      };
      const roFt = mkRo('fix');
      const roRule = mkRo('ghost');
      // label to the left of its bar (phones) or in the label column (deck); never over the bar
      ro.append(roSlot,
        html('div', { class: 'im__rorow' }, roFt.tag, html('span', { class: 'im__rotrk' }, roFt.b.el)),
        html('div', { class: 'im__rorow' }, roRule.tag, html('span', { class: 'im__rotrk' }, roRule.b.el)));
      const axis = html('div', { class: 'im__axis', 'aria-hidden': 'true' });
      TICKS.forEach((t) => axis.append(html('span', { class: 'im__tick kv-num', lang: 'en', style: `--p:${(t / AXIS_MAX).toFixed(4)}` }, t === 0 ? '0' : t.toFixed(1))));
      el.append(title, flagRow, plot, ro, axis);
      main.append(el);
      return { op, el, d, tName, keyText, key, flagText, rule, cells, ro, roFt, roRule };
    });
    f.stage.append(main);

    /* ----------------------------- layout ----------------------------- */
    const measure = () => {
      if (flow) root.dataset.compact = f.stage.clientHeight < 420 ? '1' : '0';
      const plot = groups[0].el.querySelector('.im__plot');
      const plots = groups.map((g) => g.el.querySelector('.im__plot'));
      const h = Math.min(...plots.map((p) => p.clientHeight));
      if (!h) return;
      const pitch = h / 4;
      main.style.setProperty('--kv-bar-h', `${(flow ? clamp(pitch - 20, 8, 16) : clamp(pitch * 0.4, 14, 34)).toFixed(1)}px`);
      main.style.setProperty('--kv-bar-font', `${(flow ? 13 : clamp(pitch * 0.3, 14, 24)).toFixed(1)}px`);
      main.dataset.narrow = !flow && plot.clientWidth < 330 ? '1' : '0';
    };
    const disconnect = observe(groups[0].el.querySelector('.im__plot'), measure);

    /* ------------------------------ text ------------------------------ */
    const writeText = () => {
      const s = S();
      labs.forEach((l, k) => { l.main.textContent = s.rows[k].main; l.sub.textContent = `(${s.rows[k].sub})`; });
      if (band) band.items.forEach((e, k) => { e.firstChild.textContent = s.rows[k].main; e.lastChild.textContent = `(${s.rows[k].sub})`; });
      roLabHead.textContent = s.roLabel;
      roLabFt.lastChild.textContent = s.roFt;
      roLabRule.lastChild.textContent = s.roRule;
      axLab.textContent = s.axis;
      groups.forEach((g) => {
        g.tName.textContent = s.op[g.op];
        g.keyText.textContent = s.flag;
        g.flagText.textContent = s.flag;
        g.cells.forEach((c) => {
          c.ilab.textContent = s.rows[c.k].main;
          if (c.note && c.k === 3) c.note.querySelector('.im__note-t').textContent = s.above;
          if (c.note && c.k === 1) {
            c.note.querySelector('.im__long').textContent = s.worse;
            c.note.querySelector('.im__short').textContent = s.worseShort;
          }
        });
        g.roFt.tag.textContent = s.roFt;
        g.roRule.tag.textContent = s.roRule;
      });
    };

    /* ----------------------------- render ----------------------------- */
    const killAll = () => {
      tl?.kill();
      tl = null;
      if (gsap) gsap.killTweensOf([L, f.stage]);
      groups.forEach((g) => { g.cells.forEach((c) => c.bar.kill()); g.roFt.b.kill(); g.roRule.b.kill(); });
    };

    const render = (i, { animate = false, fromBlank = false } = {}) => {
      const prev = step;
      step = i;
      f.setStep(i);
      killAll();
      if (gsap) gsap.set(f.stage, { opacity: 1 }); else f.stage.style.opacity = 1;
      main.dataset.step = String(i);
      if (band) {
        band.items.forEach((e, k) => { e.dataset.cur = k === i ? '1' : '0'; });
        [...band.p.children].forEach((e) => { e.dataset.cur = e.dataset.k === String(i) ? '1' : '0'; });
      }
      labs.forEach((l, k) => { l.el.dataset.on = k <= i ? '1' : '0'; l.el.dataset.cur = k === i ? '1' : '0'; });
      const motion = animate && gsap && !rm;
      const roOn = i >= 3;

      if (!motion) {
        groups.forEach((g) => {
          g.cells.forEach((c) => {
            const on = c.k <= i;
            c.row.dataset.on = on ? '1' : '0';
            c.row.dataset.cur = c.k === i ? '1' : '0';
            c.bar.set(on ? g.d.vals[c.k] : 0);
          });
          g.ro.dataset.on = roOn ? '1' : '0';
          g.roFt.b.set(roOn ? g.d.ft : 0);
          g.roRule.b.set(roOn ? g.d.ruleExact : 0);
        });
        L.drop = 1;
        applyLine();
        if (animate && gsap && rm) crossfade(gsap, f.stage);
        return;
      }

      tl = gsap.timeline();
      const ease = 'power3.out';
      groups.forEach((g, gi) => {
        g.cells.forEach((c) => {
          const on = c.k <= i;
          const was = c.row.dataset.on === '1';
          c.row.dataset.cur = c.k === i ? '1' : '0';
          if (on && !was) {
            // a new strategy: its bar grows from zero, then its note appears
            const delay = (fromBlank ? 0.7 : 0.1) + gi * 0.12;
            c.row.dataset.on = '1';
            c.bar.set(0);
            c.bar.tweenTo(g.d.vals[c.k], { gsap, animate: true, duration: 1.0, delay, ease });
          } else if (!on && was) {
            c.bar.tweenTo(0, { gsap, animate: true, duration: 0.45, ease: 'power2.in' });
            tl.call(() => { c.row.dataset.on = '0'; }, null, 0.5);
          } else if (on) {
            c.bar.set(g.d.vals[c.k]);
          } else {
            c.bar.set(0); c.row.dataset.on = '0';
          }
        });
        // whole-answer readout
        const roWas = g.ro.dataset.on === '1';
        if (roOn && !roWas) {
          g.ro.dataset.on = '1';
          g.roFt.b.set(0); g.roRule.b.set(0);
          g.roFt.b.tweenTo(g.d.ft, { gsap, animate: true, duration: 1.0, delay: 1.0 + gi * 0.12, ease });
          g.roRule.b.tweenTo(g.d.ruleExact, { gsap, animate: true, duration: 1.0, delay: 1.25 + gi * 0.12, ease });
        } else if (!roOn && roWas) {
          g.roFt.b.tweenTo(0, { gsap, animate: true, duration: 0.4, ease: 'power2.in' });
          g.roRule.b.tweenTo(0, { gsap, animate: true, duration: 0.4, ease: 'power2.in' });
          tl.call(() => { g.ro.dataset.on = '0'; }, null, 0.45);
        } else {
          g.roFt.b.set(roOn ? g.d.ft : 0); g.roRule.b.set(roOn ? g.d.ruleExact : 0);
        }
      });
      if (L.drop < 0.99 || fromBlank) {
        tl.to(L, { drop: 1, duration: 1.0, ease, delay: fromBlank ? 0.1 : 0, onUpdate: applyLine }, 0);
      } else { L.drop = 1; applyLine(); }
    };

    /* ------------------------------ init ------------------------------ */
    writeText();
    render(0);
    measure();

    return {
      steps: STEPS,
      enter({ direction, step: s, immediate } = {}) {
        const fromStart = !immediate && direction > 0 && gsap && !rm && (s ?? 0) === 0;
        if (fromStart) {
          killAll();
          groups.forEach((g) => {
            g.cells.forEach((c) => { c.bar.set(0); c.row.dataset.on = '0'; });
            g.ro.dataset.on = '0';
          });
          L.drop = 0; applyLine();
          render(0, { animate: true, fromBlank: true });
        } else {
          render(s ?? 0);
        }
      },
      goToStep(i, { immediate } = {}) {
        render(i, { animate: !immediate && Math.abs(i - step) === 1 });
      },
      leave() { tl?.progress(1); },
      setLang(next) {
        f.setLang(next);
        pics.forEach((p) => p.setLang(next));
        writeText();
        render(step);
      },
      destroy() { killAll(); disconnect(); f.destroy(); },
    };
  },
};
