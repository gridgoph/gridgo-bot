import { preferPhilippine } from './speech-lang.js';

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let robotSpeech = null;
let speakGeneration = 0;
let audioCtx = null;
let thinkBuffer = null;
let thinkLoad = null;
let thinkNodes = null;
let thinkToken = 0;
let thinkWanted = false;

function audioContext() {
  if (!audioCtx) audioCtx = new AudioContext();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function stopVoice() {
  speakGeneration += 1;
  if (robotSpeech?.abort) robotSpeech.abort('stopped');
  robotSpeech = null;
}

function loadThinkBuffer() {
  if (thinkBuffer) return Promise.resolve(thinkBuffer);
  if (!thinkLoad) {
    thinkLoad = fetch('/audio/bot_think.mp3')
      .then((response) => {
        if (!response.ok) throw new Error('think sound');
        return response.arrayBuffer();
      })
      .then((data) => audioContext().decodeAudioData(data))
      .then((buffer) => {
        thinkBuffer = buffer;
        return buffer;
      })
      .catch((error) => {
        thinkLoad = null;
        throw error;
      });
  }
  return thinkLoad;
}

function startThinkingSound() {
  if (thinkWanted) return;
  thinkWanted = true;
  const token = thinkToken;
  const ctx = audioContext();
  loadThinkBuffer()
    .then((buffer) => {
      if (!thinkWanted || token !== thinkToken || thinkNodes) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0.42;
      source.connect(gain).connect(ctx.destination);
      source.start();
      thinkNodes = { source, gain };
    })
    .catch(() => {
      if (token === thinkToken) thinkWanted = false;
    });
}

function stopThinkingSound() {
  thinkWanted = false;
  thinkToken += 1;
  const nodes = thinkNodes;
  thinkNodes = null;
  if (!nodes || !audioCtx) return;
  const now = audioCtx.currentTime;
  nodes.gain.gain.cancelScheduledValues(now);
  nodes.gain.gain.setValueAtTime(nodes.gain.gain.value, now);
  nodes.gain.gain.linearRampToValueAtTime(0, now + 0.06);
  try {
    nodes.source.stop(now + 0.07);
  } catch {
    /* already stopped */
  }
}

function playKidRobot(ctx, buffer) {
  const rate = 1.03;
  const startAt = ctx.currentTime + 0.03;
  const dry = ctx.createBufferSource();
  const wet = ctx.createBufferSource();
  dry.buffer = buffer;
  wet.buffer = buffer;
  dry.playbackRate.value = rate;
  wet.playbackRate.value = rate;

  const dryGain = ctx.createGain();
  dryGain.gain.value = 0.58;
  const wetGain = ctx.createGain();
  wetGain.gain.value = 0.42;

  const flutter = ctx.createGain();
  flutter.gain.value = 0.78;
  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 7.5;
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 0.22;
  lfo.connect(lfoDepth).connect(flutter.gain);

  const bright = ctx.createBiquadFilter();
  bright.type = 'highshelf';
  bright.frequency.value = 2600;
  bright.gain.value = 2;
  const slap = ctx.createDelay();
  slap.delayTime.value = 0.012;
  const slapBack = ctx.createGain();
  slapBack.gain.value = 0.2;

  wet.connect(flutter);
  flutter.connect(bright);
  bright.connect(slap);
  slap.connect(slapBack);
  slapBack.connect(slap);
  slap.connect(wetGain);

  dry.connect(dryGain);
  dryGain.connect(ctx.destination);
  wetGain.connect(ctx.destination);

  let settled = false;
  let resolveDone;
  let rejectDone;
  const done = new Promise((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });
  dry.onended = () => {
    if (settled) return;
    settled = true;
    resolveDone();
  };
  done.abort = (reason) => {
    if (settled) return;
    settled = true;
    try {
      dry.stop();
      wet.stop();
      lfo.stop();
    } catch {
      /* already stopped */
    }
    rejectDone(reason || 'stopped');
  };

  const stopAt = startAt + buffer.duration / rate + 0.06;
  lfo.start(startAt);
  dry.start(startAt);
  wet.start(startAt);
  dry.stop(stopAt);
  wet.stop(stopAt);
  lfo.stop(stopAt);
  done.startAt = startAt;
  done.rate = rate;
  return done;
}

function playHighPitchMic(ctx, buffer, trimTailSeconds = 0) {
  const rate = 1.22;
  const startAt = ctx.currentTime + 0.03;
  const playable = Math.max(0.1, buffer.duration - trimTailSeconds);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 90;

  const bright = ctx.createBiquadFilter();
  bright.type = 'highshelf';
  bright.frequency.value = 2200;
  bright.gain.value = 2.5;

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.ratio.value = 3.5;

  source.connect(highpass);
  highpass.connect(bright);
  bright.connect(comp);
  comp.connect(ctx.destination);

  let settled = false;
  let resolveDone;
  let rejectDone;
  const done = new Promise((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });
  source.onended = () => {
    if (settled) return;
    settled = true;
    resolveDone();
  };
  done.abort = (reason) => {
    if (settled) return;
    settled = true;
    try {
      source.stop();
    } catch {
      /* already stopped */
    }
    rejectDone(reason || 'stopped');
  };

  source.start(startAt, 0, playable);
  return done;
}

function joinSpoken(words, count) {
  let text = '';
  for (let i = 0; i < count; i += 1) {
    const token = words[i].text;
    if (!text) text = token;
    else if (/^[,.;:!?]/.test(token)) text += token;
    else text += ` ${token}`;
  }
  return text;
}

function estimatedWords(line, duration) {
  const parts = line.split(/\s+/).filter(Boolean);
  const step = duration / Math.max(parts.length, 1);
  return parts.map((text, index) => ({ time: index * step, text }));
}

const HEY_XENO_RE = /\bhey[,\s]+(?:xeno|zeno|xino|seno|ceno|xeeno|zeeno|sino)\b/i;
const INITIATE_RE = /\binitiate\b/i;
const CANCEL_XENO_RE = /\bcancel[,\s]+(?:xeno|zeno|xino|seno|ceno|xeeno|zeeno|sino)\b/i;

function normalizeTriggerOption(options, primary) {
  if (HEY_XENO_RE.test(primary) || INITIATE_RE.test(primary) || CANCEL_XENO_RE.test(primary)) {
    return primary;
  }
  for (const opt of options) {
    if (HEY_XENO_RE.test(opt) || INITIATE_RE.test(opt) || CANCEL_XENO_RE.test(opt)) {
      return opt;
    }
  }
  return primary;
}

export function setupVoice({ play, setSpeech, setSpeaking, setCaption, onAnswer, onImitation, onActivityChange, recall, getToken }) {
  const mic = document.getElementById('mic');
  const done = document.getElementById('done');
  const cancelListen = document.getElementById('cancel-listen');
  const imitateMicButton = document.getElementById('imitate-mic');
  const imitateButton = document.getElementById('imitate');
  const imitateBadge = document.getElementById('imitate-badge');
  const modeManualBtn = document.getElementById('mode-manual');
  const modeAutoBtn = document.getElementById('mode-auto');
  const voicePill = document.getElementById('voice-pill');
  const status = document.getElementById('voice-status');
  const askLabel = document.getElementById('ask-label');
  const micRecordSupported = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

  let recognition = null;
  let listening = false;
  let finishOnStop = false;
  let finalText = '';
  let interim = '';
  let heardParts = [];
  let interimOptions = [];
  let busy = false;
  let imitateMode = 'off'; // 'off' | 'mic' | 'bot'
  let voicing = false;
  let promoSpeaking = false;
  let lastVisitorActive = false;
  const promoAudioCache = new Map();

  let mediaRecorder = null;
  let mediaStream = null;
  let mediaChunks = [];
  let mediaDiscard = false;
  let mediaSubmitTrimTail = 0;

  let autoMode = false;
  let autoPhase = 'standby'; // 'standby' | 'capturing'
  let sessionFinal = '';
  let sessionInterim = '';
  let sessionFinalCount = 0;
  let sessionWakeMatched = false;
  let priorCaptured = '';
  let autoRestartTimer = null;
  let intentionalStop = false;
  let recognitionRunning = false;
  let hasNotice = false;

  async function authHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (typeof getToken === 'function') {
      const token = await getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  function handleAuthRedirect(statusCode) {
    if (statusCode === 401 || statusCode === 403) {
      window.location.replace(statusCode === 403 ? '/login?denied=1' : '/login');
      return true;
    }
    return false;
  }

  const isMicImitate = () => imitateMode === 'mic';
  const isBotImitate = () => imitateMode === 'bot';
  const isAnyImitate = () => imitateMode !== 'off';

  function promptText() {
    if (autoMode) {
      if (isMicImitate()) return 'Auto Mic Imitate · Say "Hey Xeno", speak, then say "Initiate".';
      if (isBotImitate()) return 'Auto Bot Imitate · Say "Hey Xeno", speak, then say "Initiate".';
      return 'Auto · Say "Hey Xeno" to ask, then "Initiate" to send.';
    }
    if (isMicImitate()) return 'Tap Ask, speak, then tap Done. I will repeat your voice higher-pitched.';
    if (isBotImitate()) return 'Tap Ask, speak, then tap Done. I will say it back in English, Tagalog, Cebuano, or Bisaya.';
    return 'Tap Ask and ask a printing question.';
  }

  function syncControls() {
    if (modeManualBtn) modeManualBtn.setAttribute('aria-pressed', autoMode ? 'false' : 'true');
    if (modeAutoBtn) modeAutoBtn.setAttribute('aria-pressed', autoMode ? 'true' : 'false');

    if (imitateMicButton) {
      imitateMicButton.disabled = !micRecordSupported;
      imitateMicButton.setAttribute('aria-pressed', isMicImitate() ? 'true' : 'false');
    }
    if (imitateButton) {
      imitateButton.disabled = !SpeechRecognition;
      imitateButton.setAttribute('aria-pressed', isBotImitate() ? 'true' : 'false');
    }
    if (imitateBadge) {
      imitateBadge.textContent = isMicImitate() ? 'Mic' : isBotImitate() ? 'Bot' : 'Off';
      imitateBadge.dataset.active = isAnyImitate() ? 'true' : 'false';
    }

    if (mic) {
      const canUseManual = isMicImitate() ? micRecordSupported : Boolean(SpeechRecognition);
      mic.disabled = !canUseManual || busy || autoMode;
      mic.setAttribute('aria-pressed', listening ? 'true' : 'false');
      mic.dataset.auto = autoMode ? 'true' : 'false';
      mic.setAttribute(
        'aria-label',
        autoMode
          ? (listening ? 'Listening in Auto mode' : 'Auto mode active')
          : (listening ? 'Stop or submit question' : 'Ask a question'),
      );
    }

    if (askLabel && !busy && !voicing) {
      if (listening) askLabel.textContent = 'Listening';
      else if (autoMode) askLabel.textContent = 'Auto';
      else askLabel.textContent = isAnyImitate() ? 'Imitate' : 'Ask';
    }

    if (done) {
      const showDone = !autoMode && listening;
      done.hidden = !showDone;
      done.disabled = !showDone || busy;
    }

    if (cancelListen) {
      const showCancel = listening || (!autoMode && hasNotice && !busy && !voicing);
      cancelListen.hidden = !showCancel;
      cancelListen.textContent = listening ? 'Cancel' : 'Dismiss';
    }

    if (voicePill) {
      const showPill = autoMode || listening || busy || (voicing && !promoSpeaking) || hasNotice;
      voicePill.hidden = !showPill;
    }

    const visitorActive = listening || busy || (voicing && !promoSpeaking);
    if (visitorActive !== lastVisitorActive) {
      lastVisitorActive = visitorActive;
      if (typeof onActivityChange === 'function') onActivityChange(visitorActive);
    }
  }

  function setStatus(text, options = {}) {
    status.textContent = text;
    if (typeof options.notice === 'boolean') {
      hasNotice = options.notice;
    }
    syncControls();
  }

  function setListening(on) {
    listening = on;
    syncControls();
  }

  function clearRestartTimer() {
    if (autoRestartTimer !== null) {
      window.clearTimeout(autoRestartTimer);
      autoRestartTimer = null;
    }
  }

  function resetSessionBuffers() {
    finalText = '';
    interim = '';
    heardParts = [];
    interimOptions = [];
    sessionFinal = '';
    sessionInterim = '';
    sessionFinalCount = 0;
    sessionWakeMatched = false;
  }

  function stopRecognitionNow() {
    clearRestartTimer();
    intentionalStop = true;
    if (recognitionRunning && recognition) {
      try {
        recognition.stop();
      } catch {
        /* ignore */
      }
    }
  }

  function stopMicRecording({ discard = false, trimTailSeconds = 0 } = {}) {
    mediaDiscard = discard;
    mediaSubmitTrimTail = trimTailSeconds;
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try {
        mediaRecorder.stop();
        return;
      } catch {
        /* ignore */
      }
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((track) => track.stop());
      mediaStream = null;
    }
  }

  async function startMicRecording() {
    if (!micRecordSupported) {
      throw new Error('unsupported');
    }
    stopMicRecording({ discard: true });
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    mediaStream = stream;
    const mimeTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    const mimeType = mimeTypes.find((type) => MediaRecorder.isTypeSupported?.(type)) || '';
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    mediaRecorder = recorder;
    mediaChunks = [];
    mediaDiscard = false;
    mediaSubmitTrimTail = 0;

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) mediaChunks.push(event.data);
    };

    recorder.onstop = () => {
      const activeStream = mediaStream;
      mediaStream = null;
      if (activeStream) activeStream.getTracks().forEach((track) => track.stop());
      const chunks = mediaChunks;
      mediaChunks = [];
      const shouldDiscard = mediaDiscard;
      mediaDiscard = false;
      const trimTail = mediaSubmitTrimTail;
      mediaSubmitTrimTail = 0;
      const type = recorder.mimeType || 'audio/webm';
      if (mediaRecorder === recorder) mediaRecorder = null;
      if (shouldDiscard) return;
      handleRecordedBlob(new Blob(chunks, { type }), trimTail);
    };

    recorder.start(200);
  }

  async function handleRecordedBlob(blob, trimTailSeconds = 0) {
    if (!blob || blob.size < 400) {
      setStatus(
        autoMode
          ? 'I didn\'t catch that. Say "Hey Xeno" to try again.'
          : "I didn't catch that. Tap Ask and try again.",
        { notice: true },
      );
      setCaption('Resting in the shop');
      play('idle');
      if (autoMode) resumeAutoIfNeeded();
      return;
    }
    try {
      const ctx = audioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const arrayBuffer = await blob.arrayBuffer();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      if (audioBuffer.duration - trimTailSeconds < 0.18) {
        setStatus(
          autoMode
            ? 'I didn\'t catch that. Say "Hey Xeno" to try again.'
            : "I didn't catch that. Tap Ask and try again.",
          { notice: true },
        );
        setCaption('Resting in the shop');
        play('idle');
        if (autoMode) resumeAutoIfNeeded();
        return;
      }
      await playRecordedImitation(ctx, audioBuffer, trimTailSeconds);
    } catch {
      setStatus('Could not play back the mic recording.', { notice: true });
      setCaption('Resting in the shop');
      play('idle');
      if (autoMode) resumeAutoIfNeeded();
    }
  }

  async function playRecordedImitation(ctx, buffer, trimTailSeconds = 0) {
    stopVoice();
    if (autoMode) stopRecognitionNow();
    setSpeaking(false);
    const generation = speakGeneration;
    voicing = true;
    promoSpeaking = false;
    syncControls();
    let completed = false;
    try {
      const playback = playHighPitchMic(ctx, buffer, trimTailSeconds);
      robotSpeech = playback;
      setSpeaking(true);
      setSpeech('Repeating your voice…');
      play('talking');
      setCaption('Imitating');
      await playback;
      if (generation !== speakGeneration || robotSpeech !== playback) return false;
      robotSpeech = null;
      setSpeaking(false);
      setCaption('Resting in the shop');
      setStatus(promptText(), { notice: false });
      play('idle');
      completed = true;
    } catch {
      if (generation !== speakGeneration) return false;
      robotSpeech = null;
      setSpeaking(false);
      setCaption('Resting in the shop');
      setStatus('Could not play back the mic recording.', { notice: true });
      play('idle');
    } finally {
      if (generation === speakGeneration) {
        voicing = false;
        syncControls();
        if (autoMode && !busy) {
          resumeAutoIfNeeded();
        }
      }
    }
    return completed;
  }

  function startAutoSession() {
    clearRestartTimer();
    if (!SpeechRecognition || !autoMode || busy || (voicing && !promoSpeaking)) return;
    if (recognitionRunning) return;

    resetSessionBuffers();
    intentionalStop = false;
    recognition.lang = isBotImitate() ? 'fil-PH' : 'en-US';
    recognition.continuous = true;
    recognition.maxAlternatives = 3;

    try {
      recognition.start();
      recognitionRunning = true;
    } catch {
      scheduleAutoStart(250);
    }
  }

  function scheduleAutoStart(delayMs = 200) {
    clearRestartTimer();
    if (!autoMode || busy || (voicing && !promoSpeaking)) return;
    autoRestartTimer = window.setTimeout(() => {
      autoRestartTimer = null;
      startAutoSession();
    }, delayMs);
  }

  function resumeAutoIfNeeded() {
    if (!autoMode || busy || (voicing && !promoSpeaking)) {
      syncControls();
      return;
    }
    autoPhase = 'standby';
    priorCaptured = '';
    setListening(false);
    setStatus(promptText(), { notice: false });
    scheduleAutoStart(250);
  }

  function cancelAutoCapture() {
    stopMicRecording({ discard: true });
    autoPhase = 'standby';
    priorCaptured = '';
    setListening(false);
    setSpeaking(false);
    stopThinkingSound();
    play('idle');
    setCaption('Resting in the shop');
    setStatus(promptText(), { notice: false });
    stopRecognitionNow();
    scheduleAutoStart(250);
  }

  loadThinkBuffer().catch(() => {});

  if (!SpeechRecognition) {
    if (modeAutoBtn) modeAutoBtn.disabled = true;
    setStatus('This browser cannot hear the mic. Use Chrome.', { notice: true });
    return;
  }

  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';

  function optionsOf(result) {
    const options = [];
    for (let j = 0; j < result.length; j += 1) options.push(result[j].transcript);
    return options;
  }

  function heardLine() {
    if (!isBotImitate()) return `${finalText}${interim}`.trim();
    const chunks = heardParts.map((options) => preferPhilippine(options));
    if (interimOptions.length) chunks.push(preferPhilippine(interimOptions));
    return chunks.join(' ').replace(/\s+/g, ' ').trim();
  }

  function currentAutoSessionText(raw) {
    if (sessionWakeMatched) {
      const m = raw.match(HEY_XENO_RE);
      if (m) return raw.slice(m.index + m[0].length).trim();
    }
    return raw;
  }

  recognition.onstart = () => {
    recognitionRunning = true;
  };

  recognition.onresult = (event) => {
    if (autoMode) {
      if (busy || (voicing && !promoSpeaking)) return;
      const interimList = [];
      for (let i = sessionFinalCount; i < event.results.length; i += 1) {
        const result = event.results[i];
        const options = optionsOf(result);
        const primary = isBotImitate() ? preferPhilippine(options) : (options[0] || '');
        const chosen = normalizeTriggerOption(options, primary);
        if (result.isFinal) {
          sessionFinal = `${sessionFinal} ${chosen}`.replace(/\s+/g, ' ').trim();
          sessionFinalCount = i + 1;
          if (autoPhase === 'standby' && sessionFinal.length > 240) {
            sessionFinal = sessionFinal.slice(-160);
          }
        } else if (chosen) {
          interimList.push(chosen);
        }
      }
      sessionInterim = interimList.join(' ').replace(/\s+/g, ' ').trim();
      const raw = `${sessionFinal} ${sessionInterim}`.replace(/\s+/g, ' ').trim();

      if (autoPhase === 'standby') {
        const wakeMatch = raw.match(HEY_XENO_RE);
        if (!wakeMatch) return;
        autoPhase = 'capturing';
        sessionWakeMatched = true;
        priorCaptured = '';
        hasNotice = false;
        stopVoice();
        voicing = false;
        promoSpeaking = false;
        stopThinkingSound();
        setSpeaking(false);
        setSpeech('');
        document.getElementById('more-menu')?.removeAttribute('open');
        setListening(true);
        play('thinking');
        setCaption('Listening');
        if (isMicImitate()) {
          startMicRecording().catch(() => {
            setStatus('The mic is blocked. Allow it in the browser and try again.', { notice: true });
          });
        }
      }

      if (autoPhase === 'capturing') {
        const sessionText = currentAutoSessionText(raw);
        const captured = `${priorCaptured} ${sessionText}`.replace(/\s+/g, ' ').trim();

        if (CANCEL_XENO_RE.test(captured)) {
          cancelAutoCapture();
          return;
        }

        const initiateMatch = captured.match(INITIATE_RE);
        if (initiateMatch) {
          const question = captured.slice(0, initiateMatch.index).trim();
          autoPhase = 'standby';
          priorCaptured = '';
          setListening(false);
          stopRecognitionNow();
          if (isMicImitate()) {
            stopMicRecording({ discard: false, trimTailSeconds: 0.65 });
          } else {
            submit(question);
          }
          return;
        }

        setStatus(captured || 'Listening… say "Initiate" when done.', { notice: false });
      }
      return;
    }

    interim = '';
    interimOptions = [];
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const options = optionsOf(result);
      if (result.isFinal) {
        heardParts.push(options);
        finalText += `${options[0] || ''} `;
      } else {
        interimOptions = options;
        interim += options[0] || '';
      }
    }
    const heard = heardLine();
    setStatus(heard || 'Listening…', { notice: false });
  };

  recognition.onerror = (event) => {
    if (event.error === 'aborted' || event.error === 'no-speech') return;
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      autoMode = false;
      autoPhase = 'standby';
      priorCaptured = '';
      clearRestartTimer();
      intentionalStop = true;
      setListening(false);
      finishOnStop = false;
      stopThinkingSound();
      play('idle');
      setCaption('Resting in the shop');
      setStatus('The mic is blocked. Allow it in the browser and try again.', { notice: true });
      return;
    }
    if (autoMode) {
      return;
    }
    setStatus('The mic dropped out. Tap Ask and try again.', { notice: true });
    setListening(false);
    finishOnStop = false;
    stopThinkingSound();
    play('idle');
    setCaption('Resting in the shop');
  };

  recognition.onend = () => {
    recognitionRunning = false;

    if (autoMode) {
      if (intentionalStop || busy || (voicing && !promoSpeaking)) return;
      if (autoPhase === 'capturing') {
        const raw = `${sessionFinal} ${sessionInterim}`.replace(/\s+/g, ' ').trim();
        const sessionText = currentAutoSessionText(raw);
        priorCaptured = `${priorCaptured} ${sessionText}`.replace(/\s+/g, ' ').trim();
        sessionWakeMatched = false;
      }
      scheduleAutoStart(200);
      return;
    }

    if (listening && !finishOnStop) {
      try {
        recognition.start();
        recognitionRunning = true;
      } catch {
        setListening(false);
      }
      return;
    }
    const heard = heardLine();
    setListening(false);
    if (finishOnStop) {
      finishOnStop = false;
      submit(heard);
    }
  };

  function setMode(nextAuto) {
    if (autoMode === nextAuto) return;
    audioContext();
    autoMode = nextAuto;
    autoPhase = 'standby';
    priorCaptured = '';
    finishOnStop = false;
    hasNotice = false;
    document.getElementById('more-menu')?.removeAttribute('open');

    if (autoMode) {
      if (listening) {
        stopMicRecording({ discard: true });
        setListening(false);
      }
      stopVoice();
      stopThinkingSound();
      setSpeaking(false);
      setSpeech('');
      play('idle');
      setCaption('Resting in the shop');
      setStatus(promptText(), { notice: false });
      stopRecognitionNow();
      scheduleAutoStart(150);
    } else {
      stopMicRecording({ discard: true });
      stopRecognitionNow();
      setListening(false);
      stopThinkingSound();
      if (!busy && !voicing) {
        play('idle');
        setCaption('Resting in the shop');
      }
      setStatus(promptText(), { notice: false });
    }
  }

  if (modeManualBtn) {
    modeManualBtn.addEventListener('click', () => setMode(false));
  }
  if (modeAutoBtn) {
    modeAutoBtn.addEventListener('click', () => setMode(true));
  }

  mic.addEventListener('click', () => {
    if (busy || autoMode) return;
    document.getElementById('more-menu')?.removeAttribute('open');
    if (isMicImitate()) {
      if (listening) {
        setListening(false);
        stopMicRecording({ discard: false });
        return;
      }
      stopVoice();
      stopThinkingSound();
      setSpeaking(false);
      audioContext();
      hasNotice = false;
      setSpeech('');
      setListening(true);
      setStatus('Recording your voice… tap Done when finished.', { notice: false });
      play('thinking');
      setCaption('Listening');
      startMicRecording().catch(() => {
        setListening(false);
        play('idle');
        setCaption('Resting in the shop');
        setStatus('The mic is blocked. Allow it in the browser and try again.', { notice: true });
      });
      return;
    }
    if (listening) {
      const heard = heardLine();
      if (heard) {
        audioContext();
        finishOnStop = true;
        intentionalStop = true;
        recognition.stop();
        return;
      }
      finishOnStop = false;
      intentionalStop = true;
      recognition.stop();
      setListening(false);
      setStatus(promptText(), { notice: false });
      setSpeaking(false);
      stopThinkingSound();
      play('idle');
      setCaption('Resting in the shop');
      return;
    }
    stopVoice();
    stopThinkingSound();
    setSpeaking(false);
    audioContext();
    resetSessionBuffers();
    finishOnStop = false;
    intentionalStop = false;
    hasNotice = false;
    setSpeech('');
    recognition.lang = isBotImitate() ? 'fil-PH' : 'en-US';
    recognition.continuous = !isBotImitate();
    recognition.maxAlternatives = isBotImitate() ? 3 : 1;
    try {
      recognition.start();
      recognitionRunning = true;
    } catch {
      setStatus('The mic is already starting. Give it a second.', { notice: true });
      return;
    }
    setListening(true);
    setStatus('Listening…', { notice: false });
    play('thinking');
    setCaption('Listening');
  });

  done.addEventListener('click', () => {
    if (!listening || busy || autoMode) return;
    audioContext();
    if (isMicImitate()) {
      setListening(false);
      stopMicRecording({ discard: false });
      return;
    }
    finishOnStop = true;
    intentionalStop = true;
    recognition.stop();
  });

  if (cancelListen) {
    cancelListen.addEventListener('click', () => {
      if (busy) return;
      if (autoMode && autoPhase === 'capturing') {
        cancelAutoCapture();
        return;
      }
      if (listening) {
        if (isMicImitate()) {
          setListening(false);
          stopMicRecording({ discard: true });
          setSpeaking(false);
          play('idle');
          setCaption('Resting in the shop');
          setStatus(promptText(), { notice: false });
          return;
        }
        finishOnStop = false;
        intentionalStop = true;
        recognition.stop();
        setListening(false);
        setSpeaking(false);
        stopThinkingSound();
        play('idle');
        setCaption('Resting in the shop');
      }
      setStatus(promptText(), { notice: false });
    });
  }

  function setImitateMode(nextMode) {
    if (busy || listening) return;
    imitateMode = imitateMode === nextMode ? 'off' : nextMode;
    syncControls();
    if (!listening && !voicing) setStatus(promptText(), { notice: false });
    if (autoMode && autoPhase === 'standby') {
      stopRecognitionNow();
      scheduleAutoStart(200);
    }
  }

  if (imitateMicButton) {
    imitateMicButton.addEventListener('click', () => setImitateMode('mic'));
  }
  imitateButton.addEventListener('click', () => setImitateMode('bot'));

  async function submit(text) {
    if (isBotImitate()) {
      if (!text) {
        setStatus(
          autoMode
            ? 'I didn\'t catch that. Say "Hey Xeno" to try again.'
            : "I didn't catch that. Tap Ask and try again.",
          { notice: true },
        );
        setCaption('Resting in the shop');
        stopThinkingSound();
        play('idle');
        if (autoMode) resumeAutoIfNeeded();
        return;
      }
      setStatus(text, { notice: false });
      if (typeof onImitation === 'function') onImitation(text);
      speak(text, { caption: 'Imitating', pace: 'slow' });
      return;
    }
    if (!text) {
      setStatus(
        autoMode
          ? 'I didn\'t catch that. Say "Hey Xeno" to try again.'
          : "I didn't catch that. Tap Ask and try again.",
        { notice: true },
      );
      setCaption('Resting in the shop');
      stopThinkingSound();
      play('idle');
      if (autoMode) resumeAutoIfNeeded();
      return;
    }
    const saved = typeof recall === 'function' ? recall(text) : '';
    if (saved) {
      setStatus(text, { notice: false });
      speak(saved);
      return;
    }
    busy = true;
    syncControls();
    setStatus(text, { notice: false });
    play('thinking');
    setCaption('Working that out');
    startThinkingSound();
    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ text }),
      });
      if (handleAuthRedirect(response.status)) return;
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'The shop could not answer.');
      if (payload.question && payload.answer && (payload.printing || payload.greeting)) {
        if (typeof onAnswer === 'function') onAnswer(text, payload.answer);
        speak(payload.answer);
        return;
      }
      setSpeech('');
      setCaption('Resting in the shop');
      setStatus('I only answer questions about printing.', { notice: true });
      stopThinkingSound();
      play('idle');
    } catch (error) {
      setSpeech('');
      setCaption('Resting in the shop');
      setStatus(error.message || 'Something went wrong.', { notice: true });
      stopThinkingSound();
      play('idle');
    } finally {
      busy = false;
      syncControls();
      if (autoMode && !voicing) {
        resumeAutoIfNeeded();
      }
    }
  }

  async function speak(answer, options = {}) {
    const isPromo = Boolean(options.promo);
    const captionText = options.caption || 'Answering';
    const pace = options.pace === 'slow' ? 'slow' : '';
    stopVoice();
    if (autoMode && !isPromo) stopRecognitionNow();
    setSpeaking(false);
    const generation = speakGeneration;
    const line = answer.replace(/\s+/g, ' ').trim();
    if (!line) {
      setSpeaking(false);
      setStatus(
        isBotImitate()
          ? "I didn't catch that. Try again."
          : 'I only answer questions about printing.',
        { notice: true },
      );
      stopThinkingSound();
      play('idle');
      setCaption('Resting in the shop');
      if (autoMode) resumeAutoIfNeeded();
      return;
    }
    voicing = true;
    promoSpeaking = isPromo;
    syncControls();
    if (!isPromo) {
      play('thinking');
      setCaption('Working that out');
      startThinkingSound();
    }
    let stopFollow = () => {};
    let completed = false;
    try {
      let buffer;
      let cues;
      const cacheKey = isPromo ? `${line}|${pace}` : '';
      const cached = cacheKey ? promoAudioCache.get(cacheKey) : null;
      if (cached) {
        buffer = cached.buffer;
        cues = cached.cues;
      } else {
        const response = await fetch('/api/speak', {
          method: 'POST',
          headers: await authHeaders(),
          body: JSON.stringify({ text: line, pace }),
        });
        if (handleAuthRedirect(response.status)) return;
        if (generation !== speakGeneration) {
          stopThinkingSound();
          return;
        }
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.audio) throw new Error('speaker');
        const binary = atob(payload.audio);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        if (generation !== speakGeneration) {
          stopThinkingSound();
          return;
        }
        const ctx = audioContext();
        buffer = await ctx.decodeAudioData(bytes.buffer);
        if (generation !== speakGeneration) {
          stopThinkingSound();
          return;
        }
        cues = Array.isArray(payload.words) && payload.words.length
          ? payload.words
          : estimatedWords(line, buffer.duration);
        if (cacheKey) promoAudioCache.set(cacheKey, { buffer, cues });
      }

      const ctx = audioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      stopThinkingSound();

      if (isPromo && ctx.state === 'suspended') {
        // Autoplay blocked before first user gesture: show timed speech bubble without hanging.
        setSpeaking(true);
        setSpeech('');
        play('talking');
        setCaption(captionText);
        const durationMs = Math.max(6000, Math.round(buffer.duration * 1000));
        const startedAt = performance.now();
        await new Promise((resolve) => {
          const timer = window.setInterval(() => {
            if (generation !== speakGeneration) {
              window.clearInterval(timer);
              resolve();
              return;
            }
            const elapsedSec = (performance.now() - startedAt) / 1000;
            let count = 0;
            while (count < cues.length && cues[count].time <= elapsedSec) count += 1;
            setSpeech(joinSpoken(cues, count) || line);
            if (performance.now() - startedAt >= durationMs) {
              window.clearInterval(timer);
              resolve();
            }
          }, 50);
          stopFollow = () => window.clearInterval(timer);
        });
        if (generation !== speakGeneration) return false;
        setSpeaking(false);
        setCaption('Resting in the shop');
        play('idle');
        completed = true;
        return true;
      }

      const playback = playKidRobot(ctx, buffer);
      robotSpeech = playback;
      setSpeaking(true);
      setSpeech('');
      play('talking');
      setCaption(captionText);
      let shown = '';
      const timer = window.setInterval(() => {
        if (generation !== speakGeneration) return;
        const heard = Math.max(0, (ctx.currentTime - playback.startAt) * playback.rate);
        let count = 0;
        while (count < cues.length && cues[count].time <= heard) count += 1;
        const text = joinSpoken(cues, count);
        if (text === shown) return;
        shown = text;
        setSpeech(text);
      }, 30);
      stopFollow = () => window.clearInterval(timer);
      try {
        await playback;
      } finally {
        stopFollow();
      }
      if (generation !== speakGeneration || robotSpeech !== playback) return;
      robotSpeech = null;
      setSpeaking(false);
      setCaption('Resting in the shop');
      if (!isPromo) setStatus(promptText(), { notice: false });
      play('idle');
      completed = true;
    } catch {
      if (generation !== speakGeneration) return;
      robotSpeech = null;
      stopFollow();
      setSpeaking(false);
      setCaption('Resting in the shop');
      if (!isPromo) {
        setStatus(isBotImitate() ? 'I heard you, but the speaker failed.' : 'I had the answer, but the speaker failed.', { notice: true });
      }
      stopThinkingSound();
      play('idle');
    } finally {
      if (generation === speakGeneration) {
        voicing = false;
        promoSpeaking = false;
        syncControls();
        if (autoMode && !busy) {
          resumeAutoIfNeeded();
        }
      }
    }
    return completed;
  }

  function unlockAudio() {
    audioContext();
  }
  document.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
  document.addEventListener('keydown', unlockAudio, { once: true, passive: true });

  syncControls();

  return {
    isAutoMode() {
      return autoMode;
    },
    isBusy() {
      return listening || busy || (voicing && !promoSpeaking);
    },
    stopPromo() {
      if (!promoSpeaking) return;
      stopVoice();
      setSpeaking(false);
      promoSpeaking = false;
      voicing = false;
      syncControls();
      if (!listening && !busy) {
        setCaption('Resting in the shop');
        play('idle');
      }
    },
    async sayPromo(text) {
      const line = String(text || '').trim();
      if (!line || busy || listening || voicing) return false;
      return speak(line, { caption: 'Answering', promo: true });
    },
    replay(answer) {
      const line = String(answer || '').trim();
      if (!line || busy) return;
      setStatus(line, { notice: false });
      speak(line);
    },
    replayImitation(line) {
      const text = String(line || '').trim();
      if (!text || busy) return;
      setStatus(text, { notice: false });
      speak(text, { caption: 'Imitating', pace: 'slow' });
    },
  };
}
