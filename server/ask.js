import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { greetingAnswer } from '../src/greetings.js';
import { requireAuthenticatedRequest } from './auth.js';
import { methodNotAllowed, readJsonBody, requestReferer, sendJson } from './http.js';

const MODULE_CONTEXT_PATH = fileURLToPath(new URL('../gridgo-client-context.md', import.meta.url));
const CWD_CONTEXT_PATH = path.resolve('gridgo-client-context.md');

function loadClientContext() {
  for (const candidate of [MODULE_CONTEXT_PATH, CWD_CONTEXT_PATH]) {
    try {
      return fs.readFileSync(candidate, 'utf8').trim();
    } catch {
      /* try next location */
    }
  }
  return '';
}

function askPrompt() {
  const context = loadClientContext();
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

export function readDecision(content) {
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

export async function handleAsk(req, res, { authGate, env = process.env }) {
  const auth = await requireAuthenticatedRequest(req, res, authGate);
  if (!auth) return;

  if (req.method !== 'POST') {
    methodNotAllowed(res, 'POST');
    return;
  }

  let body;
  try {
    body = await readJsonBody(req, { maxBytes: 64 * 1024 });
  } catch (error) {
    sendJson(res, error?.status || 400, { error: error?.message || 'Invalid request body.' });
    return;
  }

  const text = String(body.text || '').trim().slice(0, 2000);
  if (!text) {
    sendJson(res, 400, { error: 'Say something first.' });
    return;
  }

  const greeting = greetingAnswer(text);
  if (greeting) {
    sendJson(res, 200, { question: true, printing: false, greeting: true, answer: greeting });
    return;
  }

  const apiKey = String(env.OPENROUTER_API_KEY || '').trim();
  if (!apiKey) {
    sendJson(res, 503, { error: 'OpenRouter API key is not configured.' });
    return;
  }

  try {
    const model = String(env.NEMOTRON_MODEL || '').trim() || 'nvidia/nemotron-3.5-lightning';
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': requestReferer(req),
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
      sendJson(res, 502, { error: message });
      return;
    }
    const content = payload?.choices?.[0]?.message?.content || '';
    const decision = readDecision(content);
    sendJson(res, 200, decision);
  } catch (error) {
    sendJson(res, 500, { error: error?.message || 'Request failed.' });
  }
}
