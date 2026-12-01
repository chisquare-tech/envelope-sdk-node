// The transport the generated operations share (hand-written).
import { createHmac, timingSafeEqual } from 'node:crypto';

export const VERSION = '0.1.0';

/** Every failed request throws this. */
export class EnvelopeError extends Error {
  constructor(message, status, code, body, retryAfter) {
    super(message);
    this.name = 'EnvelopeError';
    this.status = status;
    this.code = code;
    this.body = body;
    this.retryAfter = retryAfter;
  }
}

export class WebhookVerificationError extends Error {
  constructor(message = 'the webhook signature does not match') {
    super(message);
    this.name = 'WebhookVerificationError';
  }
}

export async function request(c, method, path, { query = {}, headers = {}, body, binary = false, paged = false } = {}) {
  const url = new URL(c.baseUrl + path);
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, String(x)));
    else url.searchParams.set(k, String(v));
  }
  const h = { Authorization: `Bearer ${c.apiKey}`, Accept: 'application/json', 'User-Agent': `envelope-sdk-node/${VERSION}` };
  for (const [k, v] of Object.entries(headers)) if (v !== undefined && v !== null && v !== '') h[k] = String(v);
  let payload;
  if (body !== undefined) {
    if (binary) {
      h['Content-Type'] = 'application/octet-stream';
      payload = body;
    } else {
      h['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), c.timeoutMs);
  let res;
  try {
    res = await c.fetch(url, { method, headers: h, body: payload, signal: ctl.signal });
  } catch (e) {
    throw new EnvelopeError(e?.name === 'AbortError' ? 'the request timed out' : String(e?.message ?? e), 0);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    const code = json?.code ?? json?.data?.code;
    const ra = Number(res.headers.get('retry-after'));
    throw new EnvelopeError(json?.message || res.statusText || `HTTP ${res.status}`, res.status, code, json, Number.isFinite(ra) && ra > 0 ? ra : undefined);
  }
  const data = json?.data ?? null;
  return paged ? { data: data ?? [], nextCursor: json?.meta?.nextCursor || null } : data ?? undefined;
}

/**
 * Checks a webhook delivery and returns its event. body is the raw request body exactly as
 * received, header the Envelope-Signature header, secret the endpoint's secret (whsec_…).
 */
export function verifyWebhook(body, header, secret, toleranceSeconds = 300) {
  const raw = typeof body === 'string' ? Buffer.from(body, 'utf8') : Buffer.from(body);
  let t = '';
  const sigs = [];
  for (const part of String(header || '').split(',')) {
    const [k, v] = part.trim().split('=', 2);
    if (k === 't') t = v;
    else if (k === 'v1' && v) sigs.push(v);
  }
  const ts = Number(t);
  if (!t || !Number.isInteger(ts) || sigs.length === 0) throw new WebhookVerificationError();
  if (Math.abs(Date.now() / 1000 - ts) > toleranceSeconds) throw new WebhookVerificationError('the delivery is too old (a replay?)');
  const want = createHmac('sha256', secret).update(`${t}.`).update(raw).digest();
  const ok = sigs.some((s) => {
    const got = Buffer.from(s, 'hex');
    return got.length === want.length && timingSafeEqual(got, want);
  });
  if (!ok) throw new WebhookVerificationError();
  return JSON.parse(raw.toString('utf8'));
}
