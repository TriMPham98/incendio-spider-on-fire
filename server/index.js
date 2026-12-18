import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createMultiplayerRoom, DEFAULT_MAX_PLAYERS } from './multiplayer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3001);
const MAX_PLAYERS = Math.max(1, Number(process.env.MAX_PLAYERS || DEFAULT_MAX_PLAYERS));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

function getLanAddresses() {
  const nets = os.networkInterfaces();
  const addrs = [];
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        addrs.push(net.address);
      }
    }
  }
  return addrs;
}

export function startServer({ host = HOST, port = PORT, maxPlayers = MAX_PLAYERS, quiet = false } = {}) {
  const room = createMultiplayerRoom({ maxPlayers, quiet });

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (url.pathname === '/api/status') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(room.getStatus()));
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    if (!fs.existsSync(DIST_DIR)) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(
        'Incendio multiplayer WebSocket server is running on /ws.\n' +
        'Run "npm run build" to also serve the game here, or use "npm run dev" for live dev.',
      );
      return;
    }

    let reqPath = decodeURIComponent(url.pathname);
    if (reqPath === '/') reqPath = '/index.html';

    const filePath = path.resolve(DIST_DIR, `.${reqPath}`);
    if (!filePath.startsWith(DIST_DIR + path.sep) && filePath !== DIST_DIR) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    fs.stat(filePath, (err, stats) => {
      if (err || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const cacheControl = ext === '.html'
        ? 'no-cache, no-store, must-revalidate'
        : reqPath.startsWith('/assets/')
          ? 'public, max-age=31536000, immutable'
          : 'no-cache';
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Length': stats.size,
        'Cache-Control': cacheControl,
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(filePath).pipe(res);
    });
  });

  const attachment = room.attach(server, { path: '/ws' });

  const ready = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      if (!quiet) {
        console.log('');
        console.log(`  Incendio Local Multiplayer Server (max ${maxPlayers} players)`);
        console.log(`  Local:     http://localhost:${actualPort}`);
        const lan = getLanAddresses();
        for (const ip of lan) {
          console.log(`  LAN:       http://${ip}:${actualPort}`);
        }
        console.log(`  WebSocket: ws://localhost:${actualPort}/ws`);
        console.log(`  Status:    http://localhost:${actualPort}/api/status`);
        console.log('');
      }
      resolve({ server, room, port: actualPort, close });
    });
  });

  function close() {
    attachment.close();
    return new Promise((resolve) => server.close(() => resolve()));
  }

  return ready;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  startServer().then(({ close }) => {
    const shutdown = () => {
      close().then(() => process.exit(0));
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }).catch((err) => {
    console.error('[incendio-mp] Failed to start server:', err);
    process.exit(1);
  });
}
