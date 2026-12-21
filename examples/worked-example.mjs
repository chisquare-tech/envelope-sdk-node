// A support inbox, end to end (the docs' worked example):
//   1. create an inbox on your domain;
//   2. register a webhook and receive a signed delivery when mail arrives;
//   3. an email arrives (here, simulated: a test key cannot receive real mail);
//   4. read the conversation and reply in it;
//   5. clean up.
//
//   ENVELOPE_API_KEY=env_test_… node examples/worked-example.mjs
//
// The webhook needs a URL Envelope can reach. This script listens on
// http://127.0.0.1:4242/webhooks; set ENVELOPE_WEBHOOK_URL to a public URL
// that forwards there (a tunnel) when you run it against onenvelope.com.
// @ts-check
import { createServer } from 'node:http';
import { Envelope, verifyWebhook } from '../index.js';

const envelope = new Envelope(process.env.ENVELOPE_API_KEY ?? '', { baseUrl: process.env.ENVELOPE_BASE_URL || undefined });

// 1. An inbox on the first domain that can receive (the sandbox domain in test mode).
const domains = await envelope.domains.list();
const domain = domains.find((d) => d.receivingReady) ?? domains[0];
if (!domain?.id) throw new Error('add a domain first (the dashboard gives every project a sandbox domain)');
const inbox = await envelope.inboxes.create({ domainId: domain.id, localPart: `support-${Date.now().toString(36)}`, displayName: 'Support' });
console.log('inbox', inbox.address);

// 2. A webhook for arriving mail, and a server that checks every delivery's signature.
let secret = '';
/** @type {(e: import('../index.js').WebhookEvent) => void} */
let onEvent = () => {};
const received = new Promise((resolve) => (onEvent = resolve));
const server = createServer((req, res) => {
  /** @type {Buffer[]} */
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    try {
      // Verify against the raw body, before parsing it.
      const event = verifyWebhook(Buffer.concat(chunks), String(req.headers['envelope-signature'] ?? ''), secret);
      res.writeHead(204).end();
      if (event.type === 'message.received') onEvent(event);
    } catch {
      res.writeHead(400).end(); // not from Envelope
    }
  });
});
await new Promise((r) => server.listen(4242, '127.0.0.1', () => r(undefined)));
const hook = await envelope.webhooks.create({
  url: process.env.ENVELOPE_WEBHOOK_URL || 'http://127.0.0.1:4242/webhooks',
  eventTypes: ['message.received'],
  filters: { inbox: inbox.id },
  description: 'worked example',
});
secret = hook.secret ?? ''; // shown once: keep it somewhere safe

try {
  // 3. Mail arrives.
  await envelope.inboxes.simulate(inbox.id ?? '', { from: 'ada@example.com', fromName: 'Ada', subject: 'Order 1042', text: 'Where is my order?' });
  const event = await Promise.race([received, new Promise((_, no) => setTimeout(() => no(new Error('no webhook within 30 s')), 30_000))]);
  console.log('webhook', event.type, event.resource.id);

  // 4. The conversation, and a reply in it.
  const threads = await envelope.threads.list({ inboxId: inbox.id, limit: 1 });
  const thread = threads.data[0];
  const reply = await envelope.messages.send({
    from: inbox.address,
    to: ['ada@example.com'],
    subject: `Re: ${thread?.subject ?? 'Order 1042'}`,
    text: 'It ships tomorrow. Thanks for waiting!',
    threadId: thread?.id,
  });
  console.log('replied', reply.id, reply.status);
} finally {
  // 5. Clean up.
  await envelope.webhooks.delete(hook.id ?? '');
  await envelope.inboxes.delete(inbox.id ?? '');
  server.close();
}
