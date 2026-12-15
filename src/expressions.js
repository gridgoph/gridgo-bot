/**
 * expressions.js — facial expressions for the GRIDGO / XENO bot.
 *
 * How it works
 * ------------
 * The robot's face is three meshes parented to the "Head" node:
 *   EyeL, EyeR (white rounded boxes) and Smile (a thin tube).
 * Those are what the baked clips animate (blinking, talking mouth, ...), so
 * this module never edits them. Instead it adds ONE extra mesh, "FaceExpression",
 * to the Head: a thin plane that is bent to follow the visor and carries a
 * canvas texture (white marks on a transparent background). Switching
 * expression redraws the canvas and shows/hides the original eyes and smile
 * as needed:
 *
 *   default   -> original EyeL / EyeR / Smile (nothing drawn)
 *   laughing  -> drawn  > <  eyes + open mouth       (original mesh hidden)
 *   smiling   -> drawn  ^ ^  eyes, original Smile kept
 *   dead      -> drawn  X X  eyes + flat mouth with tongue
 *   wink      -> drawn dash on the left eye, original EyeR + Smile kept
 *   evil      -> drawn slanted angry eyes, original Smile kept
 *   sad       -> drawn big watery eyes + frown
 *
 * Because the plane is a child of Head, it follows every head animation
 * (idle, talking, dancing, ...) for free.
 *
 * Usage
 * -----
 *   import { createFaceExpressions } from './expressions.js';
 *   const face = createFaceExpressions(model);   // model = scene root or glTF scene
 *   face.set('laughing');                        // switch
 *   face.set('wink', { revertAfter: 1.2 });      // wink, then back to default
 *   face.update(dt);                             // call once per frame
 */

import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/*  Public list of expressions                                         */
/* ------------------------------------------------------------------ */

export const EXPRESSIONS = [
  { id: 'default', label: 'Default', emoji: '🤖' },
  { id: 'laughing', label: 'Laughing', emoji: '😆' },
  { id: 'smiling', label: 'Smiling', emoji: '😊' },
  { id: 'dead', label: 'Dead', emoji: '😵' },
  { id: 'wink', label: 'Wink', emoji: '😉' },
  { id: 'evil', label: 'Evil', emoji: '😈' },
  { id: 'sad', label: 'Sad', emoji: '😢' },
];

/* ------------------------------------------------------------------ */
/*  Layout constants (all in Head-local units, same as robot.js)       */
/* ------------------------------------------------------------------ */

const EYE_X = 0.26; // EyeL = -EYE_X, EyeR = +EYE_X
const EYE_Y = -0.04; // same as the original eye meshes
const MARK = '#ffffff';

// The drawing area, in head-local units. Covers the eyes and the mouth.
const AREA = { x0: -0.6, x1: 0.6, y0: -0.52, y1: 0.2 };
const AREA_W = AREA.x1 - AREA.x0;
const AREA_H = AREA.y1 - AREA.y0;
const CANVAS_W = 1024;
const CANVAS_H = Math.round((CANVAS_W * AREA_H) / AREA_W);
const PPU = CANVAS_W / AREA_W; // canvas pixels per head unit

// The skull in robot.js is a sphere of radius 0.8 stretched by HEAD_STRETCH.
const SKULL = { a: 0.8 * 1.22, b: 0.8 * 0.92, c: 0.8 * 0.94 };
// The visor is sunk 0.02 into the skull; sit the decal just in front of it.
const DECAL_Z_OFFSET = -0.006;

const ENTER_TIME = 0.24; // seconds for the "pop in" when an expression starts

/* ------------------------------------------------------------------ */
/*  Small drawing helpers                                              */
/* ------------------------------------------------------------------ */

const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = Math.min(1, Math.max(0, t)) - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
};

function markStyle(ctx, width) {
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = MARK;
  ctx.fillStyle = MARK;
}

/** Run `fn` with the origin moved to (x, y), then rotated and scaled. */
function at(ctx, x, y, sx, sy, rot, fn) {
  ctx.save();
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.scale(sx, sy);
  fn();
  ctx.restore();
}

function roundedRectPath(ctx, cx, cy, w, h, r) {
  const x = cx - w / 2;
  const y = cy - h / 2;
  const x2 = x + w;
  const y2 = y + h;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x2 - r, y);
  ctx.arcTo(x2, y, x2, y + r, r);
  ctx.lineTo(x2, y2 - r);
  ctx.arcTo(x2, y2, x2 - r, y2, r);
  ctx.lineTo(x + r, y2);
  ctx.arcTo(x, y2, x, y2 - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/* ------------------------------------------------------------------ */
/*  The expressions                                                    */
/*  Each draw function gets: ctx (y-up, head units), time (s),         */
/*  k (pop-in scale 0..~1.1), opts                                     */
/* ------------------------------------------------------------------ */

function drawLaughing(ctx, time, k) {
  const shake = Math.sin(time * 22) * 0.005; // little "ha ha" jiggle
  const squeeze = 1 + Math.sin(time * 14) * 0.04;
  const open = 0.9 + 0.14 * (0.5 + 0.5 * Math.sin(time * 15));

  // > <  eyes
  markStyle(ctx, 0.04);
  for (const side of [-1, 1]) {
    const dir = -side; // left eye points right (>), right eye points left (<)
    at(ctx, side * EYE_X, EYE_Y + shake, k * squeeze, k * squeeze, 0, () => {
      ctx.beginPath();
      ctx.moveTo(-dir * 0.085, 0.11);
      ctx.lineTo(dir * 0.085, 0);
      ctx.lineTo(-dir * 0.085, -0.11);
      ctx.stroke();
    });
  }

  // open "D" mouth
  markStyle(ctx, 0.02);
  at(ctx, 0, -0.29 + shake, k, k * open, 0, () => {
    ctx.beginPath();
    ctx.moveTo(-0.125, 0.005);
    ctx.quadraticCurveTo(0, 0.025, 0.125, 0.005);
    ctx.bezierCurveTo(0.12, -0.15, -0.12, -0.15, -0.125, 0.005);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });
}

function drawSmiling(ctx, time, k) {
  // ^ ^ happy eyes. The original Smile mesh stays visible.
  markStyle(ctx, 0.036);
  const breathe = 1 + Math.sin(time * 2) * 0.03;
  for (const side of [-1, 1]) {
    at(ctx, side * EYE_X, EYE_Y - 0.005, k, k * breathe, 0, () => {
      ctx.beginPath();
      ctx.moveTo(-0.09, -0.025);
      ctx.quadraticCurveTo(0, 0.105, 0.09, -0.025);
      ctx.stroke();
    });
  }
}

function drawDead(ctx, time, k) {
  // X X eyes
  markStyle(ctx, 0.04);
  const s = 0.082;
  for (const side of [-1, 1]) {
    at(ctx, side * EYE_X, EYE_Y, k, k, 0, () => {
      ctx.beginPath();
      ctx.moveTo(-s, -s);
      ctx.lineTo(s, s);
      ctx.moveTo(-s, s);
      ctx.lineTo(s, -s);
      ctx.stroke();
    });
  }

  // flat mouth
  at(ctx, 0, 0, k, k, 0, () => {
    ctx.beginPath();
    ctx.moveTo(-0.13, -0.33);
    ctx.lineTo(0.1, -0.33);
    ctx.stroke();
  });

  // tongue hanging out of the right end of the mouth, swaying a little
  // const sway = Math.sin(time * 3.2) * 0.05;
  // const len = 0.13 * (1 + Math.sin(time * 5.1) * 0.05);
  // at(ctx, 0.115, -0.31, k, k, sway, () => {
  //   ctx.beginPath();
  //   ctx.moveTo(-0.065, 0.02);
  //   ctx.lineTo(-0.065, -(len - 0.065));
  //   ctx.arc(0, -(len - 0.065), 0.065, Math.PI, Math.PI * 2, false);
  //   ctx.lineTo(0.065, 0.02);
  //   ctx.closePath();
  //   ctx.fill();
  // });
}

function drawWink(ctx, time, k) {
  // Left eye (screen left) is a closed dash. The original EyeR stays open.
  markStyle(ctx, 0.042);
  at(ctx, -EYE_X, EYE_Y - 0.005, k, k, 0, () => {
    ctx.beginPath();
    ctx.moveTo(-0.09, 0);
    ctx.lineTo(0.09, 0);
    ctx.stroke();
  });
}

function drawEvil(ctx, time, k) {
  // Slanted angry eyes: high on the outside, low toward the nose.
  markStyle(ctx, 0.02);
  const narrow = 1 - 0.07 * (0.5 + 0.5 * Math.sin(time * 1.7));
  const twitch = Math.sin(time * 2.3) * 0.035;
  for (const side of [-1, 1]) {
    // mirror the right eye with a negative x scale
    at(ctx, side * EYE_X, EYE_Y, -side * k, k * narrow, twitch * -side, () => {
      ctx.beginPath();
      ctx.moveTo(-0.11, 0.165);
      ctx.lineTo(0.168, -0.06); // slanted brow edge, down toward the nose
      ctx.quadraticCurveTo(0.178, -0.13, 0.09, -0.16);
      ctx.lineTo(-0.06, -0.162);
      ctx.quadraticCurveTo(-0.162, -0.16, -0.162, -0.07);
      ctx.lineTo(-0.162, 0.09);
      ctx.quadraticCurveTo(-0.162, 0.165, -0.11, 0.165);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });
  }
}

function drawSad(ctx, time, k, opts) {
  const quiver = Math.sin(time * 38) * 0.0018;
  const droop = 1 + Math.sin(time * 1.6) * 0.02;

  // big watery eyes, outer corners tilted down
  markStyle(ctx, 0.016);
  for (const side of [-1, 1]) {
    const ex = side * 0.28 + quiver;
    at(ctx, ex, EYE_Y - 0.01, k, k * droop, side * -0.09, () => {
      roundedRectPath(ctx, 0, 0, 0.33, 0.36, 0.12);
      ctx.fill();
      ctx.stroke();
    });
  }

  // optional tear drops (set face.tears = true)
  if (opts.tears) {
    for (const side of [-1, 1]) {
      const phase = (time * 0.7 + (side > 0 ? 0.5 : 0)) % 1;
      const y = EYE_Y - 0.17 - phase * 0.22;
      const alpha = Math.sin(Math.min(1, phase * 1.15) * Math.PI);
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha) * 0.95;
      ctx.fillStyle = '#bfe6ff';
      at(ctx, side * 0.36, y, k, k, 0, () => {
        ctx.beginPath();
        ctx.moveTo(0, 0.035);
        ctx.quadraticCurveTo(0.03, -0.005, 0.02, -0.025);
        ctx.arc(0, -0.025, 0.02, 0, Math.PI, true);
        ctx.quadraticCurveTo(-0.03, -0.005, 0, 0.035);
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();
    }
  }

  // frown
  markStyle(ctx, 0.045);
  const lip = Math.sin(time * 14) * 0.004;
  at(ctx, 0, 0, k, k, 0, () => {
    ctx.beginPath();
    ctx.moveTo(-0.13, -0.36);
    ctx.quadraticCurveTo(0, -0.27 + lip, 0.13, -0.36);
    ctx.stroke();
  });
}

/**
 * Which original meshes stay visible, what to draw, and whether the drawing
 * moves over time (static ones are only repainted while popping in).
 */
const DEFS = {
  default: { eyeL: true, eyeR: true, smile: true },
  laughing: { eyeL: false, eyeR: false, smile: false, draw: drawLaughing, animated: true },
  smiling: { eyeL: false, eyeR: false, smile: true, draw: drawSmiling, animated: true },
  dead: { eyeL: false, eyeR: false, smile: false, draw: drawDead, animated: true },
  wink: { eyeL: false, eyeR: true, smile: true, draw: drawWink, animated: false },
  evil: { eyeL: false, eyeR: false, smile: true, draw: drawEvil, animated: true },
  sad: { eyeL: false, eyeR: false, smile: false, draw: drawSad, animated: true },
};

/**
 * Paint an expression into any 2D canvas context.
 * Exported so you can preview or unit-test the art without WebGL.
 */
export function drawExpression(ctx, id, time = 0, enter = 1, opts = {}) {
  const def = DEFS[id];
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  if (!def || !def.draw) return;
  // y-up head units -> canvas pixels
  ctx.setTransform(PPU, 0, 0, -PPU, -AREA.x0 * PPU, AREA.y1 * PPU);
  def.draw(ctx, time, easeOutBack(enter), opts);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export const FACE_CANVAS = { width: CANVAS_W, height: CANVAS_H };

/* ------------------------------------------------------------------ */
/*  Geometry: a plane bent to follow the visor                         */
/* ------------------------------------------------------------------ */

function makeDecalGeometry() {
  const geo = new THREE.PlaneGeometry(AREA_W, AREA_H, 64, 36);
  geo.translate((AREA.x0 + AREA.x1) / 2, (AREA.y0 + AREA.y1) / 2, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const inside = 1 - (x / SKULL.a) ** 2 - (y / SKULL.b) ** 2;
    pos.setZ(i, SKULL.c * Math.sqrt(Math.max(0.0001, inside)) + DECAL_Z_OFFSET);
  }
  pos.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}

/* ------------------------------------------------------------------ */
/*  Controller                                                         */
/* ------------------------------------------------------------------ */

/**
 * @param {THREE.Object3D} model  Robot root (procedural model or glTF scene).
 * @param {{ tears?: boolean, initial?: string }} [options]
 * @returns {null | {
 *   set(id: string, opts?: { revertAfter?: number, instant?: boolean }): boolean,
 *   next(): string, update(dt: number): void, dispose(): void,
 *   readonly current: string, tears: boolean, mesh: THREE.Mesh
 * }}
 */
export function createFaceExpressions(model, options = {}) {
  if (typeof document === 'undefined') return null;
  const head = model.getObjectByName('Head');
  if (!head) return null;

  const eyeL = model.getObjectByName('EyeL');
  const eyeR = model.getObjectByName('EyeR');
  const smile = model.getObjectByName('Smile');

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d');

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    toneMapped: false, // keep the marks pure white, like the reference images
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const geometry = makeDecalGeometry();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'FaceExpression';
  mesh.renderOrder = 5;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.visible = false;
  head.add(mesh);

  const state = {
    id: 'default',
    time: 0,
    enter: 1,
    revert: 0,
    dirty: false,
  };

  const api = {
    tears: Boolean(options.tears),
    mesh,

    get current() {
      return state.id;
    },

    set(id, opts = {}) {
      const def = DEFS[id];
      if (!def) return false;
      state.id = id;
      state.time = 0;
      state.enter = opts.instant ? 1 : 0;
      state.revert = opts.revertAfter > 0 && id !== 'default' ? opts.revertAfter : 0;
      state.dirty = true;

      if (eyeL) eyeL.visible = def.eyeL;
      if (eyeR) eyeR.visible = def.eyeR;
      if (smile) smile.visible = def.smile;
      mesh.visible = Boolean(def.draw);
      if (def.draw) {
        drawExpression(ctx, id, 0, state.enter, { tears: api.tears });
        texture.needsUpdate = true;
        state.dirty = false;
      }
      return true;
    },

    /** Cycle to the next expression and return its id. */
    next() {
      const index = EXPRESSIONS.findIndex((e) => e.id === state.id);
      const nextId = EXPRESSIONS[(index + 1) % EXPRESSIONS.length].id;
      api.set(nextId);
      return nextId;
    },

    /** Call once per frame with the frame delta in seconds. */
    update(dt) {
      const def = DEFS[state.id];
      state.time += dt;

      if (state.revert > 0) {
        state.revert -= dt;
        if (state.revert <= 0) {
          api.set('default');
          return;
        }
      }

      const entering = state.enter < 1;
      if (entering) state.enter = Math.min(1, state.enter + dt / ENTER_TIME);

      if (def.draw && (def.animated || entering || state.dirty)) {
        drawExpression(ctx, state.id, state.time, state.enter, { tears: api.tears });
        texture.needsUpdate = true;
        state.dirty = false;
      }
    },

    dispose() {
      head.remove(mesh);
      geometry.dispose();
      material.dispose();
      texture.dispose();
      if (eyeL) eyeL.visible = true;
      if (eyeR) eyeR.visible = true;
      if (smile) smile.visible = true;
    },
  };

  api.set(options.initial && DEFS[options.initial] ? options.initial : 'default', { instant: true });
  return api;
}

/* ------------------------------------------------------------------ */
/*  Optional: a tiny floating button row for trying the expressions    */
/* ------------------------------------------------------------------ */

/**
 * Adds a small row of emoji buttons to the page.
 * @param {{ onSelect: (id: string) => void }} config
 * @returns {{ setActive(id: string): void, element: HTMLElement }}
 */
export function mountExpressionDock({ onSelect }) {
  const style = document.createElement('style');
  style.textContent = `
    .expr-dock{position:fixed;left:12px;top:50%;transform:translateY(-50%);z-index:20;
      display:flex;flex-direction:column;gap:6px;padding:6px;border-radius:16px;
      background:rgba(255,255,255,.82);backdrop-filter:blur(8px);box-shadow:0 4px 18px rgba(0,0,0,.12)}
    .expr-dock button{all:unset;cursor:pointer;width:38px;height:38px;display:grid;place-items:center;
      font-size:20px;border-radius:12px;transition:transform .12s,background .12s}
    .expr-dock button:hover{transform:scale(1.12);background:rgba(255,194,14,.25)}
    .expr-dock button[aria-pressed="true"]{background:#ffc20e}
  `;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.className = 'expr-dock';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Facial expressions');

  const buttons = new Map();
  for (const expr of EXPRESSIONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = expr.emoji;
    button.title = expr.label;
    button.setAttribute('aria-label', expr.label);
    button.setAttribute('aria-pressed', expr.id === 'default' ? 'true' : 'false');
    button.addEventListener('click', () => onSelect(expr.id));
    root.appendChild(button);
    buttons.set(expr.id, button);
  }
  document.body.appendChild(root);

  return {
    element: root,
    setActive(id) {
      for (const [key, button] of buttons) {
        button.setAttribute('aria-pressed', key === id ? 'true' : 'false');
      }
    },
  };
}
