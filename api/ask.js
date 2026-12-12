import { createAuthGate } from '../server/auth.js';
import { handleAsk } from '../server/ask.js';

const authGate = createAuthGate(process.env);

export default async function handler(req, res) {
  await handleAsk(req, res, { authGate, env: process.env });
}
