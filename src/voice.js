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

export function setupVoice({ play, setSpeech, setSpeaking, setCaption, onAnswer, onImitation, recall }) {
  const mic = document.getElementById('mic');
  const done = document.getElementById('done');
  const imitateButton = document.getElementById('imitate');
  const status = document.getElementById('voice-status');

  let recognition = null;
  let listening = false;
  let finishOnStop = false;
  let finalText = '';
  let interim = '';
  let heardParts = [];
  let interimOptions = [];
  let busy = false;
  let imitate = false;
  let voicing = false;

  function promptText() {
    return imitate
      ? 'Tap the mic, then Done. I will say it back in English, Tagalog, Cebuano, or Bisaya.'
      : 'Tap the mic and ask a printing question.';
  }

  function setStatus(text) {
    status.textContent = text;
  }

  function setListening(on) {
    listening = on;
    mic.setAttribute('aria-pressed', on ? 'true' : 'false');
    mic.textContent = on ? 'Listening' : 'Mic';
    done.disabled = !on || busy;
  }

  loadThinkBuffer().catch(() => {});

  if (!SpeechRecognition) {
    mic.disabled = true;
    setStatus('This browser cannot hear the mic. Use Chrome.');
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
    if (!imitate) return `${finalText}${interim}`.trim();
    const chunks = heardParts.map((options) => preferPhilippine(options));
    if (interimOptions.length) chunks.push(preferPhilippine(interimOptions));
    return chunks.join(' ').replace(/\s+/g, ' ').trim();
  }

  recognition.onresult = (event) => {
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
    setStatus(heard || 'Listening…');
  };

  recognition.onerror = (event) => {
    if (event.error === 'aborted' || event.error === 'no-speech') return;
    if (event.error === 'not-allowed') {
      setStatus('The mic is blocked. Allow it in the browser and try again.');
    } else {
      setStatus('The mic dropped out. Tap it and try again.');
    }
    setListening(false);
    finishOnStop = false;
    stopThinkingSound();
    play('idle');
  };

  recognition.onend = () => {
    if (listening && !finishOnStop) {
      try {
        recognition.start();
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

  mic.addEventListener('click', () => {
    if (busy) return;
    if (listening) {
      finishOnStop = false;
      recognition.stop();
      setListening(false);
      setStatus(promptText());
      setSpeaking(false);
      stopThinkingSound();
      play('idle');
      return;
    }
    stopVoice();
    stopThinkingSound();
    setSpeaking(false);
    audioContext();
    finalText = '';
    interim = '';
    heardParts = [];
    interimOptions = [];
    finishOnStop = false;
    setSpeech('');
    recognition.lang = imitate ? 'fil-PH' : 'en-US';
    recognition.continuous = !imitate;
    recognition.maxAlternatives = imitate ? 3 : 1;
    try {
      recognition.start();
    } catch {
      setStatus('The mic is already starting. Give it a second.');
      return;
    }
    setListening(true);
    setStatus('Listening…');
    play('thinking');
    setCaption('Listening');
  });

  done.addEventListener('click', () => {
    if (!listening || busy) return;
    audioContext();
    finishOnStop = true;
    recognition.stop();
  });

  imitateButton.addEventListener('click', () => {
    if (busy || listening) return;
    imitate = !imitate;
    imitateButton.setAttribute('aria-pressed', imitate ? 'true' : 'false');
    if (!listening && !voicing) setStatus(promptText());
  });

  async function submit(text) {
    if (imitate) {
      if (!text) {
        setStatus("I didn't catch that. Tap the mic and try again.");
        setCaption('Resting in the shop');
        stopThinkingSound();
        play('idle');
        return;
      }
      setStatus(text);
      if (typeof onImitation === 'function') onImitation(text);
      speak(text, { caption: 'Imitating', pace: 'slow' });
      return;
    }
    if (!text) {
      setStatus("I didn't catch that. Tap the mic and try again.");
      setCaption('Resting in the shop');
      stopThinkingSound();
      play('idle');
      return;
    }
    const saved = typeof recall === 'function' ? recall(text) : '';
    if (saved) {
      setStatus(text);
      speak(saved);
      return;
    }
    busy = true;
    mic.disabled = true;
    done.disabled = true;
    setStatus(text);
    play('thinking');
    setCaption('Working that out');
    startThinkingSound();
    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'The shop could not answer.');
      if (payload.question && payload.answer && (payload.printing || payload.greeting)) {
        if (typeof onAnswer === 'function') onAnswer(text, payload.answer);
        speak(payload.answer);
        return;
      }
      setSpeech('');
      setCaption('Resting in the shop');
      setStatus('I only answer questions about printing.');
      stopThinkingSound();
      play('idle');
    } catch (error) {
      setSpeech('');
      setCaption('Resting in the shop');
      setStatus(error.message || 'Something went wrong.');
      stopThinkingSound();
      play('idle');
    } finally {
      busy = false;
      mic.disabled = false;
      done.disabled = !listening;
    }
  }

  async function speak(answer, options = {}) {
    const caption = options.caption || 'Answering';
    const pace = options.pace === 'slow' ? 'slow' : '';
    stopVoice();
    setSpeaking(false);
    const generation = speakGeneration;
    const line = answer.replace(/\s+/g, ' ').trim();
    if (!line) {
      setSpeaking(false);
      setStatus(imitate ? "I didn't catch that. Tap the mic and try again." : 'I only answer questions about printing.');
      stopThinkingSound();
      play('idle');
      return;
    }
    voicing = true;
    play('thinking');
    setCaption('Working that out');
    startThinkingSound();
    let stopFollow = () => {};
    try {
      const response = await fetch('/api/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: line, pace }),
      });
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
      const buffer = await ctx.decodeAudioData(bytes.buffer);
      if (generation !== speakGeneration) {
        stopThinkingSound();
        return;
      }
      const cues = Array.isArray(payload.words) && payload.words.length
        ? payload.words
        : estimatedWords(line, buffer.duration);
      stopThinkingSound();
      const playback = playKidRobot(ctx, buffer);
      robotSpeech = playback;
      setSpeaking(true);
      setSpeech('');
      play('talking');
      setCaption(caption);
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
      setStatus(promptText());
      play('idle');
    } catch {
      if (generation !== speakGeneration) return;
      robotSpeech = null;
      stopFollow();
      setSpeaking(false);
      setCaption('Resting in the shop');
      setStatus(imitate ? 'I heard you, but the speaker failed.' : 'I had the answer, but the speaker failed.');
      stopThinkingSound();
      play('idle');
    } finally {
      if (generation === speakGeneration) voicing = false;
    }
  }

  return {
    replay(answer) {
      const line = String(answer || '').trim();
      if (!line || busy) return;
      setStatus(line);
      speak(line);
    },
    replayImitation(line) {
      const text = String(line || '').trim();
      if (!text || busy) return;
      setStatus(text);
      speak(text, { caption: 'Imitating', pace: 'slow' });
    },
  };
}
