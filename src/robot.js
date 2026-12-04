import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

export const MODES = [
  { id: 'idle', label: 'Idle', caption: 'Resting in the shop', bubble: '' },
  { id: 'thinking', label: 'Thinking', caption: 'Hand on chin, working it out', bubble: 'Hmm…' },
  { id: 'talking', label: 'Talking', caption: 'Mid conversation', bubble: 'On it!' },
  { id: 'blinking', label: 'Blinking', caption: 'A little eye workout', bubble: '' },
  { id: 'waving', label: 'Waving', caption: 'Saying hello', bubble: 'Hi!' },
  { id: 'dancing', label: 'Dancing', caption: 'Print job done', bubble: '♪' },
  { id: 'budots', label: 'Budots', caption: 'Slow budots groove', bubble: '♪' },
  { id: 'brazilian', label: 'Brazilian Dance', caption: 'Brazilian step', bubble: '♪' },
];

const LOOP = 4;
const TAU = Math.PI * 2;
const cycle = (n) => (TAU * n) / LOOP;

const COLOR = {
  white: 0xf7f4ee,
  yellow: 0xffc20e,
  gray: 0x9c9c9c,
  grayDark: 0x6a6a6a,
  visor: 0x141416,
  smile: 0xfffaf4,
};

function plastic(color, extras = {}) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.58,
    metalness: 0,
    clearcoat: 0.06,
    clearcoatRoughness: 0.7,
    ...extras,
  });
}

function makeMaterials() {
  return {
    white: plastic(COLOR.white),
    yellow: plastic(COLOR.yellow, { roughness: 0.5, clearcoat: 0.12 }),
    gray: plastic(COLOR.gray, { roughness: 0.62, clearcoat: 0.04 }),
    dark: plastic(COLOR.grayDark, { roughness: 0.68, clearcoat: 0.02 }),
    visor: new THREE.MeshPhysicalMaterial({
      color: COLOR.visor,
      roughness: 0.42,
      metalness: 0.02,
      clearcoat: 0.2,
      clearcoatRoughness: 0.45,
    }),
    eye: new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.55,
      roughness: 0.28,
      clearcoat: 0.15,
    }),
    smile: new THREE.MeshPhysicalMaterial({
      color: COLOR.smile,
      emissive: 0xffffff,
      emissiveIntensity: 0.2,
      roughness: 0.3,
    }),
    led: plastic(COLOR.yellow, {
      emissive: COLOR.yellow,
      emissiveIntensity: 0.35,
      roughness: 0.32,
      clearcoat: 0.45,
    }),
    slot: plastic(0x8d8d8d, { roughness: 0.62, clearcoat: 0.04 }),
  };
}

function paperTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f7f4ee';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#c2bbb0';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  const rows = 6;
  for (let i = 0; i < rows; i += 1) {
    const y = ((i + 0.5) / rows) * canvas.height;
    const amp = 5 + (i % 3) * 2;
    ctx.beginPath();
    for (let x = 0; x <= canvas.width; x += 6) {
      const wave = Math.sin(x * 0.045 + i * 1.3) * amp + Math.sin(x * 0.015 + i) * 2;
      if (x === 0) ctx.moveTo(x, y + wave);
      else ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function shadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grd = ctx.createRadialGradient(128, 128, 18, 128, 128, 122);
  grd.addColorStop(0, 'rgba(90, 68, 30, 0.38)');
  grd.addColorStop(1, 'rgba(90, 68, 30, 0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

class SmileCurve extends THREE.Curve {
  getPoint(t, target = new THREE.Vector3()) {
    const a = (t - 0.5) * 1.35;
    return target.set(Math.sin(a) * 0.155, -Math.cos(a) * 0.062, 0);
  }
}

function add(parent, mesh) {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function createEar(side, mats) {
  const group = new THREE.Group();
  group.name = side > 0 ? 'EarL' : 'EarR';
  group.position.set(side * 0.9, -0.02, 0.04);

  const cup = add(
    group,
    new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.18, 36), mats.white),
  );
  cup.rotation.z = Math.PI / 2;
  cup.position.set(side * 0.02, 0, 0);

  const ring = add(
    group,
    new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.036, 12, 32), mats.yellow),
  );
  ring.rotation.y = Math.PI / 2;
  ring.position.set(side * 0.1, 0, 0);

  const inner = add(
    group,
    new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 24), mats.gray),
  );
  inner.rotation.z = Math.PI / 2;
  inner.position.set(side * 0.12, 0, 0);

  const antenna = add(
    group,
    new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.26, 6, 16), mats.yellow),
  );
  antenna.position.set(side * 0.05, 0.4, 0);
  antenna.rotation.z = side * -0.22;
  antenna.name = side > 0 ? 'AntennaL' : 'AntennaR';

  return group;
}

function paintBottomYellow(geometry, whiteAbove, yellowBelow) {
  const pos = geometry.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const yellow = new THREE.Color(COLOR.yellow);
  const white = new THREE.Color(COLOR.white);
  const color = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const t = THREE.MathUtils.smoothstep(pos.getY(i), yellowBelow, whiteAbove);
    color.copy(yellow).lerp(white, t);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function createArm(side, mats) {
  const shoulder = new THREE.Group();
  shoulder.name = side > 0 ? 'ShoulderL' : 'ShoulderR';
  shoulder.position.set(side * 0.8, 0.58, 0.02);

  const limbMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.52,
    metalness: 0,
    clearcoat: 0.1,
    clearcoatRoughness: 0.6,
  });

  const joint = add(shoulder, new THREE.Mesh(new THREE.SphereGeometry(0.13, 28, 20), mats.gray));
  joint.position.y = 0.02;
  joint.name = side > 0 ? 'JointL' : 'JointR';

  const upper = add(
    shoulder,
    new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.48, 10, 28), mats.white),
  );
  upper.position.y = -0.38;
  upper.name = side > 0 ? 'UpperArmL' : 'UpperArmR';

  const elbow = new THREE.Group();
  elbow.name = side > 0 ? 'ElbowL' : 'ElbowR';
  elbow.position.y = -0.62;
  shoulder.add(elbow);

  const foreGeo = new THREE.CapsuleGeometry(0.145, 0.32, 8, 24);
  paintBottomYellow(foreGeo, -0.02, -0.16);
  const fore = add(elbow, new THREE.Mesh(foreGeo, limbMat));
  fore.position.y = -0.18;
  fore.name = side > 0 ? 'ForeArmL' : 'ForeArmR';

  const hand = add(elbow, new THREE.Mesh(new THREE.SphereGeometry(0.15, 28, 22), mats.yellow));
  hand.position.y = -0.42;
  hand.name = side > 0 ? 'HandL' : 'HandR';

  return { shoulder, elbow };
}

function createLeg(side, mats) {
  const hip = new THREE.Group();
  hip.name = side > 0 ? 'LegL' : 'LegR';
  hip.position.set(side * 0.34, -0.9, 0.02);

  const ankle = add(hip, new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.2, 6, 18), mats.white));
  ankle.position.y = -0.18;
  ankle.name = side > 0 ? 'AnkleL' : 'AnkleR';

  const shoe = add(hip, new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.08, 6, 18), mats.yellow));
  shoe.scale.set(1.15, 0.85, 1.28);
  shoe.position.set(0, -0.4, 0.03);
  shoe.name = side > 0 ? 'ShoeL' : 'ShoeR';

  return hip;
}

function createButtons(mats) {
  const group = new THREE.Group();
  group.name = 'Buttons';
  group.position.set(0, 0.42, 0.82);

  const step = 0.084;
  const dots = [
    [-step, step * 0.95, 0xcfcfcf, 0.034],
    [0, step * 0.95, 0x9a9a9a, 0.034],
    [step * 1.05, step * 1.2, 'led', 0.044],
    [-step, 0, 0x8d8d8d, 0.034],
    [0, 0, 0x6d6d6d, 0.036],
    [step, 0, 0xa3a3a3, 0.032],
    [-step, -step, 0xbebebe, 0.032],
    [0, -step, 0x787878, 0.034],
    [step, -step, 0x555555, 0.03],
  ];

  let led = null;
  for (const [x, y, color, radius] of dots) {
    const isLed = color === 'led';
    const mat = isLed
      ? mats.led
      : plastic(color, { roughness: 0.48, clearcoat: 0.08 });
    const dot = add(group, new THREE.Mesh(new THREE.SphereGeometry(radius, 18, 14), mat));
    dot.scale.z = 0.72;
    dot.position.set(x, y, 0);
    dot.receiveShadow = false;
    if (isLed) {
      dot.name = 'Led';
      led = dot;
    }
  }
  return { group, led };
}

const HEAD_STRETCH = { x: 1.22, y: 0.92, z: 0.94 };
const FACE = { u: 0.25, v: 0.42, hw: 0.9, hh: 0.5, rad: 0.32 };

function roundedRectSdf(px, py, hw, hh, rad) {
  const dx = Math.abs(px) - (hw - rad);
  const dy = Math.abs(py) - (hh - rad);
  return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - rad;
}

function faceSdf(u, v) {
  let du = u - FACE.u;
  if (du > 0.5) du -= 1;
  if (du < -0.5) du += 1;
  return roundedRectSdf(du * TAU, (v - FACE.v) * Math.PI, FACE.hw, FACE.hh, FACE.rad);
}

function makeHeadShell() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const image = ctx.createImageData(canvas.width, canvas.height);
  const data = image.data;
  const yellow = [255, 194, 14];
  const white = [247, 244, 238];
  const black = [20, 20, 22];

  for (let y = 0; y < canvas.height; y += 1) {
    const v = (y + 0.5) / canvas.height;
    for (let x = 0; x < canvas.width; x += 1) {
      const u = (x + 0.5) / canvas.width;
      const onFace = faceSdf(u, v) < 0.02;
      const color = onFace ? black : v > 0.5 ? white : yellow;
      const i = (y * canvas.width + x) * 4;
      data[i] = color[0];
      data[i + 1] = color[1];
      data[i + 2] = color[2];
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 8;
  map.needsUpdate = true;

  const geo = new THREE.SphereGeometry(0.8, 160, 120);
  geo.scale(HEAD_STRETCH.x, HEAD_STRETCH.y, HEAD_STRETCH.z);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const vertex = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    const sdf = faceSdf(uv.getX(i), uv.getY(i));
    const depth = 1 - THREE.MathUtils.smoothstep(sdf, -0.05, 0.07);
    if (depth <= 0) continue;
    vertex.fromBufferAttribute(pos, i);
    const sink = 0.02 * depth;
    vertex.addScaledVector(vertex.clone().normalize(), -sink);
    pos.setXYZ(i, vertex.x, vertex.y, vertex.z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  const material = new THREE.MeshPhysicalMaterial({
    map,
    color: 0xffffff,
    roughness: 0.56,
    metalness: 0,
    clearcoat: 0.06,
    clearcoatRoughness: 0.7,
  });
  const shell = new THREE.Mesh(geo, material);
  shell.name = 'Skull';
  shell.castShadow = true;
  shell.receiveShadow = true;
  return shell;
}

function createHead(mats) {
  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(0, 1.74, 0);
  head.rotation.order = 'YXZ';
  head.scale.set(0.88, 0.88, 0.88);

  head.add(makeHeadShell());

  const eyeGeo = new RoundedBoxGeometry(0.2, 0.24, 0.05, 3, 0.045);
  const eyeL = new THREE.Mesh(eyeGeo, mats.eye);
  const eyeR = new THREE.Mesh(eyeGeo, mats.eye);
  eyeL.name = 'EyeL';
  eyeR.name = 'EyeR';
  eyeL.position.set(-0.26, -0.04, 0.72);
  eyeR.position.set(0.26, -0.04, 0.72);
  eyeL.castShadow = false;
  eyeR.castShadow = false;
  eyeL.receiveShadow = false;
  eyeR.receiveShadow = false;
  head.add(eyeL, eyeR);

  const smile = new THREE.Mesh(new THREE.TubeGeometry(new SmileCurve(), 24, 0.02, 8, false), mats.smile);
  smile.name = 'Smile';
  smile.scale.set(1.35, 1.15, 1);
  smile.position.set(0, -0.26, 0.7);
  smile.castShadow = false;
  smile.receiveShadow = false;
  head.add(smile);

  head.add(createEar(1, mats), createEar(-1, mats));
  return { head, eyeL, eyeR, smile };
}

function createRobot() {
  const mats = makeMaterials();
  const model = new THREE.Group();
  model.name = 'GRIDGO_Bot';

  const bob = new THREE.Group();
  bob.name = 'Bob';
  bob.rotation.order = 'YXZ';
  model.add(bob);

  const torso = new THREE.Group();
  torso.name = 'Torso';
  torso.rotation.order = 'YXZ';
  bob.add(torso);

  const shell = add(torso, new THREE.Mesh(new THREE.CapsuleGeometry(0.82, 0.34, 12, 36), mats.yellow));
  shell.name = 'Shell';
  shell.scale.set(1.08, 0.98, 0.72);

  const belly = add(torso, new THREE.Mesh(new THREE.CapsuleGeometry(0.78, 0.46, 12, 36), mats.white));
  belly.name = 'Belly';
  belly.scale.set(0.98, 1.04, 0.98);
  belly.position.z = 0.05;

  const neck = add(torso, new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.16, 24), mats.gray));
  neck.name = 'Neck';
  neck.position.y = 1.08;

  const { head, eyeL, eyeR, smile } = createHead(mats);
  torso.add(head);

  const armL = createArm(1, mats);
  const armR = createArm(-1, mats);
  torso.add(armL.shoulder, armR.shoulder);

  const legL = createLeg(1, mats);
  const legR = createLeg(-1, mats);
  torso.add(legL, legR);

  const { group: buttons, led } = createButtons(mats);
  torso.add(buttons);

  const printer = new THREE.Group();
  printer.name = 'Printer';
  printer.position.set(0, -0.18, 0.78);
  torso.add(printer);

  const slot = add(printer, new THREE.Mesh(new RoundedBoxGeometry(0.86, 0.16, 0.12, 3, 0.05), mats.slot));
  slot.name = 'Slot';

  const slit = add(
    printer,
    new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.04, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.85 }),
    ),
  );
  slit.position.set(0, -0.01, 0.04);

  const paperMap = paperTexture();
  const paperGeo = new THREE.PlaneGeometry(0.7, 0.32, 1, 8);
  const positions = paperGeo.attributes.position;
  for (let i = 0; i < positions.count; i += 1) {
    const y = positions.getY(i);
    const bend = Math.max(0, -y - 0.02);
    positions.setZ(i, bend * bend * 1.4);
  }
  paperGeo.computeVertexNormals();
  const paper = new THREE.Mesh(
    paperGeo,
    new THREE.MeshStandardMaterial({
      color: 0xf7f4ee,
      map: paperMap,
      roughness: 0.85,
      side: THREE.DoubleSide,
    }),
  );
  paper.name = 'Paper';
  paper.position.set(0, -0.2, 0.08);
  paper.rotation.x = 0.08;
  paper.castShadow = true;
  printer.add(paper);

  const joints = {
    bob,
    torso,
    head,
    shoulderL: armL.shoulder,
    elbowL: armL.elbow,
    shoulderR: armR.shoulder,
    elbowR: armR.elbow,
    legL,
    legR,
    eyeL,
    eyeR,
    smile,
    paper,
    led,
    ledMat: mats.led,
    paperMap,
    eyeBaseY: eyeL.position.y,
    paperBaseY: paper.position.y,
    paperBaseRotX: paper.rotation.x,
  };

  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  model.position.y = -box.min.y;

  return { model, joints, mats };
}

function basePose() {
  return {
    bobY: 0,
    bobX: 0,
    bobYRot: 0,
    bobZ: 0,
    torsoX: 0,
    torsoY: 0,
    torsoZ: 0,
    headX: 0,
    headY: 0,
    headZ: 0,
    sLx: 0,
    sLy: 0,
    sLz: 0.16,
    eLx: 0,
    sRx: 0,
    sRy: 0,
    sRz: -0.16,
    eRx: 0,
    eRz: 0,
    legLx: 0,
    legLz: 0,
    legRx: 0,
    legRz: 0,
    smileX: 1,
    smileY: 1,
    eyeSX: 1,
    eyeSY: 1,
    eyeY: 0,
    paperY: 0,
    paperRotX: 0,
    led: 1,
  };
}

function blinkClosed(mode, time) {
  const t = ((time % LOOP) + LOOP) % LOOP;
  const windows =
    mode === 'blinking'
      ? [
          [0.15, 0.12],
          [0.4, 0.1],
          [0.58, 0.1],
          [1.15, 0.3],
          [2.05, 0.11],
          [2.28, 0.1],
          [3.1, 0.28],
        ]
      : mode === 'talking'
        ? [
            [0.35, 0.1],
            [1.45, 0.09],
            [1.62, 0.09],
            [2.7, 0.1],
            [3.45, 0.1],
          ]
        : mode === 'thinking'
          ? [
              [0.9, 0.18],
              [2.7, 0.22],
            ]
          : [
              [0.6, 0.1],
              [2.2, 0.1],
              [2.4, 0.09],
              [3.45, 0.11],
            ];
  let closed = 0;
  for (const [start, dur] of windows) {
    const x = t - start;
    if (x < 0 || x > dur) continue;
    closed = Math.max(closed, Math.sin((x / dur) * Math.PI));
  }
  return closed;
}

export function poseAt(mode, time) {
  const p = basePose();
  const s1 = Math.sin(time * cycle(1));
  const s2 = Math.sin(time * cycle(2));

  if (mode === 'idle') {
    p.bobY = s2 * 0.012;
    p.headY = s1 * 0.16;
    p.headX = Math.sin(time * cycle(1) + 0.8) * 0.04;
    p.sLz = 0.16 + s2 * 0.03;
    p.sRz = -0.16 - s2 * 0.03;
  } else if (mode === 'thinking') {
    const tap = Math.sin(time * cycle(2));
    p.sRx = 0.05;
    p.sRy = 2.2;
    p.sRz = -2.45;
    p.eRx = -0.45 + tap * 0.04;
    p.eRz = 0.1;
    p.headX = 0.12;
    p.headY = -0.2 + tap * 0.02;
    p.headZ = 0.05;
    p.eyeY = 0.02;
    p.smileX = 0.92;
    p.smileY = 0.8;
    p.bobY = Math.sin(time * cycle(1)) * 0.006;
  } else if (mode === 'talking') {
    const mouth = Math.sin(time * cycle(16));
    const nod = Math.sin(time * cycle(8));
    const gesture = Math.sin(time * cycle(2));
    p.smileY = 0.58 + (mouth + 1) * 0.36;
    p.smileX = 1.04 + mouth * 0.05;
    p.headX = nod * 0.07;
    p.headY = s1 * 0.1;
    p.sLz = 1.15;
    p.sLx = -0.45 + gesture * 0.16;
    p.eLx = -0.85 + gesture * 0.25;
    p.paperY = mouth * 0.012;
    p.led = 1 + mouth * 0.12;
    p.bobY = Math.sin(time * cycle(4)) * 0.008;
  } else if (mode === 'blinking') {
    p.headY = s1 * 0.22;
    p.headX = -0.04;
    p.smileX = 1.05;
    p.bobY = s2 * 0.008;
  } else if (mode === 'waving') {
    const flap = Math.sin(time * cycle(8));
    p.sRz = -2.45;
    p.sRx = 0.05 + flap * 0.12;
    p.sRy = 0.1;
    p.eRx = -0.25 + flap * 0.65;
    p.headZ = -0.05;
    p.headY = 0.1 + flap * 0.03;
    p.headX = -0.04;
    p.torsoZ = 0.04;
    p.bobZ = flap * 0.02;
    p.smileX = 1.08;
    p.smileY = 1.02;
  } else if (mode === 'dancing') {
    const beat = Math.sin(time * cycle(8));
    const sway = Math.sin(time * cycle(4));
    p.bobY = Math.abs(beat) * 0.07;
    p.bobYRot = Math.sin(time * cycle(2)) * 0.32;
    p.torsoZ = sway * 0.1;
    p.headZ = -sway * 0.16;
    p.headX = -0.06;
    p.headY = Math.sin(time * cycle(2)) * 0.18;
    p.sLz = 1.15 + beat * 0.7;
    p.sRz = -1.15 - beat * 0.7;
    p.eLx = -0.15 - Math.max(0, beat) * 0.7;
    p.eRx = -0.15 - Math.max(0, -beat) * 0.7;
    p.legLx = beat * 0.38;
    p.legRx = -beat * 0.38;
    p.smileX = 1.1;
    p.smileY = 0.86;
    p.eyeSX = 1.08;
  } else if (mode === 'budots') {
    const t = ((time % LOOP) + LOOP) % LOOP;
    const smooth = (x) => {
      const u = Math.min(1, Math.max(0, x));
      return u * u * (3 - 2 * u);
    };
    // Hands stay in front of each shoulder or out to the side. Crossing
    // the chest puts the forearms inside the belly, so the groove travels
    // forward and back on the outside instead.
    const rest = [-0.28, 0, -0.55, -0.18, -0.28, 0, 0.55, -0.18];
    const rightFront = [-1.45, 0.08, 0.1, -0.35, -0.28, 0, 0.62, -0.18];
    const leftFront = [-0.28, 0, -0.62, -0.18, -1.45, -0.08, -0.1, -0.35];
    const bothFront = [-1.4, 0.06, 0.08, -0.28, -1.4, -0.06, -0.08, -0.28];
    const bothUp = [-0.15, 0.12, -2.45, -0.42, -0.15, -0.12, 2.45, -0.42];
    const keys = [
      [0, rest],
      [0.7, rightFront],
      [1.25, rest],
      [1.9, leftFront],
      [2.4, bothFront],
      [3.2, bothUp],
      [4, rest],
    ];
    let i = 0;
    while (i < keys.length - 2 && t >= keys[i + 1][0]) i += 1;
    const [t0, from] = keys[i];
    const [t1, to] = keys[i + 1];
    const blend = smooth((t - t0) / (t1 - t0));
    const arm = from.map((value, index) => value + (to[index] - value) * blend);
    [p.sRx, p.sRy, p.sRz, p.eRx, p.sLx, p.sLy, p.sLz, p.eLx] = arm;

    const sway = Math.sin(time * cycle(1));
    const step = Math.sin(time * cycle(2));
    p.torsoZ = sway * 0.07;
    p.torsoY = sway * 0.1;
    p.headZ = -sway * 0.08;
    p.headY = sway * 0.1;
    p.headX = -0.04;
    p.bobY = -Math.abs(step) * 0.04;
    p.bobYRot = sway * 0.08;
    p.legLx = step * 0.18;
    p.legRx = -step * 0.14;
    p.smileX = 1.12;
    p.smileY = 0.86;
    p.eyeSX = 1.05;
    p.led = 1.06;
  } else if (mode === 'brazilian') {
    const t = ((time % LOOP) + LOOP) % LOOP;
    const smooth = (x) => {
      const u = Math.min(1, Math.max(0, x));
      return u * u * (3 - 2 * u);
    };
    // Arms stay on their own side. Feet lift, step out, then close.
    // The head turns and tilts toward the foot that is moving.
    // Channels: sRx sRy sRz eRx sLx sLy sLz eLx legRx legRz legLx legLz torsoZ bobY bobYRot headX headY headZ
    const together = [-0.22, 0, -0.62, -0.16, -0.22, 0, 0.62, -0.16, 0.04, -0.1, 0.04, 0.1, 0, -0.05, 0, 0.1, 0, 0];
    const rightLift = [-0.18, 0.16, -2.35, -0.48, -1.2, -0.05, 0.32, -0.26, -1.02, -0.48, 0.1, 0.12, -0.14, 0.028, -0.16, -0.16, -0.48, 0.28];
    const rightStep = [-0.42, 0.06, -1.4, -0.2, -0.28, 0, 0.88, -0.16, 0.02, -0.5, 0.02, 0.14, -0.08, -0.04, -0.16, 0.06, -0.55, 0.18];
    const leftLift = [-1.2, 0.05, -0.32, -0.26, -0.18, -0.16, 2.35, -0.48, 0.1, -0.12, -1.02, 0.48, 0.14, 0.028, 0.16, -0.16, 0.48, -0.28];
    const leftStep = [-0.28, 0, -0.88, -0.16, -0.42, -0.06, 1.4, -0.2, 0.02, -0.14, 0.02, 0.5, 0.08, -0.04, 0.16, 0.06, 0.55, -0.18];
    const keys = [
      [0, together],
      [0.42, rightLift],
      [1.08, rightStep],
      [1.72, together],
      [2.16, leftLift],
      [2.82, leftStep],
      [3.46, together],
      [4, together],
    ];
    let i = 0;
    while (i < keys.length - 2 && t >= keys[i + 1][0]) i += 1;
    const [t0, from] = keys[i];
    const [t1, to] = keys[i + 1];
    const blend = smooth((t - t0) / (t1 - t0));
    const pose = from.map((value, index) => value + (to[index] - value) * blend);
    [
      p.sRx, p.sRy, p.sRz, p.eRx, p.sLx, p.sLy, p.sLz, p.eLx,
      p.legRx, p.legRz, p.legLx, p.legLz, p.torsoZ, p.bobY, p.bobYRot, p.headX, p.headY, p.headZ,
    ] = pose;
    p.smileX = 1.12;
    p.smileY = 0.84;
    p.eyeSX = 1.06;
    p.led = 1.05;
  }

  const closed = blinkClosed(mode, time);
  const eyeYScale = mode === 'dancing' ? 0.78 : 1;
  p.eyeSY = Math.max(0.055, eyeYScale * p.eyeSY * (1 - closed));
  if (mode === 'dancing') p.eyeSX *= 1.06;
  return p;
}

function applyPose(joints, p) {
  joints.bob.position.y = p.bobY;
  joints.bob.rotation.set(p.bobX, p.bobYRot, p.bobZ);
  joints.torso.rotation.set(p.torsoX, p.torsoY, p.torsoZ);
  joints.head.rotation.set(p.headX, p.headY, p.headZ);
  joints.shoulderL.rotation.set(p.sLx, p.sLy, p.sLz);
  joints.elbowL.rotation.set(p.eLx, 0, 0);
  joints.shoulderR.rotation.set(p.sRx, p.sRy, p.sRz);
  joints.elbowR.rotation.set(p.eRx, 0, p.eRz);
  joints.legL.rotation.set(p.legLx, 0, p.legLz);
  joints.legR.rotation.set(p.legRx, 0, p.legRz);
  joints.smile.scale.set(p.smileX, p.smileY, 1);
  joints.eyeL.scale.set(p.eyeSX, p.eyeSY, 1);
  joints.eyeR.scale.set(p.eyeSX, p.eyeSY, 1);
  joints.eyeL.position.y = joints.eyeBaseY + p.eyeY;
  joints.eyeR.position.y = joints.eyeBaseY + p.eyeY;
  joints.paper.position.y = joints.paperBaseY + p.paperY;
  joints.paper.rotation.x = joints.paperBaseRotX + p.paperRotX;
  const ledScale = p.led;
  joints.led.scale.set(ledScale, ledScale, 1);
}

const CLIP_NODES = [
  ['Bob', 'bob', 'both'],
  ['Torso', 'torso', 'quat'],
  ['Head', 'head', 'quat'],
  ['ShoulderL', 'shoulderL', 'quat'],
  ['ElbowL', 'elbowL', 'quat'],
  ['ShoulderR', 'shoulderR', 'quat'],
  ['ElbowR', 'elbowR', 'quat'],
  ['LegL', 'legL', 'quat'],
  ['LegR', 'legR', 'quat'],
  ['EyeL', 'eyeL', 'scalePos'],
  ['EyeR', 'eyeR', 'scalePos'],
  ['Smile', 'smile', 'scale'],
  ['Paper', 'paper', 'both'],
  ['Led', 'led', 'scale'],
];

function pushQuat(store, key, obj) {
  const q = obj.quaternion.clone();
  const prev = store.prev.get(key);
  if (prev && prev.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  store.prev.set(key, q.clone());
  store.quats[key].push(q.x, q.y, q.z, q.w);
}

export function bakeClips(joints, fps = 30) {
  const frames = LOOP * fps;
  const times = [];
  for (let i = 0; i <= frames; i += 1) times.push(i / fps);

  const clips = [];
  for (const mode of MODES) {
    const quats = {};
    const vectors = {};
    const prev = new Map();
    for (const [name] of CLIP_NODES) {
      quats[name] = [];
      vectors[name] = { pos: [], scale: [] };
    }

    for (let i = 0; i <= frames; i += 1) {
      applyPose(joints, poseAt(mode.id, i / fps));
      const store = { quats, prev };
      for (const [name, key, kind] of CLIP_NODES) {
        const obj = joints[key];
        if (kind === 'quat' || kind === 'both') pushQuat(store, name, obj);
        if (kind === 'both' || kind === 'scalePos') {
          vectors[name].pos.push(obj.position.x, obj.position.y, obj.position.z);
        }
        if (kind === 'scale' || kind === 'scalePos') {
          vectors[name].scale.push(obj.scale.x, obj.scale.y, obj.scale.z);
        }
      }
    }

    const tracks = [];
    for (const [name, , kind] of CLIP_NODES) {
      if (kind === 'quat' || kind === 'both') {
        tracks.push(new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, quats[name]));
      }
      if (kind === 'both' || kind === 'scalePos') {
        tracks.push(new THREE.VectorKeyframeTrack(`${name}.position`, times, vectors[name].pos));
      }
      if (kind === 'scale' || kind === 'scalePos') {
        tracks.push(new THREE.VectorKeyframeTrack(`${name}.scale`, times, vectors[name].scale));
      }
    }

    const label = mode.label;
    clips.push(new THREE.AnimationClip(label, LOOP, tracks));
  }

  applyPose(joints, poseAt('idle', 0));
  return clips;
}

export function talkLine(time) {
  const lines = ['On it!', 'Printing…', 'Got it!'];
  return lines[Math.floor(time / 2) % lines.length];
}

export function exportGlb(model, clips) {
  const exporter = new GLTFExporter();
  return new Promise((resolve, reject) => {
    exporter.parse(model, resolve, reject, {
      binary: true,
      animations: clips,
    });
  });
}

export function createStudio() {
  const robot = createRobot();
  const groundTex = shadowTexture();
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 1.15),
    new THREE.MeshBasicMaterial({ map: groundTex, transparent: true, depthWrite: false }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.004;
  blob.renderOrder = -1;

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 12),
    new THREE.ShadowMaterial({ opacity: 0.16 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.001;
  shadow.receiveShadow = true;

  return { ...robot, blob, shadow };
}
