import { ApiError } from './api.mjs';

const encoder = new TextEncoder();
const signaturePrefix = 'v1,whsec_';

export async function sendRecoveryEmail(request, env) {
  if (request.method !== 'POST') throw new ApiError(405, 'method_not_allowed');
  const { AUTH_EMAIL_HOOK_SECRET: secret, AUTH_MAIL_RELAY_URL: relay, AUTH_MAIL_RELAY_SECRET: relaySecret } = env;
  if (!secret?.startsWith(signaturePrefix) || !relay ||
      !/^[a-f0-9]{64}$/.test(relaySecret ?? '') || !env.ADMIN_USER_ID || !env.ADMIN_EMAIL) {
    throw new ApiError(503, 'setup_required');
  }
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(relay)) {
    throw new ApiError(503, 'setup_required');
  }

  const id = request.headers.get('webhook-id') ?? '';
  const timestamp = request.headers.get('webhook-timestamp') ?? '';
  const signatures = (request.headers.get('webhook-signature') ?? '').split(' ').slice(0, 4);
  if (!/^[\w-]{1,100}$/.test(id) || !/^\d{10}$/.test(timestamp) ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 || +request.headers.get('content-length') > 20_480) {
    throw new ApiError(403, 'invalid_webhook');
  }

  const payload = await request.text();
  if (encoder.encode(payload).length > 20_480) throw new ApiError(413, 'invalid_webhook');
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(secret.slice(signaturePrefix.length)),
    character => character.charCodeAt(0)), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const message = encoder.encode(`${id}.${timestamp}.${payload}`);
  const valid = await Promise.all(signatures.map(signature => {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(signature)) return false;
    return crypto.subtle.verify('HMAC', key, Uint8Array.from(atob(signature.slice(3)),
      character => character.charCodeAt(0)), message);
  }));
  if (!valid.some(Boolean)) throw new ApiError(403, 'invalid_webhook');

  const { user, email_data: emailData } = JSON.parse(payload) ?? {};
  if (user?.id !== env.ADMIN_USER_ID || user?.email?.toLowerCase() !== env.ADMIN_EMAIL.toLowerCase() ||
      emailData?.email_action_type !== 'recovery' || typeof emailData.token !== 'string' ||
      !/^\d{6}$/.test(emailData.token)) {
    throw new ApiError(400, 'unsupported_email');
  }

  try {
    const response = await fetch(relay, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: relaySecret, id, code: emailData.token }),
      signal: AbortSignal.timeout(4000)
    });
    if (response.ok && (await response.json())?.ok === true) return Response.json({});
  } catch {
    // Report delivery failures without recording the code or relay secret.
  }
  throw new ApiError(503, 'service_unavailable');
}
