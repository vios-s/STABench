// Picture plate check (dev only; run in the dark theme). In the console:
//   await import('./dev/plate-check.js').then(async m => m.format(await m.run()))
// Walks every step of every panel and lists each plated / outlined picture
// (.kv-art--plate-auto, --plate-always, --outline) whose rendered <img> is
// smaller than 85% of its plate box, or under 64 px wide. Pictures that are
// display:none at a step are skipped there. One line per picture (worst step).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SEL = '.kv-art--plate-auto, .kv-art--plate-always, .kv-art--outline';

export async function run({ settle = 250 } = {}) {
  const deck = window.deck;
  const seen = new Map();
  const panels = [...document.querySelectorAll('[data-panel]')];
  for (const p of panels) {
    let count = 1;
    for (let k = 0; k < 8; k += 1) {
      deck.goTo(p.id, k, { immediate: true });
      await sleep(k ? 60 : settle);
      if (k && Number(p.dataset.step) !== k) break;
      count = k + 1;
      await sleep(settle);
      p.querySelectorAll(SEL).forEach((el) => {
        const img = el.querySelector('img');
        const b = el.getBoundingClientRect();
        if (!img || b.width < 1) return;
        const w = img.getBoundingClientRect().width;
        const share = w / b.width;
        const key = el;
        const prev = seen.get(key);
        const row = { panel: p.id, step: k + 1, name: el.dataset.art, box: Math.round(b.width), img: Math.round(w), share: +share.toFixed(2), pad: getComputedStyle(el).paddingLeft };
        if (!prev || share < prev.share || w < prev.img) seen.set(key, row);
      });
    }
    void count;
  }
  const all = [...seen.values()];
  return { total: all.length, flagged: all.filter((r) => r.share < 0.85 || r.img < 64) };
}

export function format(res) {
  return `${res.total} plated pictures seen; ${res.flagged.length} flagged\n${res.flagged.map((r) => `${r.panel} ${r.step} ${r.name}: img ${r.img}px in ${r.box}px box (${Math.round(r.share * 100)}%, padding ${r.pad})`).join('\n')}`;
}
