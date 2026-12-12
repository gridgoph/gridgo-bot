import { createAuthGate } from '../server/auth.js';
import { handleSpeak } from '../server/speak.js';

const authGate = createAuthGate(process.env);

export default async function handler(req, res) {
  await handleSpeak(req, res, { authGate });
}
