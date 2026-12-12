import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { createAuthGate, handleAuthMe, normalizePathname } from './server/auth.js';
import { handleAsk } from './server/ask.js';
import { methodNotAllowed, sendJson } from './server/http.js';
import { handleSpeak } from './server/speak.js';

function redirectTo(res, location) {
  res.statusCode = 302;
  res.setHeader('location', location);
  res.setHeader('cache-control', 'no-store');
  res.end();
}

function acceptsHtml(req) {
  return String(req.headers?.accept || '').includes('text/html');
}

function collectLoginAssetsFromManifest(distDir) {
  const allowed = new Set();
  const manifestPath = path.join(distDir, '.vite', 'manifest.json');
  if (!fs.existsSync(manifestPath)) return allowed;
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    return allowed;
  }
  const visited = new Set();
  function walk(key) {
    if (!key || visited.has(key)) return;
    visited.add(key);
    const entry = manifest[key];
    if (!entry) return;
    if (entry.file) allowed.add(`/${entry.file.replace(/^\/+/, '')}`);
    for (const css of entry.css || []) allowed.add(`/${css.replace(/^\/+/, '')}`);
    for (const asset of entry.assets || []) allowed.add(`/${asset.replace(/^\/+/, '')}`);
    for (const imp of entry.imports || []) walk(imp);
    for (const dyn of entry.dynamicImports || []) walk(dyn);
  }
  walk('login.html');
  return allowed;
}

function isPublicDevLoginAsset(pathname) {
  if (pathname === '/src/login.js' || pathname === '/src/login.css') return true;
  if (pathname === '/@vite/client' || pathname === '/@vite/env' || pathname === '/__vite_ping') return true;
  if (pathname.startsWith('/node_modules/vite/dist/client/')) return true;
  if (pathname === '/favicon.ico') return true;
  if (pathname.startsWith('/node_modules/@clerk/')) return true;
  if (pathname.startsWith('/node_modules/.vite/deps/') && !/three|msedge/i.test(pathname)) return true;
  return false;
}

function authPlugin(authGate) {
  function createMiddleware({ isPreview, previewAssets = new Set() }) {
    return async (req, res, next) => {
      const pathname = normalizePathname(req.url);
      if (!pathname) {
        sendJson(res, 400, { error: 'bad_request', message: 'Invalid request path.' });
        return;
      }

      const method = req.method || 'GET';
      const isRead = method === 'GET' || method === 'HEAD';
      const parsedUrl = new URL(req.url || '/', 'http://localhost');

      if (pathname === '/api/auth/me') {
        await handleAuthMe(req, res, authGate);
        return;
      }

      const isLoginRoute = pathname === '/login' || pathname === '/login/' || pathname === '/login.html';
      if (isRead && isLoginRoute) {
        const auth = await authGate.authenticateRequest(req);
        if (auth.ok) {
          redirectTo(res, '/');
          return;
        }
        res.setHeader('cache-control', 'no-store');
        req.url = `/login.html${parsedUrl.search}`;
        next();
        return;
      }

      if (isRead) {
        if (!isPreview && isPublicDevLoginAsset(pathname)) {
          next();
          return;
        }
        if (isPreview && (pathname === '/favicon.ico' || previewAssets.has(pathname))) {
          next();
          return;
        }
      }

      const auth = await authGate.authenticateRequest(req);
      if (!auth.ok) {
        if (isRead && acceptsHtml(req)) {
          redirectTo(res, auth.status === 403 ? '/login?denied=1' : '/login');
          return;
        }
        sendJson(res, auth.status, { error: auth.error, message: auth.message });
        return;
      }

      req.gridgoAuth = auth;
      if (isRead && (pathname === '/' || pathname === '/index.html')) {
        res.setHeader('cache-control', 'no-store');
      }
      next();
    };
  }

  return {
    name: 'gridgo-clerk-auth',
    configureServer(server) {
      server.middlewares.use(createMiddleware({ isPreview: false }));
    },
    configurePreviewServer(server) {
      const distDir = path.resolve('dist');
      const previewAssets = collectLoginAssetsFromManifest(distDir);
      server.middlewares.use(createMiddleware({ isPreview: true, previewAssets }));
    },
  };
}

function registerSaveGlb(middlewares) {
  middlewares.use('/__save-glb', (req, res) => {
    if (!req.gridgoAuth?.ok) {
      sendJson(res, 401, { error: 'unauthorized', message: 'Authentication required.' });
      return;
    }
    if (req.method !== 'POST') {
      methodNotAllowed(res, 'POST');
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
}

function saveGlbPlugin() {
  return {
    name: 'save-glb',
    configureServer(server) {
      registerSaveGlb(server.middlewares);
    },
    configurePreviewServer(server) {
      registerSaveGlb(server.middlewares);
    },
  };
}

function apiPlugin(authGate, env) {
  function register(middlewares) {
    middlewares.use('/api/ask', (req, res) => {
      void handleAsk(req, res, { authGate, env });
    });
    middlewares.use('/api/speak', (req, res) => {
      void handleSpeak(req, res, { authGate });
    });
  }

  return {
    name: 'gridgo-api',
    configureServer(server) {
      register(server.middlewares);
    },
    configurePreviewServer(server) {
      register(server.middlewares);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const authGate = createAuthGate(env);
  return {
    server: { port: 5178, strictPort: true },
    preview: { port: 5178, strictPort: true },
    optimizeDeps: {
      include: ['@clerk/clerk-js', '@clerk/ui', 'react', 'react-dom'],
    },
    build: {
      manifest: true,
      rollupOptions: {
        input: {
          main: path.resolve('index.html'),
          login: path.resolve('login.html'),
        },
      },
    },
    plugins: [authPlugin(authGate), saveGlbPlugin(), apiPlugin(authGate, env)],
  };
});
