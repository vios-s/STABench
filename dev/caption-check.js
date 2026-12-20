// Caption layout check (dev only). In the console:
//   await import('./dev/caption-check.js').then(m => m.run())
// Steps every panel forwards then backwards and records, after each step
// settles, the caption block's and the figure's offsetTop / offsetHeight.
// Returns { panel: { steps, capH: [min,max], capTop: [..], figTop: [..], figH: [..] } }.
const PANELS = ['why', 'triplet', 'task', 'benchmark', 'scoring', 'results', 'risk', 'history', 'perception', 'improve'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function sample(id) {
  const panel = document.getElementById(id);
  const viz = panel && panel.querySelector('.viz');
  if (!viz) return null;
  const cap = viz.querySelector(':scope > .kv-cap') || panel.querySelector('.viz-caption[aria-live]');
  const fig = viz.querySelector(':scope > .kv-fig') || viz;
  const live = panel.querySelector('.viz-caption[aria-live]');
  return { liveH: live ? live.offsetHeight : -1, capH: cap ? cap.offsetHeight : -1, capTop: cap ? cap.offsetTop : -1, figTop: fig.offsetTop, figH: fig.offsetHeight };
}
const range = (a) => [Math.min(...a), Math.max(...a)];

export async function run({ panels = PANELS, settle = 120 } = {}) {
  const deck = window.deck;
  const out = {};
  for (const id of panels) {
    const el = document.getElementById(id);
    const n = Number(el.dataset.steps || el.getAttribute('data-steps')) || (deck.panelSteps ? deck.panelSteps(id) : 0);
    deck.goTo(id, 0, { immediate: true });
    await sleep(settle * 2);
    const rows = [];
    let count = n;
    if (!count) { // discover the step count by walking until the step stops changing
      count = 1;
      for (let k = 1; k < 8; k += 1) { deck.goTo(id, k, { immediate: true }); await sleep(settle); if (Number(el.dataset.step) !== k) break; count = k + 1; }
      deck.goTo(id, 0, { immediate: true }); await sleep(settle);
    }
    const order = [...Array(count).keys()];
    for (const k of [...order, ...order.slice(0, -1).reverse()]) {
      deck.goTo(id, k, { immediate: true });
      await sleep(settle);
      const s = sample(id);
      if (s) rows.push({ k, ...s });
    }
    out[id] = {
      steps: count,
      liveH: range(rows.map((r) => r.liveH)),
      capH: range(rows.map((r) => r.capH)),
      capTop: range(rows.map((r) => r.capTop)),
      figTop: range(rows.map((r) => r.figTop)),
      figH: range(rows.map((r) => r.figH)),
    };
  }
  return out;
}

// One line per panel; "!" marks a min/max pair that differs
export function format(res) {
  return Object.entries(res).map(([id, r]) => {
    const f = (p) => (p[0] === p[1] ? `${p[0]}` : `${p[0]}-${p[1]}!`);
    return `${id} (${r.steps}): live h ${f(r.liveH)} | cap h ${f(r.capH)} top ${f(r.capTop)} | fig top ${f(r.figTop)} h ${f(r.figH)}`;
  }).join('\n');
}
