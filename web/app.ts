/// <reference lib="dom" />
import { renderCompose } from "../src/compose";
import { judge, type Verdict } from "../src/judge";
import { LEVELS } from "../src/levels";
import { applyMove, drifted, findDoor, onSet, type Access, type Door, type Lot, type Move, type Stage } from "../src/model";
import { listening } from "../src/server";

/** How many scenes the player may enter: the first, plus one for every scene solved. */
let unlocked = Math.min(LEVELS.length, Math.max(1, Number(localStorage.getItem("backlot-unlocked")) || 1));
// ?scene=N opens a scene directly while developing. Opening it unlocks nothing; winning it unlocks the next one.
const jump = LEVELS[Number(new URLSearchParams(location.search).get("scene")) - 1];
let level = jump ?? LEVELS[unlocked - 1]!;
const nextLevel = () => LEVELS[level.number];

// Scene geometry in svg user units. The viewBox is 1200 x 640, but the backdrop is drawn far beyond it so the
// scene fills a window of any shape without letterboxing.
const W = 1200;
const GROUND = 500;
const WALK_Y = 556;
const DOOR_W = 56;
const DOOR_H = 88;
const FAR = 1500;
/** The director's chair with the call sheet on it. */
const CHAIR = { x: 758, y: GROUND + 10 };
/** The film camera in the foreground. It is the scanner: what it films is what gets judged. */
const CAM = { x: 1104, y: 556 };
/** The guard's booth at the main gate. */
const GATE = { x: 600, guard: 706 };

type State = {
  playing: boolean;
  lot: Lot;
  moves: number;
  take: number;
  /** what the open menu is about: a door id, `lock:<stage>`, `key:<stage>`, `link:<stage>><to>` or `guard:<port>` */
  selected: string | null;
  /** what the last move changed, for the pop animation and the fresh line on the call sheet */
  changed: string | null;
  verdict: Verdict | null;
  rolling: boolean;
  showResult: boolean;
  sheetOpen: boolean;
  muted: boolean;
};

const state: State = {
  playing: false,
  lot: level.lot,
  moves: 0,
  take: 0,
  selected: null,
  changed: null,
  verdict: null,
  rolling: false,
  showResult: false,
  sheetOpen: false,
  muted: localStorage.getItem("backlot-muted") === "1",
};

type Choice = { label: string; hint: string; dot: string; current: boolean; move: Move };

const ACCESS_CHOICES: { access: Access; label: string; hint: string; dot: string }[] = [
  { access: "street", label: "Open to the street", hint: "Anyone walking by can come in.", dot: "#5be3a0" },
  { access: "crew", label: "Crew only", hint: "Opens only from inside the lot.", dot: "#8ebcff" },
  { access: "sealed", label: "Brick it up", hint: "No door at all. Not even the crew can use it.", dot: "#c9a27a" },
];

const ACCESS_WORDS: Record<Access, string> = { street: "open to the street", crew: "crew only", sealed: "bricked up" };

/** A nudge towards the thing a scene introduces. */
const HINTS: Record<number, string> = {
  1: "Click a door to decide who it opens for. The camera on the right films the result.",
  3: "The crew still needs that door, so a wall is not the answer this time.",
  4: "Doors are not the only thing you can click on this lot.",
  5: "Roll camera first if you want to see how the guard does.",
  6: "Click Stage 1 to see how it gets to the archive.",
  7: "Pick up the call sheet from my chair, then look at the doors themselves.",
  8: "Everything you have learned is on this lot. Take your time.",
};

const LINES = {
  intro: () => `${level.brief} ${HINTS[level.number] ?? ""}`.trim(),
  moved: "Good. Roll camera when you're ready.",
  breached: "Someone got in. Look at the lot again, or pick up the call sheet from my chair.",
  shut: "Nobody could buy a ticket. The box office has to stay open.",
  detour: "The box office was open, but the show never started. One stage could not reach another.",
  crew: "That was safe, and the crew is locked out of a door they need. Find a way that works for them too.",
  solved: "Beautiful. Print it.",
  sheet: "That's the call sheet. Everything on this lot is written there. Change something and watch its line.",
};

const $ = <T extends Element>(sel: string) => document.querySelector<T>(sel)!;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K) => document.createElementNS("http://www.w3.org/2000/svg", tag);

const cx = (s: Stage) => s.box.x + s.box.w / 2;
/** Doors stand on the street side of their building, spread along its width. */
const doorX = (s: Stage, d: Door) => s.box.x + (s.box.w * (s.doors.indexOf(d) + 1)) / (s.doors.length + 1);
/** Where the string lights hang from. */
const roof = (s: Stage) => ({ x: cx(s), y: s.box.y + (s.look === "soundstage" ? 22 : 4) });

/** A point of the scene in pixels inside the view. */
/**
 * How the 1200 x 640 scene sits in the view: its scale, and where its corner lands. Worked out from layout
 * sizes, not from screen positions, so it is the same when the game is drawn sideways on an upright phone.
 */
function fit() {
  const view = $("#view");
  const scale = Math.min(view.clientWidth / W, view.clientHeight / 640);
  return { scale, left: (view.clientWidth - W * scale) / 2, top: (view.clientHeight - 640 * scale) / 2, width: view.clientWidth };
}

function toView(x: number, y: number) {
  const f = fit();
  return { x: f.left + x * f.scale, y: f.top + y * f.scale };
}

/** A phone held upright gets the game turned a quarter, so the wide lot fills the screen (see html.turned in style.css). */
const upright = matchMedia("(orientation: portrait) and (max-width: 600px)");
const isPhone = () => matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
const turned = () => document.documentElement.classList.contains("turned");
function turn() {
  document.documentElement.classList.toggle("turned", upright.matches && isPhone());
}

// ---- sound: small synthesised effects, no audio files ----

let audio: AudioContext | null = null;

// Phones only let a page make sound after a tap, and they pause the context again when the tab goes to the
// background. Without this the first effect, which is fired from a timer, creates a context that never starts.
function wake() {
  if (state.muted) return;
  audio ??= new AudioContext();
  if (audio.state !== "running") void audio.resume().catch(() => {});
}
for (const type of ["pointerup", "touchend", "click", "keydown"]) document.addEventListener(type, wake, true);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && audio && !state.muted && audio.state !== "running") void audio.resume().catch(() => {});
});

function tone(freq: number, dur: number, o: { type?: OscillatorType; vol?: number; at?: number; slide?: number } = {}) {
  if (state.muted) return;
  audio ??= new AudioContext();
  const t = audio.currentTime + (o.at ?? 0);
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(freq, t);
  if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t + dur);
  gain.gain.setValueAtTime(o.vol ?? 0.07, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function noise(dur: number, vol: number) {
  if (state.muted) return;
  audio ??= new AudioContext();
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * dur), audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = audio.createBufferSource();
  const gain = audio.createGain();
  gain.gain.value = vol;
  src.buffer = buffer;
  src.connect(gain).connect(audio.destination);
  src.start();
}

const sfx = {
  select: () => tone(520, 0.07, { type: "triangle" }),
  move: () => {
    tone(330, 0.08, { type: "square", vol: 0.04 });
    tone(495, 0.1, { type: "square", vol: 0.04, at: 0.07 });
  },
  paper: () => noise(0.16, 0.12),
  clap: () => noise(0.09, 0.35),
  enter: () => {
    tone(660, 0.12, { type: "triangle" });
    tone(880, 0.18, { type: "triangle", at: 0.1 });
  },
  locked: () => tone(140, 0.22, { type: "sawtooth", vol: 0.05 }),
  alarm: () => {
    for (let i = 0; i < 6; i++) tone(i % 2 ? 620 : 880, 0.16, { type: "square", vol: 0.05, at: i * 0.16 });
  },
  start: () => [392, 523, 659].forEach((f, i) => tone(f, 0.5, { type: "triangle", at: i * 0.14, vol: 0.06 })),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.28, { type: "triangle", at: i * 0.11 })),
  fail: () => tone(300, 0.5, { type: "sawtooth", vol: 0.05, slide: 90 }),
};

// ---- the director talks in a typewriter voice ----

let speech = 0;

function direct(text: string) {
  const el = $("#line");
  const id = ++speech;
  if (reducedMotion()) {
    el.textContent = text;
    return;
  }
  let i = 0;
  const tick = () => {
    if (id !== speech) return;
    i += 2;
    el.textContent = text.slice(0, i);
    if (i % 8 === 0) tone(820, 0.02, { type: "square", vol: 0.008 });
    if (i < text.length) setTimeout(tick, 22);
  };
  tick();
}

// ---- the scene ----

function drawBackdrop() {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const stars = Array.from({ length: 220 }, () => {
    const r = 0.6 + rand() * 1.4;
    const x = -900 + rand() * 3000;
    const y = -700 + rand() * 1040;
    return `<circle class="star" cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${r.toFixed(1)}" style="animation-delay:${(rand() * 3).toFixed(2)}s"/>`;
  }).join("");
  const dashes = Array.from({ length: 44 }, (_, i) => `<rect x="${i * 96 - 1430}" y="598" width="52" height="5" rx="2" fill="#6b6a55"/>`).join("");

  $("#bg").innerHTML = `
    <defs>
      <linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="0" y1="-260" x2="0" y2="${GROUND}">
        <stop offset="0" stop-color="#090b22"/><stop offset="0.7" stop-color="#2a2355"/><stop offset="1" stop-color="#55325f"/>
      </linearGradient>
      <linearGradient id="warm" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff0be"/><stop offset="1" stop-color="#f0a93b"/>
      </linearGradient>
      <linearGradient id="spill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffc857" stop-opacity="0.65"/><stop offset="1" stop-color="#ffc857" stop-opacity="0"/>
      </linearGradient>
      <filter id="glow" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
      <pattern id="bricks" width="16" height="10" patternUnits="userSpaceOnUse">
        <rect width="16" height="10" fill="#a9785a"/><path d="M0 0H16M0 5H16M8 0V5M0 5V10M16 5V10" stroke="#5e3d2c" stroke-width="1.2"/>
      </pattern>
      <pattern id="wall" width="32" height="16" patternUnits="userSpaceOnUse">
        <rect width="32" height="16" fill="#3a3148"/><path d="M0 0H32M0 8H32M16 0V8M0 8V16M32 8V16" stroke="#2a2236" stroke-width="1.5"/>
      </pattern>
    </defs>
    <rect x="${-FAR}" y="-2000" width="${W + 2 * FAR}" height="${2000 + GROUND}" fill="url(#sky)"/>
    ${stars}
    <circle cx="1050" cy="92" r="34" fill="#f6efd8"/><circle cx="1064" cy="82" r="30" fill="#151838"/>
    <polygon class="beam b1" points="520,470 260,-1200 620,-1200"/>
    <polygon class="beam b2" points="700,470 600,-1200 960,-1200"/>
    <rect x="${-FAR}" y="${GROUND}" width="${W + 2 * FAR}" height="26" fill="#3d3a54"/>
    <rect x="${-FAR}" y="${GROUND + 26}" width="${W + 2 * FAR}" height="2000" fill="#15162a"/>
    ${dashes}`;
}

function building(s: Stage): string {
  const { x, y, w, h } = s.box;
  const c = cx(s);
  const name = esc(s.name.toUpperCase());
  if (s.look === "soundstage") {
    const windows = Array.from({ length: 5 }, (_, i) => `<rect class="window" x="${x + 42 + i * 50}" y="${y + 172}" width="34" height="22" rx="2"/>`).join("");
    const shape = `M${x} ${y + h}V${y + 70}Q${c} ${y - 30} ${x + w} ${y + 70}V${y + h}Z`;
    return `<path d="${shape}" fill="#22324a" stroke="#0e1626" stroke-width="3"/>
      <text x="${c}" y="${y + 150}" font-size="118" font-weight="900" fill="#2f4567" text-anchor="middle" font-family="Arial Black, Impact, sans-serif">1</text>
      ${windows}
      <text class="sign small" x="${c}" y="${y + 228}">${name}</text>
      <path class="alarm" d="${shape}"/>`;
  }
  if (s.look === "boxoffice") {
    const bulbs = Array.from({ length: Math.floor((w + 8) / 18) + 1 }, (_, i) => `<circle class="bulb${i % 2 ? " alt" : ""}" cx="${x - 4 + i * 18}" cy="${y + 66}" r="4"/>`).join("");
    return `<rect x="${x}" y="${y + 40}" width="${w}" height="${h - 40}" fill="#7b2d3b"/>
      <rect x="${x - 10}" y="${y + 56}" width="${w + 20}" height="20" fill="#4d1a25"/>
      <rect x="${x - 10}" y="${y}" width="${w + 20}" height="58" rx="6" fill="#1a1630" stroke="#ffc857" stroke-width="2"/>
      <text class="sign" x="${c}" y="${y + 37}">${name}</text>
      ${bulbs}
      <rect class="window" x="${x + 22}" y="${y + 104}" width="62" height="56" rx="4"/>
      <rect x="${x + 16}" y="${y + 160}" width="74" height="8" fill="#1a1630"/>
      <rect x="${x + w - 84}" y="${y + 100}" width="60" height="84" fill="#233a5e" stroke="#ffc857" stroke-width="2"/>
      <circle cx="${x + w - 54}" cy="${y + 134}" r="14" fill="#ffc857"/>
      <rect x="${x + w - 74}" y="${y + 160}" width="40" height="5" fill="#e9e4d6"/>
      <rect class="alarm" x="${x - 10}" y="${y}" width="${w + 20}" height="${h}"/>`;
  }
  if (s.look === "workshop") {
    // saw-tooth roof, like a set-building shop
    const teeth = Array.from({ length: 4 }, (_, i) => {
      const tx = x + (w / 4) * i;
      return `<polygon points="${tx},${y + 44} ${tx},${y} ${tx + w / 4},${y + 44}" fill="#3c4a33" stroke="#1a1630" stroke-width="2"/>`;
    }).join("");
    const shape = `M${x} ${y + h}V${y}L${x + w} ${y + 44}V${y + h}Z`;
    return `${teeth}
      <rect x="${x}" y="${y + 44}" width="${w}" height="${h - 44}" fill="#566b47"/>
      <rect x="${x}" y="${y + 44}" width="${w}" height="10" fill="#3c4a33"/>
      <text class="sign small" x="${c}" y="${y + 72}">${name}</text>
      <rect class="window" x="${x + 24}" y="${y + 98}" width="58" height="40" rx="2"/>
      <rect class="window" x="${x + w - 82}" y="${y + 98}" width="58" height="40" rx="2"/>
      <path d="M${x + 30} ${y + h}V${y + 158}H${x + 76}V${y + h}" fill="none" stroke="#c9a27a" stroke-width="4"/>
      <path d="M${x + 22} ${y + 170}H${x + 84}" stroke="#c9a27a" stroke-width="4"/>
      <path class="alarm" d="${shape}"/>`;
  }
  return `<rect x="${x}" y="${y + 56}" width="${w}" height="${h - 56}" fill="#474c69"/>
    <polygon points="${x - 8},${y + 56} ${c},${y} ${x + w + 8},${y + 56}" fill="#5a6080" stroke="#1a1630" stroke-width="2"/>
    <circle cx="${c}" cy="${y + 36}" r="13" fill="#1a1630"/>
    <circle cx="${c - 5}" cy="${y + 33}" r="3" fill="#5a6080"/><circle cx="${c + 5}" cy="${y + 33}" r="3" fill="#5a6080"/><circle cx="${c}" cy="${y + 42}" r="3" fill="#5a6080"/>
    <rect x="${x - 8}" y="${y + 56}" width="${w + 16}" height="12" fill="#6a7092"/>
    <text class="sign small" x="${c}" y="${y + 88}">${name}</text>
    <rect x="${x + 18}" y="${y + 112}" width="16" height="${h - 112}" fill="#5a6080"/>
    <rect x="${x + w - 34}" y="${y + 112}" width="16" height="${h - 112}" fill="#5a6080"/>
    <rect class="window" x="${x + 50}" y="${y + 122}" width="36" height="44" rx="2"/>
    <rect class="window" x="${x + w - 86}" y="${y + 122}" width="36" height="44" rx="2"/>
    <path class="alarm" d="M${x} ${y + h}V${y + 56}H${x - 8}L${c} ${y}L${x + w + 8} ${y + 56}H${x + w}V${y + h}Z"/>`;
}

function doorArt(s: Stage, d: Door): string {
  const x = doorX(s, d);
  const top = GROUND - DOOR_H;
  const left = x - DOOR_W / 2;
  const frame = `<rect x="${left - 5}" y="${top - 5}" width="${DOOR_W + 10}" height="${DOOR_H + 5}" rx="3" fill="#120f1f"/>`;
  // the scene shows the set as it stands, which is not always what the call sheet says
  const access = onSet(state.lot, d);
  let art: string;
  if (access === "street") {
    art = `<polygon points="${left},${GROUND} ${left + DOOR_W},${GROUND} ${left + DOOR_W + 46},${GROUND + 78} ${left - 46},${GROUND + 78}" fill="url(#spill)"/>
      ${frame}
      <rect x="${left}" y="${top}" width="${DOOR_W}" height="${DOOR_H}" fill="url(#warm)"/>
      <polygon points="${left},${top} ${left + 17},${top + 9} ${left + 17},${GROUND} ${left},${GROUND}" fill="#8a5a2b" stroke="#3b2511" stroke-width="1.5"/>
      <text class="neon open" x="${x}" y="${top - 13}">OPEN</text>`;
  } else if (access === "crew") {
    art = `${frame}
      <rect x="${left}" y="${top}" width="${DOOR_W}" height="${DOOR_H}" fill="#3d5878"/>
      <rect x="${left + 8}" y="${top + 9}" width="${DOOR_W - 16}" height="30" rx="2" fill="#324a66"/>
      <rect x="${left + 8}" y="${top + 47}" width="${DOOR_W - 16}" height="32" rx="2" fill="#324a66"/>
      <circle cx="${left + DOOR_W - 9}" cy="${top + 47}" r="3" fill="#cfd8e6"/>
      <rect x="${left + DOOR_W + 9}" y="${top + 34}" width="11" height="18" rx="2" fill="#0e1626" stroke="#8ebcff" stroke-width="1"/>
      <circle class="led" cx="${left + DOOR_W + 14.5}" cy="${top + 40}" r="2.6"/>
      <text class="neon crew" x="${x}" y="${top - 13}">CREW ONLY</text>`;
  } else {
    art = `${frame}<rect x="${left}" y="${top}" width="${DOOR_W}" height="${DOOR_H}" fill="url(#bricks)"/>`;
  }
  const cls = ["door", access, state.selected === d.id ? "selected" : "", state.changed === d.id ? "pop" : ""].join(" ");
  const ring = fresh() && level.number <= 3 ? `<circle class="ring" cx="${x}" cy="${top + DOOR_H / 2}" r="46"/>` : "";
  const port = state.sheetOpen ? `<text class="tech" x="${x}" y="${GROUND + 20}">port ${esc(d.port)}</text>` : "";
  // a note pinned by a door that was changed by hand: the call sheet says something else
  const pinned =
    access === d.access
      ? ""
      : `<g transform="translate(${x - 82} ${top + 34}) rotate(-5)">
          <rect x="-46" y="-20" width="92" height="40" rx="2" fill="#fbf5e6" stroke="#8d8573"/>
          <circle cy="-15" r="3.5" fill="#ff5a4f"/>
          <text class="mismatch" y="-1" style="fill:#5b5140;font-size:9px">CALL SHEET SAYS</text>
          <text class="mismatch" y="13" style="fill:#b3323a">${ACCESS_WORDS[d.access].toUpperCase()}</text>
        </g>`;
  return `<g class="${cls}" data-pick="${d.id}" tabindex="0" role="button" aria-label="${esc(s.name)} door: ${ACCESS_WORDS[access]}">
    <g class="art">${art}</g>${port}${pinned}
    <rect class="halo" x="${left - 9}" y="${top - 9}" width="${DOOR_W + 18}" height="${DOOR_H + 9}" rx="6"/>
    ${ring}
    <rect x="${left - 22}" y="${top - 30}" width="${DOOR_W + 44}" height="${DOOR_H + 50}" fill="transparent"/>
  </g>`;
}

/**
 * Where the chair stands: in the middle of the free stretch of wall left of the last building, clear of the
 * name plate, the buildings and the lock and key boards. The chair with its clipboard is about 100 wide and
 * reaches from 22 left of its x to 78 right of it.
 */
function chairX(): number {
  const front = state.lot.stages.filter((s) => s.look !== "soundstage");
  const last = front.reduce((a, b) => (b.box.x > a.box.x ? b : a));
  const right = Math.min(last.box.x, ...front.filter((s) => s.lock).map((s) => lockAt(s).x - 50));
  const left = Math.max(
    690,
    ...front.filter((s) => s !== last).map((s) => s.box.x + s.box.w),
    ...front.filter((s) => s !== last && s.masterKey !== undefined).map((s) => keyAt(s).x + 50),
  );
  return right - left >= 100 ? (left + right) / 2 - 28 : CHAIR.x;
}

/** The director's chair. The clipboard leaning on it is the call sheet: click it to read the compose file. */
function chairArt(): string {
  // the chair makes room for the guard at the gate
  const x = state.lot.guard ? 436 : chairX();
  const y = CHAIR.y;
  const wanted = (state.verdict && !state.verdict.solved) || (fresh() && level.number === 7);
  const hint = wanted && !state.sheetOpen ? `<circle class="ring" cx="${x + 46}" cy="${y - 30}" r="34"/>` : "";
  return `<g class="prop${state.sheetOpen ? " open" : ""}" data-prop="sheet" tabindex="0" role="button" aria-label="Call sheet on the director's chair">
    <path d="M${x - 22} ${y}L${x + 22} ${y - 46}M${x + 22} ${y}L${x - 22} ${y - 46}" stroke="#c9a27a" stroke-width="4" stroke-linecap="round"/>
    <path d="M${x - 24} ${y - 46}V${y - 90}M${x + 24} ${y - 46}V${y - 90}" stroke="#c9a27a" stroke-width="4" stroke-linecap="round"/>
    <rect x="${x - 26}" y="${y - 52}" width="52" height="7" rx="2" fill="#b3323a"/>
    <rect x="${x - 26}" y="${y - 90}" width="52" height="20" rx="2" fill="#b3323a"/>
    <g transform="translate(${x + 28} ${y - 56}) rotate(10)"><g class="board">
      <rect width="38" height="52" rx="3" fill="#8a5a2b" stroke="#3b2511" stroke-width="1.5"/>
      <rect x="4" y="6" width="30" height="42" fill="#fbf5e6"/>
      <path d="M8 16H30M8 23H30M8 30H24M8 37H28" stroke="#8d8573" stroke-width="2"/>
      <rect x="11" y="-3" width="16" height="8" rx="2" fill="#c8cad6"/>
      <circle class="glint" cx="31" cy="9" r="2.2"/>
    </g></g>
    <text class="label" x="${x + 46}" y="${y - 100}">Read the call sheet</text>
    ${hint}
    <rect x="${x - 34}" y="${y - 100}" width="112" height="106" fill="transparent"/>
  </g>`;
}

/** True until the player does anything in a scene: the moment for a hint ring. */
function fresh() {
  return state.moves === 0 && !state.verdict && !state.selected && !state.rolling;
}

const pickCls = (id: string) => `prop${state.selected === id ? " selected" : ""}${state.changed === id ? " pop" : ""}`;
const firstDoorX = (s: Stage) => (s.doors[0] ? doorX(s, s.doors[0]) : cx(s));
/** The lock hangs on a board left of the door, the master key on one to its right. */
const lockAt = (s: Stage) => ({ x: firstDoorX(s) - 84, y: GROUND - 56 });
const keyAt = (s: Stage) => ({ x: firstDoorX(s) + 104, y: GROUND - 56 });

const board = (x: number, y: number) => `<rect x="${x - 50}" y="${y - 34}" width="100" height="78" rx="5" fill="#1a1630" stroke="#5a4d6c" stroke-width="2"/>`;
const tag = (x: number, y: number, text: string, bad: boolean) =>
  `<rect x="${x - 46}" y="${y + 24}" width="92" height="16" rx="3" fill="${bad ? "#d8453b" : "#2c7a56"}"/>
   <text class="tag" x="${x}" y="${y + 36}" fill="#fff">${text}</text>`;
const hit = (x: number, y: number) => `<rect x="${x - 54}" y="${y - 40}" width="108" height="90" fill="transparent"/>`;

/** The lock on a building. Its tag says whether it still opens with the key it shipped with. */
function lockArt(s: Stage): string {
  const id = `lock:${s.id}`;
  const { x, y } = lockAt(s);
  const factory = s.lock!.key === "factory";
  const ring = fresh() && level.number === 4 ? `<circle class="ring" cx="${x}" cy="${y + 4}" r="46"/>` : "";
  const tech = state.sheetOpen ? `<text class="tech" x="${x}" y="${GROUND + 20}">password</text>` : "";
  return `<g class="${pickCls(id)}" data-pick="${id}" tabindex="0" role="button" aria-label="${esc(s.name)} lock: ${factory ? "factory key" : "its own key"}">
    ${board(x, y)}
    <g transform="translate(${x} ${y})"><g class="pick">
      <path d="M-9 -6V-14a9 9 0 0 1 18 0V-6" fill="none" stroke="#c8cad6" stroke-width="4.5"/>
      <rect x="-15" y="-6" width="30" height="25" rx="4" fill="${factory ? "#d9a441" : "#5be3a0"}" stroke="#3b2511" stroke-width="1.5"/>
      <circle cy="4" r="3.6" fill="#3b2511"/><rect x="-1.6" y="4" width="3.2" height="9" fill="#3b2511"/>
    </g></g>
    ${tag(x, y, factory ? "FACTORY KEY" : "OWN KEY", factory)}${tech}${ring}${hit(x, y)}
  </g>`;
}

/** The master key to every building on the lot, on its hook, or the empty hook. */
function keyArt(s: Stage): string {
  const id = `key:${s.id}`;
  const { x, y } = keyAt(s);
  const held = s.masterKey!;
  const tech = state.sheetOpen ? `<text class="tech" x="${x}" y="${GROUND + 20}">docker.sock</text>` : "";
  const key = held
    ? `<circle cy="-8" r="8" fill="none" stroke="#ffc857" stroke-width="4.5"/><path d="M0 0V21M0 13H8M0 20H6" fill="none" stroke="#ffc857" stroke-width="4.5" stroke-linecap="round"/>`
    : `<path d="M-7 -4Q0 6 7 -4" fill="none" stroke="#5a4d6c" stroke-width="3" stroke-linecap="round"/>`;
  return `<g class="${pickCls(id)}" data-pick="${id}" tabindex="0" role="button" aria-label="${esc(s.name)}: ${held ? "holds the master key" : "no master key"}">
    ${board(x, y)}
    <circle cx="${x}" cy="${y - 22}" r="3.5" fill="#c8cad6"/>
    <g transform="translate(${x} ${y - 6})"><g class="pick">${key}</g></g>
    ${tag(x, y, held ? "MASTER KEY" : "NO KEY HERE", held)}${tech}${hit(x, y)}
  </g>`;
}

function personArt(kind: "visitor" | "stranger" | "crew" | "guard"): string {
  const coat = { visitor: "#2fb37a", stranger: "#3a2a55", crew: "#3d78c2", guard: "#27365c" }[kind];
  const extras = {
    visitor: `<rect x="-11" y="-49" width="22" height="7" rx="3" fill="#ffc857"/>`,
    stranger: `<rect x="-15" y="-75" width="30" height="5" rx="2" fill="#120c1f"/><rect x="-9" y="-87" width="18" height="13" rx="3" fill="#120c1f"/><rect x="-9" y="-78" width="18" height="3" fill="#ff5a4f"/>`,
    crew: `<path d="M-12 -70a12 11 0 0 1 24 0Z" fill="#ffc857"/><rect x="-14" y="-71" width="30" height="4" rx="2" fill="#e0a52e"/><rect x="-6" y="-44" width="12" height="14" rx="2" fill="#f2ecdf"/>`,
    guard: `<path d="M-11 -70a11 8 0 0 1 22 0Z" fill="#101a36"/><rect x="-12" y="-71" width="28" height="4" rx="2" fill="#101a36"/><circle cx="0" cy="-76" r="2.2" fill="#ffc857"/><rect x="-3" y="-46" width="6" height="7" rx="1" fill="#ffc857"/>`,
  }[kind];
  return `<ellipse cx="0" cy="1" rx="15" ry="4" fill="#000" opacity="0.35"/>
      <line class="leg l" x1="-5" y1="-22" x2="-5" y2="0" stroke="#1a1630"/>
      <line class="leg r" x1="5" y1="-22" x2="5" y2="0" stroke="#1a1630"/>
      <rect x="-12" y="-54" width="24" height="36" rx="10" fill="${coat}"/>
      <circle cx="0" cy="-64" r="10.5" fill="#f1d3b3"/>
      <circle cx="4" cy="-65" r="1.6" fill="#1a1630"/>
      ${extras}`;
}

/** The guard at the main gate, with the orders they were given about one building. */
function guardArt(): string {
  const [port, order] = Object.entries(state.lot.guard!.orders)[0]!;
  const id = `guard:${port}`;
  const deny = order === "deny";
  const about = state.lot.stages.find((s) => s.doors.some((d) => d.port === port))?.name ?? port;
  const x = GATE.x;
  const g = GATE.guard;
  const stripes = Array.from({ length: 3 }, (_, i) => `<rect x="${x + 82 + i * 24}" y="466" width="11" height="8" fill="#d8453b"/>`).join("");
  const tech = state.sheetOpen ? `<text class="tech" x="${x}" y="${GROUND + 20}">ufw: ${esc(port)} ${deny ? "deny" : "allow"}</text>` : "";
  return `<g class="${pickCls(id)}" data-pick="${id}" tabindex="0" role="button" aria-label="The guard. Orders for the ${esc(about)}: ${deny ? "nobody gets in" : "let them in"}">
    <rect x="${x - 66}" y="426" width="132" height="74" fill="#2b3a5c" stroke="#0e1626" stroke-width="2"/>
    <rect x="${x - 74}" y="408" width="148" height="20" rx="3" fill="#ffc857"/>
    <text class="mismatch" x="${x}" y="423" style="fill:#1a1630;font-size:12px;letter-spacing:0.14em">MAIN GATE</text>
    <rect x="${x - 58}" y="438" width="116" height="42" rx="3" fill="#fbf5e6" stroke="#8d8573"/>
    <text class="mismatch" x="${x}" y="455" style="fill:#5b5140;font-size:9px">ORDERS: ${esc(about.toUpperCase())}</text>
    <text class="mismatch" x="${x}" y="471" style="fill:${deny ? "#b3323a" : "#2c7a56"}">${deny ? "NOBODY GETS IN" : "LET THEM IN"}</text>
    <rect x="${x + 68}" y="460" width="9" height="40" fill="#c8cad6"/>
    <g transform="translate(${g} ${GROUND + 2})"><g class="pick"><g transform="scale(1.3)">${personArt("guard")}</g></g></g>
    <rect x="${x + 74}" y="466" width="78" height="8" rx="3" fill="#f2ecdf"/>${stripes}
    ${tech}
    <rect x="${x - 76}" y="${GROUND - 116}" width="232" height="124" fill="transparent"/>
  </g>`;
}

/** A stage that can be told another way to reach the stage it needs. */
function linkArt(s: Stage): string {
  const link = s.links![0]!;
  const id = `link:${s.id}>${link.to}`;
  const { x, y, w } = s.box;
  const ring = fresh() && level.number === 6 ? `<circle class="ring" cx="${cx(s)}" cy="${y + 150}" r="70"/>` : "";
  return `<g class="${pickCls(id)}" data-pick="${id}" tabindex="0" role="button" aria-label="${esc(s.name)}: how it reaches the ${esc(link.to)}">
    <rect class="stage-hit" x="${x + 8}" y="${y + 62}" width="${w - 16}" height="${400 - y - 62}" rx="10"/>
    <text class="label" x="${cx(s)}" y="${y + 248}">Which way does it go?</text>
    ${ring}
  </g>`;
}

/** The film camera in the foreground: click it to roll. It turns to follow the take. */
function cameraArt(): string {
  const { x, y } = CAM;
  const ready = state.moves > 0 && !state.verdict && !state.rolling;
  const tech = state.sheetOpen ? `<text class="tech" x="${x}" y="${y - 128}">the scanner: exposure</text>` : "";
  return `<g class="prop cam${ready ? " ready" : ""}" data-prop="camera" tabindex="0" role="button" aria-label="Roll camera">
    <path d="M${x} ${y + 6}L${x - 40} ${y + 112}M${x} ${y + 6}L${x + 40} ${y + 112}M${x} ${y + 6}V${y + 106}" stroke="#0c0d1c" stroke-width="7" stroke-linecap="round"/>
    <g class="cam-head" id="cam-head">
      <circle cx="${x - 16}" cy="${y - 54}" r="20" fill="#1c1e36" stroke="#0c0d1c" stroke-width="3"/>
      <circle cx="${x - 16}" cy="${y - 54}" r="5" fill="#5a6080"/>
      <circle cx="${x + 24}" cy="${y - 50}" r="15" fill="#1c1e36" stroke="#0c0d1c" stroke-width="3"/>
      <circle cx="${x + 24}" cy="${y - 50}" r="4" fill="#5a6080"/>
      <rect x="${x - 44}" y="${y - 38}" width="86" height="46" rx="6" fill="#2a2d4d" stroke="#0c0d1c" stroke-width="3"/>
      <rect x="${x - 72}" y="${y - 28}" width="30" height="26" rx="3" fill="#1c1e36" stroke="#0c0d1c" stroke-width="3"/>
      <rect x="${x - 86}" y="${y - 34}" width="15" height="38" rx="3" fill="#0c0d1c"/>
      <rect x="${x + 40}" y="${y - 30}" width="16" height="13" rx="2" fill="#0c0d1c"/>
      <rect x="${x - 34}" y="${y - 28}" width="40" height="5" rx="2" fill="#5a6080"/>
      <circle class="cam-light" cx="${x + 26}" cy="${y - 22}" r="5"/>
    </g>
    <g class="roll-pill">
      <rect x="${x - 80}" y="${y - 120}" width="160" height="34" rx="17"/>
      <circle cx="${x - 60}" cy="${y - 103}" r="6"/>
      <text x="${x + 9}" y="${y - 98}">ROLL CAMERA</text>
    </g>
    ${tech}
    <rect x="${x - 90}" y="${y - 124}" width="180" height="240" fill="transparent"/>
  </g>`;
}

/** Turns the camera towards a point on the street; null lets it rest. */
function aim(x: number | null) {
  const head = document.querySelector<SVGGElement>("#cam-head");
  if (!head) return;
  if (x === null || reducedMotion()) {
    head.style.transform = "";
    return;
  }
  const deg = (Math.atan2(78, CAM.x - x) * 180) / Math.PI;
  head.style.transform = `rotate(${Math.max(2, Math.min(18, deg)).toFixed(1)}deg)`;
}

function drawWorld() {
  const stages = state.lot.stages;
  const byId = new Map(stages.map((s) => [s.id, s]));
  const v = state.verdict && !state.rolling ? state.verdict : null;
  const breached = new Set(v ? [...v.breached.map((id) => id.split(":")[0]!), ...v.breachedInside] : []);
  const group = (s: Stage) => {
    const tech = state.sheetOpen ? `<text class="tech" x="${cx(s)}" y="${roof(s).y - 16}">${esc(`${s.id} · ${s.image ?? "built here"}`)}</text>` : "";
    return `<g class="stage${breached.has(s.id) ? " breached" : ""}" data-stage="${s.id}">${building(s)}${tech}</g>`;
  };

  const cables = stages.flatMap((s) =>
    s.needs.flatMap((id) => {
      const to = byId.get(id);
      if (!to) return [];
      // the long way round: out over the wall, along the street and in through the other stage's street door
      if (s.links?.find((l) => l.to === id)?.via === "street") {
        return `<path class="cable detour" id="cable-${s.id}-${to.id}" d="M${cx(s)} 404V536H${firstDoorX(to)}V${GROUND + 8}"/>`;
      }
      const a = roof(s);
      const b = roof(to);
      const d = `M${a.x} ${a.y}Q${(a.x + b.x) / 2} ${Math.max(a.y, b.y) + 34} ${b.x} ${b.y}`;
      return `<path class="cable-wire" d="${d}"/><path class="cable" id="cable-${s.id}-${to.id}" d="${d}"/>`;
    }),
  );

  // the studio's name plate hangs on the wall wherever no building stands in front of it
  const front = stages.filter((s) => s.look !== "soundstage");
  const plate = state.lot.guard || stages.some((s) => s.links?.length) || front.some((s) => s.box.x < 690 && s.box.x + s.box.w > 420)
    ? ""
    : `<rect x="420" y="426" width="270" height="46" rx="6" fill="#1a1630" stroke="#ffc857" stroke-width="2"/>
       <text class="sign" x="555" y="457" style="font-size:17px">BACKLOT STUDIOS</text>`;

  $("#world").innerHTML = `
    ${stages.filter((s) => s.look === "soundstage").map(group).join("")}
    <rect x="${-FAR}" y="410" width="${W + 2 * FAR}" height="${GROUND - 410}" fill="url(#wall)"/>
    <rect x="${-FAR}" y="403" width="${W + 2 * FAR}" height="9" fill="#5a4d6c"/>
    ${plate}
    ${front.map(group).join("")}
    ${stages.filter((s) => s.links?.length).map(linkArt).join("")}
    ${cables.join("")}
    ${state.lot.guard ? guardArt() : ""}
    ${chairArt()}
    ${stages.filter((s) => s.lock).map(lockArt).join("")}
    ${stages.filter((s) => s.masterKey !== undefined).map(keyArt).join("")}
    ${stages.flatMap((s) => s.doors.map((d) => doorArt(s, d))).join("")}`;
  $("#front").innerHTML = cameraArt();
}

type Menu = { title: string; note?: string; x: number; y: number; choices: Choice[] };

/** What the menu of a clicked thing offers, and where in the scene it hangs. */
function menuFor(id: string): Menu | null {
  const lot = state.lot;
  const found = findDoor(lot, id);
  if (found) {
    const { stage, door } = found;
    const real = onSet(lot, door);
    const choices: Choice[] = ACCESS_CHOICES.map((c) => ({ ...c, current: c.access === door.access, move: { kind: "door", door: id, access: c.access } }));
    const off = real !== door.access;
    if (off) {
      choices.unshift({ label: "Rebuild the set from the call sheet", hint: "Every door goes back to what the sheet says.", dot: "#ffc857", current: false, move: { kind: "rebuild" } });
    }
    return {
      title: off ? `${stage.name} door: the set is ${ACCESS_WORDS[real]}, the call sheet says ${ACCESS_WORDS[door.access]}` : `${stage.name} door: who is it for?`,
      note: off ? "The three choices below only rewrite the call sheet. The set stays as it is until it is rebuilt." : undefined,
      x: doorX(stage, door),
      y: GROUND - DOOR_H - 34,
      choices,
    };
  }
  const [kind, arg = ""] = id.split(/:(.*)/);
  const stage = lot.stages.find((s) => s.id === arg.split(">")[0]);
  if (kind === "lock" && stage?.lock) {
    const factory = stage.lock.key === "factory";
    return {
      title: `${stage.name} lock: which key opens it?`,
      ...lockAt(stage),
      y: lockAt(stage).y - 44,
      choices: [
        { label: "The key it came with", hint: "Every lock of this make opens with it.", dot: "#ff5a4f", current: factory, move: { kind: "lock", stage: stage.id, key: "factory" } },
        { label: "Cut a new key", hint: "Only this lot has it.", dot: "#5be3a0", current: !factory, move: { kind: "lock", stage: stage.id, key: "own" } },
      ],
    };
  }
  if (kind === "key" && stage?.masterKey !== undefined) {
    return {
      title: `${stage.name}: the master key`,
      ...keyAt(stage),
      y: keyAt(stage).y - 44,
      choices: [
        { label: "Leave the master key here", hint: "Whoever gets into this building can open every other one.", dot: "#ff5a4f", current: stage.masterKey, move: { kind: "masterKey", stage: stage.id, held: true } },
        { label: "Take the master key away", hint: "This building opens its own doors and nothing else.", dot: "#5be3a0", current: !stage.masterKey, move: { kind: "masterKey", stage: stage.id, held: false } },
      ],
    };
  }
  const link = stage?.links?.find((l) => l.to === arg.split(">")[1]);
  if (kind === "link" && stage && link) {
    const to = lot.stages.find((s) => s.id === link.to)?.name ?? link.to;
    return {
      title: `${stage.name}: which way to the ${to.toLowerCase()}?`,
      x: cx(stage),
      y: stage.box.y + 150,
      choices: [
        { label: "Out by the street", hint: `It uses the ${to.toLowerCase()}'s street door, so that door must stay open.`, dot: "#ff8a5a", current: link.via === "street", move: { kind: "link", stage: stage.id, to: link.to, via: "street" } },
        { label: "Through the inner corridor", hint: "It never leaves the lot and needs no street door.", dot: "#5be3a0", current: link.via === "corridor", move: { kind: "link", stage: stage.id, to: link.to, via: "corridor" } },
      ],
    };
  }
  const order = lot.guard?.orders[arg];
  if (kind === "guard" && order) {
    const about = lot.stages.find((s) => s.doors.some((d) => d.port === arg))?.name.toLowerCase() ?? arg;
    return {
      title: `Guard: orders for the ${about}`,
      x: GATE.x + 40,
      y: GROUND - 124,
      choices: [
        { label: "Nobody gets in", hint: "The guard turns away everyone who asks at the gate.", dot: "#ff5a4f", current: order === "deny", move: { kind: "guard", port: arg, order: "deny" } },
        { label: "Let them in", hint: "The guard waves through anyone who asks.", dot: "#5be3a0", current: order === "allow", move: { kind: "guard", port: arg, order: "allow" } },
      ],
    };
  }
  return null;
}

/** The choices of the menu on screen, so a click can find its move. */
let offered: Choice[] = [];

function drawMenu() {
  const menu = $<HTMLElement>("#door-menu");
  const found = state.selected && !state.rolling && !state.showResult ? menuFor(state.selected) : null;
  menu.hidden = !found;
  offered = found?.choices ?? [];
  if (!found) return;
  menu.innerHTML = `<h3>${esc(found.title)}</h3>${found.note ? `<p>${esc(found.note)}</p>` : ""}${found.choices
    .map((c, i) => `<button data-i="${i}" aria-pressed="${c.current}" style="--dot:${c.dot}">${esc(c.label)}<small>${esc(c.hint)}</small></button>`)
    .join("")}`;
  // above the thing, or below it when the window is too short for that
  const above = toView(found.x, found.y);
  const fits = above.y - menu.offsetHeight > 8;
  const at = fits ? above : toView(found.x, GROUND + 16);
  const half = menu.offsetWidth / 2 + 8;
  menu.style.left = `${Math.min(Math.max(at.x, half), $("#view").clientWidth - half)}px`;
  // below, a long menu is pulled up until it ends inside the window, even if that covers the thing it belongs to
  const lowest = $("#view").clientHeight - menu.offsetHeight - 8;
  menu.style.top = `${fits ? at.y : Math.max(8, Math.min(at.y, lowest))}px`;
  menu.style.transform = fits ? "" : "translate(-50%, 0)";
}

type Goal = { text: string; failed: string; ok: boolean | null };

/** What the scene asks for. Stays on screen; ticked or crossed after each take, open again after a move. */
function goals(v: Verdict | null): Goal[] {
  const list: Goal[] = [
    {
      text: "Visitors get in and see the show",
      failed: v?.visitor.blocked?.reason === "link-broken" ? "Visitors got in, but the show could not start" : "Visitors could not get in",
      ok: v ? v.works : null,
    },
    { text: "No stranger gets in anywhere", failed: v && !strangerGotIn(v) ? "A stranger still could get in" : "A stranger got in", ok: v ? v.secure : null },
  ];
  for (const id of level.crewNeeds ?? []) {
    const name = findDoor(level.lot, id)?.stage.name.toLowerCase() ?? id;
    list.push({ text: `The crew can still use the ${name} door`, failed: `The crew lost the ${name} door`, ok: v ? !v.crewBlocked.includes(id) : null });
  }
  return list;
}

/** True when the take showed the stranger going in, not only a weakness that is still there. */
function strangerGotIn(v: Verdict): boolean {
  const entry = findDoor(state.lot, level.entry);
  return v.breached.length > 0 || (v.breachedInside.length > 0 && !!entry && onSet(state.lot, entry.door) === "street");
}

/** The lines the player's moves changed, as a small before-and-after: first the call sheet, then the set. */
function changes(): string {
  const rows = (before: string[], after: string[], prefix = "") => [
    ...before.filter((l) => !after.includes(l)).map((l) => `<span class="del">- ${esc(prefix + l.trim())}</span>`),
    ...after.filter((l) => !before.includes(l)).map((l) => `<span class="add">+ ${esc(prefix + l.trim())}</span>`),
  ];
  const sheet = rows(renderCompose(level.lot).text.split("\n"), renderCompose(state.lot).text.split("\n"));
  const set = level.server
    ? rows(
        listening(level.lot).map((l) => l.text.replace(/\s+/g, "  ")),
        listening(state.lot).map((l) => l.text.replace(/\s+/g, "  ")),
        "on the set: ",
      )
    : [];
  return [...sheet, ...set].join("\n");
}

/** A result card taller than the window scrolls inside itself; one that fits is left alone. */
function fitCard() {
  const card = document.querySelector<HTMLElement>("#result .card");
  if (!card) return;
  card.classList.remove("tall");
  card.classList.toggle("tall", card.scrollHeight > card.clientHeight + 1);
}

function drawResult() {
  const box = $<HTMLElement>("#result");
  const v = state.verdict;
  box.hidden = !(v && state.showResult);
  if (!v || !state.showResult) return;

  const checks = `<ul class="checks">${goals(v)
    .map((g) => `<li class="${g.ok ? "ok" : "bad"}">${g.ok ? "✓" : "✗"} ${esc(g.ok ? g.text : g.failed)}</li>`)
    .join("")}</ul>`;

  if (v.solved) {
    const diff = changes();
    const stars = state.moves <= level.par ? 3 : state.moves <= level.par + 2 ? 2 : 1;
    box.innerHTML = `<div class="card win">
      <div class="stamp">THAT'S A WRAP</div>
      <div class="stars" aria-label="${stars} of 3 stars">${"<b>★</b>".repeat(stars)}${"★".repeat(3 - stars)}</div>
      ${checks}
      <p>${esc(level.lesson)}</p>
      <p class="real">${esc(level.real)}</p>
      ${diff ? `<div class="diff" aria-label="What your moves changed">${diff}</div>` : ""}
      <p class="small">Solved in ${state.moves} move${state.moves === 1 ? "" : "s"} (par ${level.par}).${nextLevel() ? "" : " That was the last scene. The lot is ready for its premiere."}</p>
      <div class="buttons">
        ${nextLevel() ? `<button class="go" data-act="next">Next scene</button>` : `<button class="go" data-act="reset">Play again</button>`}
        <button data-act="sheet">See what really changed</button>
      </div>
    </div>`;
    fitCard();
    return;
  }
  const name = (id: string) => state.lot.stages.find((s) => s.id === id)?.name ?? id;
  const gotIn = strangerGotIn(v);
  const why: string[] = [];
  if (!v.secure) {
    // the scene's own story is about its first rule; a door the player opened themselves gets plain words
    const story = v.findings.some((f) => f.rule === level.targetRules[0]);
    const doors = v.breached.map((id) => name(id.split(":")[0]!).toLowerCase()).join(" and ");
    why.push(
      !gotIn
        ? "No stranger got in tonight, but only because the box office was shut. The weak spot is still there, and the scanner still sees it."
        : !story && doors
          ? `A stranger walked straight in through the ${doors} door. It stands open to the street.`
          : level.breach,
    );
  }
  if (v.visitor.blocked?.reason === "link-broken") {
    const { from, at } = v.visitor.blocked;
    why.push(`${name(from)} went round by the street to reach the ${name(at).toLowerCase()} and found no door open there. The show never started.`);
  } else if (!v.works) {
    why.push(
      v.secure || !gotIn
        ? "Visitors found the box office shut. A lot nobody can enter is safe, and useless."
        : "And visitors found the box office shut, so the only one who got in tonight was the stranger.",
    );
  }
  if (!v.crewOk) {
    why.push(`The crew found the ${v.crewBlocked.map((id) => name(id.split(":")[0]!).toLowerCase()).join(" and ")} door bricked up. They still need it for their work.`);
  }
  box.innerHTML = `<div class="card lose">
    <div class="stamp">CUT!</div>
    ${checks}
    ${why.map((p) => `<p>${esc(p)}</p>`).join("")}
    <div class="buttons"><button class="go" data-act="close">Try again</button><button data-act="sheet">Read the call sheet</button></div>
  </div>`;
  fitCard();
}

function drawSheet() {
  if (!state.sheetOpen) return;
  const sheet = renderCompose(state.lot);
  const selectedLine = state.selected ? sheet.lines[state.selected] : undefined;
  const freshLine = state.changed ? sheet.lines[state.changed] : undefined;
  const findings = state.verdict && !state.rolling ? state.verdict.findings : [];
  const flagged = new Set(findings.map((f) => f.line));

  // a pencilled note beside every line that is a thing in the scene
  const why = new Map<number, string>();
  const note = (key: string, text: string) => sheet.lines[key] && why.set(sheet.lines[key], text);
  for (const s of state.lot.stages) {
    note(`stage:${s.id}`, `the ${s.name} building`);
    for (const d of s.doors) note(d.id, `its door: ${ACCESS_WORDS[d.access]}`);
    note(`lock:${s.id}`, s.lock?.key === "factory" ? "its lock: the factory key" : "its lock: a key of its own");
    note(`key:${s.id}`, "the master key to the whole lot");
    for (const l of s.links ?? []) note(`link:${s.id}>${l.to}`, l.via === "street" ? "its way: out by the street" : "its way: the inner corridor");
  }

  $("#sheet-text").innerHTML = sheet.text
    .split("\n")
    .map((line, i) => {
      const n = i + 1;
      const cls = flagged.has(n) ? " flagged" : n === freshLine ? " fresh" : n === selectedLine ? " selected" : "";
      return `<span class="ln${cls}" data-n="${n}">${esc(line) || " "}${why.has(n) ? `<i class="why">${esc(why.get(n)!)}</i>` : ""}</span>`;
    })
    .join("");

  // scenes judged on the running server also show what is really there, next to what the file says
  const guard = Object.entries(state.lot.guard?.orders ?? {}).map(([port, order]) => `<code>ufw    ${esc(port)}/tcp  ${order.toUpperCase()}   (the guard's orders)</code>`);
  $("#sheet-server").innerHTML = level.server
    ? `<div class="onset"><h3>On the set right now</h3>
        <p>What is really listening on the server. In this scene the scanner checks this too, not only the file.</p>
        ${listening(state.lot).map((l) => `<code class="${l.drift ? "off" : ""}">${esc(l.text)}${l.drift ? "   ← not what the file says" : ""}</code>`).join("")}
        ${guard.join("")}
        ${drifted(state.lot) ? `<button id="rebuild" class="go">Rebuild the set from the call sheet</button>` : ""}
      </div>`
    : "";

  // the scanner's own words belong to this layer, not to the scene
  const where = level.server ? "this file and the running set" : "this file";
  $("#sheet-findings").innerHTML = !state.verdict
    ? `<div class="note idle"><b>Scanner</b>Roll camera and the scanner reads ${where}.</div>`
    : findings.length
      ? findings.map((f) => `<div class="note"><b>Scanner note · ${f.rule}${f.line ? ` · line ${f.line}` : ""}</b>${esc(f.title)}. ${esc(f.detail)}</div>`).join("")
      : `<div class="note clean"><b>Scanner</b>Nothing to report in ${where}.</div>`;
}

function draw() {
  const game = $("#game");
  game.classList.toggle("playing", state.playing);
  game.classList.toggle("rolling", state.rolling);
  game.classList.toggle("sheet-open", state.sheetOpen);
  drawWorld();
  drawMenu();
  drawResult();
  drawSheet();
  state.changed = null;
  $("#moves").textContent = String(state.moves);
  $("#goals").innerHTML = goals(state.rolling ? null : state.verdict)
    .map((g) => `<li class="${g.ok === null ? "" : g.ok ? "ok" : "bad"}">${esc(g.ok === false ? g.failed : g.text)}</li>`)
    .join("");
  $("#rec-info").textContent = `SCENE ${level.number} · TAKE ${state.take}`;
  const sound = $<HTMLButtonElement>("#sound");
  sound.textContent = state.muted ? "Sound off" : "Sound on";
  sound.setAttribute("aria-pressed", String(!state.muted));
  $("#fullscreen").textContent = document.fullscreenElement ? "Exit fullscreen" : "Fullscreen";
}

// ---- camera ----

/** Pushes in on a point of the scene; scale 1 pulls back out. */
function camera(scale: number, x = W / 2, y = 320) {
  const map = $<SVGSVGElement>("#map");
  if (scale === 1 || reducedMotion()) {
    map.style.transform = "";
    return;
  }
  const p = toView(x, y);
  map.style.transformOrigin = `${p.x}px ${p.y}px`;
  map.style.transform = `scale(${scale})`;
}

// ---- the take: a visitor and a stranger walk the street ----

type Actor = { g: SVGGElement; flip: SVGGElement; x: number; y: number };

function addPerson(kind: "visitor" | "stranger" | "crew", x: number): Actor {
  const g = svgEl("g");
  g.setAttribute("class", "walker");
  g.innerHTML = `<g class="flip"><g class="bob">
      ${personArt(kind)}
    </g></g>
    <g class="bubble" transform="translate(0 -134)"><rect y="-17" height="30" rx="10"/><path d="M-7 12L0 22L7 12Z"/><text y="4"></text></g>`;
  $("#actors").append(g);
  const actor: Actor = { g, flip: g.querySelector<SVGGElement>(".flip")!, x, y: WALK_Y };
  face(actor, 1);
  place(actor);
  return actor;
}

const place = (a: Actor) => a.g.setAttribute("transform", `translate(${a.x} ${a.y})`);
const face = (a: Actor, dir: number) => a.flip.setAttribute("transform", `scale(${dir * 1.3} 1.3)`);

function say(a: Actor, text: string) {
  const bubble = a.g.querySelector(".bubble")!;
  const width = text.length * 8.2 + 26;
  bubble.querySelector("text")!.textContent = text;
  const rect = bubble.querySelector("rect")!;
  rect.setAttribute("x", String(-width / 2));
  rect.setAttribute("width", String(width));
  bubble.classList.toggle("on", text !== "");
}

function glide(set: (t: number) => void, ms: number): Promise<void> {
  if (reducedMotion()) {
    set(1);
    return Promise.resolve();
  }
  const start = performance.now();
  return new Promise((done) => {
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      set(t);
      t < 1 ? requestAnimationFrame(step) : done();
    };
    requestAnimationFrame(step);
  });
}

async function walk(a: Actor, x: number, y: number, speed = 0.24) {
  const from = { x: a.x, y: a.y };
  if (Math.abs(x - from.x) > 2) face(a, x > from.x ? 1 : -1);
  a.g.classList.add("walking");
  await glide((t) => {
    a.x = from.x + (x - from.x) * t;
    a.y = from.y + (y - from.y) * t;
    place(a);
  }, Math.max(140, Math.hypot(x - from.x, y - from.y) / speed));
  a.g.classList.remove("walking");
}

const stageEl = (id: string) => document.querySelector(`[data-stage="${id}"]`);
/** Scene x of the window's left and right edges, so people walk in from off screen whatever the window shape. */
const edges = () => {
  const f = fit();
  return { left: -f.left / f.scale - 50, right: (f.width - f.left) / f.scale + 50 };
};

/**
 * The visitor's request runs along the string lights from one stage to the next. A red one is the stranger
 * going the same way; a blocked one stops at the far end and lights nothing.
 */
async function pulse(from: string, to: string, o: { bad?: boolean; blocked?: boolean } = {}) {
  const path = document.querySelector<SVGPathElement>(`#cable-${from}-${to}`);
  if (path) {
    const dot = svgEl("circle");
    dot.setAttribute("class", "pulse");
    dot.setAttribute("r", "9");
    if (o.bad) dot.style.fill = "#ff5a4f";
    $("#actors").append(dot);
    const length = path.getTotalLength();
    await glide((t) => {
      const p = path.getPointAtLength(length * t);
      dot.setAttribute("cx", String(p.x));
      dot.setAttribute("cy", String(p.y));
    }, 620);
    dot.remove();
  }
  if (o.blocked) return sfx.locked();
  if (!o.bad) stageEl(to)?.classList.add("lit");
  tone(o.bad ? 240 : 700 + Math.random() * 200, 0.08, { type: o.bad ? "sawtooth" : "triangle", vol: 0.04 });
}

async function visitorTake(v: Verdict) {
  const entry = findDoor(state.lot, level.entry)!;
  const x = doorX(entry.stage, entry.door);
  const { left } = edges();
  const visitor = addPerson("visitor", left);
  await walk(visitor, x, WALK_Y, 0.3);
  await walk(visitor, x, GROUND + 14);
  if (v.visitor.blocked?.reason === "entry-not-open") {
    say(visitor, onSet(state.lot, entry.door) === "sealed" ? "It's... a wall?" : "Closed?");
    sfx.locked();
    await sleep(1100);
    say(visitor, "");
    await walk(visitor, x, WALK_Y);
    await walk(visitor, left, WALK_Y, 0.3);
    return;
  }
  sfx.enter();
  say(visitor, "One ticket, please!");
  await sleep(700);
  say(visitor, "");
  visitor.g.style.opacity = "0";
  stageEl(entry.stage.id)?.classList.add("lit");
  const stages = new Map(state.lot.stages.map((s) => [s.id, s]));
  for (const id of v.visitor.route.slice(1)) {
    const from = v.visitor.route.find((r) => stages.get(r)?.needs.includes(id));
    if (from) await pulse(from, id);
  }
  if (v.visitor.blocked?.reason === "link-broken") {
    // the stage goes round by the street and finds no door open at the other end
    await pulse(v.visitor.blocked.from, v.visitor.blocked.at, { blocked: true });
    await sleep(300);
    visitor.g.style.opacity = "1";
    say(visitor, "No film tonight?");
    await sleep(1200);
    say(visitor, "");
    await walk(visitor, x, WALK_Y);
    await walk(visitor, left, WALK_Y, 0.3);
  }
}

/** A crew member comes to work and tries each door the crew needs. Crew doors open for them; walls do not. */
async function crewTake(v: Verdict) {
  if (!level.crewNeeds?.length) return;
  await sleep(1500);
  const { left } = edges();
  const crew = addPerson("crew", left - 40);
  for (const id of level.crewNeeds) {
    const found = findDoor(state.lot, id);
    if (!found) continue;
    const x = doorX(found.stage, found.door);
    await walk(crew, x - 34, WALK_Y, 0.3);
    await walk(crew, x - 34, GROUND + 14, 0.2);
    if (v.crewBlocked.includes(id)) {
      say(crew, "Who bricked up my door?");
      sfx.locked();
      await sleep(1500);
      say(crew, "");
      await walk(crew, x - 34, WALK_Y, 0.2);
      await walk(crew, left - 40, WALK_Y, 0.3);
      return;
    }
    say(crew, onSet(state.lot, found.door) === "crew" ? "My badge works." : "Morning!");
    await sleep(900);
    say(crew, "");
  }
  crew.g.style.opacity = "0";
}

/** The red alarm on a building the stranger reached, with the camera pushing in on it. */
async function alarm(stageId: string, x: number, y: number) {
  camera(1.45, x, y);
  await sleep(350);
  sfx.alarm();
  stageEl(stageId)?.classList.add("breached");
  if (!reducedMotion()) {
    $("#view").classList.add("shake");
    $("#flash").classList.add("on");
  }
  await sleep(1500);
  // one building with the master key opens all the others
  if (state.lot.stages.find((s) => s.id === stageId)?.masterKey) {
    camera(1);
    for (const s of state.lot.stages) {
      if (s.id === stageId) continue;
      await sleep(380);
      tone(240, 0.12, { type: "sawtooth", vol: 0.05 });
      stageEl(s.id)?.classList.add("breached");
    }
    await sleep(900);
  }
}

async function strangerTake(v: Verdict) {
  const { left, right } = edges();
  const stranger = addPerson("stranger", right);
  const doors = state.lot.stages
    .flatMap((s) => s.doors.map((d) => ({ s, d, x: doorX(s, d) })))
    .filter(({ d }) => d.id !== level.entry)
    .sort((a, b) => b.x - a.x);
  await sleep(500);

  // first the main gate, where the guard stands
  const order = Object.values(state.lot.guard?.orders ?? {})[0];
  if (order) {
    const x = GATE.guard + 36;
    aim(x);
    await walk(stranger, x, WALK_Y, 0.3);
    await walk(stranger, x, GROUND + 22, 0.16);
    say(stranger, "Evening. Just looking around.");
    await sleep(1300);
    say(stranger, order === "deny" ? "...not on the list. Fine." : "...waved through? There's nothing here.");
    order === "deny" ? sfx.locked() : sfx.select();
    await sleep(1500);
    say(stranger, "");
    await walk(stranger, x, WALK_Y, 0.2);
  }

  for (const { s, d, x } of doors) {
    const access = onSet(state.lot, d);
    aim(x);
    await walk(stranger, x, WALK_Y, 0.26);
    await walk(stranger, x, GROUND + 14, 0.16);
    if (v.breached.includes(d.id)) {
      say(stranger, order ? "No guard at this one..." : "Nobody's watching...");
      await sleep(1000);
      say(stranger, "");
      stranger.g.style.opacity = "0";
      await alarm(s.id, x, GROUND - 70);
      return;
    }
    if (access === "street") {
      // an open door the scanner has nothing against: there is nothing behind it worth the trip
      say(stranger, "Nothing in here for me.");
      await sleep(900);
    } else if (access === "crew") {
      const led = document.querySelector(`[data-door="${d.id}"] .led`);
      led?.classList.add("denied");
      sfx.locked();
      say(stranger, "Locked.");
      await sleep(900);
      led?.classList.remove("denied");
    } else {
      say(stranger, "Just a wall.");
      await sleep(900);
    }
    say(stranger, "");
    await walk(stranger, x, WALK_Y, 0.2);
  }

  // no door gave way, but something inside is weak: go in with the visitors and reach it from inside the lot
  const entry = findDoor(state.lot, level.entry);
  if (v.breachedInside.length && entry) {
    const x = doorX(entry.stage, entry.door) + 30;
    aim(x);
    await walk(stranger, x, WALK_Y, 0.3);
    await walk(stranger, x, GROUND + 14, 0.16);
    if (onSet(state.lot, entry.door) !== "street") {
      say(stranger, "Shut tonight. I'll be back.");
      await sleep(1300);
      say(stranger, "");
      await walk(stranger, left, WALK_Y, 0.34);
      return;
    }
    say(stranger, "Just another visitor...");
    await sleep(1100);
    say(stranger, "");
    stranger.g.style.opacity = "0";
    const target = state.lot.stages.find((s) => s.id === v.breachedInside[0])!;
    for (const [from, to] of hops(entry.stage.id, target.id)) await pulse(from, to, { bad: true });
    aim(cx(target));
    await alarm(target.id, cx(target), GROUND - 90);
    for (const id of v.breachedInside.slice(1)) stageEl(id)?.classList.add("breached");
    return;
  }
  await walk(stranger, left, WALK_Y, 0.34);
}

/** The way from one stage to another along what the stages need, as pairs to walk. Empty when there is none. */
function hops(from: string, to: string): [string, string][] {
  const stages = new Map(state.lot.stages.map((s) => [s.id, s]));
  const came = new Map<string, string>();
  const queue = [from];
  while (queue.length) {
    const at = queue.shift()!;
    for (const next of stages.get(at)?.needs ?? []) {
      if (next === from || came.has(next)) continue;
      came.set(next, at);
      queue.push(next);
    }
  }
  const path: [string, string][] = [];
  for (let at = to; came.has(at); at = came.get(at)!) path.unshift([came.get(at)!, at]);
  return path;
}

async function clapper() {
  if (reducedMotion()) return;
  $("#clap-level").textContent = String(level.number);
  $("#clap-take").textContent = String(state.take);
  $<HTMLElement>("#clapper").hidden = false;
  setTimeout(sfx.clap, 400);
  await sleep(950);
  $<HTMLElement>("#clapper").hidden = true;
}

function confetti() {
  if (reducedMotion()) return;
  const colors = ["#ffc857", "#5be3a0", "#8ebcff", "#ff5a4f", "#f2ecdf"];
  $("#confetti").innerHTML = Array.from({ length: 110 }, (_, i) => {
    const left = Math.random() * 100;
    const duration = 1.8 + Math.random() * 1.8;
    return `<i style="left:${left.toFixed(1)}%;background:${colors[i % colors.length]};animation-duration:${duration.toFixed(2)}s;animation-delay:${(Math.random() * 0.5).toFixed(2)}s"></i>`;
  }).join("");
}

function clearTake() {
  $("#actors").innerHTML = "";
  $("#confetti").innerHTML = "";
  $("#view").classList.remove("shake");
  $("#flash").classList.remove("on");
  camera(1);
}

async function roll() {
  if (state.rolling || !state.playing) return;
  clearTake();
  state.take += 1;
  state.verdict = judge(level, state.lot);
  state.rolling = true;
  state.selected = null;
  state.showResult = false;
  state.sheetOpen = false;
  draw();
  await sleep(reducedMotion() ? 0 : 420); // the view widens back when the call sheet was open
  await clapper();
  await Promise.all([visitorTake(state.verdict), strangerTake(state.verdict), crewTake(state.verdict)]);
  await sleep(350);
  camera(1);
  aim(null);
  state.rolling = false;
  state.showResult = true;
  draw();
  if (state.verdict.solved) {
    if (nextLevel() && unlocked <= level.number) {
      unlocked = level.number + 1;
      localStorage.setItem("backlot-unlocked", String(unlocked));
      drawSceneList();
    }
    draw();
    sfx.win();
    confetti();
    direct(LINES.solved);
  } else {
    sfx.fail();
    const v = state.verdict;
    direct(!v.secure ? LINES.breached : v.visitor.blocked?.reason === "link-broken" ? LINES.detour : !v.works ? LINES.shut : LINES.crew);
  }
}

function reset() {
  clearTake();
  Object.assign(state, { lot: level.lot, moves: 0, selected: null, changed: null, verdict: null, showResult: false });
  draw();
  direct(LINES.intro());
}

/** The scenes on the title screen; a scene opens once the one before it is solved. */
function drawSceneList() {
  $("#scenes").innerHTML = LEVELS.map(
    (l) => `<button data-scene="${l.number}" aria-pressed="${l === level}" ${l.number > unlocked ? "disabled" : ""}>
      <i>${l.number > unlocked ? "locked" : `scene ${l.number}`}</i>${esc(l.title)}</button>`,
  ).join("");
}

async function enter(next: typeof level) {
  level = next;
  clearTake();
  Object.assign(state, { lot: level.lot, moves: 0, take: 0, selected: null, changed: null, verdict: null, showResult: false, sheetOpen: false });
  $("#level-number").textContent = `${level.number} of ${LEVELS.length}`;
  $("#level-title").textContent = level.title;
  $("#par").textContent = String(level.par);
  $("#line").textContent = "";
  drawSceneList();
  draw();
  if (!reducedMotion()) {
    const card = $<HTMLElement>("#scene-card");
    card.querySelector("span")!.textContent = `SCENE ${level.number}`;
    card.querySelector("b")!.textContent = level.title;
    card.hidden = true;
    void card.offsetWidth; // restart the card's animation
    card.hidden = false;
    await sleep(2100);
    card.hidden = true;
  }
  direct(LINES.intro());
}

function toggleSheet(open = !state.sheetOpen) {
  if (state.rolling || !state.playing || open === state.sheetOpen) return;
  state.sheetOpen = open;
  state.selected = null;
  state.showResult = false;
  sfx.paper();
  draw();
  if (open) direct(LINES.sheet);
}

async function play() {
  if (state.playing) return;
  state.playing = true;
  sfx.start();
  await enter(level);
}

// ---- input ----

function select(id: string) {
  if (state.rolling) return;
  state.selected = state.selected === id ? null : id;
  sfx.select();
  draw();
}

$("#view").addEventListener("click", (e) => {
  const target = e.target as Element;
  const pick = target.closest<SVGGElement>("[data-pick]");
  if (pick) return select(pick.dataset.pick!);
  if (target.closest("[data-prop='camera']")) return void roll();
  if (target.closest("[data-prop]")) return toggleSheet();
  if (target.closest("#door-menu, #result, .hud")) return;
  if (state.selected) {
    state.selected = null;
    draw();
  }
});

$("#map").addEventListener("keydown", (e) => {
  const key = (e as KeyboardEvent).key;
  if (key !== "Enter" && key !== " ") return;
  const target = e.target as Element;
  const pick = target.closest<SVGGElement>("[data-pick]");
  if (pick) {
    e.preventDefault();
    select(pick.dataset.pick!);
    $<HTMLElement>("#door-menu button[aria-pressed='true']")?.focus();
  } else if (target.closest("[data-prop='camera']")) {
    e.preventDefault();
    void roll();
  } else if (target.closest("[data-prop]")) {
    e.preventDefault();
    toggleSheet();
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (state.selected) {
    state.selected = null;
    draw();
  } else toggleSheet(false);
});

$("#door-menu").addEventListener("click", (e) => {
  const button = (e.target as Element).closest<HTMLButtonElement>("[data-i]");
  const choice = button && offered[Number(button.dataset.i)];
  if (!choice || !state.selected || state.rolling) return;
  const picked = state.selected;
  state.selected = null;
  if (!choice.current) play1(choice.move, picked);
  draw();
});

/** One move by the player: the lot changes, the last take no longer counts. */
function play1(move: Move, changed: string | null) {
  clearTake();
  state.lot = applyMove(state.lot, move);
  state.moves += 1;
  state.changed = changed;
  state.verdict = null;
  sfx.move();
  if (state.moves === 1) direct(LINES.moved);
}

$("#sheet").addEventListener("click", (e) => {
  if (!(e.target as Element).closest("#rebuild") || state.rolling || !drifted(state.lot)) return;
  play1({ kind: "rebuild" }, null);
  draw();
});

$("#result").addEventListener("click", (e) => {
  const act = (e.target as Element).closest<HTMLButtonElement>("[data-act]")?.dataset.act;
  if (!act) return;
  $("#confetti").innerHTML = "";
  if (act === "reset") reset();
  if (act === "next" && nextLevel()) void enter(nextLevel()!);
  if (act === "sheet") toggleSheet(true);
  if (act === "close") {
    state.showResult = false;
    draw();
  }
});

$("#play").addEventListener("click", play);
$("#scenes").addEventListener("click", (e) => {
  const n = Number((e.target as Element).closest<HTMLButtonElement>("[data-scene]")?.dataset.scene);
  const picked = LEVELS[n - 1];
  if (!picked || n > unlocked) return;
  level = picked;
  state.lot = level.lot;
  sfx.select();
  drawSceneList();
  draw();
});
$("#home").addEventListener("click", () => {
  if (state.rolling) return;
  clearTake();
  Object.assign(state, { playing: false, selected: null, showResult: false, sheetOpen: false });
  draw();
});
$("#reset").addEventListener("click", () => !state.rolling && reset());
$("#close-sheet").addEventListener("click", () => toggleSheet(false));

$("#sound").addEventListener("click", () => {
  state.muted = !state.muted;
  localStorage.setItem("backlot-muted", state.muted ? "1" : "0");
  draw();
  sfx.select();
});

$("#fullscreen").addEventListener("click", () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => {});
});
document.addEventListener("fullscreenchange", draw);

// the scene shifts a little with the pointer, the far sky less than the lot
$("#game").addEventListener("pointermove", (e) => {
  if (reducedMotion() || state.rolling || turned()) return;
  const nx = (e as PointerEvent).clientX / innerWidth - 0.5;
  const ny = (e as PointerEvent).clientY / innerHeight - 0.5;
  $<SVGGElement>("#bg").style.transform = `translate(${(-nx * 8).toFixed(1)}px, ${(-ny * 4).toFixed(1)}px)`;
  $<SVGGElement>("#set").style.transform = `translate(${(-nx * 20).toFixed(1)}px, ${(-ny * 7).toFixed(1)}px)`;
});

addEventListener("resize", () => {
  turn();
  if (state.selected) drawMenu();
  fitCard();
});
turn();

drawBackdrop();
drawSceneList();
draw();
