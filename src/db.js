const mongoose = require('mongoose');
const config = require('./config/env');

mongoose.connection.on('connected', () => {
  // eslint-disable-next-line no-console
  console.log('[db] MongoDB connection established.');
});

mongoose.connection.on('error', (err) => {
  // eslint-disable-next-line no-console
  console.error('[db] MongoDB connection error:', classifyConnectionError(err).reason);
});

mongoose.connection.on('disconnected', () => {
  // eslint-disable-next-line no-console
  console.warn('[db] MongoDB disconnected.');
});

class MongoConnectionError extends Error {
  constructor({ reason, hint }) {
    super(hint);
    this.name = 'MongoConnectionError';
    this.reason = reason;
  }
}

/**
 * Maps a raw driver error to a short, non-sensitive reason code plus a
 * human-readable hint. The code is safe to return to the browser (it never
 * contains the URI or credentials) and tells you which setting to fix.
 */
function classifyConnectionError(err) {
  if (err instanceof MongoConnectionError) {
    return { reason: err.reason, hint: err.message };
  }
  const msg = String((err && err.message) || '');
  const name = String((err && err.name) || '');
  if (err && err.code === 'MONGO_URI_PLACEHOLDER') {
    return { reason: 'uri_placeholder', hint: 'MONGO_URI still contains a <placeholder> such as <username> or <password>. Paste the real Atlas connection string.' };
  }
  if (err && err.code === 'MONGO_URI_MISSING') {
    return { reason: 'uri_missing', hint: 'MONGO_URI is not set in the Netlify environment variables.' };
  }
  if (/bad auth|authentication failed|auth failed|AuthenticationFailed/i.test(msg) || (err && err.code === 18)) {
    return { reason: 'auth_failed', hint: 'Atlas rejected the username/password. Check the database user and URL-encode special characters in the password.' };
  }
  if (name === 'MongoParseError' || /invalid scheme|invalid connection string|must be escaped|URI malformed|Invalid URL/i.test(msg)) {
    return { reason: 'invalid_uri', hint: 'MONGO_URI is malformed. URL-encode special characters in the password (e.g. @ -> %40) and remove quotes/spaces.' };
  }
  if (/querySrv|ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(msg)) {
    return { reason: 'dns', hint: 'The Atlas hostname in MONGO_URI could not be resolved. Re-copy the connection string from Atlas.' };
  }
  if (/Server selection timed out|ReplicaSetNoPrimary|ECONNREFUSED|ETIMEDOUT|whitelist|not authorized on|Could not connect to any servers/i.test(msg) || name === 'MongooseServerSelectionError') {
    return { reason: 'network_or_allowlist', hint: 'Atlas could not be reached. Check that the cluster is running and that Atlas Network Access permits connections from the deployment.' };
  }
  return { reason: 'unknown', hint: 'Check the Atlas cluster status and connection settings.' };
}

function assertUsableUri(uri) {
  if (!uri || !String(uri).trim()) {
    const e = new Error('MONGO_URI is empty');
    e.code = 'MONGO_URI_MISSING';
    throw e;
  }
  if (/[<>]/.test(uri)) {
    const e = new Error('MONGO_URI still contains a <placeholder>');
    e.code = 'MONGO_URI_PLACEHOLDER';
    throw e;
  }
}

async function connectDB() {
  assertUsableUri(config.MONGO_URI);
  try {
    await mongoose.connect(config.MONGO_URI, {
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      // Keep concurrent serverless instances within the Atlas connection limit.
      maxPoolSize: 5,
      // Prefer IPv4 on serverless networks.
      family: 4
    });
  } catch (err) {
    throw new MongoConnectionError(classifyConnectionError(err));
  }
  return mongoose.connection;
}

function isConnected() {
  return mongoose.connection.readyState === 1; // 1 = connected
}

async function disconnectDB() {
  await mongoose.disconnect();
}

module.exports = { connectDB, disconnectDB, isConnected, classifyConnectionError, mongoose };
