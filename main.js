'use strict';

const obsidian = require('obsidian');
const { Plugin, ItemView, PluginSettingTab, Setting, TFile } = obsidian;

const VIEW_TYPE = 'cosmos-galaxy';
const DEFAULTS = { name: '', openOnStartup: true, autoRotate: true, tumble: true, lastVisit: 0, holeNote: '' };
const DIVE_IN = 1.5;
const DIVE_OUT = 0.8;
const STAR_IN = 1.1;

const TAU = Math.PI * 2;
const DAY = 86400000;
const HOLE_R = 44;
const HOME_PITCH = 0.92;
const SERIES = { pages: '#d95926', ideas: '#199e70', links: '#3987e5', updated: '#9085e9' };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const nearAngle = (target, cur) => target + Math.round((cur - target) / (Math.PI * 2)) * Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(r) {
  return Math.sqrt(-2 * Math.log(1 - r() * 0.999999)) * Math.cos(TAU * r());
}

function el(tag, cls, parent, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}

function icon(d, parent) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'cosmos-ico');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', d);
  s.appendChild(p);
  if (parent) parent.appendChild(s);
  return s;
}

const ICONS = {
  minus: 'M5 12h14',
  plus: 'M12 5v14M5 12h14',
  reset: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5',
  pause: 'M9 5v14M15 5v14',
  play: 'M8 5l11 7-11 7z',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  back: 'M15 6l-6 6 6 6',
  close: 'M6 6l12 12M18 6L6 18',
};

function plural(n, word) {
  return n + ' ' + word + (n === 1 ? '' : 's');
}

function ago(ts, now) {
  const d = Math.max(0, now - ts);
  if (d < 90000) return 'just now';
  if (d < 3600000) return plural(Math.round(d / 60000), 'minute') + ' ago';
  if (d < DAY) return plural(Math.round(d / 3600000), 'hour') + ' ago';
  return plural(Math.round(d / DAY), 'day') + ' ago';
}

function shortDate(ts) {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/* ------------------------------------------------------------------ */
/* Model: turn pages into clusters, stars and constellation lines      */
/* ------------------------------------------------------------------ */

// Soft star colours for families of related notes. Notes that belong to no family stay white.
const TINTS = ['#fff1c9', '#ff9d6b', '#9fe3cf', '#c49bff', '#ffcf73', '#e6e1f5', '#8fd6a0', '#f2b880', '#7fd8e8', '#7cc2ff', '#ff8f86', '#b5c7ff'];
const ZODIAC = {"Aqr":{"v":[[1.0,-0.0066],[0.9367,0.0224],[0.4677,0.2014],[0.0798,0.444],[-0.0993,0.3957],[-0.1802,0.4577],[-0.2538,0.4533],[-0.4444,0.115],[-0.7322,0.0342],[-0.6195,-0.5214],[0.0668,-0.1662],[-0.0461,0.1086],[-0.1402,0.5214],[-0.774,-0.4824],[-1.0,-0.3932]],"e":[[0,1],[1,2],[2,3],[2,10],[3,4],[3,11],[4,5],[5,6],[5,12],[6,7],[7,8],[8,9],[8,13],[8,14]]},"Ari":{"v":[[-1.0,0.6423],[0.4946,-0.0022],[0.9527,-0.4073],[1.0,-0.6423]],"e":[[0,1],[1,2],[2,3]]},"Cnc":{"v":[[-0.5299,-0.7273],[-0.1828,-0.0894],[-0.1486,0.2469],[-0.2241,1.0],[0.5299,-1.0]],"e":[[0,1],[1,2],[1,4],[2,3]]},"Cap":{"v":[[1.0,0.653],[0.9126,0.4449],[0.7257,0.1725],[0.3393,-0.5016],[0.2193,-0.653],[-0.5173,-0.252],[-1.0,0.3033],[-0.8391,0.2627],[-0.4407,0.2641],[-0.0826,0.2355]],"e":[[0,1],[0,9],[1,2],[2,3],[3,4],[4,5],[5,6],[6,7],[7,8],[8,9]]},"Gem":{"v":[[1.0,0.0442],[0.8141,0.0311],[0.331,0.2607],[-0.2587,0.7517],[-0.7461,0.9356],[-1.0,0.5722],[-0.8013,0.4461],[-0.4707,-0.0465],[-0.1115,-0.1881],[0.506,-0.5839],[0.3388,-0.9356],[-0.4381,-0.5769]],"e":[[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,7],[7,8],[7,11],[8,9],[9,10]]},"Leo":{"v":[[0.6743,-0.476],[0.6816,-0.1542],[0.4773,0.0462],[-0.372,0.1151],[-1.0,-0.2453],[-0.3963,-0.2283],[0.5244,0.2851],[0.8843,0.476],[1.0,0.3323]],"e":[[0,1],[0,5],[1,2],[2,3],[2,6],[3,4],[4,5],[6,7],[7,8]]},"Lib":{"v":[[0.2099,-0.5512],[0.5373,0.3369],[-0.0712,1.0],[-0.5066,0.4652],[-0.5067,-0.8349],[-0.5373,-1.0]],"e":[[0,1],[1,2],[1,3],[2,3],[3,4],[4,5]]},"Psc":{"v":[[-0.4104,0.3807],[-0.3815,0.6392],[-0.4649,0.5107],[-0.3915,0.2184],[-0.6132,-0.0196],[-0.7828,-0.2839],[-1.0,-0.5669],[-0.8948,-0.5493],[-0.7459,-0.449],[-0.6165,-0.4234],[-0.4328,-0.3657],[-0.3164,-0.3545],[-0.1652,-0.3695],[0.3581,-0.3977],[0.5722,-0.447],[0.7061,-0.4101],[0.7969,-0.4519],[0.84,-0.5458],[0.7298,-0.6392],[0.5554,-0.6169],[0.504,-0.542],[1.0,-0.5176]],"e":[[0,1],[0,2],[0,3],[1,2],[3,4],[4,5],[5,6],[6,7],[7,8],[8,9],[9,10],[10,11],[11,12],[12,13],[13,14],[14,15],[14,20],[15,16],[16,17],[17,18],[17,21],[18,19],[19,20]]},"Sgr":{"v":[[0.6218,-0.4664],[0.5416,-0.2906],[0.6122,0.021],[0.5265,0.3319],[0.779,0.62],[-0.2572,-1.0],[-0.2874,-0.7196],[-0.0088,0.041],[0.2483,0.236],[-0.7016,-0.8611],[-0.8222,-0.3975],[-0.839,0.2376],[-0.5444,0.3628],[-0.3658,0.3991],[-0.2114,0.3536],[0.1021,0.286],[0.839,-0.0434],[-0.0754,0.1914],[-0.0458,0.599],[-0.1281,0.6476],[-0.2604,0.7893],[-0.3305,0.8653],[-0.3376,1.0],[0.0654,0.6432],[0.1214,0.5297]],"e":[[0,1],[1,2],[1,7],[1,16],[2,3],[2,8],[2,16],[3,4],[3,8],[5,6],[6,7],[7,8],[7,17],[8,15],[9,10],[10,11],[11,12],[12,13],[13,14],[14,15],[15,17],[15,18],[15,24],[18,19],[18,23],[19,20],[20,21],[21,22],[23,24]]},"Sco":{"v":[[0.9444,0.4426],[0.9482,0.7457],[0.8696,1.0],[0.5199,0.5158],[0.3609,0.4506],[0.2358,0.3035],[-0.0209,-0.2024],[-0.0453,-0.5166],[-0.0817,-0.8829],[-0.3516,-0.9734],[-0.7474,-1.0],[-0.9482,-0.7813],[-0.8767,-0.6734],[-0.7475,-0.4889]],"e":[[0,1],[1,2],[1,3],[3,4],[4,5],[5,6],[6,7],[7,8],[8,9],[9,10],[10,11],[11,12],[12,13]]},"Tau":{"v":[[-1.0,0.4483],[-0.0764,0.0857],[0.0297,0.0444],[0.16,0.028],[0.1148,0.1454],[0.0335,0.2471],[-0.781,0.9171],[0.4436,-0.1622],[0.9606,-0.3195],[0.4116,-0.563],[1.0,-0.3624],[0.8338,-0.9171]],"e":[[0,1],[1,2],[2,3],[3,4],[3,7],[4,5],[5,6],[7,8],[8,9],[8,10],[10,11]]},"Vir":{"v":[[1.0,0.3004],[0.9402,0.0824],[0.6037,-0.0257],[0.367,-0.0583],[0.068,-0.2299],[-0.0917,-0.4708],[-0.641,-0.259],[-0.9586,-0.2543],[0.1501,0.4708],[0.2192,0.1465],[-0.1922,-0.022],[-0.4823,0.0694],[-1.0,0.0896]],"e":[[0,1],[1,2],[2,3],[3,4],[3,9],[4,5],[4,10],[5,6],[6,7],[8,9],[10,11],[11,12]]}};
const ZODIAC_NAME = { Ari: 'Aries', Tau: 'Taurus', Gem: 'Gemini', Cnc: 'Cancer', Leo: 'Leo', Vir: 'Virgo', Lib: 'Libra', Sco: 'Scorpius', Sgr: 'Sagittarius', Cap: 'Capricornus', Aqr: 'Aquarius', Psc: 'Pisces' };
// Map top-level folder names to zodiac signs (Ari Tau Gem Cnc Leo Vir Lib Sco Sgr Cap Aqr Psc).
// Example: { 'Projects': 'Leo', 'Journal': 'Vir' }. Unlisted folders use the default layout.
const GROUP_ZODIAC = {};
// Lay a constellation's stars along a zodiac stick figure: bright stars on the figure's stars,
// the rest spaced along its lines. Returns the figure's line segments as star-index pairs.
function zodiacLayout(c, stars, key) {
  const fig = ZODIAC[key];
  if (!fig) return null;
  const ids = c.cores.concat(c.stars.filter((i) => c.cores.indexOf(i) < 0));
  const N = ids.length;
  let V = fig.v.length;
  let segs = fig.e.slice();
  if (N < V) { V = N; segs = segs.filter((e) => e[0] < V && e[1] < V); }
  const R = Math.max(95, Math.sqrt(N) * 36);
  c.zR = R;
  const r = rng(hashStr(c.key) ^ 0x2dd1);
  const put = (i, x, y, main) => { const s = stars[i]; s.zu = x * R; s.zv = y * R; s.x = x * R; s.z = -y * R; s.y = 0; s.size = main ? Math.max(s.size, 2.5) : Math.min(s.size, 1.05); };
  for (let k = 0; k < V; k++) put(ids[k], fig.v[k][0], fig.v[k][1], true);
  // share the remaining stars between the lines by length
  const len = segs.map((e) => Math.hypot(fig.v[e[0]][0] - fig.v[e[1]][0], fig.v[e[0]][1] - fig.v[e[1]][1]));
  const total = len.reduce((a, b) => a + b, 0) || 1;
  const extra = N - V;
  const want = len.map((l) => (l / total) * extra);
  const cnt = want.map(Math.floor);
  let left = extra - cnt.reduce((a, b) => a + b, 0);
  want.map((w, j) => [w - Math.floor(w), j]).sort((a, b) => b[0] - a[0]).forEach(([, j]) => { if (left > 0) { cnt[j]++; left--; } });
  const out = [];
  let next = V;
  segs.forEach((e, j) => {
    const a = fig.v[e[0]], b = fig.v[e[1]];
    let prev = ids[e[0]];
    for (let q = 1; q <= cnt[j]; q++) {
      const t = q / (cnt[j] + 1);
      const i = ids[next++];
      put(i, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, false);
      out.push([prev, i, 2]);
      prev = i;
    }
    out.push([prev, ids[e[1]], 2]);
  });
  return out;
}
// Map top-level folder names to a colour index (0-11) in TINTS. Example: { 'Projects': 0, 'Journal': 1 }.
const GROUP_TINT = {};

// Families of related notes: same folder, then same ticket number (MP-3618), then daily notes,
// then the same title before " - " (The Essay, The Essay - Revision). A family needs two notes.
function assignGroups(clusters, useFolders) {
  if (useFolders) {
    for (const c of clusters) c.group = c.name;
    return;
  }
  const rules = [
    (c) => (c.pages[0].folder ? c.pages[0].folder.split('/')[0] : null),
    (c) => {
      const m = /\b([A-Z][A-Z0-9]*-\d+)\b/.exec(c.name);
      return m ? m[1] : null;
    },
    (c) => (/^\d{4}-\d{2}-\d{2}\b/.test(c.name) ? 'Daily notes' : null),
    (c) => {
      const i = c.name.indexOf(' - ');
      return (i > 0 ? c.name.slice(0, i) : c.name).trim() || null;
    },
  ];
  for (const rule of rules) {
    const found = new Map();
    for (const c of clusters) {
      if (c.group) continue;
      const k = rule(c);
      if (!k) continue;
      if (!found.has(k)) found.set(k, []);
      found.get(k).push(c);
    }
    for (const [k, list] of found) if (list.length > 1) for (const c of list) c.group = k;
  }
}

function buildModel(pages) {
  const useFolders = pages.length > 60;
  const map = new Map();
  for (const p of pages) {
    const key = useFolders ? (p.folder ? p.folder.split('/')[0] : '/') : p.path;
    const name = useFolders ? (p.folder ? key : 'Vault root') : p.name;
    let g = map.get(key);
    if (!g) {
      g = { key, name, pages: [], count: 0, group: null };
      map.set(key, g);
    }
    g.pages.push(p);
    g.count += Math.max(1, p.headings.length);
  }
  const clusters = [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const stars = [];
  const edges = [];
  const coreOf = new Map();
  const sizes = [2.6, 2.1, 1.75, 1.4, 1.15, 1.0];
  const lens = [0, 54, 40, 30, 24, 20];

  assignGroups(clusters, useFolders);
  const groupNames = [...new Set(clusters.map((c) => c.group).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const tintOf = new Map(groupNames.map((g, i) => [g, GROUP_TINT[g] != null ? GROUP_TINT[g] : i % TINTS.length]));

  // 1. Each constellation is built around its own centre first, so its real size is known before placing it.
  clusters.forEach((c, ci) => {
    c.index = ci;
    c.tint = c.group ? tintOf.get(c.group) : -1;
    c.stars = [];
    c.cores = [];
    // A short note (one page, at most one heading) is a small body, not a full constellation.
    c.minor = c.pages.length === 1 && c.count <= 1;
    c.pages.sort((a, b) => a.path.localeCompare(b.path));

    c.pages.forEach((p, pi) => {
      const pr = rng(hashStr(p.path) ^ 0x9e3779b9);
      let px = 0;
      let py = 0;
      let pz = 0;
      if (c.pages.length > 1) {
        const a = pr() * TAU;
        const d = 30 + Math.sqrt(pi) * 38;
        px += Math.cos(a) * d;
        pz += Math.sin(a) * d;
        py += gauss(pr) * 18;
      }
      const core = stars.length;
      stars.push({
        x: px, y: py, z: pz, size: c.minor && !c.group ? 1.6 : sizes[0], cluster: ci, kind: 'page', path: p.path, line: 0,
        label: p.name, page: p.name, ph: pr() * TAU, sp: 0.6 + pr() * 1.6, kids: [], depth: 0, tint: c.tint,
      });
      c.stars.push(core);
      c.cores.push(core);
      coreOf.set(p.path, core);
      // A lone top-level heading at the start is the note's title: it is the page star, not a second one.
      const titleFirst = p.headings.length > 0 && p.headings[0].level === 1 &&
        p.headings.filter((h) => h.level === 1).length === 1;

      // Big notes spread a little wider so their stars do not bunch up, but stay compact enough to sit beside their neighbours.
      const spread = (c.minor ? 0.45 : 1) * (1 + Math.min(0.45, p.headings.length / 110));
      const stack = [{ level: 0, idx: core, dir: pr() * TAU, n: 0 }];
      p.headings.forEach((h, hi) => {
        if (titleFirst && hi === 0) return;
        while (stack.length > 1 && stack[stack.length - 1].level >= h.level) stack.pop();
        const par = stack[stack.length - 1];
        const ps = stars[par.idx];
        const k = ++par.n;
        const depth = stack.length;
        let dir;
        if (par.level === 0) dir = par.dir + k * 2.39996323 + (pr() - 0.5) * 0.5;
        else dir = par.dir + (k % 2 ? 1 : -1) * (0.35 + 0.3 * Math.ceil(k / 2)) + (pr() - 0.5) * 0.3;
        const len = lens[Math.min(depth, 5)] * spread * (0.75 + 0.5 * pr()) * (1 + 0.3 * Math.floor((k - 1) / 7));
        const x = ps.x + Math.cos(dir) * len;
        const z = ps.z + Math.sin(dir) * len;
        const y = ps.y + gauss(pr) * 13;
        const next = p.headings[hi + 1];
        const span = next ? next.line - h.line : 12;
        const idx = stars.length;
        stars.push({
          x, y, z, size: sizes[Math.min(depth, 5)] + Math.min(0.5, span / 120), cluster: ci, kind: 'section',
          path: p.path, line: h.line, label: h.text, page: p.name, ph: pr() * TAU, sp: 0.6 + pr() * 1.6,
          kids: [], depth, tint: c.tint,
        });
        ps.kids.push(idx);
        c.stars.push(idx);
        edges.push([par.idx, idx, 0]);
        stack.push({ level: h.level, idx, dir, n: 0 });
      });
    });

    c.zodiac = GROUP_ZODIAC[c.name] || null;
    if (c.zodiac) {
      const ze = zodiacLayout(c, stars, c.zodiac);
      if (ze) for (const e of ze) edges.push(e); else c.zodiac = null;
    }
    let maxD = 0;
    for (const i of c.stars) maxD = Math.max(maxD, Math.hypot(stars[i].x, stars[i].z));
    c.foot = Math.max(c.minor ? 16 : 40, maxD + 10);
  });

  // 2. Lay the constellations out like a spiral galaxy. Families of related notes run one after another
  //    along an arm, spaced by their real size so no two overlap. Short notes with no family drift in the
  //    outer disk. The disk is stretched to the width the old orbit layout had, so the home zoom stays the same.
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const ordered = clusters.slice().sort((a, b) =>
    (a.group || a.name).localeCompare(b.group || b.name, undefined, { numeric: true }) || byName(a, b));
  const belt = ordered.filter((c) => c.minor && !c.group);
  const planets = ordered.filter((c) => !(c.minor && !c.group));
  const GAP = 30;
  const CLEAR = 150;
  const target = orbitWidth(planets, GAP, CLEAR);

  const families = [];
  for (const c of planets) {
    const last = families[families.length - 1];
    if (last && c.group && last.group === c.group) last.items.push(c);
    else families.push({ group: c.group, items: [c] });
  }
  const NA = planets.length > 30 ? 3 : 2;
  const armLen = new Array(NA).fill(0);
  families.slice().sort((a, b) => b.items.length - a.items.length || byName(a.items[0], b.items[0])).forEach((f) => {
    let k = 0;
    for (let j = 1; j < NA; j++) if (armLen[j] < armLen[k]) k = j;
    f.arm = k;
    armLen[k] += f.items.reduce((s, c) => s + 2 * c.foot + GAP, 0);
  });
  const armItems = [];
  for (let k = 0; k < NA; k++) armItems.push(families.filter((f) => f.arm === k).flatMap((f) => f.items));
  const armOff = (k) => 0.4 + (k / NA) * TAU;

  const tryPitch = (b) => {
    const done = [];
    let outer = CLEAR;
    for (let k = 0; k < NA; k++) {
      let r = CLEAR;
      for (const c of armItems[k]) {
        r = Math.max(r, CLEAR + c.foot);
        for (let guard = 0; guard < 6000; guard++, r += 4) {
          const ang = armOff(k) + Math.log(r / CLEAR) / b;
          const x = Math.sin(ang) * r;
          const z = -Math.cos(ang) * r;
          if (done.some((o) => Math.hypot(o.x - x, o.z - z) < o.c.foot + c.foot + GAP)) continue;
          done.push({ c, x, z, r, ang });
          outer = Math.max(outer, r + c.foot);
          break;
        }
      }
    }
    return { b, done, outer };
  };
  let best = null;
  for (const b of [0.2, 0.24, 0.28, 0.32, 0.37, 0.43]) {
    const t = tryPitch(b);
    if (!best || t.outer < best.outer) best = t;
  }
  // Stretching the whole disk keeps it a true spiral and only pulls constellations further apart.
  const stretch = Math.max(1, target / best.outer);
  const arms = [];
  for (let k = 0; k < NA; k++) arms.push({ off: armOff(k), b: best.b, r0: CLEAR * stretch });
  const outer = best.outer * stretch;
  for (const o of best.done) {
    o.c.ang = o.ang;
    o.c.rad = o.r * stretch;
  }

  let beltR = 0;
  if (belt.length) {
    beltR = Math.max(outer + 70, (belt.length * 44) / TAU);
    belt.forEach((c, k) => {
      const r = rng(hashStr(c.key) ^ 0x51ed);
      c.ang = 0.35 + ((k + 0.5 + (r() - 0.5) * 0.5) / belt.length) * TAU;
      c.rad = beltR + (r() - 0.5) * 60;
    });
  }
  const extent = belt.length ? beltR + 40 : outer;

  // The disk is not flat: it bows up on one side and down on the other, like a real warped galaxy,
  // and each constellation floats a little above or below it.
  const warp = (x, z) => {
    const rr = Math.hypot(x, z) / (extent || 1);
    return 90 * rr * rr * Math.sin(Math.atan2(x, -z) - 0.7);
  };
  clusters.forEach((c) => {
    const r = rng(hashStr(c.key) ^ 0x7a11);
    c.y = warp(Math.sin(c.ang) * c.rad, -Math.cos(c.ang) * c.rad) + gauss(r) * 26;
  });

  // Families get a coloured stretch of their arm, so the grouping is visible at a glance.
  const arcs = [];
  for (const f of families) {
    if (!f.group || f.items.length < 2) continue;
    const a = arms[f.arm];
    const rs = f.items.map((c) => c.rad);
    const r0 = Math.min(...rs) - f.items[0].foot * 0.6;
    const r1 = Math.max(...rs) + f.items[f.items.length - 1].foot * 0.6;
    const pts = [];
    for (let j = 0; j <= 40; j++) {
      const r = r0 + ((r1 - r0) * j) / 40;
      const ang = a.off + Math.log(Math.max(r, 1) / a.r0) / a.b;
      const x = Math.sin(ang) * r;
      const z = -Math.cos(ang) * r;
      pts.push([x, warp(x, z), z]);
    }
    arcs.push({ group: f.group, tint: f.items[0].tint, pts });
  }

  // 3. Move every constellation onto its place on the orbit.
  clusters.forEach((c) => {
    c.x = Math.sin(c.ang) * c.rad;
    c.z = -Math.cos(c.ang) * c.rad;
    for (const si of c.stars) {
      const s = stars[si];
      s.x += c.x;
      s.y += c.y;
      s.z += c.z;
      const rr = Math.hypot(s.x, s.z);
      if (rr < 118) {
        const f = 118 / (rr || 1);
        s.x *= f;
        s.z *= f;
      }
    }
    c.radius = c.foot;
    layoutFocus(c, stars);
    if (c.zodiac) c.rArc = c.zR * 1.1;
    c.byLabel = c.stars.slice().sort((a, b) => stars[b].size - stars[a].size);
  });

  const seen = new Set();
  for (const p of pages) {
    const a = coreOf.get(p.path);
    for (const t of p.links) {
      const b = coreOf.get(t);
      if (b == null || b === a) continue;
      const key = a < b ? a + ':' + b : b + ':' + a;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push([a, b, 1]);
    }
  }

  // Background dust and gas. Decoration only: these are not notes and cannot be clicked.
  // Dust gathers around constellations, along the spiral arms, in a round bulge around the black hole,
  // and thinly in a halo above and below the disk, so the galaxy has depth from every angle.
  const ar = rng(0xc0ffee);
  const nAmb = clamp(1700 - stars.length * 2, 600, 1600);
  const nBelt = belt.length ? 260 : 0;
  const amb = new Float32Array((nAmb + nBelt) * 5);
  const total = clusters.reduce((s, c) => s + c.count, 0) || 1;
  const onArm = (k, r) => arms[k].off + Math.log(Math.max(r, 1) / arms[k].r0) / arms[k].b;
  for (let i = 0; i < nAmb + nBelt; i++) {
    let x, y, z;
    let free = false;
    const roll = ar();
    if (i >= nAmb) {
      const a = ar() * TAU;
      const rr = beltR + gauss(ar) * 45;
      x = Math.cos(a) * rr;
      z = Math.sin(a) * rr;
      y = warp(x, z) + gauss(ar) * 12;
    } else if (clusters.length && roll < 0.38) {
      let pick = ar() * total;
      let c = clusters[0];
      for (const cc of clusters) {
        pick -= cc.count;
        if (pick <= 0) { c = cc; break; }
      }
      x = c.x + gauss(ar) * c.radius * 0.6;
      z = c.z + gauss(ar) * c.radius * 0.6;
      y = c.y + gauss(ar) * 26;
    } else if (roll < 0.76) {
      const k = Math.floor(ar() * arms.length);
      const rr = CLEAR * 0.85 + (extent - CLEAR * 0.85) * Math.pow(ar(), 0.85);
      const a = onArm(k, rr) + gauss(ar) * 0.16;
      x = Math.sin(a) * rr;
      z = -Math.cos(a) * rr;
      y = warp(x, z) + gauss(ar) * (8 + 22 * (1 - rr / extent));
    } else if (roll < 0.92) {
      const rr = 130 + Math.abs(gauss(ar)) * 110;
      const u = ar() * 2 - 1;
      const a = ar() * TAU;
      const q = Math.sqrt(1 - u * u);
      x = Math.cos(a) * q * rr;
      z = Math.sin(a) * q * rr;
      y = u * rr * 0.55;
      free = true;
    } else {
      const rr = extent * (0.35 + 0.75 * ar());
      const u = ar() * 2 - 1;
      const a = ar() * TAU;
      const q = Math.sqrt(1 - u * u);
      x = Math.cos(a) * q * rr;
      z = Math.sin(a) * q * rr;
      y = u * rr * 0.6;
      free = true;
    }
    const rr = Math.hypot(x, z);
    if (rr < 120 && (!free || Math.abs(y) < 60)) {
      const f = 120 / (rr || 1);
      x *= f;
      z *= f;
    }
    amb[i * 5] = x;
    amb[i * 5 + 1] = y;
    amb[i * 5 + 2] = z;
    amb[i * 5 + 3] = (i >= nAmb ? 0.15 + ar() * 0.4 : 0.2 + ar() * 0.55) * (free && rr > 300 ? 0.6 : 1);
    amb[i * 5 + 4] = 0.8 + ar() * 0.9;
  }

  // Soft clouds of coloured gas strung along the arms, plus a warm glow for the bulge.
  const clouds = [{ x: 0, y: 0, z: 0, r: 240, tint: 0, a: 0.22 }];
  const cr = rng(0x6a5);
  const gas = [1, 3, 6, 4, 1, 3];
  for (let k = 0; k < arms.length; k++) {
    for (let j = 0; j < 22; j++) {
      const rr = CLEAR + (extent * 0.98 - CLEAR) * ((j + cr()) / 22);
      const a = onArm(k, rr) + gauss(cr) * 0.09;
      const x = Math.sin(a) * rr;
      const z = -Math.cos(a) * rr;
      clouds.push({ x, y: warp(x, z) + gauss(cr) * 10, z, r: 60 + cr() * 100, tint: gas[Math.floor(cr() * gas.length)], a: 0.1 + cr() * 0.1 });
    }
  }

  return { clusters, stars, edges, amb, clouds, useFolders, orbits: [], arcs, arms, beltR, nBelt: belt.length, extent };
}

// The width the old solar-system layout reached: constellations packed onto rings, inside out.
// The spiral is stretched to this width so the galaxy keeps the zoom level the rings had.
function orbitWidth(planets, GAP, CLEAR) {
  let inner = CLEAR;
  let outer = CLEAR;
  let i = 0;
  while (i < planets.length) {
    let maxF = 0;
    let sum = 0;
    let n = 0;
    while (i < planets.length) {
      const c = planets[i];
      const mf = Math.max(maxF, c.foot);
      const s = sum + 2 * c.foot + GAP;
      if (n >= 4 && s / TAU > inner + mf + 340) break;
      maxF = mf;
      sum = s;
      n++;
      i++;
    }
    const R = Math.max(inner + maxF, (sum / TAU) * 1.04);
    outer = R + maxF;
    inner = R + maxF + GAP;
  }
  return outer;
}

// The tidy layout used when a constellation is opened: the page in the middle, its main sections
// clockwise from the top in the order they appear in the note, sub-sections fanned outward.
function layoutFocus(c, stars) {
  const single = c.pages.length === 1;
  const roots = single ? stars[c.cores[0]].kids : c.cores;
  const weigh = (i) => {
    const s = stars[i];
    let w = 0;
    for (const k of s.kids) w += weigh(k);
    s.wt = w || 1;
    return s.wt;
  };
  const deep = (i) => {
    let d = 0;
    for (const k of stars[i].kids) d = Math.max(d, deep(k));
    return d + 1;
  };
  let total = 0;
  let D = 1;
  for (const i of roots) {
    total += weigh(i);
    D = Math.max(D, deep(i));
  }
  const rOuter = Math.max(72 * D, (total * 13) / TAU, 96);
  const cd = Math.hypot(c.x, c.z) || 1;
  const off = Math.max(cd, rOuter + 300);
  c.fcx = (c.x / cd) * off;
  c.fcz = (c.z / cd) * off;
  c.rOuter = rOuter;
  c.rArc = rOuter + 16;
  c.sections = [];
  if (single) {
    const s = stars[c.cores[0]];
    s.fx = c.fcx;
    s.fy = c.y;
    s.fz = c.fcz;
  }
  const place = (i, a0, a1, d) => {
    const s = stars[i];
    const mid = (a0 + a1) / 2;
    const r = s.kids.length ? (rOuter * d) / D : rOuter;
    s.fx = c.fcx + Math.sin(mid) * r;
    s.fy = c.y;
    s.fz = c.fcz - Math.cos(mid) * r;
    let a = a0;
    for (const k of s.kids) {
      const span = ((a1 - a0) * stars[k].wt) / s.wt;
      place(k, a, a + span, d + 1);
      a += span;
    }
  };
  let a = roots.length === 1 ? -Math.PI : 0;
  roots.forEach((i, k) => {
    const span = (TAU * stars[i].wt) / total;
    place(i, a, a + span, 1);
    const pad = Math.min(0.03, span * 0.15);
    c.sections.push({ star: i, a0: a + pad, a1: a + span - pad, mid: a + span / 2, n: k + 1, label: stars[i].label });
    a += span;
  });
}

function computeStats(pages, model, now) {
  const nPages = pages.length;
  let ideas = 0;
  let links = 0;
  const degree = new Map();
  const folders = new Set();
  for (const p of pages) {
    ideas += Math.max(1, p.headings.length);
    links += p.links.length;
    folders.add(p.folder || '');
    degree.set(p.path, (degree.get(p.path) || 0) + p.links.length);
    for (const t of p.links) degree.set(t, (degree.get(t) || 0) + 1);
  }
  const updatedWeek = pages.filter((p) => now - p.mtime < 7 * DAY).length;

  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const perDay = [];
  for (let i = 29; i >= 0; i--) {
    const a = dayStart.getTime() - i * DAY;
    perDay.push({ ts: a, n: pages.filter((p) => p.mtime >= a && p.mtime < a + DAY).length });
  }

  const weeks = [];
  for (let i = 7; i >= 0; i--) {
    const cut = now - i * 7 * DAY;
    const alive = pages.filter((p) => p.ctime <= cut);
    weeks.push({
      ts: cut,
      pages: alive.length,
      ideas: alive.reduce((s, p) => s + Math.max(1, p.headings.length), 0),
      links: alive.reduce((s, p) => s + p.links.length, 0),
    });
  }

  const byName = new Map(pages.map((p) => [p.path, p]));
  const connected = [...degree.entries()]
    .filter(([path, d]) => d > 0 && byName.has(path))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([path, d]) => ({ path, name: byName.get(path).name, n: d }));

  return {
    nPages, ideas, links, updatedWeek, perDay, weeks, connected,
    nFolders: folders.size,
    groups: model.clusters.slice(0, 6).map((c) => ({ index: c.index, name: c.name, n: c.count })),
    recent: pages.slice().sort((a, b) => b.mtime - a.mtime).slice(0, 5),
    newest: pages.slice().sort((a, b) => b.ctime - a.ctime).slice(0, 5),
    biggest: model.clusters[0] || null,
  };
}

function buildSummary(stats, now) {
  if (!stats.nPages) return 'This vault has no pages yet. Create a note and it will appear here as a star.';
  const parts = [];
  const latest = stats.recent[0];
  parts.push('Your latest work is "' + latest.name + '", updated ' + ago(latest.mtime, now) + '.');
  if (stats.updatedWeek) parts.push(plural(stats.updatedWeek, 'page') + ' of ' + stats.nPages + ' changed in the last 7 days.');
  else parts.push('Nothing has changed in the last 7 days.');
  if (stats.biggest) parts.push('The largest constellation is "' + stats.biggest.name + '" with ' + plural(stats.biggest.count, 'idea') + '.');
  return parts.join(' ');
}

/* ------------------------------------------------------------------ */
/* Textures                                                            */
/* ------------------------------------------------------------------ */

function makeNebula() {
  const N = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const c = cv.getContext('2d');
  const img = c.createImageData(N, N);
  const r = rng(1337);
  const octs = [4, 8, 16, 32, 64].map((g) => {
    const a = new Float32Array(g * g);
    for (let i = 0; i < a.length; i++) a[i] = r();
    return { g, a };
  });
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let v = 0;
      let amp = 0.5;
      let tot = 0;
      for (const o of octs) {
        const fx = (x / N) * o.g;
        const fy = (y / N) * o.g;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        let tx = fx - x0;
        let ty = fy - y0;
        tx = tx * tx * (3 - 2 * tx);
        ty = ty * ty * (3 - 2 * ty);
        const x1 = (x0 + 1) % o.g;
        const y1 = (y0 + 1) % o.g;
        const a = lerp(o.a[y0 * o.g + x0], o.a[y0 * o.g + x1], tx);
        const b = lerp(o.a[y1 * o.g + x0], o.a[y1 * o.g + x1], tx);
        v += lerp(a, b, ty) * amp;
        tot += amp;
        amp *= 0.5;
      }
      v /= tot;
      let a = clamp((v - 0.47) * 3.2, 0, 1);
      a = a * a * (3 - 2 * a);
      const edge = clamp(Math.min(Math.min(x, N - 1 - x), Math.min(y, N - 1 - y)) / 40, 0, 1);
      const i = (y * N + x) * 4;
      img.data[i] = 150;
      img.data[i + 1] = 128;
      img.data[i + 2] = 205;
      img.data[i + 3] = a * edge * 150;
    }
  }
  c.putImageData(img, 0, 0);
  return cv;
}

function makeGlow(hex) {
  const N = 64;
  const rgb = hex ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',') : '255,250,240';
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.12, hex ? 'rgba(' + rgb + ',0.9)' : 'rgba(255,255,255,0.85)');
  g.addColorStop(0.35, 'rgba(' + rgb + ',' + (hex ? 0.28 : 0.2) + ')');
  g.addColorStop(1, 'rgba(' + rgb + ',0)');
  c.fillStyle = g;
  c.fillRect(0, 0, N, N);
  return cv;
}

/* ------------------------------------------------------------------ */
/* Scene                                                               */
/* ------------------------------------------------------------------ */

class GalaxyScene {
  constructor(host, opts) {
    this.opts = opts || {};
    this.root = el('div', 'cosmos-root', host);
    this.canvas = el('canvas', 'cosmos-canvas', this.root);
    this.ctx = this.canvas.getContext('2d');
    this.labelLayer = el('div', 'cosmos-labels', this.root);

    this.cam = { yaw: 0.5, pitch: HOME_PITCH, dist: 1020, tx: 0, ty: 0, tz: 0 };
    this.goal = Object.assign({}, this.cam);
    this.focus = -1;
    this.morph = -1;
    this.focusMix = 0;
    this.intro = 0;
    this.tAnim = 0;
    this.tOrbit = 0;
    this.paused = false;
    this.hover = -1;
    this.drag = null;
    this.dive = null;
    this.holeAt = null;
    this.model = null;
    this.stats = null;
    this.w = 0;
    this.h = 0;
    this.P = { x: 0, y: 0, s: 0, z: 0 };

    this.nebula = makeNebula();
    this.glow = makeGlow();
    this.glows = TINTS.map((t) => makeGlow(t));
    this.userZoomed = false;
    this.makeBackdrop();
    this.buildChrome();
    this.bindEvents();

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.root);
    this.resize();

    this.last = performance.now();
    this._frame = (now) => this.frame(now);
    this.raf = requestAnimationFrame(this._frame);
  }

  makeBackdrop() {
    const r = rng(4242);
    const nBg = 280;
    this.bg = new Float32Array(nBg * 4);
    for (let i = 0; i < nBg; i++) {
      const u = r() * 2 - 1;
      const a = r() * TAU;
      const q = Math.sqrt(1 - u * u);
      this.bg[i * 4] = Math.cos(a) * q;
      this.bg[i * 4 + 1] = u;
      this.bg[i * 4 + 2] = Math.sin(a) * q;
      this.bg[i * 4 + 3] = 0.08 + r() * 0.3;
    }
    const nSw = 520;
    this.swirl = new Float32Array(nSw * 4);
    for (let i = 0; i < nSw; i++) {
      this.swirl[i * 4] = HOLE_R * (1.55 + 2.6 * Math.pow(r(), 1.5));
      this.swirl[i * 4 + 1] = r() * TAU;
      this.swirl[i * 4 + 2] = gauss(r) * 2.5;
      this.swirl[i * 4 + 3] = 0.25 + r() * 0.55;
    }
    this.comets = [];
    for (let i = 0; i < 9; i++) {
      this.comets.push({
        k: 1.04 + r() * 0.42,
        tiltX: (r() - 0.5) * 0.9,
        tiltZ: (r() - 0.5) * 0.9,
        speed: (0.05 + r() * 0.07) * (r() < 0.5 ? 1 : -1),
        phase: r() * TAU,
        trail: 0.5 + r() * 0.7,
      });
    }
  }

  buildChrome() {
    const root = this.root;

    this.head = el('div', 'cosmos-head', root);
    this.titleBox = el('div', 'cosmos-title', this.head);
    this.titleEl = el('div', 'cosmos-title-main', this.titleBox, this.opts.title || 'Vault');
    this.subEl = el('div', 'cosmos-title-sub', this.titleBox, '');
    this.backBtn = el('button', 'cosmos-pill cosmos-back', this.head);
    icon(ICONS.back, this.backBtn);
    this.backLabel = el('span', '', this.backBtn, '');
    this.backBtn.addEventListener('click', () => this.clearFocus());
    this.hintEl = el('div', 'cosmos-focus-hint', this.head, '');

    this.homeBtn = el('button', 'cosmos-pill cosmos-home', root, 'Home');
    this.homeBtn.addEventListener('click', () => this.goHome());
    this.pagesBtn = el('button', 'cosmos-pill cosmos-pages', root, 'Pages');
    this.pagesBtn.addEventListener('click', () => this.toggleDash());

    this.holePill = el('button', 'cosmos-pill cosmos-holepill', this.labelLayer, 'Home');
    this.holePill.addEventListener('click', () => this.goHome());

    this.greet = el('div', 'cosmos-greet is-hidden', root);
    this.greetTitle = el('h2', '', this.greet, '');
    this.greetSince = el('div', 'cosmos-greet-since', this.greet, '');
    this.greetBody = el('p', '', this.greet, '');

    const bar = el('div', 'cosmos-controls', root);
    const btn = (name, label, fn) => {
      const b = el('button', 'cosmos-ctl', bar);
      b.setAttribute('aria-label', label);
      b.title = label;
      icon(ICONS[name], b);
      b.addEventListener('click', fn);
      return b;
    };
    btn('minus', 'Zoom out', () => this.zoom(1.25));
    btn('plus', 'Zoom in', () => this.zoom(0.8));
    btn('reset', 'Reset view', () => this.resetView());
    this.pauseBtn = btn('pause', 'Pause rotation', () => this.togglePause());
    btn('full', 'Full screen', () => this.toggleFull());

    this.tip = el('div', 'cosmos-tip', root);
    this.tipTitle = el('div', 'cosmos-tip-title', this.tip, '');
    this.tipSub = el('div', 'cosmos-tip-sub', this.tip, '');

    this.dash = el('div', 'cosmos-dash is-hidden', root);
    this.dash.addEventListener('click', (e) => {
      if (e.target === this.dash) this.toggleDash(false);
    });
    this.dashPanel = el('div', 'cosmos-dash-panel', this.dash);
  }

  bindEvents() {
    const cv = this.canvas;
    cv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.dive) return;
      this.drag = { x: e.clientX, y: e.clientY, moved: false };
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', (e) => {
      const rect = this.root.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (this.drag) {
        const dx = e.clientX - this.drag.x;
        const dy = e.clientY - this.drag.y;
        if (!this.drag.moved && Math.hypot(dx, dy) > 4) {
          this.drag.moved = true;
          this.hideGreeting();
        }
        if (this.drag.moved) {
          this.goal.yaw += dx * 0.005 * (Math.cos(this.goal.pitch) < 0 ? -1 : 1);
          this.goal.pitch += dy * 0.004;
          this.drag.x = e.clientX;
          this.drag.y = e.clientY;
          this.setHover(-1);
        }
        return;
      }
      if (this.dive) return;
      this.setHover(this.pick(mx, my));
      if (this.hover >= 0) {
        const s = this.model.stars[this.hover];
        const c = this.model.clusters[s.cluster];
        const what = s.kind !== 'page' ? s.page : c.minor ? 'Short note' : 'Page';
        this.showTip(mx, my, s.label, (c.group && s.kind === 'page' ? c.group + ' · ' : '') + what + ' · click to open');
      } else if (this.holeHit(mx, my)) {
        this.canvas.style.cursor = 'pointer';
        this.showTip(mx, my, this.holeName(), 'The black hole · click to fall in');
      } else {
        if (!this.dive) this.canvas.style.cursor = '';
        this.hideTip();
      }
    });
    const end = (e) => {
      const d = this.drag;
      this.drag = null;
      if (!d || d.moved || e.type !== 'pointerup') return;
      if (this.hover >= 0) {
        this.startDive(this.hover);
        return;
      }
      const rect = this.root.getBoundingClientRect();
      if (this.holeHit(e.clientX - rect.left, e.clientY - rect.top)) this.startDive();
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('pointerleave', () => {
      if (!this.drag) {
        this.setHover(-1);
        this.hideTip();
      }
    });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.dive) return;
      this.zoom(Math.exp(e.deltaY * 0.0015));
      this.hideGreeting();
    }, { passive: false });
    this.root.tabIndex = 0;
    this.root.addEventListener('keydown', (e) => {
      const ROT = { ArrowLeft: [-0.25, 0], ArrowRight: [0.25, 0], ArrowUp: [0, -0.2], ArrowDown: [0, 0.2] }[e.key];
      if (ROT) {
        e.preventDefault();
        this.goal.yaw += ROT[0];
        this.goal.pitch += ROT[1];
        this.hideGreeting();
        return;
      }
      if (e.key !== 'Escape') return;
      if (!this.dash.classList.contains('is-hidden')) this.toggleDash(false);
      else if (this.focus >= 0) this.clearFocus();
    });
  }

  /* ---------- data ---------- */

  setData(pages) {
    const first = !this.model;
    this.pages = pages;
    this.model = buildModel(pages);
    const now = Date.now();
    this.stats = computeStats(pages, this.model, now);
    const n = this.model.stars.length;
    this.sx = new Float32Array(n);
    this.sy = new Float32Array(n);
    this.ss = new Float32Array(n);
    this.sz = new Float32Array(n);
    this.sv = new Uint8Array(n);
    this.hover = -1;
    if (this.focus >= 0 || !this.userZoomed) this.resetView();
    if (first) this.cam.dist = this.goal.dist * 1.35;
    this.morph = -1;

    this.subEl.textContent = plural(this.stats.nPages, 'page') + ' · ' + plural(this.stats.ideas, 'idea');
    for (const node of Array.from(this.labelLayer.querySelectorAll('.cosmos-label'))) node.remove();
    this.model.clusters.filter((c) => c.count > 1).slice(0, 40).forEach((c) => {
      const b = el('button', 'cosmos-label', this.labelLayer);
      el('span', 'cosmos-label-name', b, c.name);
      const sub = el('span', 'cosmos-label-sub', b);
      if (c.group) {
        const dot = el('span', 'cosmos-label-dot', sub);
        dot.style.background = TINTS[c.tint];
        if (c.group !== c.name) el('span', 'cosmos-label-group', sub, c.group + ' · ');
      }
      el('span', '', sub, plural(c.count, 'idea') + (c.zodiac ? ' · ' + ZODIAC_NAME[c.zodiac] : ''));
      b.addEventListener('click', () => this.focusCluster(c.index));
      c.labelEl = b;
      c.vis = true;
    });
    if (this.beltEl) this.beltEl.remove();
    this.beltEl = null;
    if (this.model.nBelt) {
      this.beltEl = el('div', 'cosmos-label cosmos-belt-label is-off', this.labelLayer);
      el('span', 'cosmos-label-name', this.beltEl, 'Short notes');
      el('span', 'cosmos-label-sub', this.beltEl, plural(this.model.nBelt, 'page') + ' · hover a star for its name');
      this.beltVis = false;
      this.beltW = 0;
    }
    if (first) this.showGreeting();
    if (!this.dash.classList.contains('is-hidden')) this.buildDash();
  }

  /* ---------- camera and state ---------- */

  zoom(f) {
    this.userZoomed = true;
    this.goal.dist = clamp(this.goal.dist * f, this.focus >= 0 ? 110 : 200, Math.max(2600, this.homeDist() * 2.2));
  }

  // The distance at which every orbit, the belt included, fits inside the window with room for the buttons.
  homeDist() {
    const R = (this.model && this.model.extent) || 560;
    const w = this.w || 1200;
    const h = this.h || 800;
    const focal = 1.05 * Math.min(h, w * 0.72);
    const cp = Math.cos(HOME_PITCH);
    const sp = Math.sin(HOME_PITCH);
    const fits = (d) => {
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * TAU;
        const x = Math.cos(a) * R;
        const z = Math.sin(a) * R;
        const dd = d + z * cp;
        if (dd < 60) return false;
        const s = focal / dd;
        const px = w / 2 + x * s;
        const py = h / 2 + z * sp * s;
        if (px < 24 || px > w - 24 || py < 64 || py > h - 72) return false;
      }
      return true;
    };
    let lo = 200;
    let hi = 6000;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    return hi;
  }

  resetView() {
    this.focus = -1;
    this.userZoomed = false;
    this.goal.tx = this.goal.ty = this.goal.tz = 0;
    this.goal.dist = this.homeDist();
    this.goal.pitch = nearAngle(HOME_PITCH, this.cam.pitch);
    this.syncHead();
  }

  goHome() {
    this.toggleDash(false);
    this.resetView();
    this.showGreeting();
  }

  focusCluster(i) {
    const c = this.model && this.model.clusters[i];
    if (!c) return;
    this.toggleDash(false);
    this.hideGreeting();
    if (this.focus !== i) this.focusMix = 0;
    this.focus = i;
    this.morph = i;
    this.goal.tx = c.fcx;
    this.goal.ty = c.y;
    this.goal.tz = c.fcz;
    this.goal.yaw = Math.round(this.cam.yaw / TAU) * TAU;
    this.goal.pitch = nearAngle(1.5, this.cam.pitch);
    this.fitFocus();
    this.syncHead();
  }

  fitFocus() {
    const c = this.model.clusters[this.focus];
    const w = this.w || 1200;
    const h = this.h || 800;
    const focal = 1.05 * Math.min(h, w * 0.72);
    const rpx = Math.max(90, Math.min(0.36 * h, w / 2 - 250));
    this.focusRpx = rpx;
    c.focusDist = (focal * c.rArc) / rpx;
    this.goal.dist = c.focusDist;
  }

  clearFocus() {
    this.resetView();
  }

  syncHead() {
    const on = this.focus >= 0;
    this.head.classList.toggle('is-focus', on);
    if (on) {
      const c = this.model.clusters[this.focus];
      this.backLabel.textContent = c.name;
      this.hintEl.textContent = plural(c.count, 'idea') + (c.zodiac ? ' · ' + ZODIAC_NAME[c.zodiac] : '') + (c.sections.length > 1 && !c.zodiac
        ? ' · main sections run clockwise from the top, in the order they appear in the note'
        : '') + ' · hover a star for its name, scroll to zoom in for sub-sections';
    }
  }

  togglePause() {
    this.paused = !this.paused;
    this.pauseBtn.replaceChildren(icon(this.paused ? ICONS.play : ICONS.pause));
    this.pauseBtn.title = this.paused ? 'Resume rotation' : 'Pause rotation';
    this.pauseBtn.setAttribute('aria-label', this.pauseBtn.title);
  }

  toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (this.root.requestFullscreen) this.root.requestFullscreen();
  }

  setHover(i) {
    if (i === this.hover) return;
    this.hover = i;
    this.canvas.style.cursor = i >= 0 ? 'pointer' : '';
  }

  pick(mx, my) {
    const m = this.model;
    if (!m) return -1;
    let best = -1;
    let bestD = 14 * 14;
    for (let i = 0; i < m.stars.length; i++) {
      if (!this.sv[i]) continue;
      if (this.focus >= 0 && m.stars[i].cluster !== this.focus) continue;
      const dx = this.sx[i] - mx;
      const dy = this.sy[i] - my;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  // The black hole is a door to one note, but only from the home view (not while a constellation is open).
  holeName() {
    const name = this.opts.holeNote && this.opts.holeNote();
    return name ? name.replace(/^.*\//, '').replace(/\.md$/, '') : '';
  }

  holeHit(mx, my) {
    const h = this.holeAt;
    if (!h || this.dive || this.focus >= 0 || this.focusMix > 0.2 || this.intro < 0.6 || !this.holeName()) return false;
    return Math.hypot(mx - h.x, my - h.y) < Math.max(h.R * 1.35, 16);
  }

  // Two ways in. The black hole swallows the screen into darkness and opens its note. Any other star
  // pulls the camera to it, stretches the nearby dust into streaks, and flares into light before its note opens.
  startDive(star) {
    const kind = star == null ? 'hole' : 'star';
    const dv = { kind, phase: 'in', t: 0, len: kind === 'hole' ? DIVE_IN : STAR_IN, from: Object.assign({}, this.cam) };
    if (kind === 'star') {
      const s = this.model.stars[star];
      const fe = this.focusMix * this.focusMix * (3 - 2 * this.focusMix);
      const grow = 0.2 + 0.8 * (1 - Math.pow(1 - this.intro, 3));
      const m = s.cluster === this.morph && fe > 0.001;
      dv.star = star;
      dv.path = s.path;
      dv.line = s.line;
      dv.to = m
        ? { x: lerp(s.x * grow, s.fx, fe), y: lerp(s.y * grow, s.fy, fe), z: lerp(s.z * grow, s.fz, fe) }
        : { x: s.x * grow, y: s.y * grow, z: s.z * grow };
      dv.rgb = s.tint >= 0 ? [1, 3, 5].map((i) => parseInt(TINTS[s.tint].slice(i, i + 2), 16)) : [255, 236, 210];
      dv.goal = Object.assign({}, this.goal);
      const r = rng(hashStr(s.path) + star);
      dv.rays = [];
      for (let i = 0; i < 110; i++) dv.rays.push([r() * TAU, 0.15 + r() * 0.85, 0.4 + r() * 0.6]);
    }
    this.dive = dv;
    this.setHover(-1);
    this.hideTip();
    this.hideGreeting();
    this.toggleDash(false);
    this.canvas.style.cursor = '';
    this.root.classList.add('is-diving');
  }

  // Runs before the camera moves: steers the camera in, then hands over to the note.
  stepDive(dt) {
    const dv = this.dive;
    dv.t += dt;
    if (dv.phase === 'out') {
      if (dv.t >= DIVE_OUT) this.dive = null;
      return;
    }
    const p = clamp(dv.t / dv.len, 0, 1);
    const g = this.goal;
    const c = this.cam;
    if (dv.kind === 'hole') {
      g.tx = g.ty = g.tz = 0;
      g.dist = c.dist = lerp(dv.from.dist, 66, 1 - Math.pow(1 - p, 2.2));
      g.yaw += dt * 1.6 * p;
    } else {
      const e = p * p * (3 - 2 * p);
      g.tx = c.tx = lerp(dv.from.tx, dv.to.x, e);
      g.ty = c.ty = lerp(dv.from.ty, dv.to.y, e);
      g.tz = c.tz = lerp(dv.from.tz, dv.to.z, e);
      g.dist = c.dist = lerp(dv.from.dist, 70, Math.pow(p, 1.6));
    }
    if (p < 1) return;
    dv.phase = 'out';
    dv.t = 0;
    this.root.classList.remove('is-diving');
    if (dv.kind === 'hole') {
      this.resetView();
      Object.assign(this.cam, this.goal);
      if (this.opts.onHole) this.opts.onHole();
    } else {
      // Come back to exactly where the click happened, home view or open constellation alike.
      Object.assign(this.goal, dv.goal);
      Object.assign(this.cam, dv.from);
      if (this.opts.onOpen) this.opts.onOpen(dv.path, dv.line);
    }
  }

  // Drawn last. On the way out, the screen fades back from black (black hole) or from light (star).
  drawDive(hx, hy, R) {
    const dv = this.dive;
    const ctx = this.ctx;
    const w = this.w;
    const h = this.h;
    const fill = dv.kind === 'hole' ? '#000' : 'rgb(' + dv.rgb.map((v) => Math.round(v + (255 - v) * 0.75)).join(',') + ')';
    if (dv.phase === 'out') {
      ctx.globalAlpha = 1 - clamp(dv.t / DIVE_OUT, 0, 1);
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      return;
    }
    const p = clamp(dv.t / dv.len, 0, 1);
    const e = p * p * p;
    if (dv.kind === 'star') {
      const ok = dv.star < this.model.stars.length && this.sv[dv.star];
      const x = ok ? this.sx[dv.star] : w / 2;
      const y = ok ? this.sy[dv.star] : h / 2;
      const far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
      const rgb = dv.rgb.join(',');
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (const ray of dv.rays) {
        const r0 = far * ray[1] * (1 - p * 0.85);
        const len = far * (0.02 + 0.5 * e) * ray[2];
        ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.75 * p * ray[2]).toFixed(3) + ')';
        ctx.lineWidth = 0.6 + 1.6 * p * ray[2];
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(ray[0]) * r0, y + Math.sin(ray[0]) * r0);
        ctx.lineTo(x + Math.cos(ray[0]) * (r0 + len), y + Math.sin(ray[0]) * (r0 + len));
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
      const fr = 12 + far * 1.3 * e;
      const g = ctx.createRadialGradient(x, y, 0, x, y, fr);
      g.addColorStop(0, 'rgba(255,255,255,' + (0.4 + 0.6 * p).toFixed(3) + ')');
      g.addColorStop(0.25, 'rgba(' + rgb + ',' + (0.55 * p).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(' + rgb + ',0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = clamp((p - 0.72) / 0.28, 0, 1);
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      return;
    }
    const far = Math.hypot(Math.max(hx, w - hx), Math.max(hy, h - hy));
    const r = R + (far - R) * e * 1.05;
    const glow = ctx.createRadialGradient(hx, hy, r * 0.96, hx, hy, r * 1.25 + 30);
    glow.addColorStop(0, 'rgba(255,236,205,' + (0.9 * (1 - e)).toFixed(3) + ')');
    glow.addColorStop(0.3, 'rgba(255,170,100,' + (0.35 * (1 - e)).toFixed(3) + ')');
    glow.addColorStop(1, 'rgba(255,140,60,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(hx, hy, r, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = clamp((p - 0.75) / 0.25, 0, 1);
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }

  showTip(x, y, title, sub) {
    this.tipTitle.textContent = title;
    this.tipSub.textContent = sub || '';
    this.tipSub.style.display = sub ? '' : 'none';
    this.tip.classList.add('is-on');
    const tw = this.tip.offsetWidth;
    const th = this.tip.offsetHeight;
    const tx = clamp(x + 14, 8, this.w - tw - 8);
    const ty = y + 18 + th > this.h - 8 ? y - th - 12 : y + 18;
    this.tip.style.transform = 'translate(' + Math.round(tx) + 'px,' + Math.round(ty) + 'px)';
  }

  hideTip() {
    this.tip.classList.remove('is-on');
  }

  bindTip(node, title, sub) {
    const show = (e) => {
      const rect = this.root.getBoundingClientRect();
      this.showTip(e.clientX - rect.left, e.clientY - rect.top, title, sub);
    };
    node.addEventListener('mouseenter', show);
    node.addEventListener('mousemove', show);
    node.addEventListener('mouseleave', () => this.hideTip());
  }

  /* ---------- greeting ---------- */

  showGreeting() {
    if (!this.stats) return;
    const now = Date.now();
    const day = new Date(now).toLocaleDateString(undefined, { weekday: 'long' });
    this.greetTitle.textContent = 'Happy ' + day + (this.opts.name ? ', ' + this.opts.name : '') + '.';
    this.greetSince.textContent = this.opts.lastVisit
      ? 'Since you were last here · ' + ago(this.opts.lastVisit, now)
      : 'Welcome to your galaxy';
    const text = buildSummary(this.stats, now);
    clearInterval(this.typeTimer);
    clearTimeout(this.greetTimer);
    this.greetBody.textContent = '';
    this.greet.classList.remove('is-hidden');
    let i = 0;
    this.typeTimer = setInterval(() => {
      i += 2;
      this.greetBody.textContent = text.slice(0, i);
      if (i >= text.length) {
        clearInterval(this.typeTimer);
        this.greetTimer = setTimeout(() => this.hideGreeting(), 14000);
      }
    }, 28);
  }

  hideGreeting() {
    clearInterval(this.typeTimer);
    clearTimeout(this.greetTimer);
    this.greet.classList.add('is-hidden');
  }

  /* ---------- dashboard ---------- */

  toggleDash(force) {
    const open = force == null ? this.dash.classList.contains('is-hidden') : force;
    if (open) {
      this.hideGreeting();
      this.buildDash();
    }
    this.dash.classList.toggle('is-hidden', !open);
    this.pagesBtn.classList.toggle('is-active', open);
    this.hideTip();
  }

  buildDash() {
    const st = this.stats;
    const p = this.dashPanel;
    p.replaceChildren();
    if (!st) return;
    const open = (path) => this.opts.onOpen && this.opts.onOpen(path, 0);

    const closeBtn = el('button', 'cosmos-ctl cosmos-dash-close', p);
    closeBtn.setAttribute('aria-label', 'Close');
    icon(ICONS.close, closeBtn);
    closeBtn.addEventListener('click', () => this.toggleDash(false));

    const tiles = el('div', 'cosmos-tiles', p);
    const tile = (value, label, sub, badge, color, bars) => {
      const t = el('div', 'cosmos-tile', tiles);
      t.style.setProperty('--series', color);
      const top = el('div', 'cosmos-tile-top', t);
      el('div', 'cosmos-tile-value', top, String(value));
      if (badge) el('div', 'cosmos-tile-badge', top, badge);
      el('div', 'cosmos-tile-label', t, label);
      el('div', 'cosmos-tile-sub', t, sub);
      const sp = el('div', 'cosmos-spark', t);
      const max = Math.max(1, ...bars.map((b) => b.v));
      bars.forEach((b) => {
        const col = el('div', 'cosmos-spark-col', sp);
        const bar = el('div', 'cosmos-bar', col);
        bar.style.height = b.v ? Math.max(8, (b.v / max) * 100) + '%' : '2px';
        if (!b.v) bar.classList.add('is-zero');
        this.bindTip(col, b.tip, b.sub);
      });
    };
    const per = (n) => (st.nPages ? (n / st.nPages).toFixed(1) + ' / page' : '');
    const wk = (key, word) => st.weeks.map((w) => ({ v: w[key], tip: plural(w[key], word), sub: 'Total as of ' + shortDate(w.ts) }));
    tile(st.nPages, 'Pages', 'in ' + plural(st.nFolders, 'folder'), '', SERIES.pages, wk('pages', 'page'));
    tile(st.ideas, 'Ideas', 'sections across all pages', per(st.ideas), SERIES.ideas, wk('ideas', 'idea'));
    tile(st.links, 'Links', 'between pages', per(st.links), SERIES.links, wk('links', 'link'));
    tile(st.updatedWeek, 'Updated this week', 'pages changed in 7 days',
      st.nPages ? Math.round((st.updatedWeek / st.nPages) * 100) + '%' : '', SERIES.updated,
      st.perDay.slice(-7).map((d) => ({ v: d.n, tip: plural(d.n, 'page') + ' last edited', sub: shortDate(d.ts) })));

    const mid = el('div', 'cosmos-mid', p);
    const card = (parent, title, sub, color) => {
      const c = el('div', 'cosmos-card', parent);
      const h = el('div', 'cosmos-card-title', c);
      const dot = el('span', 'cosmos-dot', h);
      dot.style.background = color;
      el('span', '', h, title);
      el('div', 'cosmos-card-sub', c, sub);
      return c;
    };

    const c1 = card(mid, 'Pages updated', 'Pages last edited on each day, past 30 days', SERIES.updated);
    c1.style.setProperty('--series', SERIES.updated);
    const maxDay = Math.max(1, ...st.perDay.map((d) => d.n));
    const chart = el('div', 'cosmos-chart', c1);
    const axis = el('div', 'cosmos-yaxis', chart);
    el('span', '', axis, String(maxDay));
    el('span', '', axis, maxDay > 1 ? String(Math.round(maxDay / 2)) : '');
    el('span', '', axis, '0');
    const plot = el('div', 'cosmos-plot', chart);
    st.perDay.forEach((d) => {
      const col = el('div', 'cosmos-plot-col', plot);
      const bar = el('div', 'cosmos-bar', col);
      bar.style.height = d.n ? Math.max(4, (d.n / maxDay) * 100) + '%' : '0';
      this.bindTip(col, plural(d.n, 'page') + ' last edited', shortDate(d.ts));
    });
    const xa = el('div', 'cosmos-xaxis', c1);
    el('span', '', xa, shortDate(st.perDay[0].ts));
    el('span', '', xa, shortDate(st.perDay[15].ts));
    el('span', '', xa, shortDate(st.perDay[29].ts));

    const rows = (parent, items, color, onClick, empty) => {
      if (!items.length) {
        el('div', 'cosmos-empty', parent, empty);
        return;
      }
      const max = Math.max(1, ...items.map((i) => i.n));
      items.forEach((it) => {
        const r = el('button', 'cosmos-row', parent);
        const top = el('div', 'cosmos-row-top', r);
        el('span', 'cosmos-row-name', top, it.name);
        el('span', 'cosmos-row-val', top, String(it.n));
        const track = el('div', 'cosmos-row-track', r);
        const fill = el('div', 'cosmos-row-fill', track);
        fill.style.width = Math.max(2, (it.n / max) * 100) + '%';
        fill.style.background = color;
        r.addEventListener('click', () => onClick(it));
      });
    };
    const c2 = card(mid, this.model.useFolders ? 'Ideas by group' : 'Ideas by page', 'Sections in each · click to fly there', SERIES.ideas);
    rows(c2, st.groups, SERIES.ideas, (it) => this.focusCluster(it.index), 'No pages yet.');
    const c3 = card(mid, 'Most connected pages', 'Links to and from other pages · click to open', SERIES.links);
    rows(c3, st.connected, SERIES.links, (it) => open(it.path),
      'No links between pages yet. Link one note to another with [[double brackets]] and it will show up here, and as a line between stars.');

    const low = el('div', 'cosmos-low', p);
    const list = (title, items, subFn) => {
      const c = el('div', 'cosmos-card', low);
      el('div', 'cosmos-list-title', c, title);
      if (!items.length) el('div', 'cosmos-empty', c, 'Nothing here yet.');
      items.forEach((pg) => {
        const b = el('button', 'cosmos-item', c);
        el('div', 'cosmos-item-name', b, pg.name);
        el('div', 'cosmos-item-sub', b, subFn(pg));
        b.addEventListener('click', () => open(pg.path));
      });
    };
    list('Recent activity', st.recent, (pg) => 'Updated ' + shortDate(pg.mtime) + ' · ' + (pg.folder || 'Vault root'));
    list('Newest pages', st.newest, (pg) => 'Created ' + shortDate(pg.ctime) + ' · ' + (pg.folder || 'Vault root'));
  }

  /* ---------- rendering ---------- */

  resize() {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    if (!w || !h) return;
    this.w = w;
    this.h = h;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.root.classList.toggle('is-narrow', w < 1100);
    if (this.model) for (const c of this.model.clusters) c.lw = 0;
    this.beltW = 0;
    if (this.model && this.focus >= 0) this.fitFocus();
    else if (this.model && !this.userZoomed) this.goal.dist = this.homeDist();
  }

  faceFigures(m) {
    const rx = this.cyw, rz = this.syw;
    const ux = this.spt * this.syw, uy = this.cpt, uz = -this.spt * this.cyw;
    for (const c of m.clusters) {
      if (!c.zodiac) continue;
      for (const i of c.stars) {
        const s = m.stars[i];
        if (s.zu == null) continue;
        s.x = c.x + rx * s.zu + ux * s.zv;
        s.y = c.y + uy * s.zv;
        s.z = c.z + rz * s.zu + uz * s.zv;
        s.fx = c.fcx + rx * s.zu + ux * s.zv;
        s.fy = c.y + uy * s.zv;
        s.fz = c.fcz + rz * s.zu + uz * s.zv;
      }
    }
  }

  project(x, y, z) {
    const c = this.cam;
    x -= c.tx;
    y -= c.ty;
    z -= c.tz;
    const x1 = x * this.cyw + z * this.syw;
    const z1 = -x * this.syw + z * this.cyw;
    const y2 = y * this.cpt - z1 * this.spt;
    const z2 = y * this.spt + z1 * this.cpt;
    const d = c.dist + z2;
    if (d < 60) return false;
    const s = this.focal / d;
    const P = this.P;
    P.x = this.cx + x1 * s;
    P.y = this.cy - y2 * s;
    P.s = s;
    P.z = z2;
    return true;
  }

  frame(now) {
    this.raf = requestAnimationFrame(this._frame);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.root.isConnected || !this.root.clientWidth) return;
    if (!this.w) this.resize();
    this.render(dt);
  }

  render(dt) {
    const ctx = this.ctx;
    const w = this.w;
    const h = this.h;
    const cam = this.cam;
    const g = this.goal;
    const m = this.model;
    const P = this.P;

    this.tAnim += dt;
    if (this.dive) this.stepDive(dt);
    if (!this.paused) this.tOrbit += dt;
    if (this.dive && this.dive.phase === 'in') this.tOrbit += dt * (this.dive.kind === 'hole' ? 10 : 2) * clamp(this.dive.t / this.dive.len, 0, 1);
    if (!this.paused && !this.drag && this.opts.autoRotate !== false) {
      g.yaw += this.focus >= 0 ? 0 : dt * 0.04;
      if (this.opts.tumble !== false && this.focus < 0 && !this.dive) g.pitch += dt * 0.03;
    }
    const k = 1 - Math.exp(-dt * 3.4);
    cam.yaw = lerp(cam.yaw, g.yaw, k);
    cam.pitch = lerp(cam.pitch, g.pitch, k);
    cam.dist = lerp(cam.dist, g.dist, k);
    cam.tx = lerp(cam.tx, g.tx, k);
    cam.ty = lerp(cam.ty, g.ty, k);
    cam.tz = lerp(cam.tz, g.tz, k);
    this.focusMix = lerp(this.focusMix, this.focus >= 0 ? 1 : 0, 1 - Math.exp(-dt * 4));
    if (m) this.intro = Math.min(1, this.intro + dt / 2.8);
    const ie = 1 - Math.pow(1 - this.intro, 3);
    const grow = 0.2 + 0.8 * ie;
    const fm = this.focusMix;

    this.cyw = Math.cos(cam.yaw);
    this.syw = Math.sin(cam.yaw);
    // A slow tilt back and forth at the home view, so the depth of the disk shows.
    const sway = this.focus < 0 && !this.drag && !this.paused ? 0.07 * Math.sin(this.tAnim * 0.16) * (1 - fm) : 0;
    this.cpt = Math.cos(cam.pitch + sway);
    this.spt = Math.sin(cam.pitch + sway);
    if (m) this.faceFigures(m);
    this.focal = 1.05 * Math.min(h, w * 0.72);
    this.cx = w / 2;
    this.cy = h / 2;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#07050f';
    ctx.fillRect(0, 0, w, h);

    const holeOn = this.project(0, 0, 0);
    const hx = P.x;
    const hy = P.y;
    const hs = P.s;
    const hz = P.z;
    const R = HOLE_R * hs;
    this.holeAt = holeOn ? { x: hx, y: hy, R } : null;

    // Smoke
    const S = Math.max(w, h) * 1.5;
    ctx.globalAlpha = 0.85;
    ctx.drawImage(this.nebula, this.cx - S / 2 + Math.sin(cam.yaw) * 50, this.cy - S / 2 + Math.cos(cam.yaw * 0.7) * 36, S, S);
    ctx.save();
    ctx.translate(this.cx, this.cy);
    ctx.rotate(2.2 + cam.yaw * 0.06);
    ctx.globalAlpha = 0.55;
    ctx.drawImage(this.nebula, -S * 0.7, -S * 0.7, S * 1.4, S * 1.4);
    ctx.restore();
    ctx.globalAlpha = 1;
    const mr = Math.max(w, h) * 0.5;
    const mg = ctx.createRadialGradient(hx, hy, 0, hx, hy, mr);
    mg.addColorStop(0, 'rgba(5,3,12,0.9)');
    mg.addColorStop(0.45, 'rgba(5,3,12,0.62)');
    mg.addColorStop(1, 'rgba(5,3,12,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(0, 0, w, h);

    // Far stars
    ctx.fillStyle = '#fff';
    const bg = this.bg;
    for (let i = 0; i < bg.length; i += 4) {
      if (!this.project(cam.tx + bg[i] * 3200, cam.ty + bg[i + 1] * 3200, cam.tz + bg[i + 2] * 3200)) continue;
      if (P.x < 0 || P.x > w || P.y < 0 || P.y > h) continue;
      ctx.globalAlpha = bg[i + 3];
      ctx.fillRect(P.x, P.y, 1.2, 1.2);
    }
    ctx.globalAlpha = 1;

    if (!m) {
      if (holeOn) this.drawHole(hx, hy, R);
      return;
    }

    this.drawComets(ie * (1 - fm));

    // Project stars
    const stars = m.stars;
    const sx = this.sx;
    const sy = this.sy;
    const ss = this.ss;
    const sz = this.sz;
    const sv = this.sv;
    const fe = fm * fm * (3 - 2 * fm);
    const mc = this.morph;
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const ok = s.cluster === mc && fe > 0.001
        ? this.project(lerp(s.x * grow, s.fx, fe), lerp(s.y * grow, s.fy, fe), lerp(s.z * grow, s.fz, fe))
        : this.project(s.x * grow, s.y * grow, s.z * grow);
      if (ok) {
        sx[i] = P.x;
        sy[i] = P.y;
        ss[i] = P.s;
        sz[i] = P.z;
        sv[i] = 1;
      } else sv[i] = 0;
    }

    this.drawOrbits(ie * (1 - fm * 0.85));

    // Constellation lines
    ctx.lineWidth = 0.8;
    const passes = [
      { kind: 0, inFocus: true, a: 0.2 * ie * (1 + fm * 0.7) },
      { kind: 0, inFocus: false, a: 0.2 * ie * (1 - fm * 0.9) },
      { kind: 1, inFocus: false, a: 0.045 * ie * (1 - fm) },
      { kind: 2, inFocus: false, a: 0.6 * ie },
    ];
    for (const pass of passes) {
      if (pass.a < 0.004) continue;
      ctx.strokeStyle = 'rgba(238,204,138,' + (pass.a * 0.62).toFixed(3) + ')';
      ctx.beginPath();
      for (const e of m.edges) {
        if (e[2] !== pass.kind) continue;
        if (pass.kind === 0 && (stars[e[0]].cluster === this.focus) !== pass.inFocus) continue;
        if (pass.kind === 0 && m.clusters[stars[e[0]].cluster].zodiac) continue;
        if (pass.kind === 2 && this.focus >= 0 && stars[e[0]].cluster !== this.focus) continue;
        if (!sv[e[0]] || !sv[e[1]]) continue;
        ctx.moveTo(sx[e[0]], sy[e[0]]);
        ctx.lineTo(sx[e[1]], sy[e[1]]);
      }
      ctx.stroke();
    }

    // Dust
    const amb = m.amb;
    const ambA = ie * (1 - fm * 0.6);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < amb.length; i += 5) {
      if (!this.project(amb[i] * grow, amb[i + 1] * grow, amb[i + 2] * grow)) continue;
      const px = amb[i + 4] * clamp(P.s * 1.5, 0.6, 2.4);
      ctx.globalAlpha = amb[i + 3] * ambA;
      ctx.fillRect(P.x - px / 2, P.y - px / 2, px, px);
    }
    ctx.globalAlpha = 1;
    this.drawClouds(ie * (1 - fm * 0.7), grow);

    this.drawStars(true, hz, ie, fm);
    if (holeOn) {
      this.drawSwirl(true, hz, ie);
      this.drawHole(hx, hy, R);
      this.drawSwirl(false, hz, ie);
    }
    this.drawStars(false, hz, ie, fm);

    if (this.hover >= 0 && sv[this.hover]) {
      const i = this.hover;
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = 'rgba(255,214,170,0.95)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(sx[i], sy[i], 7 + stars[i].size * 1.4, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (fm > 0.05 && this.focus >= 0) this.drawFocusLabels(fm);
    this.placeLabels(grow, ie, fm, holeOn, hx, hy, R);
    if (this.dive) this.drawDive(hx, hy, holeOn ? R : 0);
  }

  // A coloured trail along the arm under each family of related notes.
  drawOrbits(alpha) {
    if (alpha < 0.01) return;
    const ctx = this.ctx;
    const P = this.P;
    const m = this.model;
    const grow = 0.2 + 0.8 * (1 - Math.pow(1 - this.intro, 3));
    ctx.lineCap = 'round';
    for (const a of m.arcs) {
      const t = TINTS[a.tint];
      const rgb = [1, 3, 5].map((i) => parseInt(t.slice(i, i + 2), 16)).join(',');
      ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.5 * alpha).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath();
      let pen = false;
      for (const q of a.pts) {
        if (!this.project(q[0] * grow, q[1] * grow, q[2] * grow)) { pen = false; continue; }
        if (pen) ctx.lineTo(P.x, P.y);
        else ctx.moveTo(P.x, P.y);
        pen = true;
      }
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  drawClouds(alpha, grow) {
    if (alpha < 0.01 || !this.model.clouds) return;
    const ctx = this.ctx;
    const P = this.P;
    ctx.globalCompositeOperation = 'lighter';
    for (const c of this.model.clouds) {
      if (!this.project(c.x * grow, c.y * grow, c.z * grow)) continue;
      const r = c.r * grow * P.s * 2.2;
      if (r < 2 || P.x + r < 0 || P.x - r > this.w || P.y + r < 0 || P.y - r > this.h) continue;
      ctx.globalAlpha = c.a * alpha * clamp(1.15 - P.z / 1600, 0.4, 1);
      ctx.drawImage(this.glows[c.tint], P.x - r, P.y - r * 0.7, r * 2, r * 1.4);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  drawStars(back, hz, ie, fm) {
    const ctx = this.ctx;
    const stars = this.model.stars;
    const glow = this.glow;
    const t = this.tAnim;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < stars.length; i++) {
      if (!this.sv[i]) continue;
      const zb = this.sz[i] > hz;
      if (zb !== back) continue;
      const s = stars[i];
      const dim = this.focus >= 0 && s.cluster !== this.focus ? 1 - fm * 0.93 : 1;
      const tw = 0.78 + 0.22 * Math.sin(t * s.sp + s.ph);
      const a = ie * dim * tw * clamp(1.15 - this.sz[i] / 1600, 0.45, 1);
      if (a < 0.01) continue;
      const core = s.size * clamp(this.ss[i] * 1.6, 0.6, 2.7);
      const gr = core * 3.7;
      const x = this.sx[i];
      const y = this.sy[i];
      ctx.globalAlpha = a;
      ctx.drawImage(s.tint >= 0 ? this.glows[s.tint] : glow, x - gr, y - gr, gr * 2, gr * 2);
      if (s.size >= 2.05) {
        const L = core * 4.2;
        ctx.globalAlpha = a * 0.5;
        ctx.fillStyle = s.tint >= 0 ? TINTS[s.tint] : '#fff';
        ctx.fillRect(x - L, y - 0.4, L * 2, 0.8);
        ctx.fillRect(x - 0.4, y - L, 0.8, L * 2);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  drawSwirl(back, hz, ie) {
    const ctx = this.ctx;
    const sw = this.swirl;
    const P = this.P;
    const t = this.tOrbit;
    ctx.fillStyle = 'rgb(196,255,226)';
    for (let i = 0; i < sw.length; i += 4) {
      const r = sw[i];
      const a = sw[i + 1] + t * 9 / Math.sqrt(r);
      if (!this.project(Math.cos(a) * r, sw[i + 2], Math.sin(a) * r)) continue;
      if (P.z > hz !== back) continue;
      const px = clamp(P.s * 1.7, 0.7, 2.2);
      ctx.globalAlpha = sw[i + 3] * ie * clamp(1.5 - r / (HOLE_R * 4.2), 0.25, 1);
      ctx.fillRect(P.x - px / 2, P.y - px / 2, px, px);
    }
    ctx.globalAlpha = 1;
  }

  drawHole(x, y, R) {
    if (R < 0.5) return;
    const c = this.ctx;
    const t = this.tAnim || 0;
    const pulse = 1 + 0.05 * Math.sin(t * 0.9);
    c.save();
    c.translate(x, y);
    c.globalCompositeOperation = 'lighter';

    let g = c.createRadialGradient(0, 0, R * 0.8, 0, 0, R * 5.6);
    g.addColorStop(0, 'rgba(110,255,185,' + (0.38 * pulse).toFixed(3) + ')');
    g.addColorStop(0.28, 'rgba(150,80,255,0.24)');
    g.addColorStop(1, 'rgba(110,50,220,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, R * 5.6, 0, TAU);
    c.fill();

    // spiral arms, tilted into the galaxy plane and turning slowly
    c.save();
    const tilt = this.spt == null ? 0.6 : this.spt;
    c.scale(1, (tilt < 0 ? -1 : 1) * Math.max(0.12, Math.abs(tilt)));
    c.rotate(-t * 0.32);
    const ARMS = 6;
    const STEPS = 46;
    c.lineCap = 'round';
    for (let k = 0; k < ARMS; k++) {
      const green = k % 2 === 0;
      const base = (k / ARMS) * TAU;
      let px = Math.cos(base) * R * 1.02;
      let py = Math.sin(base) * R * 1.02;
      for (let i = 1; i <= STEPS; i++) {
        const f = i / STEPS;
        const r = R * (1.02 + f * 4.4);
        const th = base + f * 3.1;
        const nx = Math.cos(th) * r;
        const ny = Math.sin(th) * r;
        const a = Math.pow(1 - f, 1.6) * 0.95 * pulse;
        c.strokeStyle = green ? 'rgba(120,255,190,' + a.toFixed(3) + ')' : 'rgba(176,110,255,' + a.toFixed(3) + ')';
        c.lineWidth = Math.max(0.9, R * (0.3 * (1 - f) + 0.03));
        c.beginPath();
        c.moveTo(px, py);
        c.lineTo(nx, ny);
        c.stroke();
        px = nx;
        py = ny;
      }
    }
    c.restore();

    g = c.createRadialGradient(0, 0, R, 0, 0, R * 1.75);
    g.addColorStop(0, 'rgba(210,255,235,0)');
    g.addColorStop(0.08, 'rgba(214,255,236,0.9)');
    g.addColorStop(0.32, 'rgba(110,240,180,0.45)');
    g.addColorStop(0.7, 'rgba(160,90,255,0.18)');
    g.addColorStop(1, 'rgba(140,70,255,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, R * 1.75, 0, TAU);
    c.fill();

    c.globalCompositeOperation = 'source-over';
    const core = c.createRadialGradient(0, 0, 0, 0, 0, R);
    core.addColorStop(0, '#000000');
    core.addColorStop(0.75, '#05020c');
    core.addColorStop(1, '#1a0b33');
    c.fillStyle = core;
    c.beginPath();
    c.arc(0, 0, R, 0, TAU);
    c.fill();

    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = 'rgba(196,255,226,0.85)';
    c.lineWidth = Math.max(1, R * 0.045);
    c.beginPath();
    c.arc(0, 0, R * 1.03, 0, TAU);
    c.stroke();
    c.restore();
    c.globalCompositeOperation = 'source-over';
  }

  drawComets(alpha) {
    if (alpha < 0.01) return;
    const ctx = this.ctx;
    const P = this.P;
    const SEG = 26;
    for (const cm of this.comets) {
      const cr = cm.k * ((this.model && this.model.extent) || 560);
      const cx = Math.cos(cm.tiltX);
      const sx = Math.sin(cm.tiltX);
      const cz = Math.cos(cm.tiltZ);
      const sz = Math.sin(cm.tiltZ);
      const at = (th) => {
        const x = Math.cos(th) * cr;
        const z = Math.sin(th) * cr;
        const y1 = -z * sx;
        const z1 = z * cx;
        return this.project(x * cz - y1 * sz, x * sz + y1 * cz, z1);
      };
      ctx.strokeStyle = 'rgba(226,188,116,' + (0.11 * alpha).toFixed(3) + ')';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i <= 72; i++) {
        if (!at((i / 72) * TAU)) { pen = false; continue; }
        if (pen) ctx.lineTo(P.x, P.y);
        else ctx.moveTo(P.x, P.y);
        pen = true;
      }
      ctx.stroke();

      const head = cm.phase + this.tOrbit * cm.speed;
      const dir = cm.speed > 0 ? -1 : 1;
      let px = 0;
      let py = 0;
      let ok = false;
      for (let i = SEG; i >= 0; i--) {
        const f = i / SEG;
        const vis = at(head + dir * cm.trail * f);
        if (vis && ok) {
          ctx.strokeStyle = 'rgba(255,236,196,' + ((1 - f) * 0.75 * alpha).toFixed(3) + ')';
          ctx.lineWidth = 0.5 + (1 - f) * 1.3;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(P.x, P.y);
          ctx.stroke();
        }
        px = P.x;
        py = P.y;
        ok = vis;
      }
      if (ok) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;
        ctx.drawImage(this.glow, px - 9, py - 9, 18, 18);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  drawFocusLabels(fm) {
    const ctx = this.ctx;
    const P = this.P;
    const c = this.model.clusters[this.focus];
    const stars = this.model.stars;
    const fam = this.fontFamily || (this.fontFamily = getComputedStyle(this.root).fontFamily || 'sans-serif');
    if (!this.project(c.fcx, c.y, c.fcz)) return;
    const ccx = P.x;
    const ccy = P.y;
    const placed = [];
    const labelled = new Set();
    ctx.textBaseline = 'middle';
    ctx.font = '600 12px ' + fam;

    // One arc per main section, on the rim, so it is clear which stars belong to it.
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.24 * fm).toFixed(3) + ')';
    const sides = [[], []];
    const maxW = Math.max(190, this.w / 2 - (this.focusRpx || 300) - 70);
    for (const sec of c.sections) {
      if (c.zodiac) {
        const zs = stars[sec.star];
        if (!this.project(zs.fx, zs.fy, zs.fz)) continue;
      } else {
      const steps = Math.max(2, Math.ceil((sec.a1 - sec.a0) / 0.05));
      let pen = false;
      ctx.beginPath();
      for (let j = 0; j <= steps; j++) {
        const th = sec.a0 + ((sec.a1 - sec.a0) * j) / steps;
        if (!this.project(c.fcx + Math.sin(th) * c.rArc, c.y, c.fcz - Math.cos(th) * c.rArc)) { pen = false; continue; }
        if (pen) ctx.lineTo(P.x, P.y);
        else ctx.moveTo(P.x, P.y);
        pen = true;
      }
      ctx.stroke();
      if (!this.project(c.fcx + Math.sin(sec.mid) * c.rArc, c.y, c.fcz - Math.cos(sec.mid) * c.rArc)) continue;
      }
      if (sec.forW !== maxW) {
        let t = sec.label;
        while (t.length > 8 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -2);
        sec.short = t === sec.label ? t : t.trimEnd() + '…';
        sec.forW = maxW;
        sec.num = String(sec.n);
        sec.tw = ctx.measureText(sec.short).width;
        sec.nw = ctx.measureText(sec.num).width;
      }
      const dx = P.x - ccx;
      const dy = P.y - ccy;
      const dl = Math.hypot(dx, dy) || 1;
      const ax = P.x + (dx / dl) * 8;
      const ay = P.y + (dy / dl) * 8;
      if (ax < 0 || ax > this.w || ay < 40 || ay > this.h - 40) continue;
      sides[ax >= ccx ? 1 : 0].push({ sec, ax, ay, y: ay });
    }

    // Section names beside the rim, nudged apart so none overlap.
    const GAP = 18;
    const top = 66;
    const bot = this.h - 66;
    for (let side = 0; side < 2; side++) {
      const list = sides[side].sort((p, q) => p.ay - q.ay);
      for (let i = 0; i < list.length; i++) list[i].y = Math.max(i ? list[i - 1].y + GAP : top, list[i].ay);
      for (let i = list.length - 1; i >= 0; i--) list[i].y = Math.min(i < list.length - 1 ? list[i + 1].y - GAP : bot, list[i].y);
      for (const it of list) {
        const sec = it.sec;
        const total = sec.nw + 7 + sec.tw;
        const x0 = side ? it.ax + 12 : it.ax - 12 - total;
        if (Math.abs(it.y - it.ay) > 3) {
          ctx.strokeStyle = 'rgba(255,255,255,' + (0.16 * fm).toFixed(3) + ')';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(it.ax, it.ay);
          ctx.lineTo(side ? x0 - 4 : x0 + total + 4, it.y);
          ctx.stroke();
        }
        const hot = this.hover === sec.star;
        ctx.fillStyle = 'rgba(150,150,160,' + fm.toFixed(3) + ')';
        ctx.fillText(sec.num, x0, it.y);
        ctx.fillStyle = (hot ? 'rgba(255,214,170,' : 'rgba(242,242,244,') + fm.toFixed(3) + ')';
        ctx.fillText(sec.short, x0 + sec.nw + 7, it.y);
        placed.push([x0 - 4, it.y - 9, x0 + total + 4, it.y + 9]);
        labelled.add(sec.star);
      }
    }

    // Sub-section names appear as you zoom in and room opens up.
    const zk = clamp((c.focusDist * 0.82 - this.cam.dist) / (c.focusDist * 0.22), 0, 1) * fm;
    if (zk < 0.02) return;
    ctx.font = '11px ' + fam;
    let shown = 0;
    for (const i of c.byLabel) {
      if (shown >= 40) break;
      if (!this.sv[i] || labelled.has(i)) continue;
      const s = stars[i];
      if (s.tw == null) {
        s.short = s.label.length > 36 ? s.label.slice(0, 35) + '…' : s.label;
        s.tw = ctx.measureText(s.short).width;
      }
      const x = this.sx[i] + 9;
      const y = this.sy[i];
      if (x < 4 || x + s.tw > this.w - 4 || y < 60 || y > this.h - 60) continue;
      let hit = false;
      for (const r of placed) {
        if (x < r[2] && x + s.tw > r[0] && y - 8 < r[3] && y + 8 > r[1]) { hit = true; break; }
      }
      if (hit) continue;
      placed.push([x - 4, y - 8, x + s.tw + 4, y + 8]);
      ctx.fillStyle = 'rgba(214,214,222,' + ((i === this.hover ? 1 : 0.78) * zk).toFixed(3) + ')';
      ctx.fillText(s.short, x, y);
      shown++;
    }
  }

  placeLabels(grow, ie, fm, holeOn, hx, hy, R) {
    const P = this.P;
    // The black hole and its Home button count as taken, so no name lands on them.
    const placed = holeOn ? [[hx - R * 2.2, hy - R * 1.4, hx + R * 2.2, hy + R * 2 + 34]] : [];
    const showAll = this.focus < 0 && ie > 0.55;
    for (const c of this.model.clusters) {
      if (!c.labelEl) continue;
      let vis = showAll && this.project(c.x * grow, c.y * grow, c.z * grow);
      if (vis) {
        if (!c.lw) {
          c.lw = c.labelEl.offsetWidth || 80;
          c.lh = c.labelEl.offsetHeight || 30;
        }
        // The name sits just outside the constellation, on the side facing away from the centre,
        // so it stays off the constellation's own stars.
        let dx = P.x - hx;
        let dy = P.y - hy;
        const dl = Math.hypot(dx, dy) || 1;
        dx /= dl;
        dy /= dl;
        const rim = c.foot * grow * P.s * 0.9 + 6;
        const fits = (k) => {
          const ax = P.x + k * dx * rim;
          const ay = P.y + k * dy * rim * 0.9;
          const x0 = ax - c.lw / 2 + (k * dx * c.lw) / 2;
          const y0 = ay - c.lh / 2 + (k * dy * c.lh) / 2;
          if (x0 < 4 || x0 + c.lw > this.w - 4 || y0 < 54 || y0 + c.lh > this.h - 56) return null;
          for (const r of placed) if (x0 < r[2] && x0 + c.lw > r[0] && y0 < r[3] && y0 + c.lh > r[1]) return null;
          return [x0, y0, k];
        };
        // Outside the constellation first; if a neighbour's name is already there, the inner side.
        const at = fits(1) || fits(-1);
        vis = !!at;
        if (at) {
          const sx = at[2] * dx;
          const side = sx > 0.45 ? 'flex-start' : sx < -0.45 ? 'flex-end' : 'center';
          if (side !== c.side) {
            c.side = side;
            c.labelEl.style.alignItems = side;
          }
          placed.push([at[0], at[1], at[0] + c.lw, at[1] + c.lh]);
          c.labelEl.style.transform = 'translate(' + at[0].toFixed(1) + 'px,' + at[1].toFixed(1) + 'px)';
        }
      }
      if (vis !== c.vis) {
        c.vis = vis;
        c.labelEl.classList.toggle('is-off', !vis);
      }
    }
    if (this.beltEl) {
      let on = showAll;
      if (on) {
        let bx = 0;
        let by = -1;
        const R = this.model.beltR * grow;
        for (let i = 0; i < 64; i++) {
          const a = (i / 64) * TAU;
          if (this.project(Math.sin(a) * R, 0, -Math.cos(a) * R) && P.y > by && P.y < this.h - 80) {
            by = P.y;
            bx = P.x;
          }
        }
        if (!this.beltW) {
          this.beltW = this.beltEl.offsetWidth || 160;
          this.beltH = this.beltEl.offsetHeight || 30;
        }
        const x0 = bx - this.beltW / 2;
        const y0 = by + 8;
        on = by > 0 && x0 > 4 && x0 + this.beltW < this.w - 4 && y0 + this.beltH < this.h - 56;
        if (on) {
          for (const r of placed) {
            if (x0 < r[2] && x0 + this.beltW > r[0] && y0 < r[3] && y0 + this.beltH > r[1]) { on = false; break; }
          }
        }
        if (on) this.beltEl.style.transform = 'translate(' + x0.toFixed(1) + 'px,' + y0.toFixed(1) + 'px)';
      }
      if (on !== this.beltVis) {
        this.beltVis = on;
        this.beltEl.classList.toggle('is-off', !on);
      }
    }
    const pillOn = holeOn && ie > 0.55 && hx > 40 && hx < this.w - 40 && hy > 40 && hy + R * 2 < this.h - 60;
    if (pillOn) {
      this.holePill.style.transform = 'translate(' + hx.toFixed(1) + 'px,' + (hy + R * 1.95 + 6).toFixed(1) + 'px) translateX(-50%)';
    }
    if (pillOn !== this.pillOn) {
      this.pillOn = pillOn;
      this.holePill.classList.toggle('is-off', !pillOn);
    }
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    clearInterval(this.typeTimer);
    clearTimeout(this.greetTimer);
    this.ro.disconnect();
    this.root.remove();
  }
}

/* ------------------------------------------------------------------ */
/* Obsidian glue                                                       */
/* ------------------------------------------------------------------ */

// `skip` is the black hole's note: it lives inside the hole, so it is not drawn as a star.
function collectPages(app, skip) {
  const resolved = app.metadataCache.resolvedLinks || {};
  return app.vault.getMarkdownFiles().filter((f) => f.path !== skip).map((f) => {
    const cache = app.metadataCache.getFileCache(f) || {};
    return {
      path: f.path,
      name: f.basename,
      folder: f.parent && f.parent.path !== '/' ? f.parent.path : '',
      mtime: f.stat.mtime,
      ctime: f.stat.ctime,
      headings: (cache.headings || []).map((h) => ({ text: h.heading, level: h.level, line: h.position.start.line })),
      links: Object.keys(resolved[f.path] || {}).filter((p) => p !== f.path && p !== skip && p.endsWith('.md')),
    };
  });
}

class GalaxyView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() {
    return VIEW_TYPE;
  }

  getDisplayText() {
    return 'Galaxy';
  }

  getIcon() {
    return 'orbit';
  }

  async onOpen() {
    this.contentEl.empty();
    this.contentEl.addClass('cosmos-view');
    const s = this.plugin.settings;
    this.scene = new GalaxyScene(this.contentEl, {
      title: this.app.vault.getName(),
      name: s.name,
      lastVisit: this.plugin.prevVisit,
      autoRotate: s.autoRotate,
      tumble: s.tumble,
      onOpen: (path, line) => this.plugin.openNote(path, line),
      holeNote: () => (this.plugin.holeFile() ? this.plugin.settings.holeNote : ''),
      onHole: () => this.plugin.openNote(this.plugin.settings.holeNote),
    });
    this.refresh();
  }

  refresh() {
    if (this.scene) this.scene.setData(collectPages(this.app, this.plugin.holeFile() ? this.plugin.settings.holeNote : null));
  }

  applySettings() {
    if (!this.scene) return;
    this.scene.opts.name = this.plugin.settings.name;
    this.scene.opts.autoRotate = this.plugin.settings.autoRotate;
    this.scene.opts.tumble = this.plugin.settings.tumble;
  }

  async onClose() {
    if (this.scene) this.scene.destroy();
    this.scene = null;
  }
}

class CosmosSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName('Your name')
      .setDesc('Used in the greeting on the galaxy home screen.')
      .addText((t) => t.setValue(this.plugin.settings.name).onChange(async (v) => {
        this.plugin.settings.name = v.trim();
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl)
      .setName('Open the galaxy on startup')
      .addToggle((t) => t.setValue(this.plugin.settings.openOnStartup).onChange(async (v) => {
        this.plugin.settings.openOnStartup = v;
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl)
      .setName('Rotate slowly on its own')
      .addToggle((t) => t.setValue(this.plugin.settings.autoRotate).onChange(async (v) => {
        this.plugin.settings.autoRotate = v;
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl)
      .setName('Rotate in 3D')
      .setDesc('While rotating on its own, also tilt slowly over the top and underneath. Drag or use the arrow keys to turn it any way by hand.')
      .addToggle((t) => t.setValue(this.plugin.settings.tumble).onChange(async (v) => {
        this.plugin.settings.tumble = v;
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl)
      .setName('Note inside the black hole')
      .setDesc('Clicking the black hole from the home view flies into it and opens this note. It is left off the map as a star. Path from the vault root, for example "Home.md".')
      .addText((t) => t.setValue(this.plugin.settings.holeNote).onChange(async (v) => {
        this.plugin.settings.holeNote = v.trim();
        await this.plugin.saveSettings();
        this.plugin.eachView((view) => view.refresh());
      }));
  }
}

class CosmosPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.prevVisit = this.settings.lastVisit;
    this.settings.lastVisit = Date.now();
    await this.saveData(this.settings);

    this.registerView(VIEW_TYPE, (leaf) => new GalaxyView(leaf, this));
    this.addRibbonIcon('orbit', 'Open galaxy map', () => this.activateView());
    this.addCommand({ id: 'open-galaxy', name: 'Open galaxy map', callback: () => this.activateView() });
    this.addSettingTab(new CosmosSettingTab(this.app, this));

    let timer = null;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => this.eachView((v) => v.refresh()), 900);
    };
    this.registerEvent(this.app.metadataCache.on('resolved', refresh));
    this.registerEvent(this.app.vault.on('delete', refresh));
    this.registerEvent(this.app.vault.on('rename', refresh));
    this.register(() => clearTimeout(timer));

    this.app.workspace.onLayoutReady(() => {
      if (this.settings.openOnStartup) this.activateView();
    });
  }

  eachView(fn) {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof GalaxyView) fn(leaf.view);
    }
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.eachView((v) => v.applySettings());
  }

  async activateView() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getLeaf('tab');
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    workspace.revealLeaf(leaf);
  }

  holeFile() {
    const p = this.settings.holeNote;
    const f = p ? this.app.vault.getAbstractFileByPath(p) : null;
    return f instanceof TFile ? f : null;
  }

  async openNote(path, line) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.openFile(file, line ? { eState: { line } } : undefined);
  }
}

module.exports = CosmosPlugin;
module.exports.GalaxyScene = GalaxyScene;
module.exports.buildModel = buildModel;
module.exports.computeStats = computeStats;
