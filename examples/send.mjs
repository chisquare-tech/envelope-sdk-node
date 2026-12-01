// Sends one message and prints its id. With a test key (env_test_…) it is
// captured, not delivered: see it in the dashboard's Messages.
//   ENVELOPE_API_KEY=env_test_… ENVELOPE_FROM=hello@yourdomain.com ENVELOPE_TO=you@example.com node examples/send.mjs
import { Envelope } from '../index.js';

const envelope = new Envelope(process.env.ENVELOPE_API_KEY ?? '', { baseUrl: process.env.ENVELOPE_BASE_URL || undefined });
const sent = await envelope.messages.send(
  { from: process.env.ENVELOPE_FROM, to: [process.env.ENVELOPE_TO ?? ''], subject: 'Hello from the Node SDK', text: 'Sent with @chisquare-tech/envelope-sdk.' },
  { idempotencyKey: process.env.ENVELOPE_IDEMPOTENCY_KEY || undefined },
);
console.log(sent.id);
