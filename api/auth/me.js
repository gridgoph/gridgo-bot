import { createAuthGate, handleAuthMe } from '../../server/auth.js';

const authGate = createAuthGate(process.env);

export default async function handler(req, res) {
  await handleAuthMe(req, res, authGate);
}
