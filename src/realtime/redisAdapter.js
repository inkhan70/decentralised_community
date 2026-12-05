const { createClient } = require('redis');
const { createAdapter } = require('@socket.io/redis-adapter');
const config = require('../config/env');

/**
 * Connects the Socket.IO Redis adapter when REDIS_URL is set, so events reach
 * sockets held by other server instances. Without it the server runs as a
 * single instance, as before.
 *
 * @returns {Promise<{ close: () => Promise<unknown> } | null>}
 */
async function attachRedisAdapter(io, url = config.REDIS_URL) {
  if (!url) return null;

  const pubClient = createClient({ url });
  const subClient = pubClient.duplicate();
  for (const client of [pubClient, subClient]) {
    // eslint-disable-next-line no-console
    client.on('error', (err) => console.error('[redis] client error:', err.message));
  }

  await Promise.all([pubClient.connect(), subClient.connect()]);
  io.adapter(createAdapter(pubClient, subClient));

  return {
    close: () => Promise.all([pubClient.quit(), subClient.quit()])
  };
}

module.exports = { attachRedisAdapter };
