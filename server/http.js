export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(payload));
}

export function methodNotAllowed(res, allowed) {
  res.statusCode = 405;
  res.setHeader('allow', allowed);
  res.setHeader('cache-control', 'no-store');
  res.end(`${allowed} only`);
}

export function requestReferer(req) {
  const origin = String(req.headers?.origin || '').trim();
  if (origin) return origin;
  const rawHost = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '').split(',')[0].trim();
  if (!rawHost) return 'http://localhost:5178';
  const rawProto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = rawProto || (rawHost.startsWith('localhost') || rawHost.startsWith('127.0.0.1') ? 'http' : 'https');
  return `${proto}://${rawHost}`;
}

class HttpBodyError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function readJsonBody(req, { maxBytes = 64 * 1024 } = {}) {
  if (req.body !== undefined) {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > maxBytes) throw new HttpBodyError(413, 'Payload too large.');
      const text = req.body.toString('utf8') || '{}';
      try {
        return JSON.parse(text);
      } catch {
        throw new HttpBodyError(400, 'Invalid JSON body.');
      }
    }
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > maxBytes) throw new HttpBodyError(413, 'Payload too large.');
      try {
        return JSON.parse(req.body || '{}');
      } catch {
        throw new HttpBodyError(400, 'Invalid JSON body.');
      }
    }
    if (req.body && typeof req.body === 'object') {
      if (Buffer.byteLength(JSON.stringify(req.body), 'utf8') > maxBytes) {
        throw new HttpBodyError(413, 'Payload too large.');
      }
      return req.body;
    }
    return {};
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        settled = true;
        req.destroy();
        reject(new HttpBodyError(413, 'Payload too large.'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8') || '{}';
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpBodyError(400, 'Invalid JSON body.'));
      }
    });
  });
}
