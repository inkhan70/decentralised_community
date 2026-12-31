/**
 * Covers the HTTP endpoints the deployed frontend uses instead of Socket.IO:
 * sync, contribution submit/endorse, poll create/vote/close and chat send.
 */
const request = require('supertest');
const h = require('./helpers/harness');
h.setEnv({ VERIFICATION_THRESHOLD: '1' });

let srv;
let api;

beforeAll(async () => {
  srv = await h.startServer();
  api = request(srv.base);
});

afterAll(async () => {
  await srv.stop();
});

async function register(username, trade) {
  const res = await api.post('/api/auth/register').send({
    username,
    password: 'correct-horse-battery',
    fullname: username,
    trade
  });
  expect(res.status).toBe(201);
  return res.body.token;
}

describe('REST API used by the deployed frontend', () => {
  let alice;
  let bob;

  beforeAll(async () => {
    alice = await register('rest_alice', 'doctors');
    bob = await register('rest_bob', 'masons');
  });

  test('rejects unauthenticated writes', async () => {
    const res = await api.post('/api/contributions').send({ amount: 5, description: 'No token' });
    expect(res.status).toBe(401);
  });

  test('sync returns the dashboard snapshot', async () => {
    const res = await api.get('/api/sync').set('Authorization', `Bearer ${alice}`);
    expect(res.status).toBe(200);
    expect(res.body.stats).toBeDefined();
    expect(Array.isArray(res.body.ledger)).toBe(true);
    expect(Array.isArray(res.body.polls)).toBe(true);
    expect(res.body.chat).toEqual({ guild: [], community: [] });
  });

  test('contribution submit and endorsement over REST', async () => {
    const created = await api
      .post('/api/contributions')
      .set('Authorization', `Bearer ${alice}`)
      .send({ amount: 25, description: 'Wired the hall' });
    expect(created.status).toBe(201);
    const entry = created.body.entry;
    expect(entry.status).toBe('pending');

    const own = await api.post(`/api/contributions/${entry.id}/endorse`).set('Authorization', `Bearer ${alice}`);
    expect(own.status).toBe(403);

    const endorsed = await api.post(`/api/contributions/${entry.id}/endorse`).set('Authorization', `Bearer ${bob}`);
    expect(endorsed.status).toBe(200);
    expect(endorsed.body.becameVerified).toBe(true);
    expect(endorsed.body.entry.status).toBe('verified');

    const sync = await api.get('/api/sync').set('Authorization', `Bearer ${alice}`);
    expect(sync.body.stats.nationBalance).toBe(25);
    expect(sync.body.ledger[0]).toMatchObject({ id: entry.id, status: 'verified', endorsementCount: 1 });
  });

  test('poll create, vote and close over REST', async () => {
    const created = await api
      .post('/api/polls')
      .set('Authorization', `Bearer ${alice}`)
      .send({ title: 'Paint the hall?', options: ['Yes', 'No'], targetTrade: 'doctors' });
    expect(created.status).toBe(201);
    const poll = created.body.poll;
    expect(poll.pollId).toBeTruthy();

    const outsider = await api
      .post(`/api/polls/${poll.pollId}/vote`)
      .set('Authorization', `Bearer ${bob}`)
      .send({ optionIndex: 0 });
    expect(outsider.status).toBe(403);

    const vote = await api
      .post(`/api/polls/${poll.pollId}/vote`)
      .set('Authorization', `Bearer ${alice}`)
      .send({ optionIndex: 1 });
    expect(vote.status).toBe(200);
    expect(vote.body.poll.totalVotes).toBe(1);

    const again = await api
      .post(`/api/polls/${poll.pollId}/vote`)
      .set('Authorization', `Bearer ${alice}`)
      .send({ optionIndex: 0 });
    expect(again.status).toBe(409);

    const closed = await api.post(`/api/polls/${poll.pollId}/close`).set('Authorization', `Bearer ${alice}`);
    expect(closed.status).toBe(200);
    expect(closed.body.poll.isOpen).toBe(false);
  });

  test('chat messages round-trip over REST', async () => {
    const sent = await api
      .post('/api/chat/guild/messages')
      .set('Authorization', `Bearer ${alice}`)
      .send({ text: 'hello guild' });
    expect(sent.status).toBe(201);
    expect(sent.body.message).toMatchObject({ channel: 'guild', text: 'hello guild' });

    const sync = await api.get('/api/sync').set('Authorization', `Bearer ${alice}`);
    expect(sync.body.chat.guild.map((m) => m.text)).toContain('hello guild');
  });
});
