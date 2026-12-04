import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { greetingAnswer } from './src/greetings.js';

function saveGlbPlugin() {
  return {
    name: 'save-glb',
    configureServer(server) {
      server.middlewares.use('/__save-glb', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('POST only');
          return;
        }
        const chunks = [];
        let size = 0;
        req.on('data', (chunk) => {
          size += chunk.length;
          if (size > 40 * 1024 * 1024) {
            res.statusCode = 413;
            res.end();
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on('end', () => {
          const file = path.resolve('public/gridgo-bot.glb');
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, Buffer.concat(chunks));
          res.setHeader('content-type', 'text/plain');
          res.end('saved');
        });
      });
    },
  };
}

const CLIENT_CONTEXT_PATH = path.resolve('gridgo-client-context.md');

function askPrompt() {
  let context = '';
  try {
    context = fs.readFileSync(CLIENT_CONTEXT_PATH, 'utf8').trim();
  } catch {
    context = '';
  }
  return `You are GRIDGO, a person who works the counter at a print shop. Speak the way a helpful human would: warm, brief, and plain. Use contractions. No markdown, no bullet lists, no headings, and do not mention that you are a model or an assistant.

Read the customer's message and decide both of these:
- question: true only if they are asking for information, advice, or an explanation.
- printing: true only if that question is about printing of any kind, or about ordering and using the GRIDGO client app. Printing includes 3D printing, screen, digital, offset, large format, sublimation, DTF, DTG, letterpress, risograph, photo printing, print files, paper, ink, color, finishing, and print-shop jobs. Ordering includes Express, catalog orders, quotes, samples, payment for a print, pickup, delivery, tracking, vouchers on an order, and the print features described in the client notes. Anything else is false.

Reply with JSON only, in this shape:
{"question":false,"printing":false,"answer":""}

When question and printing are both true, answer is what you would say out loud: one to three natural sentences. Use the client notes when the question is about GRIDGO. If the notes do not say it, do not invent a price, a shop, a code, or an account detail. Otherwise answer is an empty string.

Client notes:
${context}`;
}

function askPlugin(env) {
  return {
    name: 'ask-nemotron',
    configureServer(server) {
      server.middlewares.use('/api/ask', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('POST only');
          return;
        }
        const chunks = [];
        let size = 0;
        req.on('data', (chunk) => {
          size += chunk.length;
          if (size > 64 * 1024) {
            res.statusCode = 413;
            res.end();
            req.destroy();
          } else {
            chunks.push(chunk);
          }
        });
        req.on('end', async () => {
          if (res.writableEnded) return;
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            const text = String(body.text || '').trim().slice(0, 2000);
            if (!text) {
              res.statusCode = 400;
              res.setHeader('content-type', 'application/json');
              res.end(JSON.stringify({ error: 'Say something first.' }));
              return;
            }
            const greeting = greetingAnswer(text);
            if (greeting) {
              res.setHeader('content-type', 'application/json');
              res.setHeader('cache-control', 'no-store');
              res.end(JSON.stringify({ question: true, printing: false, greeting: true, answer: greeting }));
              return;
            }
            const model = env.NEMOTRON_MODEL || 'nvidia/nemotron-3.5-lightning';
            const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
                'Content-Type': 'application/json',
                'HTTP-Referer': 'http://localhost:5178',
                'X-Title': 'GRIDGO Bot',
              },
              body: JSON.stringify({
                model,
                temperature: 0.7,
                messages: [
                  { role: 'system', content: askPrompt() },
                  { role: 'user', content: text },
                ],
              }),
              signal: AbortSignal.timeout(45000),
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
              const message = payload?.error?.message || 'The print shop could not think that through.';
              res.statusCode = 502;
              res.setHeader('content-type', 'application/json');
              res.end(JSON.stringify({ error: message }));
              return;
            }
            const content = payload?.choices?.[0]?.message?.content || '';
            const decision = readDecision(content);
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(decision));
          } catch (error) {
            res.statusCode = 500;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ error: error.message || 'Request failed.' }));
          }
        });
      });
    },
  };
}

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
    throw error;
  }
}

function speakPlugin() {
  return {
    name: 'kid-voice',
    configureServer(server) {
      server.middlewares.use('/api/speak', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('POST only');
          return;
        }
        const chunks = [];
        let size = 0;
        req.on('data', (chunk) => {
          size += chunk.length;
          if (size > 16 * 1024) {
            res.statusCode = 413;
            res.end();
            req.destroy();
          } else {
            chunks.push(chunk);
          }
        });
        req.on('end', async () => {
          if (res.writableEnded) return;
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            const raw = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 500);
            const text = escapeXml(raw);
            if (!text) {
              res.statusCode = 400;
              res.end();
              return;
            }
            const pace = body.pace === 'slow' ? 'slow' : '';
            const { audio, words } = await synthesizeKid(text, pace);
            res.setHeader('content-type', 'application/json');
            res.setHeader('cache-control', 'no-store');
            res.end(JSON.stringify({ audio: audio.toString('base64'), words }));
          } catch {
            res.statusCode = 502;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ error: 'The speaker could not start.' }));
          }
        });
      });
    },
  };
}

function readDecision(content) {
  const trimmed = String(content).trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  let parsed = null;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        parsed = JSON.parse(match[0]);
      } catch {
        parsed = null;
      }
    }
  }
  const question = Boolean(parsed?.question);
  const printing = Boolean(parsed?.printing);
  const answer = question && printing ? String(parsed?.answer || '').trim() : '';
  return { question, printing, answer };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    server: { port: 5178, strictPort: true },
    plugins: [saveGlbPlugin(), askPlugin(env), speakPlugin()],
  };
});
