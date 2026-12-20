// js/viz/kit.js: the shared diagram vocabulary ("pixel lab notebook")
// Owned by the shell. Every module imports what it needs:
//
//   import { figure, tripletChip, sprite, bar, ruleLine, arrow, countUp, fmt,
//            illustrationTag, card, swatch, readout, lamp, frameTile,
//            svg, html, fitSvgText, art, photo, frameSrc, words, zhWord, word } from './kit.js';
// Pictures: art() / photo() / frameTile(). sprite() is for UI glyphs only
// (ticks, crosses, arrows, nav icons): it must never carry meaning.
//
// API with examples: docs/viz-kit.md. Styles: css/viz/kit.css (.kv-*).
// Tokens only: every colour below is a class or var(--token).

const SVGNS = 'http://www.w3.org/2000/svg';

/* ------------------------------------------------------------------ */
/* DOM helpers                                                          */
/* ------------------------------------------------------------------ */

// html('div', { class: 'x', 'data-k': 1 }, child, 'text', ...)
export function html(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  setAttrs(el, attrs);
  children.flat().forEach((c) => { if (c != null && c !== false) el.append(c instanceof Node ? c : String(c)); });
  return el;
}
// svg('rect', { x: 0, y: 0, width: 10, height: 10, class: 'kv-ink' })
export function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  setAttrs(el, attrs);
  children.flat().forEach((c) => { if (c != null && c !== false) el.append(c instanceof Node ? c : String(c)); });
  return el;
}
function setAttrs(el, attrs) {
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (v == null || v === false) return;
    if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  });
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ------------------------------------------------------------------ */
/* Numbers: locale-neutral, the paper's precision                       */
/* ------------------------------------------------------------------ */
const MINUS = '\u2212';
const group = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const fmt = {
  // 0.55 -> "0.550" (MicroF1 and every score: three decimals)
  f3: (v) => (v < 0 ? MINUS : '') + Math.abs(v).toFixed(3),
  // signed three decimals: +0.023 / −0.014
  d3: (v) => (v > 0 ? '+' : v < 0 ? MINUS : '\u00b1') + Math.abs(v).toFixed(3),
  // 21.7 -> "21.7%" (percentages are given as percent values, one decimal)
  pct1: (v) => Math.abs(v).toFixed(1) + '%',
  // 71 -> "71%" (whole percentages the paper prints without decimals)
  pct0: (v) => Math.round(v) + '%',
  // 7120 -> "7,120"
  int: (v) => (v < 0 ? MINUS : '') + group(String(Math.round(Math.abs(v)))),
  // generic: fixed decimals
  fixed: (v, d = 1) => (v < 0 ? MINUS : '') + Math.abs(v).toFixed(d),
};

/* ------------------------------------------------------------------ */
/* Built-in strings (both languages)                                    */
/* ------------------------------------------------------------------ */
const KIT_STRINGS = {
  en: { illustration: 'Illustration', tool: 'Tool', verb: 'Verb', target: 'Target', correct: 'correct', wrong: 'wrong' },
  zh: { illustration: '示意图', tool: '器械', verb: '动作', target: '目标', correct: '正确', wrong: '错误' },
};
const ks = (lang) => KIT_STRINGS[lang] || KIT_STRINGS.en;
export const kitStrings = (lang) => ({ ...ks(lang) });

/* ------------------------------------------------------------------ */
/* Sprites: 16 x 16 pixel art from rects (crisp edges)                  */
/* ------------------------------------------------------------------ */
// Legend: '#' currentColor (ink by default), 'w' --surface-1, 's' --surface-3,
// 'a' --accent, 'o' --ok, 'd' --danger, 'f' --flag, 'x' --fix,
// 'A'/'B'/'C' --hue-a/b/c, 'g' --mark-faint, '.' transparent.
const PX = {
  w: 'kv-px-w', s: 'kv-px-s', a: 'kv-px-a', o: 'kv-px-o', d: 'kv-px-d', f: 'kv-px-f',
  x: 'kv-px-x', A: 'kv-px-ha', B: 'kv-px-hb', C: 'kv-px-hc', g: 'kv-px-g', '#': 'kv-px-ink',
};
export const SPRITES = {
  grasper: [
    '..#.............',
    '..#.............',
    '..#.............',
    '..##............',
    '####............',
    '....##..........',
    '.....##.........',
    '......##........',
    '.......##.......',
    '........##......',
    '.........##.....',
    '..........###...',
    '..........#w##..',
    '...........#w##.',
    '............###.',
    '................',
  ],
  hook: [
    '.####...........',
    '#....#..........',
    '#...............',
    '#...............',
    '.##.............',
    '...##...........',
    '....##..........',
    '.....##.........',
    '......##........',
    '.......##.......',
    '........##......',
    '.........##.....',
    '..........###...',
    '..........#w##..',
    '...........###..',
    '................',
  ],
  clipper: [
    '.##.............',
    '#ww#............',
    '#aa#............',
    '#ww#............',
    '.####...........',
    '...###..........',
    '....###.........',
    '.....###........',
    '......###.......',
    '.......###......',
    '........###.....',
    '.........###....',
    '..........####..',
    '..........#ww#..',
    '..........####..',
    '................',
  ],
  scissors: [
    '................',
    '.#..........#...',
    '..#........#....',
    '...#......#.....',
    '....#....#......',
    '.....#..#.......',
    '......##........',
    '......##........',
    '.....#..#.......',
    '...###..###.....',
    '..#ww#..#ww#....',
    '..#ww#..#ww#....',
    '..#ww#..#ww#....',
    '...##....##.....',
    '................',
    '................',
  ],
  irrigator: [
    '..a.............',
    '.aaa............',
    'aaaaa...........',
    'aaaaa...........',
    '.aaa............',
    '....##..........',
    '.....##.........',
    '......##........',
    '.......##.......',
    '........##......',
    '.........##.....',
    '..........###...',
    '..........#w##..',
    '...........#w##.',
    '............###.',
    '................',
  ],
  eye: [
    '................',
    '................',
    '................',
    '.....######.....',
    '...##......##...',
    '..#...####...#..',
    '.#...#aaaa#...#.',
    '#....#a##a#....#',
    '#....#a##a#....#',
    '.#...#aaaa#...#.',
    '..#...####...#..',
    '...##......##...',
    '.....######.....',
    '................',
    '................',
    '................',
  ],
  log: [
    '..############..',
    '..#wwwwwwwwww#..',
    '.##w######www#..',
    '..#wwwwwwwwww#..',
    '.##w########w#..',
    '..#wwwwwwwwww#..',
    '.##w#######ww#..',
    '..#wwwwwwwwww#..',
    '.##w########w#..',
    '..#wwwwwwwwww#..',
    '.##w#####wwww#..',
    '..#wwwwwwwwww#..',
    '.##wwwwwwwwww#..',
    '..############..',
    '................',
    '................',
  ],
  frame: [
    '################',
    '#####ssssss#####',
    '###ssssssssss###',
    '##ssssssssssss##',
    '##sssCCCCsssss##',
    '#sssCCCCCCsssss#',
    '#sssCCCCCCsssss#',
    '#ssssCCCCssBBss#',
    '#ssssssssssBBBB#',
    '#sssssssssBBBBs#',
    '#ss##ssssBBBBss#',
    '##ss##ssssssss##',
    '##sss##sssssss##',
    '###sss##sssss###',
    '#####ssssss#####',
    '################',
  ],
  robot: [
    '......####......',
    '.......##.......',
    '..############..',
    '.#wwwwwwwwwwww#.',
    '.#wwwwwwwwwwww#.',
    '##wwaawwwwaaww##',
    '##wwaawwwwaaww##',
    '.#wwwwwwwwwwww#.',
    '.#wwww####wwww#.',
    '.#wwwwwwwwwwww#.',
    '..############..',
    '....##....##....',
    '...####..####...',
    '................',
    '................',
    '................',
  ],
  tray: [
    '................',
    '................',
    '..##............',
    '.#ww#.....#.....',
    '.#ww#....#w#....',
    '..##.....#w#..#.',
    '..#......#w#.#w#',
    '..#.......#..#w#',
    '..#.......#...#.',
    '################',
    '#wwwwwwwwwwwwww#',
    '.##############.',
    '..#..........#..',
    '..#..........#..',
    '.###........###.',
    '................',
  ],
  warning: [
    '.......##.......',
    '......#ff#......',
    '......#ff#......',
    '.....#ffff#.....',
    '.....#f##f#.....',
    '....#ff##ff#....',
    '....#ff##ff#....',
    '...#fff##fff#...',
    '...#fff##fff#...',
    '..#ffff##ffff#..',
    '..#ffffffffff#..',
    '.#fffff##fffff#.',
    '.#fffff##fffff#.',
    '#ffffffffffffff#',
    '################',
    '................',
  ],
  tick: [
    '................',
    '................',
    '................',
    '................',
    '............##..',
    '...........###..',
    '..........###...',
    '.##......###....',
    '.###....###.....',
    '..###..###......',
    '...######.......',
    '....####........',
    '.....##.........',
    '................',
    '................',
    '................',
  ],
  cross: [
    '................',
    '................',
    '................',
    '..##........##..',
    '..###......###..',
    '...###....###...',
    '....###..###....',
    '.....######.....',
    '......####......',
    '.....######.....',
    '....###..###....',
    '...###....###...',
    '..###......###..',
    '..##........##..',
    '................',
    '................',
  ],
  ruler: [
    '................',
    '................',
    '................',
    '................',
    '################',
    '#ww#ww#ww#ww#ww#',
    '#ww#ww#ww#ww#ww#',
    '#ww#wwwww#wwwww#',
    '#wwwwwwwwwwwwww#',
    '#wwwwwwwwwwwwww#',
    '################',
    '................',
    '................',
    '................',
    '................',
    '................',
  ],
  route: [
    '..........####..',
    '.........#aaaa#.',
    '.........#a##a#.',
    '.........#aaaa#.',
    '..........#aa#..',
    '...........##...',
    '................',
    '.......##.......',
    '......##........',
    '................',
    '...##...........',
    '..##............',
    '................',
    '.####...........',
    '.#ww#...........',
    '.####...........',
  ],
  flag: [
    '................',
    '..#.............',
    '..###########...',
    '..#fffffffff#...',
    '..#ffffffff#....',
    '..#fffffff#.....',
    '..#ffffffff#....',
    '..#fffffffff#...',
    '..###########...',
    '..#.............',
    '..#.............',
    '..#.............',
    '..#.............',
    '..#.............',
    '.###............',
    '................',
  ],
  question: [
    '................',
    '....######......',
    '...##....##.....',
    '...##....##.....',
    '.........##.....',
    '........##......',
    '.......##.......',
    '......##........',
    '......##........',
    '................',
    '......##........',
    '......##........',
    '................',
    '................',
    '................',
    '................',
  ],
  paper: [
    '..#########.....',
    '..#wwwwwww##....',
    '..#wwwwwww#w#...',
    '..#wwwwwww####..',
    '..#w######www#..',
    '..#wwwwwwwwww#..',
    '..#w########w#..',
    '..#wwwwwwwwww#..',
    '..#w########w#..',
    '..#wwwwwwwwww#..',
    '..#w#####wwww#..',
    '..#wwwwwwwwww#..',
    '..#wwwwwwwwww#..',
    '..############..',
    '................',
    '................',
  ],
  code: [
    '................',
    '................',
    '................',
    '....#......#....',
    '...##.....##....',
    '..##......#..##.',
    '.##......##...##',
    '##.......#.....#',
    '.##.....##....##',
    '..##....#....##.',
    '...##..##...##..',
    '....#..#....#...',
    '................',
    '................',
    '................',
    '................',
  ],
  ext: [
    '................',
    '................',
    '.......#######..',
    '..........####..',
    '.........#####..',
    '........###.##..',
    '.......###..##..',
    '......###.......',
    '.....###........',
    '....###.........',
    '...###..........',
    '..###...........',
    '...#............',
    '................',
    '................',
    '................',
  ],
  down: [
    '................',
    '................',
    '.......##.......',
    '.......##.......',
    '.......##.......',
    '.......##.......',
    '.......##.......',
    '...##..##..##...',
    '....##.##.##....',
    '.....######.....',
    '......####......',
    '.......##.......',
    '................',
    '................',
    '................',
    '................',
  ],
  right: [
    '................',
    '................',
    '................',
    '................',
    '.........#......',
    '..........#.....',
    '...........#....',
    '.############...',
    '.############...',
    '...........#....',
    '..........#.....',
    '.........#......',
    '................',
    '................',
    '................',
    '................',
  ],
  pause: [
    '................',
    '................',
    '................',
    '....###..###....',
    '....###..###....',
    '....###..###....',
    '....###..###....',
    '....###..###....',
    '....###..###....',
    '....###..###....',
    '....###..###....',
    '....###..###....',
    '....###..###....',
    '................',
    '................',
    '................',
  ],
  play: [
    '................',
    '................',
    '................',
    '....##..........',
    '....####........',
    '....######......',
    '....########....',
    '....##########..',
    '....##########..',
    '....########....',
    '....######......',
    '....####........',
    '....##..........',
    '................',
    '................',
    '................',
  ],
  sun: [
    '.......##.......',
    '.......##.......',
    '..##........##..',
    '..##..####..##..',
    '.....######.....',
    '....########....',
    '##..########..##',
    '##..########..##',
    '....########....',
    '.....######.....',
    '..##..####..##..',
    '..##........##..',
    '.......##.......',
    '.......##.......',
    '................',
    '................',
  ],
  moon: [
    '................',
    '.....#####......',
    '...####.........',
    '..####..........',
    '.####...........',
    '.####...........',
    '####............',
    '####............',
    '####............',
    '#####..........#',
    '.#####........##',
    '.########...###.',
    '..############..',
    '....########....',
    '................',
    '................',
  ],
  copy: [
    '................',
    '.#########......',
    '.#wwwwwww#......',
    '.#wwwwwww#......',
    '.#ww#########...',
    '.#ww#wwwwwww#...',
    '.#ww#wwwwwww#...',
    '.#ww#wwwwwww#...',
    '.####wwwwwww#...',
    '....#wwwwwww#...',
    '....#wwwwwww#...',
    '....#wwwwwww#...',
    '....#########...',
    '................',
    '................',
    '................',
  ],
};
const SPRITE_ALIASES = { notebook: 'log', ai: 'robot', vlm: 'robot', bot: 'robot', nurse: 'tray', map: 'route', clip: 'clipper' };

// Markup string (for static HTML or innerHTML). opts.size in px (default 16 x 2 = 32).
export function spriteMarkup(name, { size = 32, title = '', cls = '' } = {}) {
  const key = SPRITE_ALIASES[name] || name;
  // 'frame' is no longer a drawing: it is a real laparoscopic frame (CholecT50),
  // 16:9 inside the square sprite box with a 1-unit ink edge, cycling lc-1..4
  if (key === 'frame') {
    const i = nextFrame();
    const a11y2 = title ? `role="img" aria-label="${title.replace(/"/g, '&quot;')}"` : 'aria-hidden="true" focusable="false"';
    return `<svg class="kv-sprite kv-sprite--frame kv-sprite--photo${cls ? ` ${cls}` : ''}" viewBox="0 0 16 16" width="${size}" height="${size}" ${a11y2}>`
      + `<rect x="0" y="3" width="16" height="10" class="kv-px-ink"/>`
      + `<image href="${frameSrc(i)}" x="0.6" y="3.6" width="14.8" height="8.8" preserveAspectRatio="xMidYMid slice"/></svg>`;
  }
  const rows = SPRITES[key];
  if (!rows) throw new Error(`[kit] unknown sprite "${name}"`);
  let rects = '';
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let n = 1;
      while (row[x + n] === ch) n += 1;
      if (ch !== '.') rects += `<rect x="${x}" y="${y}" width="${n}" height="1" class="${PX[ch] || 'kv-px-ink'}"/>`;
      x += n;
    }
  });
  const a11y = title ? `role="img" aria-label="${title.replace(/"/g, '&quot;')}"` : 'aria-hidden="true" focusable="false"';
  return `<svg class="kv-sprite kv-sprite--${key}${cls ? ` ${cls}` : ''}" viewBox="0 0 16 16" width="${size}" height="${size}" shape-rendering="crispEdges" ${a11y}>${rects}</svg>`;
}
// SVG element. Inside another SVG use { x, y, size } in that SVG's units.
export function sprite(name, opts = {}) {
  const t = document.createElement('template');
  t.innerHTML = spriteMarkup(name, opts);
  const el = t.content.firstElementChild;
  if (opts.x != null) el.setAttribute('x', opts.x);
  if (opts.y != null) el.setAttribute('y', opts.y);
  return document.importNode(el, true);
}
export const spriteNames = () => Object.keys(SPRITES);

/* ------------------------------------------------------------------ */
/* Imagery: real video frames and generated pixel-art pictures         */
/* ------------------------------------------------------------------ */
// Paths resolve from this file, so they work on index.html and dev/harness.html
const asset = (p) => new URL(`../../${p}`, import.meta.url).href;
export const FRAME_COUNT = 4;
export const frameSrc = (i) => asset(`assets/img/frames/lc-${(((i % FRAME_COUNT) + FRAME_COUNT) % FRAME_COUNT) + 1}.webp`);
let frameCursor = 0;
const nextFrame = () => { const i = frameCursor; frameCursor = (frameCursor + 1) % FRAME_COUNT; return i; };
const FRAME_ALT = {
  en: 'Frame from a laparoscopic gallbladder removal video (CholecT50)',
  zh: '腹腔镜胆囊切除手术视频中的一帧画面（CholecT50）',
};
export const frameAlt = (lang = 'en') => FRAME_ALT[lang] || FRAME_ALT.en;

// Pictures in assets/img/px (docs/art/manifest.md): intrinsic size, alt text EN/ZH
export const ART = {
  'scene-theatre': { w: 1280, h: 720, en: "Illustration: two surgeons in green scrubs operate through keyhole instruments while a small robot assistant watches the same monitor beside them.", zh: "示意图：两位身穿绿色手术服的医生手持细长器械做微创手术，旁边一个小机器人和他们一起看着同一块监视器。" },
  'nurse-clip': { w: 800, h: 800, en: "Illustration: a smiling nurse in a cap and mask holds a long surgical instrument next to a tray of tools.", zh: "示意图：戴着帽子和口罩的护士微笑着举起一把细长手术器械，旁边是一盘器械。" },
  'surgeon-hook': { w: 800, h: 800, en: "Illustration: a surgeon in a green cap and mask holds a long instrument with a small hook at its tip.", zh: "示意图：戴绿色帽子和口罩的外科医生握着一把末端带小钩的细长器械。" },
  'warning': { w: 800, h: 800, en: "Illustration: a yellow warning triangle with an exclamation mark.", zh: "示意图：带感叹号的黄色警告三角牌。" },
  'robot': { w: 800, h: 800, en: "Illustration: a friendly little robot with a screen face and two square eyes, standing for the AI model.", zh: "示意图：一个屏幕脸上有两只方形眼睛的友好小机器人，代表 AI 模型。" },
  'robot-thinking': { w: 800, h: 800, en: "Illustration: the little robot thinking, with two gears in a thought bubble above its head.", zh: "示意图：小机器人在思考，头顶的想法气泡里有两个齿轮。" },
  'robot-study': { w: 800, h: 800, en: "Illustration: the little robot wearing a graduation cap and reading an open book at a desk.", zh: "示意图：戴着学士帽的小机器人坐在书桌前读一本打开的书。" },
  'examples': { w: 800, h: 800, en: "Illustration: three flash cards fanned out, each with a small picture and a green tick.", zh: "示意图：三张呈扇形展开的卡片，每张都有一幅小图和一个绿色对勾。" },
  'tool-grasper': { w: 800, h: 800, en: "Illustration: a long surgical grasper with two toothed jaws, slightly open.", zh: "示意图：一把细长的手术抓钳，顶端是两片带齿的钳口，微微张开。" },
  'tool-hook': { w: 800, h: 800, en: "Illustration: a long thin instrument ending in a small L-shaped hook.", zh: "示意图：一把细长器械，顶端是一个小小的 L 形钩。" },
  'tool-clipper': { w: 800, h: 800, en: "Illustration: a clip applier whose two flat jaws hold a tiny V-shaped clip.", zh: "示意图：一把施夹钳，两片扁平钳口夹着一枚小小的 V 形夹子。" },
  'tool-scissors': { w: 800, h: 800, en: "Illustration: a long instrument with small curved scissor blades, open.", zh: "示意图：一把细长器械，顶端是张开的小弯剪刀片。" },
  'tool-irrigator': { w: 800, h: 800, en: "Illustration: a long tube with a few small holes and a drop of water at its tip.", zh: "示意图：一把细长的冲洗器，顶端有几个小孔和一滴水。" },
  'organ-gallbladder': { w: 800, h: 800, en: "Illustration: a simple green pear-shaped gallbladder with a short tube.", zh: "示意图：一个简化的绿色梨形胆囊，连着一根短管。" },
  'op-keyhole': { w: 800, h: 800, en: "Illustration: a wheeled equipment tower with a monitor and camera, and a long instrument leaning beside it, standing for keyhole surgery.", zh: "示意图：带轮子的设备塔，上面有显示器和摄像头，旁边靠着一把细长器械，代表微创（腔镜）手术。" },
  'op-robot': { w: 800, h: 800, en: "Illustration: a surgical robot with four slim jointed arms above a table covered with a green sheet, standing for robot-assisted surgery.", zh: "示意图：四条灵活机械臂悬在铺着绿色手术单的手术台上方，代表机器人辅助手术。" },
  'logbook': { w: 800, h: 800, en: "Illustration: an open notebook with three ticks, the log of recent steps.", zh: "示意图：一本翻开的笔记本，页面上有三个对勾，代表最近几步的记录。" },
  'dice': { w: 800, h: 800, en: "Illustration: two dice tumbling, standing for a random guess.", zh: "示意图：两颗正在滚动的骰子，代表随机猜测。" },
  'copy': { w: 800, h: 800, en: "Illustration: two identical sheets of paper with a curved arrow from one to the other, standing for repeating the last step.", zh: "示意图：两张一模一样的纸，一支弯曲的箭头从左边指向右边，代表重复上一步。" },
  'tally': { w: 800, h: 800, en: "Illustration: a clipboard with bars of different heights and a magnifying glass, standing for what most often happened before.", zh: "示意图：画着高低不一柱子的写字板和一个放大镜，代表统计以前最常发生的事。" },
  'eye': { w: 800, h: 800, en: "Illustration: a large open eye, standing for seeing the video.", zh: "示意图：一只睁大的蓝色眼睛，代表“看”视频。" },
  'route': { w: 800, h: 800, en: "Illustration: a winding path with three waypoints and a flag at the end, standing for knowing how the operation unfolds.", zh: "示意图：一条蜿蜒的小路，沿途有三个路标，终点插着一面旗，代表了解手术的大致流程。" },
  'ruler': { w: 800, h: 800, en: "Illustration: a ruler beside a tick mark, standing for measuring against a simple rule.", zh: "示意图：一把尺子和一个对勾，代表用一条简单规则来衡量。" },
  'signpost': { w: 800, h: 800, en: "Illustration: a signpost with one blank arrow board pointing right, standing for the next step.", zh: "示意图：路标柱上一块空白的箭头牌指向右边，代表下一步。" },
  'video': { w: 800, h: 800, en: "Illustration: a strip of three film frames with a play mark, standing for the video.", zh: "示意图：三格电影胶片，中间一格有播放标记，代表视频。" },
};
export const artNames = () => Object.keys(ART);
export const artAlt = (name, lang = 'en') => (ART[name] ? (ART[name][lang] || ART[name].en) : '');
export const artSrc = (name) => asset(`assets/img/px/${name}.webp`);
// 320 px wide variant of every picture (assets/img/px/320, made with Pillow):
// what the browser picks for display sizes up to 160 CSS px at 2x
export const artSrcSmall = (name) => asset(`assets/img/px/320/${name}.webp`);
const artSrcset = (name) => `${artSrcSmall(name)} 320w, ${artSrc(name)} ${ART[name].w}w`;

/* ---------- One decoded-image cache: every distinct src is fetched and
   decoded once, before a step can show it (see warmImages) ---------- */
const DECODED = new Map(); // src -> Promise<boolean>
// preloadImage(src) -> Promise<boolean>: fetch + decode once, then reuse
export function preloadImage(src) {
  if (!src) return Promise.resolve(false);
  if (DECODED.has(src)) return DECODED.get(src);
  const im = new Image();
  im.decoding = 'async';
  im.src = src;
  const p = (im.decode ? im.decode() : new Promise((res, rej) => { im.onload = res; im.onerror = rej; }))
    .then(() => true, () => false);
  p.img = im; // keep a reference so the decoded bitmap is not dropped
  DECODED.set(src, p);
  return p;
}
// decodeImg(img) -> Promise: decode an <img> already in the page (any src it chose)
export function decodeImg(img) {
  if (!img) return Promise.resolve(false);
  const k = DEFERRED.indexOf(img);
  if (k >= 0) release(DEFERRED.splice(k, 1)[0]);
  if (img.loading === 'lazy') img.loading = 'eager';
  if (img._kvDecoded) return img._kvDecoded;
  img._kvDecoded = (img.decode ? img.decode() : Promise.resolve()).then(() => true, () => false);
  return img._kvDecoded;
}
// warmImages({ scope, first }) -> Promise: decodes every <img> in the page
// (pictures in panels that start hidden included), hero first, then panel
// order; then the 320 px picture set and the four frames not yet in the
// page, so a module that adds a picture on a later step finds it decoded.
// main.js calls it in idle time right after first paint.
let warmed = false;
// Pictures made before warming wait for their src (unless eager), so the hero
// text, fonts and the hero figure get the network first; warmImages() gives
// them their src, hero first. If nobody calls warmImages() (dev harness), it
// runs by itself shortly after the first deferred picture.
const DEFERRED = [];
let autoWarm = 0;
function defer(img, attrs) {
  Object.entries(attrs).forEach(([k, v]) => { img.dataset[`kv${k[0].toUpperCase()}${k.slice(1)}`] = v; });
  DEFERRED.push(img);
  if (!autoWarm) autoWarm = setTimeout(() => { if (!warmed) warmImages(); }, 1200);
}
// A visitor who reaches a panel before warming has started gets that panel's
// pictures at once (decoding="sync" keeps the paint that shows them whole)
if (typeof window !== 'undefined') {
  window.addEventListener('deck:change', (e) => {
    if (warmed || !DEFERRED.length) return;
    const panel = document.getElementById(e.detail && e.detail.panel);
    if (!panel) return;
    for (let k = DEFERRED.length - 1; k >= 0; k -= 1) {
      if (panel.contains(DEFERRED[k])) release(DEFERRED.splice(k, 1)[0]);
    }
  });
}
function release(img) {
  const d = img.dataset;
  if (d.kvSizes) { img.sizes = d.kvSizes; delete d.kvSizes; }
  if (d.kvSrcset) { img.srcset = d.kvSrcset; delete d.kvSrcset; }
  if (d.kvSrc) { img.src = d.kvSrc; delete d.kvSrc; }
}
export async function warmImages({ scope = document, first = '#top' } = {}) {
  warmed = true;
  clearTimeout(autoWarm);
  // give every waiting picture its src: those in the first panel, then page order
  const inFirst = (im) => !!im.closest?.(first);
  DEFERRED.sort((a, b) => Number(inFirst(b)) - Number(inFirst(a)));
  DEFERRED.splice(0).forEach(release);
  const head = [...scope.querySelectorAll(`${first} img`)];
  const rest = [...scope.querySelectorAll('img')].filter((im) => !head.includes(im));
  for (const im of [...head, ...rest]) {
    // eslint-disable-next-line no-await-in-loop
    await decodeImg(im);
  }
  const srcs = [...Array(FRAME_COUNT).keys()].map(frameSrc).concat(artNames().map(artSrcSmall));
  await Promise.all(srcs.map(preloadImage));
}

// art(name, { size, sizes, alt, lang, plate, outline, lazy, cls })
//   size     rendered width (px number or CSS length; default 120; keep >= 72px)
//   sizes    the <img sizes> hint when size is a CSS length (default
//            '(min-width: 1800px) 200px, 160px'); numbers set it exactly
//   alt      override text; '' = decorative (aria-hidden). Default: manifest alt
//   plate    'auto' (default: light sage --art-plate behind it in the dark theme,
//            nothing in light) | 'always' | 'none'
//   outline  true: 2px ink outline around the plate
//   lazy     true: loading="lazy" (default eager: pictures must be decoded
//            before their step shows; `eager` is still accepted, now a no-op)
// The <img> uses srcset (320 px variant / full 800 px file) and decoding="sync",
// so the paint that first shows it includes it; warmImages() has decoded it by
// then. Returns { el, img, setLang(lang), setSize(px) }. The box keeps the
// picture's aspect ratio before it loads, so nothing jumps.
export function art(name, { size = 120, sizes, alt, lang = 'en', plate = 'auto', outline = false, lazy = false, eager = false, cls = '' } = {}) {
  const meta = ART[name];
  if (!meta) throw new Error(`[kit] unknown picture "${name}"`);
  const hint = sizes || (typeof size === 'number' ? `${size}px` : '(min-width: 1800px) 200px, 160px');
  const img = html('img', {
    class: 'kv-art__img', width: meta.w, height: meta.h,
    loading: lazy ? 'lazy' : 'eager', decoding: 'sync', draggable: 'false',
  });
  const srcs = { sizes: hint, srcset: artSrcset(name), src: artSrcSmall(name) };
  // eager: true = needed for first paint (hero): src at once; else after warming starts
  if (eager || warmed) { img.sizes = srcs.sizes; img.srcset = srcs.srcset; img.src = srcs.src; }
  else defer(img, srcs);
  const el = html('span', {
    class: `kv-art kv-art--plate-${plate}${outline ? ' kv-art--outline' : ''}${cls ? ` ${cls}` : ''}`,
    'data-art': name,
    style: `--kv-art:${typeof size === 'number' ? `${size}px` : size};--kv-art-ratio:${meta.w} / ${meta.h}`,
  }, img);
  const write = (l) => {
    const text = alt != null ? (typeof alt === 'object' ? (alt[l] ?? alt.en) : alt) : artAlt(name, l);
    img.alt = text;
    if (text === '') img.setAttribute('aria-hidden', 'true'); else img.removeAttribute('aria-hidden');
  };
  write(lang);
  // decoded by warmImages() after first paint (hero first); a picture made
  // after that is decoded at once
  if (warmed) decodeImg(img);
  return {
    el, img,
    setLang(l) { write(l); },
    setSize(px) {
      el.style.setProperty('--kv-art', typeof px === 'number' ? `${px}px` : px);
      if (typeof px === 'number' && !sizes) img.sizes = `${px}px`;
    },
  };
}

// photo(i, { alt, lang, width, lazy, cls }) -> { el, img, setLang, setFrame(i) }
// A real frame (lc-1..4 by index, wraps), 16:9, object-fit cover, 2px ink frame.
// width: CSS length (default 100% of its container). Never tag it "Illustration".
// Eager + decoding="sync" like art(); setFrame swaps to a frame the cache has
// already decoded.
export function photo(i = 0, { alt, lang = 'en', width = '', lazy = false, eager = false, cls = '' } = {}) {
  const img = html('img', { class: 'kv-photo__img', width: 427, height: 240, loading: lazy ? 'lazy' : 'eager', decoding: 'sync', draggable: 'false' });
  if (eager || warmed) img.src = frameSrc(i); else defer(img, { src: frameSrc(i) });
  const el = html('span', { class: `kv-photo${cls ? ` ${cls}` : ''}`, 'data-frame': String(((i % FRAME_COUNT) + FRAME_COUNT) % FRAME_COUNT) }, img);
  if (width) el.style.width = typeof width === 'number' ? `${width}px` : width;
  const write = (l) => {
    const text = alt != null ? (typeof alt === 'object' ? (alt[l] ?? alt.en) : alt) : frameAlt(l);
    img.alt = text;
    if (text === '') img.setAttribute('aria-hidden', 'true'); else img.removeAttribute('aria-hidden');
  };
  write(lang);
  if (warmed) preloadImage(frameSrc(i));
  return {
    el, img,
    setLang(l) { write(l); },
    setFrame(k) {
      const src = frameSrc(k);
      preloadImage(src);
      if (img.dataset.kvSrc) img.dataset.kvSrc = src; else img.src = src;
      img._kvDecoded = null;
      el.dataset.frame = String(((k % FRAME_COUNT) + FRAME_COUNT) % FRAME_COUNT);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Shared Chinese vocabulary for triplet words                         */
/* ------------------------------------------------------------------ */
const ZH_WORDS = {
  grasper: '抓钳', hook: '电钩', clipper: '施夹钳', scissors: '剪刀', irrigator: '冲洗器',
  retract: '牵拉', dissect: '分离', grasp: '抓取', clip: '上夹', cut: '剪断', aspirate: '吸引',
  gallbladder: '胆囊', 'cystic duct': '胆囊管', 'cystic-duct': '胆囊管', cystic_duct: '胆囊管', fluid: '液体',
};
// zhWord('cystic duct') -> '胆囊管'; unknown words -> undefined
export const zhWord = (en) => (en == null ? undefined : ZH_WORDS[String(en).trim().toLowerCase()]);
// words(lang) -> { grasper: '抓钳', ... } (English keys; English values for 'en')
export function words(lang = 'en') {
  const out = {};
  Object.keys(ZH_WORDS).forEach((k) => { if (!/[-_]/.test(k)) out[k] = lang === 'zh' ? ZH_WORDS[k] : k; });
  return out;
}
// One word in a language: English in, display text out
export const word = (en, lang = 'en') => (lang === 'zh' ? (zhWord(en) || en) : en);

/* ------------------------------------------------------------------ */
/* Tags, cards, swatches, readouts, lamps                              */
/* ------------------------------------------------------------------ */
// "Illustration" tag (brief rule 4): every schematic drawing carries one
export function illustrationTag(lang = 'en') {
  const el = html('span', { class: 'tag tag--illustration', 'data-kv-tag': '' });
  el.textContent = ks(lang).illustration;
  return el;
}

// card({ label, cls }) -> { el, body, setLabel(text) }
// --surface-1, 2px ink border, 5px hard shadow, Silkscreen label on top
export function card({ label = '', cls = '', tone = '' } = {}) {
  const lab = html('span', { class: 'kv-card__label micro' }, label);
  const body = html('div', { class: 'kv-card__body' });
  const el = html('div', { class: `kv-card${tone ? ` kv-card--${tone}` : ''}${cls ? ` ${cls}` : ''}` }, label ? lab : null, body);
  return { el, body, setLabel(text) { lab.textContent = text; if (!lab.isConnected && text) el.prepend(lab); } };
}

// swatch('a'|'b'|'c', label) -> model-group key: square hue fill + ink outline + label
export function swatch(group, label = '') {
  return html('span', { class: `kv-swatch kv-swatch--${group}` }, html('span', { class: 'kv-swatch__box', 'aria-hidden': 'true' }), label ? html('span', { class: 'kv-swatch__label' }, label) : null);
}

// readout({ label, value, tone }) -> { el, set(text) }: a big number (--font-num) with a small label
export function readout({ label = '', value = '', tone = '' } = {}) {
  const v = html('span', { class: 'kv-readout__value kv-num', lang: 'en' }, value);
  const l = html('span', { class: 'kv-readout__label' }, label);
  const el = html('div', { class: `kv-readout${tone ? ` kv-readout--${tone}` : ''}` }, v, l);
  return { el, value: v, label: l, set(text) { v.textContent = text; }, setLabel(text) { l.textContent = text; } };
}

// lamp({ label }) -> { el, on(bool) }: a square indicator that lights in --ok
// (with a tick) or stays dark (with a dash). Stepped transition.
export function lamp({ label = '', tone = 'ok' } = {}) {
  const box = html('span', { class: 'kv-lamp__box', 'aria-hidden': 'true' });
  box.innerHTML = spriteMarkup(tone === 'danger' ? 'cross' : 'tick', { size: 16 });
  const l = html('span', { class: 'kv-lamp__label' }, label);
  const el = html('span', { class: `kv-lamp kv-lamp--${tone}`, 'data-on': 'false' }, box, l);
  return { el, label: l, on(v) { el.dataset.on = String(!!v); }, setLabel(text) { l.textContent = text; } };
}

// frameTile({ size, state, label, index, lang }) -> a REAL video frame tile
// (CholecT50, lc-1..4; cycles through them unless index is given). size is the
// tile WIDTH in px (16:9, so the height is size * 9 / 16); state 'lit' | 'dim' |
// 'plain'. Returns the element; el.setLang(lang) updates its alt text.
export function frameTile({ size = 40, state = 'plain', label = '', index, lang = 'en' } = {}) {
  const i = index == null ? nextFrame() : index;
  const el = html('span', { class: 'kv-frame', 'data-state': state, style: `--kv-frame:${size}px` });
  const ph = photo(i, { lang, cls: 'kv-frame__photo' });
  el.append(ph.el);
  if (label) el.append(html('span', { class: 'kv-frame__label kv-num', lang: 'en' }, label));
  el.setLang = (l) => ph.setLang(l);
  el.setFrame = (k) => ph.setFrame(k);
  return el;
}

/* ------------------------------------------------------------------ */
/* Triplet chip: tool · verb · target                                  */
/* ------------------------------------------------------------------ */
// tripletChip({ tool, verb, target, state, lang, size, labels })
//   state  'plain' | 'ok' | 'wrong' | 'ghost'   (set later with chip.setState)
//   size   'md' (default) | 'sm' (no part labels, one line)
//   labels true: tiny TOOL / VERB / TARGET labels over each cell
//   wrongParts ['target'] marks single cells wrong (cell-by-cell comparison)
// returns { el, cells: { tool, verb, target }, setState(s), markParts({tool,verb,target}), setLang(lang) }
export function tripletChip({ tool = '', verb = '', target = '', state = 'plain', lang = 'en', size = 'md', labels = size !== 'sm', words = {} } = {}) {
  const mk = (part, text) => {
    const lab = html('span', { class: 'kv-trip__part' });
    const word = html('span', { class: 'kv-trip__word' }, text);
    const mark = html('span', { class: 'kv-trip__cellmark', 'aria-hidden': 'true' });
    const cell = html('span', { class: `kv-trip__cell kv-trip__cell--${part}`, 'data-part': part }, labels ? lab : null, word, mark);
    return { cell, lab, word, mark };
  };
  // src: the words as given (normally English); shown through word(src, lang)
  const src = { tool, verb, target };
  const c = { tool: mk('tool', word(tool, lang)), verb: mk('verb', word(verb, lang)), target: mk('target', word(target, lang)) };
  const markBox = html('span', { class: 'kv-trip__mark', 'aria-hidden': 'true' });
  markBox.innerHTML = spriteMarkup('tick', { size: 16, cls: 'kv-trip__tick' }) + spriteMarkup('cross', { size: 16, cls: 'kv-trip__cross' });
  const el = html('span', { class: `kv-trip kv-trip--${size}`, 'data-state': state }, c.tool.cell, c.verb.cell, c.target.cell, markBox);
  const status = html('span', { class: 'sr-only' });
  el.append(status);
  let curLang = lang;
  const relabel = () => {
    const s = { ...ks(curLang), ...(words[curLang] || {}) };
    c.tool.lab.textContent = s.tool;
    c.verb.lab.textContent = s.verb;
    c.target.lab.textContent = s.target;
    const st = el.dataset.state;
    status.textContent = st === 'ok' ? ` (${s.correct})` : st === 'wrong' ? ` (${s.wrong})` : '';
  };
  const rewrite = () => ['tool', 'verb', 'target'].forEach((k) => { c[k].word.textContent = word(src[k], curLang); });
  relabel();
  return {
    el,
    cells: { tool: c.tool.cell, verb: c.verb.cell, target: c.target.cell },
    setState(s) { el.dataset.state = s; relabel(); },
    // per-cell verdicts: { tool: 'ok', verb: 'ok', target: 'wrong' } (null clears)
    markParts(p = {}) {
      ['tool', 'verb', 'target'].forEach((k) => {
        const v = p[k];
        const cell = c[k].cell;
        if (!v) { delete cell.dataset.verdict; c[k].mark.innerHTML = ''; return; }
        cell.dataset.verdict = v;
        c[k].mark.innerHTML = spriteMarkup(v === 'ok' ? 'tick' : 'cross', { size: 12 });
      });
    },
    // English words are shown in Chinese automatically when lang is 'zh'
    // (shared vocabulary, zhWord); words without an entry are shown as given
    setWords({ tool: a, verb: b, target: d } = {}) {
      if (a != null) src.tool = a;
      if (b != null) src.verb = b;
      if (d != null) src.target = d;
      rewrite();
    },
    setLang(l) { curLang = l; relabel(); rewrite(); },
  };
}

/* ------------------------------------------------------------------ */
/* Bars, rule lines, arrows: one progress value per object             */
/* ------------------------------------------------------------------ */
// bar({ max, value, format, tone, label })
//   tone   '' (ink-outlined --surface-3) | 'accent' | 'ok' | 'danger' | 'flag' | 'fix' | 'a' | 'b' | 'c'
//   The fill width and the value label (--font-num) are both set from ONE number in set(v).
// returns { el, set(v), get(), tweenTo(v, { gsap, animate, duration, ease, delay }), setTone(t), kill() }
export function bar({ max = 1, value = 0, format = fmt.f3, tone = '', showValue = true, valueInside = false } = {}) {
  const fill = html('span', { class: 'kv-bar__fill' });
  const val = html('span', { class: 'kv-bar__val kv-num', lang: 'en' });
  const track = html('span', { class: 'kv-bar__track' }, fill);
  const el = html('div', { class: `kv-bar${tone ? ` kv-bar--${tone}` : ''}${valueInside ? ' kv-bar--inside' : ''}` }, track, showValue ? val : null);
  const st = { v: value };
  let tw = null;
  const apply = () => {
    const p = clamp(st.v / max, 0, 1);
    el.style.setProperty('--kv-p', p.toFixed(5));
    val.textContent = format(st.v);
  };
  apply();
  return {
    el,
    fill,
    valueEl: val,
    set(v) { tw?.kill(); tw = null; st.v = v; apply(); },
    get: () => st.v,
    tweenTo(v, { gsap = window.gsap, animate = true, duration = 0.9, ease = 'power3.out', delay = 0 } = {}) {
      tw?.kill(); tw = null;
      if (!gsap || !animate) { st.v = v; apply(); return null; }
      tw = gsap.to(st, { v, duration, ease, delay, onUpdate: apply });
      return tw;
    },
    setTone(t) { el.className = el.className.replace(/\bkv-bar--(?!inside)\S+/g, '').trim(); if (t) el.classList.add(`kv-bar--${t}`); },
    kill() { tw?.kill(); tw = null; },
  };
}

// ruleLine({ max, value, label, orientation }) -> a dashed ink line with a
// flag-shaped label, absolutely positioned in its (position: relative) parent
// at value / max of the parent's width ('v', default) or height ('h').
// returns { el, set(v), tweenTo(v, opts), setLabel(html), show(bool) }
export function ruleLine({ max = 1, value = 0, label = '', orientation = 'v', side = 'top' } = {}) {
  const lab = html('span', { class: 'kv-rule__label' });
  lab.innerHTML = label;
  const el = html('div', { class: `kv-rule kv-rule--${orientation} kv-rule--${side}` }, html('span', { class: 'kv-rule__line', 'aria-hidden': 'true' }), lab);
  const st = { v: value };
  let tw = null;
  const apply = () => el.style.setProperty('--kv-p', clamp(st.v / max, 0, 1).toFixed(5));
  apply();
  return {
    el,
    label: lab,
    set(v) { tw?.kill(); tw = null; st.v = v; apply(); },
    get: () => st.v,
    tweenTo(v, { gsap = window.gsap, animate = true, duration = 0.9, ease = 'power3.out', delay = 0 } = {}) {
      tw?.kill(); tw = null;
      if (!gsap || !animate) { st.v = v; apply(); return null; }
      tw = gsap.to(st, { v, duration, ease, delay, onUpdate: apply });
      return tw;
    },
    setLabel(h) { lab.innerHTML = h; },
    show(on) { el.dataset.hidden = on ? 'false' : 'true'; },
    kill() { tw?.kill(); tw = null; },
  };
}

// arrow({ x1, y1, x2, y2, head, tone }) -> SVG <g>: a straight 2px line with a
// square pixel arrowhead. set(p) draws it to fraction p (0..1): the line and
// the head move together from one value.
// returns { el, set(p), tweenTo(p, opts) }
export function arrow({ x1 = 0, y1 = 0, x2 = 100, y2 = 0, head = 8, tone = '', progress = 1, width = 2 } = {}) {
  const g = svg('g', { class: `kv-arrow${tone ? ` kv-arrow--${tone}` : ''}` });
  const line = svg('line', { class: 'kv-arrow__line', x1, y1, x2: x1, y2: y1, 'stroke-width': width });
  // pixel head: three stacked squares narrowing to the tip (crisp)
  const hd = svg('g', { class: 'kv-arrow__head' });
  const u = head / 4;
  [[0, -2, 1, 4], [1, -1.5, 1, 3], [2, -1, 1, 2], [3, -0.5, 1, 1]].forEach(([x, y, w, h]) => {
    hd.append(svg('rect', { x: (x - 4) * u, y: y * u, width: w * u + 0.01, height: h * u, 'shape-rendering': 'crispEdges' }));
  });
  g.append(line, hd);
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const st = { p: progress };
  let tw = null;
  const apply = () => {
    const p = clamp(st.p, 0, 1);
    const ex = x1 + (x2 - x1) * p;
    const ey = y1 + (y2 - y1) * p;
    // the line stops where the head starts
    const back = Math.min(head * 0.75, len * p);
    line.setAttribute('x2', ex - ((x2 - x1) / len) * back);
    line.setAttribute('y2', ey - ((y2 - y1) / len) * back);
    hd.setAttribute('transform', `translate(${ex} ${ey}) rotate(${ang})`);
    g.style.opacity = p > 0.001 ? '' : '0';
  };
  apply();
  return {
    el: g,
    set(p) { tw?.kill(); tw = null; st.p = p; apply(); },
    get: () => st.p,
    tweenTo(p, { gsap = window.gsap, animate = true, duration = 0.7, ease = 'power3.out', delay = 0 } = {}) {
      tw?.kill(); tw = null;
      if (!gsap || !animate) { st.p = p; apply(); return null; }
      tw = gsap.to(st, { p, duration, ease, delay, onUpdate: apply });
      return tw;
    },
    kill() { tw?.kill(); tw = null; },
  };
}

// countUp(el, { from, to, format, gsap, animate, duration, ease }) -> tween | null
// Writes format(v) into el. Without animation it writes the final value at once.
export function countUp(el, { from = 0, to = 0, format = fmt.int, gsap = window.gsap, animate = true, duration = 1.0, ease = 'power3.out', delay = 0 } = {}) {
  if (el._kvCount) { el._kvCount.kill(); el._kvCount = null; }
  if (!gsap || !animate) { el.textContent = format(to); return null; }
  const st = { v: from };
  el.textContent = format(from);
  el._kvCount = gsap.to(st, { v: to, duration, ease, delay, onUpdate: () => { el.textContent = format(st.v); }, onComplete: () => { el._kvCount = null; } });
  return el._kvCount;
}

/* ------------------------------------------------------------------ */
/* SVG text: keep labels >= 12px rendered                              */
/* ------------------------------------------------------------------ */
// fitSvgText(svgEl, { w, h, px = 13, prop = '--kv-svg-text' }) sets a CSS
// custom property on the svg: the font size in viewBox units that renders
// at least px. Call on resize (observe() below) and use it in CSS:
// font-size: var(--kv-svg-text). Returns the scale (rendered px per unit).
export function fitSvgText(svgEl, { w, h, px = 13, prop = '--kv-svg-text', max = 40 } = {}) {
  const r = svgEl.getBoundingClientRect();
  if (!r.width || !r.height) return 0;
  const scale = Math.min(r.width / w, r.height / h);
  svgEl.style.setProperty(prop, `${Math.min(max, px / scale).toFixed(2)}px`);
  return scale;
}
// observe(el, fn) -> disconnect(): ResizeObserver wrapper
export function observe(el, fn) {
  if (!('ResizeObserver' in window)) { window.addEventListener('resize', fn); return () => window.removeEventListener('resize', fn); }
  const ro = new ResizeObserver(() => fn());
  ro.observe(el);
  return () => ro.disconnect();
}

/* ------------------------------------------------------------------ */
/* Captions (contract: deck-and-viz-contract.md, rules 4 and 5)        */
/* ------------------------------------------------------------------ */
// steps: [{ title, text }] (HTML strings, trusted: from the module's STRINGS)
function fillCaption(li, k, n, c) {
  li.innerHTML = '<span class="viz-caption__step"></span><span class="viz-caption__title"></span><span class="viz-caption__text"></span>';
  li.children[0].textContent = `${k + 1} / ${n}`;
  li.children[1].innerHTML = c.title;
  li.children[2].innerHTML = c.text;
}
// captionList(steps) -> ol.viz-steps > li.viz-caption (every caption, in order)
export function captionList(steps) {
  const ol = document.createElement('ol');
  ol.className = 'viz-steps';
  steps.forEach((c, k) => {
    const li = document.createElement('li');
    li.className = 'viz-caption';
    fillCaption(li, k, steps.length, c);
    ol.append(li);
  });
  return ol;
}
// writeCaption(box, steps, i): the deck's live caption for step i.
// Layout is worked out once: every step's caption is laid into the same grid
// cell (hidden, aria-hidden), so the box is as tall as the TALLEST step in the
// current language and width, and nothing under or beside it moves on a step
// change. The one visible caption (aria-live="polite") sits in the same cell
// and its text crossfades in place. Rebuilt only when the steps change
// (language toggle); a resize reflows all of them together.
export function writeCaption(box, steps, i) {
  let live = box.querySelector(':scope > .kv-cap__live');
  if (!live) {
    live = document.createElement('div');
    live.className = 'viz-caption kv-cap__live';
    live.setAttribute('aria-live', 'polite');
    box.replaceChildren(live);
    box.classList.add('kv-cap--stack');
  }
  const sig = steps.map((c) => `${c.title}\u0001${c.text}`).join('\u0002');
  if (box._kvSig !== sig) {
    box._kvSig = sig;
    box.querySelectorAll(':scope > .kv-cap__ghost').forEach((g) => g.remove());
    steps.forEach((c, k) => {
      const g = document.createElement('div');
      g.className = 'viz-caption kv-cap__ghost';
      g.setAttribute('aria-hidden', 'true');
      fillCaption(g, k, steps.length, c);
      box.append(g);
    });
    box._kvStep = undefined;
  }
  const prev = box._kvStep;
  fillCaption(live, i, steps.length, steps[i] || { title: '', text: '' });
  box._kvStep = i;
  if (prev !== undefined && prev !== i) {
    live.classList.remove('kv-cap__live--in');
    void live.offsetWidth; // restart the fade
    live.classList.add('kv-cap__live--in');
  }
}

/* ------------------------------------------------------------------ */
/* figure(): the standard module skeleton and the fixed flow box       */
/* ------------------------------------------------------------------ */
// const f = figure(root, ctx, { strings, title, illustration, frame, caption, flowHeight })
//   strings       the module's STRINGS ({ en: {...}, zh: {...} }); each needs
//                 `summary` and `steps: [{ title, text }]`; optional `title`
//   illustration  true: the "Illustration" tag in the head row
//   title         true: strings.title (Pixelify) in the head row
//   frame         true (default): card frame around the figure
//   caption       true (default when steps > 1): live caption under the frame (deck)
//   flowHeight    CSS length for the flow figure box (default: the contract's
//                 max(300px, min(460px, 56svh)))
// returns {
//   root, fig, head, stage,        stage: draw here (position: relative, fills the frame)
//   s(),                            current language's strings
//   lang, flow,                     current language, ctx.mode === 'flow'
//   setStep(i),                     live caption (deck); call from render()
//   setLang(lang),                  rewrite tag, title, summary, caption, list
//   destroy()
// }
// DOM:  .viz.kv > .kv-fig(.kv-fig--frame) > [.kv-head > .kv-title + .tag] + .kv-stage
//       .viz.kv > .kv-cap          (deck, live caption)
//       .viz.kv > ol.viz-steps     (flow, every caption, LAST child)
export function figure(root, ctx, { strings, title = false, illustration = false, frame = true, caption, flowHeight = '', steps } = {}) {
  const flow = ctx.mode === 'flow';
  let lang = ctx.lang;
  const S = () => strings[lang] || strings.en;
  const nSteps = steps || (S().steps ? S().steps.length : 1);
  const withCaption = caption ?? nSteps > 1;
  root.classList.add('kv');
  root.setAttribute('role', 'group');
  root.replaceChildren();
  const fig = html('div', { class: `kv-fig${frame ? ' kv-fig--frame' : ''}` });
  if (flowHeight) fig.style.setProperty('--kv-flow-h', flowHeight);
  const head = html('div', { class: 'kv-head' });
  const titleEl = title ? html('span', { class: 'kv-title' }) : null;
  const tag = illustration ? illustrationTag(lang) : null;
  if (titleEl || tag) { if (titleEl) head.append(titleEl); else head.append(html('span')); if (tag) head.append(tag); fig.append(head); }
  const stage = html('div', { class: 'kv-stage' });
  fig.append(stage);
  root.append(fig);
  const cap = (!flow && withCaption) ? html('div', { class: 'kv-cap' }) : null;
  if (cap) root.append(cap);
  let step = 0;
  const writeList = () => {
    if (!flow || !withCaption) return;
    const ol = captionList(S().steps);
    const old = root.querySelector(':scope > ol.viz-steps');
    if (old) old.replaceWith(ol); else root.append(ol);
  };
  const writeStatic = () => {
    const s = S();
    root.setAttribute('aria-label', s.summary || '');
    if (titleEl) titleEl.innerHTML = s.title || '';
    if (tag) tag.textContent = ks(lang).illustration;
  };
  writeStatic();
  writeList();
  if (cap) writeCaption(cap, S().steps, 0);
  const api = {
    root, fig, head, stage, flow,
    get lang() { return lang; },
    s: S,
    setStep(i) { step = i; if (cap) writeCaption(cap, S().steps, i); },
    setLang(l) { lang = l; writeStatic(); writeList(); if (cap) writeCaption(cap, S().steps, step); },
    destroy() { root.replaceChildren(); root.classList.remove('kv'); },
  };
  return api;
}

/* ------------------------------------------------------------------ */
/* Motion helpers                                                      */
/* ------------------------------------------------------------------ */
// crossfade(gsap, el): the reduced-motion transition (opacity only, ~0.35s)
export function crossfade(gsap, el, duration = 0.35) {
  if (!gsap) return null;
  return gsap.fromTo(el, { opacity: 0.25 }, { opacity: 1, duration, ease: 'none' });
}
// show(el, on, { gsap, animate, delay }): fade an element in or out (opacity
// only, never below the token colours: use for whole groups, not dimming text)
export function show(el, on, { gsap = window.gsap, animate = false, duration = 0.5, delay = 0 } = {}) {
  const o = on ? 1 : 0;
  if (!gsap) { el.style.opacity = o; el.style.visibility = on ? '' : 'hidden'; return null; }
  gsap.killTweensOf(el, 'opacity,visibility');
  if (!animate) { gsap.set(el, { autoAlpha: o }); return null; }
  return gsap.to(el, { autoAlpha: o, duration, delay, ease: on ? 'power2.out' : 'power1.in' });
}
