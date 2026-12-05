const http = require('http');
const { Server } = require('socket.io');
const config = require('../src/config/env');
const storage = require('../src/storage');
const attachSocketHandlers = require('../src/sockets');
const { attachRedisAdapter } = require('../src/realtime/redisAdapter');

// Vercel Functions cannot run a custom server or listen on a port. The platform
// hands WebSocket upgrades to this exported http.Server, and Socket.IO attaches to it.
const server = http.createServer((req, res) => {
  res.statusCode = 404;
  res.end();
});

const io = new Server(server, {
  cors: { origin: config.ALLOWED_ORIGINS, methods: ['GET', 'POST'] },
  // Long-polling needs sticky sessions, which Vercel does not provide.
  transports: ['websocket']
});

const ready = (async () => {
  if (config.STORAGE_DRIVER !== 'mongo') throw new Error('Socket function must use MongoDB Atlas (STORAGE_DRIVER=mongo).');
  await storage.connect();
  await attachRedisAdapter(io);
  attachSocketHandlers(io);
})();

ready.catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[socket] startup failed:', err.message);
});

// Hold each handshake until storage and the Redis adapter are ready. This middleware
// is registered before the handlers, so it runs first.
io.use((_socket, next) => ready.then(() => next(), next));

module.exports = server;
