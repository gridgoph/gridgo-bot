import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { requireAuthenticatedRequest } from './auth.js';
import { methodNotAllowed, readJsonBody, sendJson } from './http.js';

const speakers = new Map();

function speechVoice(pace) {
  if (pace === 'slow') return { name: 'en-US-AnaNeural', pitch: '+8%', rate: '-8%' };
  return { name: 'en-US-AnaNeural', pitch: '+8%', rate: '+4%' };
}

function getSpeaker(voiceName) {
  let slot = speakers.get(voiceName);
  if (!slot) {
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 12000, synthesisTimeoutMs: 20000 });
    slot = {
      tts,
      ready: tts
        .setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, {
          wordBoundaryEnabled: true,
        })
        .catch((error) => {
          speakers.delete(voiceName);
          throw error;
        }),
    };
    speakers.set(voiceName, slot);
  }
  return slot.ready.then(() => slot.tts);
}

function escapeXml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function readAudio(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

function readWords(stream) {
  if (!stream) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('error', reject);
    stream.on('close', () => {
      const words = [];
      for (const chunk of chunks) {
        let parsed = null;
        try {
          parsed = JSON.parse(chunk.toString());
        } catch {
          parsed = null;
        }
        for (const item of parsed?.Metadata || []) {
          if (item.Type !== 'WordBoundary') continue;
          const text = item.Data?.text?.Text;
          const offset = Number(item.Data?.Offset);
          if (!text || !Number.isFinite(offset)) continue;
          words.push({ time: offset / 10000000, text });
        }
      }
      resolve(words);
    });
  });
}

async function synthesizeKid(text, pace) {
  const choice = speechVoice(pace);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const hadCached = speakers.has(choice.name);
    const tts = await getSpeaker(choice.name);
    try {
      const { audioStream, metadataStream } = tts.toStream(text, { pitch: choice.pitch, rate: choice.rate });
      const [audio, words] = await Promise.all([
        readAudio(audioStream),
        readWords(metadataStream).catch(() => []),
      ]);
      if (!audio.length) throw new Error('No audio');
      return { audio, words };
    } catch (error) {
      try { tts.close(); } catch { /* reconnect next time */ }
      speakers.delete(choice.name);
      if (!hadCached || attempt > 0) throw error;
    }
  }
  throw new Error('No audio');
}

export async function handleSpeak(req, res, { authGate }) {
  const auth = await requireAuthenticatedRequest(req, res, authGate);
  if (!auth) return;

  if (req.method !== 'POST') {
    methodNotAllowed(res, 'POST');
    return;
  }

  let body;
  try {
    body = await readJsonBody(req, { maxBytes: 16 * 1024 });
  } catch (error) {
    sendJson(res, error?.status || 400, { error: error?.message || 'Invalid request body.' });
    return;
  }

  const raw = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  const text = escapeXml(raw);
  if (!text) {
    res.statusCode = 400;
    res.end();
    return;
  }

  try {
    const pace = body.pace === 'slow' ? 'slow' : '';
    const { audio, words } = await synthesizeKid(text, pace);
    sendJson(res, 200, { audio: audio.toString('base64'), words });
  } catch {
    sendJson(res, 502, { error: 'The speaker could not start.' });
  }
}
