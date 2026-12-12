import { createClerkClient, verifyToken } from '@clerk/backend';
import path from 'node:path';
import { methodNotAllowed, sendJson } from './http.js';

const DEFAULT_ALLOWED_EMAILS = ['gridgo26@gmail.com'];
const USER_CACHE_TTL_MS = 15_000;

/**
 * Derive the Clerk Frontend API HTTPS origin from a Clerk publishable key
 * when CLERK_ISSUER is not explicitly provided.
 */
function issuerFromPublishableKey(publishableKey) {
  const raw = String(publishableKey || '').trim();
  const match = /^pk_(?:test|live)_(.+)$/.exec(raw);
  if (!match) return '';
  try {
    const decoded = Buffer.from(match[1], 'base64').toString('utf8').replace(/\$$/, '').trim();
    if (!decoded) return '';
    const url = new URL(`https://${decoded}`);
    return url.origin;
  } catch {
    return '';
  }
}

function parseAllowedEmails(env) {
  const raw = env.BOT_ALLOWED_EMAILS;
  if (raw == null) return new Set(DEFAULT_ALLOWED_EMAILS);
  return new Set(
    String(raw)
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
  );
}

function parseAuthorizedParties(env) {
  return String(env.CLERK_AUTHORIZED_PARTIES || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

/**
 * Resolve the Clerk user's primary email only when Clerk marks it verified.
 */
export function verifiedPrimaryEmail(clerkUser) {
  const emails = Array.isArray(clerkUser?.emailAddresses) ? clerkUser.emailAddresses : [];
  const primary =
    clerkUser?.primaryEmailAddress ||
    emails.find((entry) => entry && entry.id === clerkUser?.primaryEmailAddressId);
  if (primary?.verification?.status !== 'verified') return '';
  return String(primary.emailAddress || '').trim().toLowerCase();
}

export function normalizePathname(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl || '/', 'http://localhost');
  } catch {
    return null;
  }
  let decoded;
  try {
    decoded = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const normalized = path.posix.normalize(decoded.replace(/\\/g, '/'));
  return normalized.startsWith('/') ? normalized : `/${normalized}`;
}

function parseCookies(cookieHeader) {
  const cookies = new Map();
  const raw = String(cookieHeader || '');
  if (!raw) return cookies;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!name) continue;
    try {
      cookies.set(name, decodeURIComponent(value));
    } catch {
      cookies.set(name, value);
    }
  }
  return cookies;
}

function extractRequestToken(req) {
  const auth = String(req.headers?.authorization || '');
  const bearer = /^Bearer\s+(.+)$/i.exec(auth);
  if (bearer && bearer[1].trim()) {
    return bearer[1].trim();
  }
  const cookies = parseCookies(req.headers?.cookie);
  const direct = cookies.get('__session');
  if (direct) return direct;
  for (const [name, value] of cookies.entries()) {
    if (name.startsWith('__session_') && value) return value;
  }
  return '';
}

function requestOriginAllowed(azp, req, extraParties) {
  if (!azp) return true;
  if (extraParties.includes(azp)) return true;
  const hosts = [
    String(req.headers?.host || '').trim(),
    String(req.headers?.['x-forwarded-host'] || '').split(',')[0].trim(),
  ].filter(Boolean);
  for (const host of hosts) {
    if (azp === `http://${host}` || azp === `https://${host}`) return true;
  }
  return false;
}

export function createAuthGate(env = process.env) {
  const secretKey = String(env.CLERK_SECRET_KEY || '').trim();
  const publishableKey = String(env.VITE_CLERK_PUBLISHABLE_KEY || '').trim();
  const issuer = String(env.CLERK_ISSUER || '').trim().replace(/\/+$/, '') || issuerFromPublishableKey(publishableKey);
  const jwtKey = String(env.CLERK_JWT_KEY || '').trim();
  const apiUrl = String(env.CLERK_API_URL || '').trim();
  const allowedEmails = parseAllowedEmails(env);
  const extraParties = parseAuthorizedParties(env);

  const configured = Boolean(secretKey && publishableKey && issuer && allowedEmails.size > 0);
  const clerkClient = configured
    ? createClerkClient({
        secretKey,
        ...(apiUrl ? { apiUrl } : {}),
        telemetry: { disabled: true },
      })
    : null;

  const userCache = new Map();

  async function resolveVerifiedUser(userId, sessionId, bypassCache) {
    const cacheKey = `${userId}:${sessionId || ''}`;
    const now = Date.now();
    if (!bypassCache) {
      const cached = userCache.get(cacheKey);
      if (cached && cached.expiresAt > now) {
        return cached.result;
      }
    }
    const clerkUser = await clerkClient.users.getUser(userId);
    const result = {
      banned: Boolean(clerkUser?.banned),
      locked: Boolean(clerkUser?.locked),
      email: verifiedPrimaryEmail(clerkUser),
    };
    userCache.set(cacheKey, { result, expiresAt: now + USER_CACHE_TTL_MS });
    return result;
  }

  async function authenticateRequest(req, { bypassCache = false } = {}) {
    if (!configured) {
      return {
        ok: false,
        status: 503,
        error: 'auth_unconfigured',
        message: 'Clerk authentication is not configured.',
      };
    }

    const token = extractRequestToken(req);
    if (!token) {
      return {
        ok: false,
        status: 401,
        error: 'unauthorized',
        message: 'Sign in with Clerk to access GRIDGO Bot.',
      };
    }

    let claims;
    try {
      claims = await verifyToken(token, {
        secretKey,
        ...(jwtKey ? { jwtKey } : {}),
      });
    } catch {
      return {
        ok: false,
        status: 401,
        error: 'unauthorized',
        message: 'Your session expired or is invalid. Sign in again.',
      };
    }

    if (!claims?.sub || claims.iss !== issuer || !requestOriginAllowed(claims.azp, req, extraParties)) {
      return {
        ok: false,
        status: 401,
        error: 'unauthorized',
        message: 'Sign in with Clerk to access GRIDGO Bot.',
      };
    }

    let userInfo;
    try {
      userInfo = await resolveVerifiedUser(claims.sub, claims.sid, bypassCache);
    } catch {
      return {
        ok: false,
        status: 503,
        error: 'clerk_unavailable',
        message: 'Could not verify your Clerk account.',
      };
    }

    if (userInfo.banned || userInfo.locked) {
      return {
        ok: false,
        status: 403,
        error: 'forbidden',
        email: userInfo.email,
        message: 'This account is not permitted to access GRIDGO Bot.',
      };
    }

    if (!userInfo.email || !allowedEmails.has(userInfo.email)) {
      return {
        ok: false,
        status: 403,
        error: 'forbidden',
        email: userInfo.email,
        message: 'Access is restricted to the authorized GRIDGO account.',
      };
    }

    return {
      ok: true,
      userId: claims.sub,
      email: userInfo.email,
    };
  }

  return {
    configured,
    allowedEmails,
    authenticateRequest,
  };
}

export async function requireAuthenticatedRequest(req, res, authGate) {
  if (req.gridgoAuth?.ok) return req.gridgoAuth;
  const auth = await authGate.authenticateRequest(req);
  if (!auth.ok) {
    sendJson(res, auth.status, {
      error: auth.error,
      message: auth.message,
      ...(auth.email ? { email: auth.email } : {}),
    });
    return null;
  }
  req.gridgoAuth = auth;
  return auth;
}

export async function handleAuthMe(req, res, authGate) {
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    methodNotAllowed(res, 'GET, HEAD');
    return;
  }
  const auth = await authGate.authenticateRequest(req, { bypassCache: true });
  if (!auth.ok) {
    sendJson(res, auth.status, {
      error: auth.error,
      message: auth.message,
      ...(auth.email ? { email: auth.email } : {}),
    });
    return;
  }
  sendJson(res, 200, { ok: true, email: auth.email });
}
