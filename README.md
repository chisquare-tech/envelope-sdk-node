# @chisquare-tech/envelope-sdk

The Envelope API for Node.js 18+: send and receive mail, inboxes, domains, webhooks. ES module, TypeScript types included, no dependencies.

```sh
npm install @chisquare-tech/envelope-sdk
```

```js
import { Envelope, verifyWebhook } from '@chisquare-tech/envelope-sdk';

const envelope = new Envelope(process.env.ENVELOPE_API_KEY);
const sent = await envelope.messages.send(
  { from: 'hello@yourdomain.com', to: ['ada@example.com'], subject: 'Hello', text: 'Sent with Envelope.' },
  { idempotencyKey: orderId },
);

// In your webhook handler, with the raw body:
const event = verifyWebhook(rawBody, req.headers['envelope-signature'], process.env.ENVELOPE_WEBHOOK_SECRET);
```

**Worked example:** `examples/worked-example.mjs` builds a support inbox end to end: an inbox, a signed webhook for arriving mail, the conversation, and a reply in it.

Tests: `npm test`. Types: `npm run typecheck`.

## Webhooks

Every delivery is signed in the `Envelope-Signature` header: `t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`. While a secret is being rotated there is one `v1` per secret. Verify against the raw body, before parsing it; deliveries more than 5 minutes old are refused as replays. Deliveries are at least once: use the event `id` to drop repeats.

## Errors and lists

A failed request raises an error carrying the HTTP status, the API's stable `code` (`not_found`, `rate_limited`…), the message, and `Retry-After` on 429 and 503. Lists that page return the items with a next cursor; pass it back as `cursor` for the next page.

## Generated

The operations and types are generated from the API's OpenAPI document and event catalog (`openapi/v1.json`, `openapi/events.json` in envelope-gox-apps, `cmd/gensdk`). Do not edit generated files; regenerate them.

Reference: https://onenvelope.com/docs/api
