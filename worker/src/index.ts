/**
 * Cloudflare Worker — Pro checkout + license minting (PRD §13.8).
 *
 * Routes:
 *   POST /checkout         -> create a Stripe-hosted Checkout session
 *   POST /webhook          -> handle checkout.session.completed, mint a key
 *   GET  /health           -> liveness
 *
 * No license database for MVP: the Ed25519-signed key IS the license, verified
 * offline by the extension. Stubbed here — wire Stripe + WebCrypto signing in.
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

    return new Response('Not found', { status: 404 });
  },
};

/** Create a Stripe Checkout session for the one-time $29 Pro purchase. */
async function createCheckoutSession(_request: Request, _env: Env): Promise<Response> {
  // TODO: call Stripe API to create a Checkout session for PRO_PRICE_ID,
  // return { checkoutUrl }.
  return json({ error: 'not_implemented', endpoint: 'checkout' }, 501);
}

/** Verify the webhook signature, then mint an Ed25519-signed license key. */
async function handleStripeWebhook(_request: Request, _env: Env): Promise<Response> {
  // TODO: verify STRIPE_WEBHOOK_SECRET, on checkout.session.completed sign an
  // entitlement payload with LICENSE_SIGNING_KEY and deliver the key to the buyer.
  return json({ error: 'not_implemented', endpoint: 'webhook' }, 501);
}

/**
 * Sign an entitlement payload into a portable, offline-verifiable key
 * (tests/CONTRACTS.md §7): base64url(JSON payload).base64url(ed25519 signature).
 */
export interface LicensePayload {
  subjectId: string;
  tier: 'pro';
  issuedAt: string;
  validUntil?: string;
}

export async function mintLicenseKey(
  _signingKeyPkcs8Base64: string,
  _payload: LicensePayload,
): Promise<string> {
  // TODO: crypto.subtle.importKey('pkcs8', ...Ed25519) + sign(payload).
  throw new Error('not_implemented: mintLicenseKey');
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
