const express = require('express');
const rateLimit = require('express-rate-limit');
const verifyToken = require('../middleware/auth');
const storage = require('../storage');
const { ServiceError } = require('../services/errors');
const ledgerService = require('../services/ledgerService');
const pollService = require('../services/pollService');
const chatService = require('../services/chatService');
const config = require('../config/env');
const { CommunityIdentity } = require('../models/identity');

const router = express.Router();

// Serverless functions cannot hold a WebSocket, so the deployed client performs
// every mutation over HTTP. Keep a generous per-instance ceiling on writes.
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again.' }
});

/** Wraps an async route: ServiceError -> its status/message, anything else -> generic 500. */
const route = (name, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof ServiceError) return res.status(err.status).json({ error: err.message });
    // eslint-disable-next-line no-console
    console.error(`[${name}]`, err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
};

/** Resolves the caller from storage so the guild is current, not whatever the token says. */
async function currentUser(req) {
  const user = await storage.users.findById(req.user.id);
  if (!user) throw new ServiceError('User not found', 404);
  return { id: user.id, username: user.username, trade: user.trade, record: user };
}

// Administrator access is granted only to accounts created with the private
// deployment bootstrap key; public self-selected roles are never trusted.
async function requireAdmin(req, res, next) {
  try {
    const user = await storage.users.findById(req.user.id);
    if (!user || user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    req.adminUser = user;
    return next();
  } catch (err) {
    return res.status(500).json({ error: 'Unable to verify administrator access' });
  }
}

router.get('/admin/overview', verifyToken, requireAdmin, route('admin/overview', async (req, res) => {
  const [stats, pending, members] = await Promise.all([
    ledgerService.getStats(),
    ledgerService.listHistory({ id: req.adminUser.id }, { limit: 100, status: 'pending' }),
    storage.users.listForAdmin(100)
  ]);
  res.json({ stats, pending, members });
}));

router.get(
  '/dashboard/me',
  verifyToken,
  route('dashboard/me', async (req, res) => {
    const user = await currentUser(req);
    const totalNationBalance = await storage.ledger.aggregateTotal();
    let member = { ...storage.users.toPublic(user.record), isAdmin: user.record.role === 'admin' };

    // Google sign-in sessions carry an `identityId`. The authoritative role
    // (member / admin / super_admin) and onboarding state live on the
    // CommunityIdentity document, NOT on the legacy User record (whose role is
    // always "member" for these accounts). Returning the legacy role made the
    // client overwrite the admin's role with "member" right after login, so the
    // Administrator console never appeared and admin calls looked broken.
    if (req.user.identityId && storage.driverName === 'mongo') {
      const identity = await CommunityIdentity.findById(req.user.identityId).lean();
      if (identity) {
        member = {
          ...member,
          identityId: String(identity._id),
          email: identity.email,
          photoURL: identity.photoURL,
          role: identity.role,
          categoryId: identity.categoryId,
          onboardingComplete: identity.onboardingComplete,
          isAdmin: ['admin', 'super_admin'].includes(identity.role)
        };
      }
    }

    res.json({ member, nationBalance: totalNationBalance });
  })
);

router.get(
  '/ledger/history',
  verifyToken,
  route('ledger/history', async (req, res) => {
    const user = await currentUser(req);
    const { limit, status, trade, before } = req.query;
    res.json(await ledgerService.listHistory(user, { limit, status, trade, before }));
  })
);

router.get(
  '/stats',
  verifyToken,
  route('stats', async (req, res) => {
    res.json(await ledgerService.getStats());
  })
);

router.get(
  '/polls',
  verifyToken,
  route('polls', async (req, res) => {
    const user = await currentUser(req);
    res.json(await pollService.listPolls(user));
  })
);

router.get(
  '/chat/:channel',
  verifyToken,
  route('chat', async (req, res) => {
    const user = await currentUser(req);
    res.json(await chatService.history(user, req.params.channel));
  })
);

/**
 * Everything a freshly opened dashboard needs in one round trip. Mirrors the
 * payload the Socket.IO `sync` event used to return, so the client can run on
 * the serverless Netlify API alone.
 */
router.get(
  '/sync',
  verifyToken,
  route('sync', async (req, res) => {
    const user = await currentUser(req);
    const [stats, ledger, polls, guildChat, communityChat] = await Promise.all([
      ledgerService.getStats(),
      ledgerService.listHistory(user, { limit: 50 }),
      pollService.listPolls(user),
      chatService.history(user, 'guild'),
      chatService.history(user, 'community')
    ]);
    res.json({ stats, ledger, polls, chat: { guild: guildChat, community: communityChat } });
  })
);

router.post(
  '/contributions',
  verifyToken,
  writeLimiter,
  route('contributions/submit', async (req, res) => {
    const user = await currentUser(req);
    const { amount, description } = req.body || {};
    const result = await ledgerService.submitContribution(user, { amount, description });
    res.status(201).json(result);
  })
);

router.post(
  '/contributions/:entryId/endorse',
  verifyToken,
  writeLimiter,
  route('contributions/endorse', async (req, res) => {
    const user = await currentUser(req);
    if (typeof req.params.entryId !== 'string' || !req.params.entryId) {
      throw new ServiceError('Invalid contribution reference.');
    }
    res.json(await ledgerService.endorse(user, req.params.entryId));
  })
);

router.post(
  '/polls',
  verifyToken,
  writeLimiter,
  route('polls/create', async (req, res) => {
    const user = await currentUser(req);
    const poll = await pollService.createPoll(user, req.body || {});
    res.status(201).json({ poll });
  })
);

router.post(
  '/polls/:pollId/vote',
  verifyToken,
  writeLimiter,
  route('polls/vote', async (req, res) => {
    const user = await currentUser(req);
    const { optionIndex } = req.body || {};
    const poll = await pollService.castVote(user, { pollId: req.params.pollId, optionIndex });
    res.json({ poll });
  })
);

router.post(
  '/polls/:pollId/close',
  verifyToken,
  writeLimiter,
  route('polls/close', async (req, res) => {
    const user = await currentUser(req);
    const poll = await pollService.closePoll(user, req.params.pollId);
    res.json({ poll });
  })
);

router.post(
  '/chat/:channel/messages',
  verifyToken,
  writeLimiter,
  route('chat/send', async (req, res) => {
    const user = await currentUser(req);
    const { text } = req.body || {};
    const { view } = await chatService.sendMessage(user, { channel: req.params.channel, text });
    res.status(201).json({ message: view });
  })
);

module.exports = router;
