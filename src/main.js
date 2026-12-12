import { WebGLRenderer } from 'three';
import GUI from 'lil-gui';
import './style.css';
import { readGlb, smoothHand } from './hand/geometry.js';
import { HandRig } from './hand/rig.js';
import { DEFAULTS, HandMotion } from './hand/motion.js';
import { GlassView } from './render/glass-view.js';
import { PANE_COUNT, SECTIONS, printSection } from './sections.js';
import { EVENT } from './event.js';
import { KEY_STEPS, SWIPE_PX, WheelGestures } from './input.js';

const HAND_URL = `${import.meta.env.BASE_URL}hand-left.glb`;
const PHASE_TEXT = {
  lurk: 'A hand waits behind the glass.',
  peek: 'The hand drifts closer.',
  reach: 'The hand comes toward the glass.',
  hesitate: 'The hand hesitates.',
  touch: 'The hand touches the glass.',
  push: 'The hand pushes the glass on to the next pane.',
  hold: 'The hand holds the glass still.',
  lift: 'The hand lifts off the glass.',
  retreat: 'The hand sinks back into the fog.',
  greet: 'A hand behind the glass waves hello.',
};

const root = document.querySelector('[data-app]');
const canvas = root.querySelector('canvas');
const print = root.querySelector('[data-print]');
const guiBox = root.querySelector('[data-gui]');
const loader = root.querySelector('[data-loader]');
const loaderBar = loader.querySelector('i');
const statusEl = root.querySelector('[data-status]');
const errorEl = root.querySelector('[data-error]');

// the working name lives in event.js: fill it into the chrome
document.title = `${EVENT.name} — ${EVENT.kicker.replace('HFC HACKATHON', 'HFC Hackathon')}`;
root.querySelector('[data-bar-name]').textContent = EVENT.name.toLowerCase();
root.querySelector('[data-bar-kicker]').textContent = EVENT.kicker;
root.querySelector('[data-bar-season]').textContent = EVENT.season.toLowerCase();
root.querySelector('.loader-mark').textContent = EVENT.name.toLowerCase();

const params = new URLSearchParams(location.search);

// ---------------------------------------------------------------- theme
// Follows the device; ?theme=dark|light or the toggle in the bar overrides it (remembered).
// The glass fades between the two: settings.dark eases toward `themeTarget` each frame.
const THEME_KEY = 'behind-the-glass:theme';
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const store = {
  get() { try { return localStorage.getItem(THEME_KEY); } catch { return null; } },
  set(v) { try { localStorage.setItem(THEME_KEY, v); } catch { /* private mode: not remembered */ } },
};
const urlTheme = ['dark', 'light'].includes(params.get('theme')) ? params.get('theme') : null;
let chosenTheme = urlTheme ?? (['dark', 'light'].includes(store.get()) ? store.get() : null);
const themeButton = root.querySelector('[data-theme-toggle]');
let themeTarget = 0;
function applyTheme() {
  const theme = chosenTheme ?? (darkQuery.matches ? 'dark' : 'light');
  root.dataset.theme = theme;
  document.documentElement.dataset.theme = theme;
  themeTarget = theme === 'dark' ? 1 : 0;
  themeButton.setAttribute('aria-pressed', String(theme === 'dark'));
  themeButton.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
}
applyTheme();
darkQuery.addEventListener('change', () => { if (!chosenTheme) applyTheme(); });
themeButton.addEventListener('click', () => {
  chosenTheme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  store.set(chosenTheme);
  applyTheme();
});
const debug = params.has('debug');
const showGui = (on) => (guiBox.hidden = !on);
showGui(params.get('gui') === '1'); // controls are for tuning: ?gui=1 (or press h)

function fail(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
  loader.classList.add('is-done');
}

// ---------------------------------------------------------------- renderer
let renderer;
try {
  renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: debug });
} catch {
  fail('This needs WebGL2, which this browser could not start.');
  throw new Error('no WebGL2');
}
const gl = renderer.getContext();
if (!(gl instanceof WebGL2RenderingContext) || !gl.getExtension('EXT_color_buffer_float')) {
  fail('This browser cannot draw it: WebGL2 with floating-point render targets (EXT_color_buffer_float) is required.');
  renderer.dispose();
  throw new Error('no float render targets');
}

let dpr = Math.min(window.devicePixelRatio || 1, 2);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- settings
const settings = {
  speed: DEFAULTS.speed,
  snap: DEFAULTS.snap,
  stroke: DEFAULTS.stroke,
  gap: 160,
  ink: 1,
  type: 1,
  spread: 0.42,
  fade: 28,
  bright: 0.96,
  edge: 0.12,
  grain: 1,
  density: 3,
  contact: 0.8,
  tint: 1,
  lurk: DEFAULTS.lurk,
  press: DEFAULTS.press,
  squish: 0.3,
  arch: DEFAULTS.arch,
  scale: DEFAULTS.scale,
  follow: DEFAULTS.follow,
  hesitate: DEFAULTS.hesitate,
  fingerLag: DEFAULTS.fingerLag,
  tremor: reducedMotion ? 0.2 : DEFAULTS.tremor,
  splay: DEFAULTS.splay,
  leave: DEFAULTS.leave,
  presence: reducedMotion ? 0.2 : DEFAULTS.presence,
  stain: params.get('mode') === 'stain',
  dirt: 1,
  print: 1.2,
  dark: themeTarget, // 0 light glass .. 1 dark glass; eases toward themeTarget
  slip: DEFAULTS.slip,
};
const MOTION_KEYS = ['lurk', 'press', 'scale', 'follow', 'hesitate', 'fingerLag', 'tremor', 'leave', 'splay', 'presence', 'slip', 'arch', 'speed', 'snap', 'stroke'];

const pxPerCm = () => Math.min(innerHeight / 30, innerWidth / 21);
const wheel = new WheelGestures({ gap: settings.gap });
let motion = null;
let view = null;
let ready = false;
let paused = false;
let lost = false;
const seed = Number(params.get('seed')) || 1 + Math.floor(Math.random() * 1e5);

function applyMotionSettings() {
  if (!motion) return;
  for (const k of MOTION_KEYS) motion.settings[k] = settings[k];
  wheel.gap = settings.gap;
}
function applyType() {
  root.style.setProperty('--ink', String(settings.ink));
  root.style.setProperty('--type', String(settings.type));
}
applyType();

// ---------------------------------------------------------------- printed sections (DOM)
const panes = Array.from({ length: 3 }, () => {
  const el = document.createElement('div');
  el.className = 'pane';
  print.append(el);
  return { el, n: NaN, tall: null };
});

function placePanes() {
  const pos = motion ? motion.scroll / motion.view.h : 0;
  const first = Math.floor(pos) - 1;
  const tall = innerWidth < innerHeight * 0.8;
  for (let n = first; n < first + 3; n++) {
    const p = panes[((n % 3) + 3) % 3];
    if (p.n !== n || p.tall !== tall) {
      printSection(p.el, n, tall);
      p.n = n;
      p.tall = tall;
    }
    p.el.style.transform = `translate3d(0, ${((n - pos) * innerHeight).toFixed(3)}px, 0)`;
    const current = n === Math.round(pos);
    if (p.el.inert === current) p.el.inert = !current;
    p.el.setAttribute('aria-hidden', String(!current));
  }
}

// ---------------------------------------------------------------- sizing
function resize() {
  renderer.setPixelRatio(dpr);
  renderer.setSize(innerWidth, innerHeight, false);
  const k = pxPerCm();
  view?.setSize(innerWidth, innerHeight, k);
  motion?.setView(innerWidth / k, innerHeight / k);
  placePanes();
}
let resizeTimer = 0;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(resize, 150);
});

// ---------------------------------------------------------------- input
// ?menu: an index in the bar that sends the glass straight to any pane.
// ?fast: scrolling again while the hand is still at work (or one big fling) puts the hand
// on the glass at once, and the glass then follows the wheel / finger directly.
const menuOn = params.has('menu');
const fastOn = params.has('fast');
const mod = (a, n) => ((a % n) + n) % n;
const asked = [];
function ask(dir) {
  if (!motion || !ready || !dir) return;
  const result = motion.request(dir);
  asked.push({ t: motion.t, dir, result });
  if (asked.length > 2000) asked.splice(0, 1000);
}

/** is the user going faster than the hand? (another input while it's still at the glass) */
const ON_GLASS = new Set(['touch', 'push', 'hold', 'lift']);
const hurried = () => motion.busy || ON_GLASS.has(motion.phase);
const toCm = (px) => px / pxPerCm();
let gestureSum = 0;

addEventListener(
  'wheel',
  (e) => {
    if (e.target?.closest?.('[data-gui], [data-index]')) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    const dy = e.deltaY * unit;
    if (fastOn && motion?.following) {
      motion.drag(toCm(dy));
      return;
    }
    const step = wheel.feed(e.timeStamp, dy);
    if (fastOn && ready && motion) {
      if (step) {
        gestureSum = 0;
        if (hurried()) {
          motion.drag(toCm(dy));
          return;
        }
      }
      // one long fling: the first part asked for a pane, the rest rides along
      gestureSum += dy;
      if (Math.abs(gestureSum) > 0.6 * innerHeight && motion.busy) {
        motion.drag(toCm(dy));
        return;
      }
    }
    ask(step);
  },
  { passive: false },
);

const touches = new Map();
root.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || e.target.closest?.('[data-gui], [data-index], button, a')) return;
  touches.set(e.pointerId, { y: e.clientY, done: false, follow: false, last: e.clientY, at: e.timeStamp, v: 0 });
});
root.addEventListener('pointermove', (e) => {
  const t = touches.get(e.pointerId);
  if (!t) return;
  const dy = t.y - e.clientY;
  if (t.follow) {
    const d = t.last - e.clientY;
    const dt = Math.max(1, e.timeStamp - t.at) / 1000;
    t.v += (toCm(d) / dt - t.v) * Math.min(1, dt * 20); // cm/s, smoothed
    t.last = e.clientY;
    t.at = e.timeStamp;
    motion.drag(toCm(d), false);
    return;
  }
  if (!t.done && Math.abs(dy) >= SWIPE_PX) {
    t.done = true; // one swipe, one step
    if (fastOn && motion && ready && hurried()) {
      t.follow = true;
      t.last = e.clientY;
      t.at = e.timeStamp;
      motion.drag(toCm(dy), false);
    } else ask(Math.sign(dy));
  } else if (fastOn && t.done && motion?.busy && Math.abs(dy) > 0.4 * innerHeight) {
    // the finger kept going well past one swipe: the hand takes the glass from here
    t.follow = true;
    t.last = e.clientY;
    t.at = e.timeStamp;
    motion.drag(0, false);
  }
});
const endTouch = (e) => {
  const t = touches.get(e.pointerId);
  if (t?.follow) motion?.release(e.timeStamp - t.at < 80 ? t.v : 0);
  touches.delete(e.pointerId);
};
root.addEventListener('pointerup', endTouch);
root.addEventListener('pointercancel', endTouch);

// ---------------------------------------------------------------- index menu (?menu)
const indexEl = root.querySelector('[data-index]');
const indexButton = root.querySelector('[data-index-toggle]');
const indexItems = SECTIONS.map((s, i) => {
  const li = document.createElement('li');
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.pane = String(i);
  b.innerHTML = `<span class="index-n"></span><span class="index-name"></span>`;
  b.firstChild.textContent = s.number;
  b.lastChild.textContent = s.name;
  li.append(b);
  indexEl.firstChild.append(li);
  return b;
});
function openIndex(on) {
  indexEl.hidden = !on;
  indexButton.setAttribute('aria-expanded', String(on));
  root.dataset.indexOpen = String(on);
  if (on) (indexItems.find((b) => b.hasAttribute('aria-current')) ?? indexItems[0]).focus({ preventScroll: true });
}
let shownPane = NaN;
function markIndex() {
  if (!menuOn || !motion) return;
  const at = mod(motion.destination, PANE_COUNT);
  if (at === shownPane) return;
  shownPane = at;
  indexItems.forEach((b, i) => (i === at ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
}
if (menuOn) {
  indexButton.hidden = false;
  root.dataset.menu = 'on';
  indexButton.addEventListener('click', () => openIndex(indexEl.hidden));
  indexEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-pane]');
    if (!b || !motion || !ready) return;
    // the nearest copy of that pane in list order: up the list slides back, down slides on
    const from = motion.destination;
    const to = from - mod(from, PANE_COUNT) + Number(b.dataset.pane);
    openIndex(false);
    indexButton.focus({ preventScroll: true });
    if (to !== from) motion.goTo(to);
  });
  indexEl.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = indexItems.indexOf(document.activeElement);
    indexItems[mod(i + step, indexItems.length)].focus({ preventScroll: true });
  });
  document.addEventListener('pointerdown', (e) => {
    if (!indexEl.hidden && !e.target.closest('[data-index], [data-index-toggle]')) openIndex(false);
  });
}

addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  const t = e.target;
  if (e.key === 'Escape' && menuOn && !indexEl.hidden) {
    openIndex(false);
    indexButton.focus({ preventScroll: true });
    return;
  }
  if (t && (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable)) return;
  if (e.key === 'h' || e.key === 'H') {
    showGui(guiBox.hidden);
    return;
  }
  if (e.key in KEY_STEPS && !t?.closest?.('[data-gui]') && t?.tagName !== 'BUTTON' && !(e.key === ' ' && t?.tagName === 'A')) {
    e.preventDefault();
    if (!e.repeat) ask(KEY_STEPS[e.key] * (e.key === ' ' && e.shiftKey ? -1 : 1));
  }
});

// ---------------------------------------------------------------- context loss
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  lost = true;
  statusEl.textContent = 'Rendering paused: the graphics context was lost.';
});
canvas.addEventListener('webglcontextrestored', () => {
  lost = false;
  if (view) {
    view.clearStains();
    resize();
  }
});

// ---------------------------------------------------------------- loading
async function load() {
  let buffer;
  try {
    const res = await fetch(HAND_URL);
    if (!res.ok) throw new Error(String(res.status));
    const total = Number(res.headers.get('content-length')) || 0;
    if (res.body && total) {
      const reader = res.body.getReader();
      const chunks = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.length;
        loaderBar.style.transform = `scaleX(${(0.6 * got) / total})`;
      }
      const all = new Uint8Array(got);
      let at = 0;
      for (const c of chunks) {
        all.set(c, at);
        at += c.length;
      }
      buffer = all.buffer;
    } else buffer = await res.arrayBuffer();
  } catch {
    fail('The hand model could not be loaded. Please reload the page.');
    return;
  }
  loaderBar.style.transform = 'scaleX(0.7)';
  await nextFrame();

  let mesh, rig;
  try {
    mesh = smoothHand(readGlb(buffer), 2);
    rig = new HandRig(mesh);
  } catch (err) {
    console.error(err);
    fail('The hand model could not be read.');
    return;
  }
  // first visit: the hand comes up out of the fog and waves (not with reduced motion, or ?wave=0)
  const greet = !reducedMotion && params.get('wave') !== '0';
  motion = new HandMotion(rig, {}, seed, { greet });
  applyMotionSettings();
  view = new GlassView(renderer, rig, mesh, { msaa: params.get('msaa') === '0' ? 0 : 4 });
  resize();
  loaderBar.style.transform = 'scaleX(0.85)';
  // draw once while still hidden: shaders compile here, not on the first visible frame
  draw();
  await nextFrame();
  draw();
  await nextFrame();
  loaderBar.style.transform = 'scaleX(1)';
  await wait(260);
  // the clock starts now, so the greeting begins as the glass fades in
  prev = performance.now();
  ready = true;
  root.dataset.ready = 'true';
  loader.classList.add('is-done');
  announce();
}
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- loop
let lastPhase = null;
function announce() {
  if (!motion || motion.phase === lastPhase) return;
  lastPhase = motion.phase;
  root.dataset.phase = motion.phase;
  statusEl.textContent = motion.phase === 'hold' ? `${PHASE_TEXT.hold} Pane ${motion.section + 1}.` : PHASE_TEXT[motion.phase] ?? '';
}

let clock = 0;
function draw() {
  if (!motion || !view || lost) return;
  view.update(settings, motion.scroll, clock);
  view.render(settings, motion.scroll);
  placePanes();
}

// ?probe: measure glitches on this machine (bad values in the blur layers, frame hitches)
const probe = params.has('probe')
  ? { el: Object.assign(document.createElement('pre'), { className: 'probe' }), frames: 0, badFrames: 0, bad: Array(9).fill(0), hitches: 0, worstMs: 0, log: [] }
  : null;
if (probe) root.append(probe.el);
function runProbe(dt) {
  probe.frames++;
  const ms = dt * 1000;
  if (probe.frames > 30 && ms > 50) probe.hitches++;
  if (probe.frames > 30) probe.worstMs = Math.max(probe.worstMs, ms);
  // small layers every 3rd frame, the full-resolution ones every 30th
  const which = probe.frames % 30 === 0 ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : probe.frames % 3 === 0 ? [3, 4, 5, 6, 7, 8] : [];
  if (!which.length) return;
  const res = view.probeLayers(which);
  let any = false;
  for (const r of res) {
    if (r.bad) {
      any = true;
      probe.bad[r.layer] += r.bad;
      probe.log.push(`t=${motion.t.toFixed(2)} ${motion.phase} layer ${r.layer} (${r.size}): ${r.bad} bad texels at ${r.at.map((v) => v.toFixed(2))}`);
      if (probe.log.length > 8) probe.log.shift();
    }
  }
  if (any) probe.badFrames++;
  const gpu = (() => {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  })();
  probe.el.textContent =
    `probe  ${gpu}\n` +
    `frames ${probe.frames}  frames with bad layer values ${probe.badFrames}\n` +
    `bad texels by layer ${probe.bad.join(' ')}\n` +
    `hitches >50ms ${probe.hitches}  worst frame ${probe.worstMs.toFixed(0)}ms  dpr ${dpr}\n` +
    probe.log.join('\n');
}

let prev = performance.now();
let slow = 0;
const stats = { frames: 0, dpr, slowDowns: 0 };
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.max(0, (now - prev) / 1000);
  prev = now;
  if (!ready || !motion) return;
  clock += Math.min(dt, 0.1);
  // the glass fades to the other theme over about half a second, in step with the type
  settings.dark = reducedMotion ? themeTarget : settings.dark + (themeTarget - settings.dark) * (1 - Math.exp(-Math.min(dt, 0.1) * 7));
  if (!paused) motion.step(Math.min(dt, 0.1));
  draw();
  if (probe) runProbe(dt);
  announce();
  markIndex();
  stats.frames++;
  // shed resolution when frames run long
  slow = dt > 0.024 ? slow + 1 : Math.max(0, slow - 0.5);
  if (slow > 45 && dpr > 1) {
    dpr = Math.max(1, dpr - 0.25);
    stats.dpr = dpr;
    stats.slowDowns++;
    resize();
    slow = 0;
  }
}

// ---------------------------------------------------------------- GUI
let gui = null;
{
  gui = new GUI({ container: guiBox, title: 'Controls', width: 270 });
  const sec = gui.addFolder('Sections');
  sec.add(settings, 'speed', 10, 160, 1).name('push speed cm/s').onChange(applyMotionSettings);
  sec.add(settings, 'snap', 0.3, 3, 0.01).name('snap (landing)').onChange(applyMotionSettings);
  sec.add(settings, 'stroke', 0.35, 1.6, 0.01).name('longest stroke (screens)').onChange(applyMotionSettings);
  sec.add(settings, 'gap', 60, 600, 10).name('wheel gesture gap ms').onChange(applyMotionSettings);
  const type = gui.addFolder('Type');
  type.add(settings, 'ink', 0, 1, 0.01).name('ink').onChange(applyType);
  type.add(settings, 'type', 0.5, 2, 0.01).name('type size').onChange(applyType);
  const glass = gui.addFolder('Glass');
  glass.add(settings, 'spread', 0.05, 1.5, 0.01).name('blur spread / cm');
  glass.add(settings, 'fade', 3, 60, 0.5).name('fade into glow cm');
  glass.add(settings, 'bright', 0.4, 1.2, 0.01).name('glow');
  glass.add(settings, 'edge', 0, 1, 0.01).name('edge shade');
  glass.add(settings, 'grain', 0, 4, 0.01).name('grain');
  const hand = gui.addFolder('Hand');
  hand.add(settings, 'density', 0.3, 6, 0.01).name('density');
  hand.add(settings, 'contact', 0, 4, 0.01).name('contact darkness');
  hand.add(settings, 'tint', 0, 1.5, 0.01).name('red tint');
  hand.add(settings, 'lurk', 3, 30, 0.1).name('hand distance cm').onChange(applyMotionSettings);
  hand.add(settings, 'press', 0, 1.2, 0.01).name('press strength cm').onChange(applyMotionSettings);
  hand.add(settings, 'squish', 0, 1, 0.01).name('skin spread');
  hand.add(settings, 'arch', 0, 0.9, 0.01).name('finger arch').onChange(applyMotionSettings);
  hand.add(settings, 'scale', 0.6, 1.6, 0.01).name('hand size').onChange(applyMotionSettings);
  const mo = gui.addFolder('Motion');
  mo.add(settings, 'follow', 0.04, 1, 0.01).name('follow delay s').onChange(applyMotionSettings);
  mo.add(settings, 'hesitate', 0, 1, 0.01).name('hesitation').onChange(applyMotionSettings);
  mo.add(settings, 'fingerLag', 0, 1.5, 0.01).name('finger delay').onChange(applyMotionSettings);
  mo.add(settings, 'tremor', 0, 4, 0.01).name('tremor').onChange(applyMotionSettings);
  mo.add(settings, 'splay', 0, 1.5, 0.01).name('splay on contact').onChange(applyMotionSettings);
  mo.add(settings, 'leave', 0.3, 8, 0.1).name('let go after s').onChange(applyMotionSettings);
  mo.add(settings, 'presence', 0, 1, 0.01).name('idle presence').onChange(applyMotionSettings);
  const st = gui.addFolder('Stain');
  st.add(settings, 'stain').name('stain mode');
  st.add(settings, 'dirt', 0, 2, 0.01).name('dirt');
  st.add(settings, 'print', 0, 3, 0.01).name('prints');
  st.add(settings, 'slip', 0, 0.8, 0.01).name('slip (smear length)').onChange(applyMotionSettings);
  for (const f of [type, glass, hand, mo, st]) f.close();
  gui.close();
}

// ---------------------------------------------------------------- go
renderer.setPixelRatio(dpr);
renderer.setSize(innerWidth, innerHeight, false);
placePanes();
load();
requestAnimationFrame(frame);

// test hooks (always on; cheap): window.__moveByHand
window.__moveByHand = {
  get ready() {
    return ready;
  },
  seed,
  request: (d) => ask(d),
  goTo: (n) => motion?.goTo(n),
  drag: (cm, auto) => motion?.drag(cm, auto),
  release: (v) => motion?.release(v),
  pause: (on = true) => (paused = on),
  advance(seconds, fps = 60) {
    if (!motion) return;
    for (let i = 0; i < Math.round(seconds * fps); i++) motion.step(1 / fps);
    draw();
    announce();
  },
  /** run the simulation until the hand is done moving the glass; returns seconds simulated */
  settle(max = 30, fps = 60) {
    if (!motion) return NaN;
    let n = 0;
    while ((motion.busy || motion.pending || motion.phase === 'push' || motion.phase === 'hold') && n < max * fps) {
      motion.step(1 / fps);
      n++;
    }
    draw();
    announce();
    return n / fps;
  },
  /** run until the given phase is reached (or `max` seconds pass) */
  until(phase, max = 10, fps = 60) {
    if (!motion) return NaN;
    let n = 0;
    while (motion.phase !== phase && n < max * fps) {
      motion.step(1 / fps);
      n++;
    }
    draw();
    announce();
    return n / fps;
  },
  state() {
    if (!motion) return null;
    const k = pxPerCm();
    return {
      t: motion.t,
      phase: motion.phase,
      scroll: motion.scroll,
      intent: motion.intent,
      section: motion.section,
      pane: motion.view.h,
      pxPerCm: k,
      snapPx: Math.abs(motion.scroll - Math.round(motion.scroll / motion.view.h) * motion.view.h) * k,
      busy: motion.busy,
      pending: motion.pending,
      contact: { ...motion.contact, tips: [...motion.contact.tips] },
      counts: { ...motion.counts },
    };
  },
  panes: () => panes.map((p) => ({ n: p.n, layout: Number(p.el.dataset.layout), top: p.el.getBoundingClientRect().top })).sort((a, b) => a.n - b.n),
  stats: () => ({ ...stats, wheelGestures: wheel.count, tiles: view?.tileCount ?? 0, stamps: view?.stamps ?? 0 }),
  asked: () => asked.slice(),
  set(key, value) {
    settings[key] = value;
    applyMotionSettings();
    applyType();
    gui?.controllersRecursive().forEach((c) => c.updateDisplay());
  },
  stainCount: (gy) => view?.countStain(gy) ?? 0,
  get view() {
    return view;
  },
  get motion() {
    return motion;
  },
  redraw: () => draw(),
  loseContext: () => renderer.forceContextLoss(),
  restoreContext: () => renderer.forceContextRestore(),
};
