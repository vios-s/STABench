// Figure density check (dev only). In the console:
//   await import('./dev/density-check.js').then(async m => m.format(await m.run()))
// For every stepped panel and step: jumps there, lets it settle, then looks at
// the figure's stage (.kv-stage) and marks every pixel row / column covered
// by a visible leaf:
//   - an element with its own non-blank text node (HTML or SVG <text>/<tspan>)
//   - an <img>, <image>, <canvas>, <video>
//   - a childless element with a visible background, border, or (SVG shape)
//     fill / stroke
// Visible = display, visibility, and opacity product up to the stage > 0.05.
// Elements taller than 90% of the stage are frames, not content: ignored.
// Reports per step: blank (share of rows not covered), maxGap (tallest
// uncovered band, px), blankX / maxGapX for columns, the stage box and the
// smallest font size in use (CSS px as rendered). Flags blank > 30% or
// maxGap > 15% of the stage height.
//
// Settling: the pane may be hidden (no animation frames), so after the step
// change it waits, then advances GSAP by hand and finishes finite Web
// Animations / CSS transitions, so what is measured is the step's end state.
const PANELS = ['why', 'triplet', 'task', 'benchmark', 'scoring', 'results', 'risk', 'history', 'perception', 'improve'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHAPES = new Set(['rect', 'circle', 'ellipse', 'path', 'line', 'polyline', 'polygon']);
const MEDIA = new Set(['IMG', 'CANVAS', 'VIDEO', 'image']);

function settleNow() {
  try { if (window.gsap) { for (let i = 0; i < 3; i += 1) window.gsap.ticker.tick(); } } catch (e) { /* ignore */ }
  try {
    document.getAnimations().forEach((a) => {
      const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null;
      if (t && Number.isFinite(t.endTime)) a.finish();
    });
  } catch (e) { /* ignore */ }
}

function opacityChain(el, stop) {
  let o = 1;
  for (let n = el; n && n !== stop.parentElement; n = n.parentElement) {
    const cs = getComputedStyle(n);
    if (cs.display === 'none') return 0;
    o *= Number(cs.opacity);
    if (o <= 0.05) return o;
  }
  return o;
}
const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
const isSvg = (el) => el instanceof SVGElement;
function paints(el, cs) {
  if (MEDIA.has(el.tagName)) return true;
  if (ownText(el)) return true;
  if (el.children.length) return false;
  if (isSvg(el)) {
    if (!SHAPES.has(el.tagName)) return false;
    const fill = cs.fill !== 'none' && Number(cs.fillOpacity) > 0.05 && !/rgba\(.*, 0\)$/.test(cs.fill);
    const stroke = cs.stroke !== 'none' && Number(cs.strokeOpacity) > 0.05 && parseFloat(cs.strokeWidth) > 0;
    return fill || stroke;
  }
  const bg = cs.backgroundImage !== 'none' || !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor);
  const border = ['Top', 'Right', 'Bottom', 'Left'].some((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none');
  return bg || border;
}
function fontPx(el, cs) {
  let fs = parseFloat(cs.fontSize);
  if (isSvg(el) && el.getScreenCTM) {
    const m = el.getScreenCTM();
    if (m) fs *= Math.hypot(m.a, m.b);
  }
  return fs;
}
function gaps(cover) {
  let blank = 0; let run = 0; let max = 0;
  for (const c of cover) { if (c) run = 0; else { blank += 1; run += 1; if (run > max) max = run; } }
  return { blank: cover.length ? blank / cover.length : 0, max };
}

export function measure(stage) {
  const sb = stage.getBoundingClientRect();
  const H = Math.round(sb.height); const W = Math.round(sb.width);
  const rows = new Uint8Array(Math.max(H, 0)); const cols = new Uint8Array(Math.max(W, 0));
  let minFont = Infinity;
  stage.querySelectorAll('*').forEach((el) => {
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible' || cs.display === 'none') return;
    if (!paints(el, cs)) return;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    if (r.height > 0.9 * sb.height) return;
    if (opacityChain(el, stage) <= 0.05) return;
    const y0 = Math.max(0, Math.floor(r.top - sb.top)); const y1 = Math.min(H, Math.ceil(r.bottom - sb.top));
    const x0 = Math.max(0, Math.floor(r.left - sb.left)); const x1 = Math.min(W, Math.ceil(r.right - sb.left));
    if (y1 <= y0 || x1 <= x0) return;
    rows.fill(1, y0, y1); cols.fill(1, x0, x1);
    if (ownText(el)) minFont = Math.min(minFont, fontPx(el, cs));
  });
  const gy = gaps(rows); const gx = gaps(cols);
  return {
    stage: `${W}x${H}`, ratio: W ? +(H / W).toFixed(2) : 0,
    blank: +gy.blank.toFixed(2), maxGap: gy.max, blankX: +gx.blank.toFixed(2), maxGapX: gx.max,
    minFont: Number.isFinite(minFont) ? +minFont.toFixed(1) : null,
    flag: gy.blank > 0.3 || gy.max > 0.15 * H,
  };
}

export async function run({ panels = PANELS, settle = 700 } = {}) {
  const deck = window.deck;
  const out = [];
  for (const id of panels) {
    const el = document.getElementById(id);
    if (!el) continue;
    deck.goTo(id, 0, { immediate: true });
    await sleep(settle);
    // step count: the deck's own data, else walk until the step stops changing
    let count = Number(el.dataset.steps) || 0;
    if (!count) {
      count = 1;
      for (let k = 1; k < 8; k += 1) { deck.goTo(id, k, { immediate: true }); await sleep(60); if (Number(el.dataset.step) !== k) break; count = k + 1; }
    }
    for (let k = 0; k < count; k += 1) {
      deck.goTo(id, k, { immediate: true });
      await sleep(settle);
      settleNow();
      await sleep(50);
      settleNow();
      const stage = el.querySelector('.kv-stage');
      if (!stage) { out.push({ id, k, missing: true }); continue; }
      out.push({ id, k, ...measure(stage) });
    }
  }
  return out;
}

export function format(rows) {
  return rows.map((r) => (r.missing ? `${r.id} ${r.k + 1}: no .kv-stage`
    : `${r.flag ? '!' : ' '} ${r.id} ${r.k + 1}: stage ${r.stage} (h/w ${r.ratio}) blank ${Math.round(r.blank * 100)}% maxGap ${r.maxGap} | blankX ${Math.round(r.blankX * 100)}% maxGapX ${r.maxGapX} | min font ${r.minFont}`)).join('\n');
}
