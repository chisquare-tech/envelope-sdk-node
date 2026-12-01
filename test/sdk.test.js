import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { Envelope, EnvelopeError, verifyWebhook, WebhookVerificationError } from '../index.js';

async function serve(handler) {
  const srv = createServer(handler);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() };
}

test('send: the key, the body and the idempotency key go out; data comes back', async () => {
  const s = await serve((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/messages');
      assert.equal(req.headers.authorization, 'Bearer env_test_x');
      assert.equal(req.headers['idempotency-key'], 'k1');
      assert.deepEqual(JSON.parse(b), { from: 'a@b.test', to: ['c@d.test'], subject: 'Hi', text: 'x' });
      res.writeHead(202, { 'content-type': 'application/json' }).end(JSON.stringify({ success: true, data: { id: 'msg_1', status: 'queued' } }));
    });
  });
  const c = new Envelope('env_test_x', { baseUrl: s.url });
  const r = await c.messages.send({ from: 'a@b.test', to: ['c@d.test'], subject: 'Hi', text: 'x' }, { idempotencyKey: 'k1' });
  assert.equal(r.id, 'msg_1');
  s.close();
});

test('lists are pages; errors carry status, code and Retry-After', async () => {
  const s = await serve((req, res) => {
    if (req.url.startsWith('/inboxes')) {
      assert.match(req.url, /cursor=c1/);
      res.end(JSON.stringify({ data: [{ id: 'in_1' }], meta: { nextCursor: 'c2' } }));
    } else {
      res.writeHead(429, { 'retry-after': '7' }).end(JSON.stringify({ success: false, message: 'slow down', data: { code: 'rate_limited' } }));
    }
  });
  const c = new Envelope('k', { baseUrl: s.url });
  const p = await c.inboxes.list({ cursor: 'c1', limit: 10 });
  assert.deepEqual(p, { data: [{ id: 'in_1' }], nextCursor: 'c2' });
  await assert.rejects(c.messages.get('m 1'), (e) => e instanceof EnvelopeError && e.status === 429 && e.code === 'rate_limited' && e.retryAfter === 7);
  s.close();
});

test('webhooks: a good signature passes, anything else is refused', () => {
  const body = JSON.stringify({ id: 'ev_1', type: 'message.delivered', resource: { type: 'message', id: 'm1' }, data: {} });
  const t = Math.floor(Date.now() / 1000);
  const sig = (secret, ts = t) => createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
  assert.equal(verifyWebhook(body, `t=${t},v1=${sig('whsec_a')}`, 'whsec_a').type, 'message.delivered');
  assert.equal(verifyWebhook(body, `t=${t},v1=${sig('whsec_old')},v1=${sig('whsec_a')}`, 'whsec_a').id, 'ev_1');
  for (const h of [`t=${t},v1=${sig('whsec_b')}`, `t=${t - 600},v1=${sig('whsec_a', t - 600)}`, `t=${t}`, 'junk']) {
    assert.throws(() => verifyWebhook(body, h, 'whsec_a'), WebhookVerificationError);
  }
  assert.throws(() => verifyWebhook(body + ' ', `t=${t},v1=${sig('whsec_a')}`, 'whsec_a'), WebhookVerificationError);
});
