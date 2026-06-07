/**
 * Cloudflare Worker — Pro checkout + license minting (PRD §13.8).
 *
 * Routes:
 *   POST /checkout         -> create a Stripe-hosted Checkout session
 *   POST /webhook          -> handle checkout.session.completed, mint a key
 *   GET  /health           -> liveness
 *
 * Key format (CONTRACTS.md §7):
 *   base64url(JSON payload) + "." + base64url(Ed25519 sig over UTF-8 payload bytes)
 *
 * Private key input: base64-standard (not url) of PKCS8 DER bytes.
 * Signature: raw 64-byte Ed25519 sig over UTF-8 JSON payload bytes (not over the
 * base64url representation).
 */

export interface Env {
  STRIPE_SECRET_KEY: string;
  STRIPE_WEBHOOK_SECRET: string;
  LICENSE_SIGNING_KEY: string;
  PRO_PRICE_ID: string;
  SUCCESS_URL: string;
  CANCEL_URL: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/health') {
      return json({ ok: true });
    }

    if (request.method === 'POST' && url.pathname === '/checkout') {
      return createCheckoutSession(request, env);
    }

    if (request.method === 'POST' && url.pathname === '/webhook') {
      return handleStripeWebhook(request, env);
    }

    return new Response(JSON.stringify({ error: 'not_found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  },
};

// ---------------------------------------------------------------------------
// /checkout — create a Stripe Checkout session
// ---------------------------------------------------------------------------

/** Create a Stripe Checkout session for the one-time Pro purchase. */
async function createCheckoutSession(request: Request, env: Env): Promise<Response> {
  try {
    // Parse optional buyer subject from the incoming request body
    let buyerSubject: string | undefined;
    try {
      const body = (await request.json()) as Record<string, unknown>;
      if (typeof body.buyerSubject === 'string' && body.buyerSubject.length > 0) {
        buyerSubject = body.buyerSubject;
      }
    } catch {
      // Body may be empty or invalid JSON — that's fine, buyerSubject stays undefined
    }

    // Build Stripe API request (application/x-www-form-urlencoded)
    const params = new URLSearchParams({
      mode: 'payment',
      'line_items[0][price]': env.PRO_PRICE_ID,
      'line_items[0][quantity]': '1',
      success_url: env.SUCCESS_URL,
      cancel_url: env.CANCEL_URL,
    });

    if (buyerSubject) {
      params.set('client_reference_id', buyerSubject);
    }

    const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });

    if (!stripeRes.ok) {
      const errBody = await stripeRes.json().catch(() => ({ error: 'stripe_error' }));
      return json({ error: 'stripe_error', detail: errBody }, stripeRes.status >= 500 ? 502 : 400);
    }

    const session = (await stripeRes.json()) as { id: string; url: string };
    return json({ checkoutUrl: session.url });
  } catch {
    // Do not surface internal exception details to the caller (defense in depth).
    return json({ error: 'internal_error' }, 500);
  }
}

// ---------------------------------------------------------------------------
// /webhook — verify Stripe HMAC and mint a license key
// ---------------------------------------------------------------------------

/** Verify the webhook signature, then mint an Ed25519-signed license key. */
async function handleStripeWebhook(request: Request, env: Env): Promise<Response> {
  const sigHeader = request.headers.get('stripe-signature');
  if (!sigHeader) {
    return json({ error: 'missing_signature' }, 400);
  }

  const rawBody = await request.text();

  // Parse t= and v1= from the stripe-signature header
  let timestamp: string | null = null;
  let v1Sig: string | null = null;
  for (const part of sigHeader.split(',')) {
    const [k, v] = part.split('=');
    if (k === 't') timestamp = v ?? null;
    if (k === 'v1') v1Sig = v ?? null;
  }

  if (!timestamp || !v1Sig) {
    return json({ error: 'invalid_signature_format' }, 400);
  }

  // Replay-protection: reject if timestamp is not a valid integer or is stale
  // (Stripe's standard tolerance is 300 seconds).
  const parsedTimestamp = parseInt(timestamp, 10);
  if (
    !Number.isInteger(parsedTimestamp) ||
    String(parsedTimestamp) !== timestamp ||
    Math.abs(Math.floor(Date.now() / 1000) - parsedTimestamp) > 300
  ) {
    return json({ error: 'stale_or_invalid_timestamp' }, 400);
  }

  // Verify HMAC-SHA256 over "${timestamp}.${body}"
  const valid = await verifyStripeSignature(rawBody, timestamp, v1Sig, env.STRIPE_WEBHOOK_SECRET);
  if (!valid) {
    return json({ error: 'invalid_signature' }, 400);
  }

  // Parse the event
  let event: { type: string; data: { object: Record<string, unknown> } };
  try {
    event = JSON.parse(rawBody) as typeof event;
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }

  if (event.type !== 'checkout.session.completed') {
    // Acknowledge events we don't handle
    return json({ received: true });
  }

  const sessionObj = event.data.object;
  const subjectId =
    (sessionObj.client_reference_id as string | undefined) ??
    (sessionObj.customer_email as string | undefined) ??
    'unknown';

  const licenseKey = await mintLicenseKey(env.LICENSE_SIGNING_KEY, {
    subjectId,
    tier: 'pro',
    issuedAt: new Date().toISOString(),
  });

  return json({ licenseKey });
}

/**
 * Verify a Stripe webhook HMAC-SHA256 signature.
 * Signed string: `${timestamp}.${body}`
 * The v1 value is a lowercase hex digest.
 */
async function verifyStripeSignature(
  body: string,
  timestamp: string,
  expectedHex: string,
  secret: string,
): Promise<boolean> {
  try {
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );

    const signedString = `${timestamp}.${body}`;
    const macBuffer = await crypto.subtle.sign('HMAC', keyMaterial, encoder.encode(signedString));
    const macBytes = new Uint8Array(macBuffer);
    const actualHex = Array.from(macBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    // Constant-time comparison to avoid timing attacks
    if (actualHex.length !== expectedHex.length) return false;
    let diff = 0;
    for (let i = 0; i < actualHex.length; i++) {
      diff |= actualHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// mintLicenseKey — CONTRACTS.md §7
// ---------------------------------------------------------------------------

/**
 * Sign an entitlement payload into a portable, offline-verifiable key
 * (tests/CONTRACTS.md §7): base64url(JSON payload).base64url(ed25519 signature).
 *
 * @param signingKeyPkcs8Base64 - base64-standard (not url) of the PKCS8 DER private key
 * @param payload               - the license payload to sign
 * @returns `base64url(payloadJson).base64url(sig)` where sig is over UTF-8 payload bytes
 */
export interface LicensePayload {
  subjectId: string;
  tier: 'pro';
  issuedAt: string;
  validUntil?: string;
}

export async function mintLicenseKey(
  signingKeyPkcs8Base64: string,
  payload: LicensePayload,
): Promise<string> {
  // Import the PKCS8 private key from standard base64
  const pkcs8Bytes = base64ToBytes(signingKeyPkcs8Base64);
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    pkcs8Bytes as BufferSource,
    { name: 'Ed25519' },
    false,
    ['sign'],
  );

  // Serialize payload to UTF-8 JSON
  const payloadJson = JSON.stringify(payload);
  const payloadBytes = new TextEncoder().encode(payloadJson);

  // Sign over the raw UTF-8 payload bytes (NOT over the base64url representation)
  const sigBuffer = await crypto.subtle.sign('Ed25519', privateKey, payloadBytes);

  // Encode as base64url (no +, /, or = chars)
  const payloadB64u = bytesToBase64Url(payloadBytes);
  const sigB64u = bytesToBase64Url(new Uint8Array(sigBuffer));

  return `${payloadB64u}.${sigB64u}`;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/**
 * Web-standard base64/base64url helpers (atob/btoa are available in the
 * Cloudflare Workers runtime and in Node — no Node Buffer / nodejs_compat
 * flag required, keeping the worker portable and tsc-clean under workers-types).
 */
function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
