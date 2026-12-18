import { defineConfig } from 'vite';
import { createMultiplayerRoom, DEFAULT_MAX_PLAYERS } from './server/multiplayer.js';

function incendioMultiplayerPlugin() {
  const maxPlayers = Math.max(1, Number(process.env.MAX_PLAYERS || DEFAULT_MAX_PLAYERS));
  return {
    name: 'incendio-local-multiplayer',
    configureServer(server) {
      const room = createMultiplayerRoom({ maxPlayers });

      server.middlewares.use('/api/status', (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(room.getStatus()));
      });

      let attachment = null;
      if (server.httpServer) {
        attachment = room.attach(server.httpServer, { path: '/ws' });
        server.httpServer.once('close', () => attachment?.close());
      }
    },
  };
}

export default defineConfig({
  server: {
    host: true,
    port: 5173,
  },
  plugins: [incendioMultiplayerPlugin()],
});
