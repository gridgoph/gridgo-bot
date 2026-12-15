import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Clerk } from '@clerk/clerk-js';
import { MODES, bakeClips, createStudio, exportGlb, talkLine } from './robot.js';
import { setupVoice } from './voice.js';
import { createFaceExpressions, mountExpressionDock, EXPRESSIONS } from './expressions.js';
import { loadHistory, loadImitations, rememberAnswer, rememberImitation, recallAnswer } from './history.js';

const PUBLISHABLE_KEY = String(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || '').trim();

async function requireBotAuth() {
  if (!PUBLISHABLE_KEY) {
    window.location.replace('/login');
    return null;
  }
  const clerk = new Clerk(PUBLISHABLE_KEY);
  try {
    await clerk.load({ afterSignOutUrl: '/login' });
  } catch {
    window.location.replace('/login');
    return null;
  }
  if (!clerk.user || !clerk.session) {
    window.location.replace('/login');
    return null;
  }
  const token = await clerk.session.getToken();
  if (!token) {
    window.location.replace('/login');
    return null;
  }
  const response = await fetch('/api/auth/me', {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok !== true) {
    window.location.replace(response.status === 403 ? '/login?denied=1' : '/login');
    return null;
  }
  return { clerk, email: payload.email || '' };
}

function startApp({ clerk, email }) {
  document.body.classList.remove('auth-pending');

  const authPill = document.getElementById('auth-pill');
  const authEmail = document.getElementById('auth-email');
  const signOutButton = document.getElementById('sign-out');
  if (authPill && authEmail) {
    authEmail.textContent = email;
    authPill.hidden = false;
  }
  if (signOutButton) {
    signOutButton.addEventListener('click', async () => {
      signOutButton.disabled = true;
      document.body.classList.add('auth-pending');
      try {
        await clerk.signOut({ redirectUrl: '/login' });
      } finally {
        window.location.replace('/login');
      }
    });
  }
  clerk.addListener(({ user, session }) => {
    if (!user || !session) {
      document.body.classList.add('auth-pending');
      window.location.replace('/login');
    }
  });

  const getToken = () => clerk.session?.getToken() ?? Promise.resolve(null);

  const caption = document.getElementById('caption');
  const bubble = document.getElementById('bubble');
  const bubbleMeasure = document.createElement('p');
  bubbleMeasure.id = 'bubble-measure';
  bubbleMeasure.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bubbleMeasure);
  let fittedSource = '';
  let fittedPhrase = '';

  function fitThreeLines(text) {
    const style = getComputedStyle(bubbleMeasure);
    const line = parseFloat(style.lineHeight);
    const cap = line * 3.2 + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    bubbleMeasure.textContent = text;
    if (bubbleMeasure.scrollHeight <= cap) return text;
    const words = text.split(' ');
    let start = 0;
    let end = words.length - 1;
    while (start < end) {
      const mid = (start + end) >> 1;
      bubbleMeasure.textContent = words.slice(mid).join(' ');
      if (bubbleMeasure.scrollHeight > cap) start = mid + 1;
      else end = mid;
    }
    return words.slice(start).join(' ');
  }

  function visiblePhrase(text) {
    if (text === fittedSource) return fittedPhrase;
    fittedSource = text;
    fittedPhrase = fitThreeLines(text);
    return fittedPhrase;
  }
  const download = document.getElementById('download');
  const buttons = [...document.querySelectorAll('.dock button')];
  const motionLabel = document.getElementById('motion-label');
  const costumeButtons = [...document.querySelectorAll('.costume-dock button')];
  const costumeLabel = document.getElementById('costume-label');
  const askLabel = document.getElementById('ask-label');
  const menus = [...document.querySelectorAll('.menu')];
  const subMenus = [...document.querySelectorAll('.sub-menu')];

  for (const menu of menus) {
    menu.addEventListener('toggle', () => {
      if (!menu.open) {
        for (const sub of subMenus) sub.open = false;
        return;
      }
      for (const other of menus) {
        if (other !== menu) other.open = false;
      }
    });
  }

  for (const sub of subMenus) {
    sub.addEventListener('toggle', () => {
      if (!sub.open) return;
      for (const other of subMenus) {
        if (other !== sub) other.open = false;
      }
    });
  }

  let voice;
  const historyButton = document.getElementById('history');
  const historyPanel = document.getElementById('history-panel');
  const historyList = document.getElementById('history-list');
  const historyEmpty = document.getElementById('history-empty');
  const historyTabAnswers = document.getElementById('history-tab-answers');
  const historyTabImitations = document.getElementById('history-tab-imitations');
  let historyTab = 'answers';

  function renderHistory() {
    const imitations = historyTab === 'imitations';
    const items = imitations ? loadImitations() : loadHistory();
    historyEmpty.textContent = imitations
      ? 'No imitations yet. A repeated line is kept here so XENO can say it again.'
      : 'No answers yet. A printing answer is kept here so XENO can say it again.';
    historyList.replaceChildren();
    historyEmpty.hidden = items.length > 0;
    for (const item of items) {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      const copy = document.createElement('span');
      const question = document.createElement('span');
      question.className = 'q';
      question.textContent = imitations ? item.line : item.question;
      copy.append(question);
      if (!imitations) {
        const answer = document.createElement('span');
        answer.className = 'a';
        answer.textContent = item.answer;
        copy.append(answer);
      }
      button.append(copy);
      button.addEventListener('click', () => {
        if (imitations) voice.replayImitation(item.line);
        else voice.replay(item.answer);
      });
      li.append(button);
      historyList.append(li);
    }
  }

  function setHistoryTab(tab) {
    historyTab = tab === 'imitations' ? 'imitations' : 'answers';
    historyTabAnswers.setAttribute('aria-selected', historyTab === 'answers' ? 'true' : 'false');
    historyTabImitations.setAttribute('aria-selected', historyTab === 'imitations' ? 'true' : 'false');
    renderHistory();
  }

  function setHistoryOpen(open) {
    historyPanel.hidden = !open;
    historyButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open) return;
    for (const menu of menus) menu.open = false;
    renderHistory();
  }

  historyButton.addEventListener('click', () => {
    setHistoryOpen(historyPanel.hidden);
  });

  historyTabAnswers.addEventListener('click', () => setHistoryTab('answers'));
  historyTabImitations.addEventListener('click', () => setHistoryTab('imitations'));

  for (const menu of menus) {
    menu.addEventListener('toggle', () => {
      if (menu.open) {
        setHistoryOpen(false);
        hidePromoQr();
      }
    });
  }

  document.addEventListener('pointerdown', (event) => {
    const target = event.target;
    const insideMenu = target instanceof Element && target.closest('.menu');
    const insideCorner = target instanceof Element && target.closest('.corner');
    if (!insideMenu) {
      for (const menu of menus) menu.open = false;
    }
    if (!insideCorner) setHistoryOpen(false);
  });

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.045).texture;
  if ('environmentIntensity' in scene) scene.environmentIntensity = 0.72;

  const camera = new THREE.PerspectiveCamera(28, window.innerWidth / window.innerHeight, 0.1, 50);
  camera.position.set(0.7, 1.7, 7.4);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.45, 0);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 3.2;
  controls.maxDistance = 9;
  controls.minPolarAngle = 0.65;
  controls.maxPolarAngle = Math.PI * 0.52;
  controls.update();

  const hemi = new THREE.HemisphereLight(0xfff8ee, 0xd9d0c2, 0.55);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xfff5e8, 2.6);
  key.position.set(3.2, 6.4, 4.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 18;
  key.shadow.camera.left = -3;
  key.shadow.camera.right = 3;
  key.shadow.camera.top = 3;
  key.shadow.camera.bottom = -3;
  key.shadow.bias = -0.00015;
  key.shadow.normalBias = 0.02;
  key.target.position.set(0, 1.3, 0);
  scene.add(key, key.target);

  const fill = new THREE.DirectionalLight(0xd7e4ff, 0.7);
  fill.position.set(-4.2, 2.4, 2.6);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xffe3a3, 1.15);
  rim.position.set(-1.5, 4.2, -3.6);
  scene.add(rim);

  const { model, joints, blob, shadow } = createStudio();
  const defaultFace = createFaceExpressions(model);
  scene.add(model, blob, shadow);

  const clips = bakeClips(joints);
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const clip of clips) {
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    actions[clip.name] = action;
  }

  const COSTUMES = [
    { id: 'default', label: 'Default', glb: null, fileName: 'gridgo-bot.glb' },
    { id: 'fun-run', label: 'Fun Run', glb: '/gridgo-bot-fun-run.glb', fileName: 'gridgo-bot-fun-run.glb' },
    { id: 'cloaked', label: 'Cloaked', glb: '/gridgo-bot-cloaked-v2.glb', fileName: 'gridgo-bot-cloaked-v2.glb' },
    { id: 'santa', label: 'Santa', glb: '/gridgo-bot-santa.glb', fileName: 'gridgo-bot-santa.glb' },
  ];

  function costumeById(id) {
    return COSTUMES.find((costume) => costume.id === id);
  }

  const defaultEntry = {
    id: 'default',
    model,
    face: defaultFace,
    head: joints.head,
    paperMap: joints.paperMap,
    ledMat: joints.ledMat,
    clips,
    mixer,
    actions,
  };

  const costumeCache = new Map([['default', defaultEntry]]);
  const gltfLoader = new GLTFLoader();
  let currentEntry = defaultEntry;
  let activeCostume = 'default';
  let costumeRequestId = 0;

  async function loadCostumeEntry(costume) {
    if (costumeCache.has(costume.id)) return costumeCache.get(costume.id);
    const gltf = await gltfLoader.loadAsync(costume.glb);
    const loadedModel = gltf.scene;
    loadedModel.traverse((child) => {
      if (!child.isMesh) return;
      const name = child.name || '';
      const noShadow = name === 'EyeL' || name === 'EyeR' || name === 'Smile';
      child.castShadow = !noShadow;
      child.receiveShadow = !noShadow && name !== 'Led' && name !== 'Paper';
    });
    loadedModel.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(loadedModel);
    loadedModel.position.y -= box.min.y;

    const head = loadedModel.getObjectByName('Head') || loadedModel;
    const ledMesh = loadedModel.getObjectByName('Led');
    const paperMesh = loadedModel.getObjectByName('Paper');
    const ledMat = ledMesh?.material || null;
    const paperMap = paperMesh?.material?.map || null;
    if (paperMap) {
      paperMap.wrapS = THREE.RepeatWrapping;
      paperMap.wrapT = THREE.RepeatWrapping;
    }

    const loadedClips = gltf.animations || [];
    const loadedMixer = new THREE.AnimationMixer(loadedModel);
    const loadedActions = {};
    for (const clip of loadedClips) {
      const action = loadedMixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      loadedActions[clip.name] = action;
    }

    const entry = {
      id: costume.id,
      model: loadedModel,
      face: createFaceExpressions(loadedModel),
      head,
      paperMap,
      ledMat,
      clips: loadedClips,
      mixer: loadedMixer,
      actions: loadedActions,
    };
    costumeCache.set(costume.id, entry);
    return entry;
  }

  const IDLE_PROMO_LINE =
    "Hi there, I'm Xeno! Do you need printing for shirts, stickers, apparel, flyers, or any type of document? Scan the QR code to download GRIDGO.";
  const IDLE_PROMO_INTERVAL_MS = 30000;
  const IDLE_QR_DURATION_MS = 10000;
  const IDLE_WAVE_INTERVAL_MS = 5000;
  const IDLE_WAVE_DURATION_MS = 3000;

  const promoQr = document.getElementById('promo-qr');
  const promoQrClose = document.getElementById('promo-qr-close');

  const params = new URLSearchParams(location.search);
  const requested = params.get('mode');
  let active = MODES.some((mode) => mode.id === requested) ? requested : 'idle';
  let activeExpression = 'default';
  let selectedMode = active;
  let visitorActive = false;
  let promoRunning = false;
  let attractWaving = false;
  let promoTimer = null;
  let promoQrTimer = null;
  let waveTimer = null;
  let waveEndTimer = null;

  function hidePromoQr() {
    if (promoQrTimer !== null) {
      window.clearTimeout(promoQrTimer);
      promoQrTimer = null;
    }
    if (promoQr) promoQr.hidden = true;
  }

  function showPromoQr(durationMs = IDLE_QR_DURATION_MS) {
    if (!promoQr) return;
    if (promoQrTimer !== null) {
      window.clearTimeout(promoQrTimer);
      promoQrTimer = null;
    }
    const moreMenu = document.getElementById('more-menu');
    if (moreMenu?.open) moreMenu.open = false;
    promoQr.hidden = false;
    promoQrTimer = window.setTimeout(() => {
      promoQrTimer = null;
      if (promoQr) promoQr.hidden = true;
    }, durationMs);
  }

  if (promoQrClose) {
    promoQrClose.addEventListener('click', hidePromoQr);
  }

  function clearAttractTimers() {
    if (promoTimer !== null) {
      window.clearTimeout(promoTimer);
      promoTimer = null;
    }
    if (waveTimer !== null) {
      window.clearTimeout(waveTimer);
      waveTimer = null;
    }
    if (waveEndTimer !== null) {
      window.clearTimeout(waveEndTimer);
      waveEndTimer = null;
    }
    attractWaving = false;
  }

  function scheduleWave() {
    if (waveTimer !== null || waveEndTimer !== null) return;
    if (selectedMode !== 'idle' || visitorActive || promoRunning) return;
    waveTimer = window.setTimeout(() => {
      waveTimer = null;
      if (selectedMode !== 'idle' || visitorActive || promoRunning) return;
      attractWaving = true;
      play('waving', 0.4, { attract: true });
      waveEndTimer = window.setTimeout(() => {
        waveEndTimer = null;
        attractWaving = false;
        if (selectedMode === 'idle' && !visitorActive && !promoRunning) {
          play('idle', 0.4, { attract: true });
          scheduleWave();
        }
      }, IDLE_WAVE_DURATION_MS);
    }, IDLE_WAVE_INTERVAL_MS);
  }

  function schedulePromo() {
    if (promoTimer !== null || promoRunning) return;
    if (selectedMode !== 'idle' || visitorActive) return;
    promoTimer = window.setTimeout(async () => {
      promoTimer = null;
      if (selectedMode !== 'idle' || visitorActive || promoRunning || voice?.isBusy?.()) {
        syncIdleAttract();
        return;
      }
      if (waveTimer !== null) {
        window.clearTimeout(waveTimer);
        waveTimer = null;
      }
      if (waveEndTimer !== null) {
        window.clearTimeout(waveEndTimer);
        waveEndTimer = null;
      }
      attractWaving = false;
      promoRunning = true;
      try {
        const completed = await voice?.sayPromo?.(IDLE_PROMO_LINE);
        if (completed && selectedMode === 'idle' && !visitorActive) {
          showPromoQr(IDLE_QR_DURATION_MS);
        }
      } finally {
        promoRunning = false;
        syncIdleAttract();
      }
    }, IDLE_PROMO_INTERVAL_MS);
  }

  function syncIdleAttract() {
    if (selectedMode !== 'idle' || visitorActive) {
      clearAttractTimers();
      return;
    }
    schedulePromo();
    if (!promoRunning && !attractWaving) {
      scheduleWave();
    }
  }

  function modeById(id) {
    return MODES.find((mode) => mode.id === id);
  }

  function play(id, fade = 0.4, options = {}) {
    const next = modeById(id);
    const nextAction = currentEntry.actions[next.label];
    const prevAction = currentEntry.actions[modeById(active).label];
    if (nextAction && nextAction !== prevAction) {
      const speed = id === 'brazilian' ? 1.35 : 1;
      nextAction.reset().setEffectiveTimeScale(speed).setEffectiveWeight(1).fadeIn(fade).play();
      if (prevAction) prevAction.fadeOut(fade);
    }
    active = id;
    caption.textContent = next.caption;
    if (options.attract) return;
    if (id === 'idle') {
      selectedMode = 'idle';
    }
    if (id === selectedMode) {
      for (const button of buttons) {
        button.setAttribute('aria-pressed', button.dataset.mode === id ? 'true' : 'false');
      }
      if (motionLabel) motionLabel.textContent = next.label;
    }
    syncIdleAttract();
  }

  function selectEmote(id) {
    const mode = modeById(id);
    if (!mode) return;
    selectedMode = id;
    if (id !== 'idle') {
      hidePromoQr();
      voice?.stopPromo?.();
      promoRunning = false;
    }
    play(id);
  }

  async function setCostume(id) {
    const costume = costumeById(id);
    if (!costume) return;
    const reqId = ++costumeRequestId;
    if (id === activeCostume) {
      const costumeMenu = document.getElementById('costume-menu');
      const moreMenu = document.getElementById('more-menu');
      if (costumeMenu) costumeMenu.open = false;
      if (moreMenu) moreMenu.open = false;
      return;
    }
    if (costumeLabel && !costumeCache.has(id)) {
      costumeLabel.textContent = `${costume.label}…`;
    }
    try {
      const entry = await loadCostumeEntry(costume);
      if (reqId !== costumeRequestId) return;
      currentEntry.mixer.stopAllAction();
      scene.remove(currentEntry.model);
      scene.add(entry.model);
      currentEntry = entry;
      activeCostume = costume.id;
      currentEntry.face?.set(activeExpression, { instant: true });

      const mode = modeById(active);
      const nextAction = currentEntry.actions[mode.label];
      if (nextAction) {
        const speed = active === 'brazilian' ? 1.35 : 1;
        nextAction.reset().setEffectiveTimeScale(speed).setEffectiveWeight(1).play();
        currentEntry.mixer.setTime(0);
      }

      for (const button of costumeButtons) {
        button.setAttribute('aria-pressed', button.dataset.costume === costume.id ? 'true' : 'false');
      }
      if (costumeLabel) costumeLabel.textContent = costume.label;
      if (window.__gridgo) {
        window.__gridgo.model = currentEntry.model;
        window.__gridgo.mixer = currentEntry.mixer;
        window.__gridgo.actions = currentEntry.actions;
        window.__gridgo.clips = currentEntry.clips;
      }
      const costumeMenu = document.getElementById('costume-menu');
      const moreMenu = document.getElementById('more-menu');
      if (costumeMenu) costumeMenu.open = false;
      if (moreMenu) moreMenu.open = false;
    } catch (error) {
      console.error(error);
      if (reqId === costumeRequestId && costumeLabel) {
        costumeLabel.textContent = costumeById(activeCostume)?.label || 'Default';
      }
    }
  }

  actions[modeById(active).label].play();
  mixer.setTime(0);

  // ---- Facial expressions -------------------------------------------------
  // Switch the face on whichever costume is showing. `opts.revertAfter` (seconds)
  // returns to the default face afterwards, e.g. setExpression('wink', { revertAfter: 1.2 }).
  function setExpression(id, opts = {}) {
    if (!currentEntry.face?.set(id, opts)) return;
    activeExpression = id;
    expressionDock.setActive(id);
  }

  const expressionDock = mountExpressionDock({ onSelect: (id) => setExpression(id) });
  const EXPRESSION_KEYS = { 0: 'default', q: 'laughing', w: 'smiling', e: 'dead', r: 'wink', t: 'evil', y: 'sad' };
  window.addEventListener('keydown', (event) => {
    const tag = event.target instanceof Element ? event.target.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || event.ctrlKey || event.metaKey || event.altKey) return;
    const id = EXPRESSION_KEYS[event.key.toLowerCase()];
    if (id) setExpression(id);
  });

  const fitted = new THREE.Box3().setFromObject(model);
  const fittedSize = fitted.getSize(new THREE.Vector3());
  const fittedCenter = fitted.getCenter(new THREE.Vector3());

  function fitFrame() {
    const aspect = window.innerWidth / window.innerHeight;
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const pad = aspect < 1 ? 0.62 : 0.7;
    const distY = (fittedSize.y * pad) / Math.tan(vFov / 2);
    const distX = (fittedSize.x * pad) / Math.tan(hFov / 2);
    const dist = Math.max(distY, distX);
    controls.target.set(0, fittedCenter.y + fittedSize.y * 0.04, 0);
    const offset = camera.position.clone().sub(controls.target);
    if (offset.lengthSq() < 0.001) offset.set(dist * 0.04, 0, dist);
    offset.setLength(dist);
    camera.position.copy(controls.target).add(offset);
    controls.minDistance = dist * 0.55;
    controls.maxDistance = dist * 1.7;
    controls.update();
  }

  fitFrame();
  controls.update();
  caption.textContent = modeById(active).caption;
  for (const button of buttons) {
    button.setAttribute('aria-pressed', button.dataset.mode === active ? 'true' : 'false');
    button.addEventListener('click', () => {
      selectEmote(button.dataset.mode);
      const motionMenu = document.getElementById('motion-menu');
      const moreMenu = document.getElementById('more-menu');
      if (motionMenu) motionMenu.open = false;
      if (moreMenu) moreMenu.open = false;
    });
  }
  if (motionLabel) motionLabel.textContent = modeById(active).label;

  for (const button of costumeButtons) {
    button.setAttribute('aria-pressed', button.dataset.costume === activeCostume ? 'true' : 'false');
    button.addEventListener('click', () => {
      setCostume(button.dataset.costume);
    });
  }
  if (costumeLabel) costumeLabel.textContent = costumeById(activeCostume).label;
  const requestedCostume = params.get('costume');
  if (requestedCostume && costumeById(requestedCostume) && requestedCostume !== activeCostume) {
    setCostume(requestedCostume);
  }

  window.addEventListener('keydown', (event) => {
    const index = Number(event.key) - 1;
    if (index >= 0 && index < MODES.length) selectEmote(MODES[index].id);
  });

  const bubbleAnchor = new THREE.Vector3();
  const clock = new THREE.Clock();
  let elapsed = 0;
  let spokenLine = '';
  let speakingAnswer = false;

  function placeBubble(time) {
    const mode = modeById(active);
    let text = speakingAnswer ? spokenLine : (spokenLine || mode.bubble);
    if (!speakingAnswer && !spokenLine && mode.id === 'talking') text = talkLine(time);
    const show = Boolean(text);
    if (!show) {
      bubble.hidden = true;
      return;
    }
    currentEntry.head.getWorldPosition(bubbleAnchor);
    bubbleAnchor.y += 1.02;
    bubbleAnchor.project(camera);
    if (bubbleAnchor.z > 1) {
      bubble.hidden = true;
      return;
    }
    const x = (bubbleAnchor.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-bubbleAnchor.y * 0.5 + 0.5) * window.innerHeight;
    bubble.hidden = false;
    const phrase = visiblePhrase(text);
    if (bubble.textContent !== phrase) bubble.textContent = phrase;
    bubble.style.transform = `translate(${x}px, ${y}px) translate(-50%, -130%)`;
  }

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;
    currentEntry.mixer.update(dt);
    currentEntry.face?.update(dt);
    if (currentEntry.paperMap) {
      currentEntry.paperMap.offset.y = active === 'talking' ? (elapsed * 0.35) % 1 : 0;
    }
    if (currentEntry.ledMat) {
      currentEntry.ledMat.emissiveIntensity = active === 'talking' ? 0.55 + Math.sin(elapsed * 14) * 0.3 : 0.28;
    }
    placeBubble(elapsed);
    controls.update();
    renderer.render(scene, camera);
  });

  window.addEventListener('resize', () => {
    fittedSource = '';
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    fitFrame();
  });

  download.addEventListener('click', async () => {
    download.disabled = true;
    download.dataset.state = 'busy';
    download.setAttribute('aria-label', 'Preparing download');
    try {
      const buffer = await exportGlb(currentEntry.model, currentEntry.clips);
      const blob = new Blob([buffer], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = costumeById(activeCostume)?.fileName || 'gridgo-bot.glb';
      link.click();
      URL.revokeObjectURL(url);
      if (import.meta.env.DEV) {
        const token = await getToken();
        const saveHeaders = { 'Content-Type': 'application/octet-stream' };
        if (token) saveHeaders.Authorization = `Bearer ${token}`;
        fetch('/__save-glb', {
          method: 'POST',
          headers: saveHeaders,
          body: buffer,
        }).catch(() => { });
      }
      download.setAttribute('aria-label', 'Download GLB');
    } catch (error) {
      console.error(error);
      download.setAttribute('aria-label', 'Export failed');
    } finally {
      download.disabled = false;
      delete download.dataset.state;
    }
  });

  async function saveProjectGlb() {
    const buffer = await exportGlb(currentEntry.model, currentEntry.clips);
    const token = await getToken();
    const headers = { 'Content-Type': 'application/octet-stream' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const saved = await fetch('/__save-glb', {
      method: 'POST',
      headers,
      body: buffer,
    });
    return saved.ok;
  }

  voice = setupVoice({
    play,
    recall: recallAnswer,
    getToken,
    onAnswer(question, answer) {
      rememberAnswer(question, answer);
      if (!historyPanel.hidden && historyTab === 'answers') renderHistory();
    },
    onImitation(line) {
      rememberImitation(line);
      if (!historyPanel.hidden && historyTab === 'imitations') renderHistory();
    },
    setSpeech(text) {
      spokenLine = text;
    },
    setSpeaking(on) {
      speakingAnswer = on;
      if (!on) spokenLine = '';
    },
    onActivityChange(activeNow) {
      visitorActive = activeNow;
      if (activeNow) {
        hidePromoQr();
      }
      syncIdleAttract();
    },
    setCaption(text) {
      caption.textContent = text;
      if (!askLabel) return;
      if (text === 'Listening') askLabel.textContent = 'Listening';
      else if (text === 'Working that out') askLabel.textContent = 'Working';
      else if (text === 'Answering') askLabel.textContent = 'Answering';
      else if (text === 'Imitating') askLabel.textContent = 'Imitate';
      else askLabel.textContent = voice?.isAutoMode?.() ? 'Auto' : 'Ask';
    },
  });

  syncIdleAttract();

  window.__gridgo = { setExpression, expressions: EXPRESSIONS, scene, model: currentEntry.model, mixer: currentEntry.mixer, actions: currentEntry.actions, clips: currentEntry.clips, play, selectEmote, setCostume, saveProjectGlb, camera, controls };
}

requireBotAuth().then((auth) => {
  if (auth) startApp(auth);
});