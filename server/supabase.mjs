import { ApiError } from './api.mjs';
import { digestKey, limits, rateKey } from './security.mjs';

export function hostedServices(env) {
  const url = env.SUPABASE_URL?.replace(/\/$/, '');
  if (!url || !env.SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY ||
      !env.ADMIN_EMAIL || !env.ADMIN_USER_ID) {
    throw new ApiError(503, 'setup_required');
  }
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  const email = env.ADMIN_EMAIL.toLowerCase();
  const actor = env.ADMIN_USER_ID;
  const recoveryLink = env.AUTH_RECOVERY_METHOD !== 'code';
  async function call(path, { method = 'GET', data, blob, key = serviceKey, token = key } = {}) {
    const headers = { apikey: key, Authorization: 'Bearer ' + token };
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    if (blob) Object.assign(headers, { 'Content-Type': 'image/webp', 'Cache-Control': 'max-age=31536000' });
    const response = await fetch(url + path, {
      method, headers, body: blob ?? (data !== undefined ? JSON.stringify(data) : undefined)
    });
    const result = await response.json().catch(() => null);
    return { response, result };
  }
  async function rpc(name, data) {
    const { response, result } = await call('/rest/v1/rpc/' + name, { method: 'POST', data });
    if (response.ok) return result;
    const known = { 'AC001': [409, 'item_unavailable'], 'AC002': [409, 'order_conflict'], 'AC003': [404, 'not_found'] };
    if (known[result?.code]) throw new ApiError(...known[result.code]);
    throw new ApiError(503, 'service_unavailable');
  }
  const authRequest = (path, method, data, token) => call('/auth/v1/' + path, {
    method, data, key: env.SUPABASE_ANON_KEY, token: token || env.SUPABASE_ANON_KEY
  });
  const isAdmin = user => user?.id === env.ADMIN_USER_ID && user.email?.toLowerCase() === email;
  const rateLimited = response => { if (response.status === 429) throw new ApiError(429, 'rate_limit'); };
  const available = response => { if (response.status >= 500) throw new ApiError(503, 'service_unavailable'); };
  const epoch = () => rpc('store_auth_epoch', { actor_id: actor });
  const recoveryWindow = (expectedEpoch, issue = false) =>
    rpc('store_recovery_window', { actor_id: actor, expected_epoch: expectedEpoch, issue });
  async function recoveryGrant(response, result, expectedEpoch) {
    rateLimited(response);
    available(response);
    if (!response.ok || !isAdmin(result?.user)) throw new ApiError(400, 'invalid_code');
    const token = crypto.randomUUID();
    const issued = await rpc('store_recovery_grant', {
      actor_id: actor, expected_epoch: expectedEpoch, grant_id: token, access: result.access_token
    });
    if (!issued) throw new ApiError(400, 'invalid_code');
    return { token, email };
  }
  const auth = {
    recoveryLink,
    loginActor(input) { return input === email ? email : null; },
    async guard(action, request, input) {
      const [max_attempts, window_seconds] = limits[action];
      const ip = (env.VERCEL ? request.headers.get('x-vercel-forwarded-for') || request.headers.get('x-forwarded-for') :
        request.headers.get('CF-Connecting-IP'))?.trim() || 'unavailable';
      const buckets = [action + ':ip:' + ip];
      if (action === 'verify' && (input === undefined || input === email)) buckets.push(action + ':account:' + actor);
      for (const bucket of buckets) {
        const bucket_key = await rateKey(serviceKey, bucket);
        const retry = await rpc('store_take_limit', { bucket_key, max_attempts, window_seconds });
        if (!Number.isInteger(retry) || retry < 0) throw new ApiError(503, 'service_unavailable');
        if (retry) throw new ApiError(429, 'rate_limit', retry);
      }
    },
    async login(input, password) {
      if (input !== email) throw new ApiError(401, 'invalid_login');
      const expectedEpoch = await epoch();
      const { response, result } = await authRequest('token?grant_type=password', 'POST', { email, password });
      rateLimited(response);
      available(response);
      if (!response.ok || !isAdmin(result?.user)) throw new ApiError(401, 'invalid_login');
      const token = crypto.randomUUID();
      const age = Math.min(result.expires_in ?? 3600, 3600);
      const issued = await rpc('store_session_issue', { actor_id: actor, expected_epoch: expectedEpoch,
        token_hash: await digestKey(token), ttl: age });
      if (!issued) throw new ApiError(401, 'invalid_login');
      return { email, token, age };
    },
    async user(token) {
      if (!/^[a-f0-9-]{36}$/.test(token)) return null;
      return await rpc('store_session_use', { actor_id: actor, actor_email: email, token_hash: await digestKey(token) }) ? { email } : null;
    },
    async logout(token) {
      if (/^[a-f0-9-]{36}$/.test(token)) {
        await rpc('store_session_revoke', { actor_id: actor, token_hash: await digestKey(token) });
      }
    },
    async sendRecovery(input, origin) {
      if (!recoveryLink) {
        if (input !== email) return;
        const expectedEpoch = await epoch();
        const { response } = await authRequest('recover', 'POST', { email });
        rateLimited(response);
        if (!response.ok) throw new ApiError(503, 'service_unavailable');
        if (!await recoveryWindow(expectedEpoch, true)) throw new ApiError(503, 'recovery_restart');
        return;
      }
      const random = crypto.getRandomValues(new Uint8Array(32));
      const base64url = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
      const verifier = base64url(random);
      if (input !== email) return verifier;
      const expectedEpoch = await epoch();
      const redirect = new URL('/admin', origin);
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      const { response } = await authRequest('recover?redirect_to=' + encodeURIComponent(redirect.href), 'POST', {
        email, code_challenge: base64url(new Uint8Array(digest)), code_challenge_method: 's256'
      });
      rateLimited(response);
      if (!response.ok) throw new ApiError(503, 'service_unavailable');
      if (!await recoveryWindow(expectedEpoch, true)) throw new ApiError(503, 'recovery_restart');
      return verifier;
    },
    async verify(input, code) {
      const expectedEpoch = await epoch();
      if (input !== email || !await recoveryWindow(expectedEpoch)) throw new ApiError(400, 'invalid_code');
      const { response, result } = await authRequest('verify', 'POST', { email, token: code, type: 'recovery' });
      return recoveryGrant(response, result, expectedEpoch);
    },
    async verifyLink(code, verifier) {
      if (!recoveryLink || !/^[\w-]{43}$/.test(verifier)) throw new ApiError(400, 'invalid_code');
      const expectedEpoch = await epoch();
      if (!await recoveryWindow(expectedEpoch)) throw new ApiError(400, 'invalid_code');
      const { response, result } = await authRequest('token?grant_type=pkce', 'POST', {
        auth_code: code, code_verifier: verifier
      });
      return recoveryGrant(response, result, expectedEpoch);
    },
    async changePassword(token, password) {
      if (!/^[a-f0-9-]{36}$/.test(token)) throw new ApiError(401, 'invalid_code');
      const access = await rpc('store_recovery_take', { actor_id: actor, grant_id: token });
      if (!access) throw new ApiError(401, 'invalid_code');
      const { response } = await authRequest('user', 'PUT', { password }, access);
      if (!response.ok) throw new ApiError(503, 'recovery_restart');
      await authRequest('logout?scope=global', 'POST', undefined, access).catch(() => {});
    }
  };
  const objectKey = path => path.slice('/media/'.length);
  const repo = {
    readState: () => rpc('store_read', {}),
    trackView: ({ id, visitorKey, source, connection }) =>
      rpc('store_track_view', { view_id: id, visitor_key: visitorKey, source_key: source, connection_key: connection }),
    analytics: days => rpc('store_analytics', { day_count: days }),
    resetAnalytics: actor => rpc('store_reset_analytics', { actor_name: actor }),
    writeState: (version, state, audit) => rpc(audit ? 'store_write_audited' : 'store_write', {
      expected_version: version, new_data: state,
      ...(audit && { actor_name: audit.actor, action_name: audit.action, target_id: audit.target })
    }),
    audit: ({ actor, action, target = null }) => rpc('store_audit_event', {
      actor_name: actor, action_name: action, target_id: target
    }),
    auditRecent: () => rpc('store_audit_recent', {}),
    createOrder: order => rpc('store_order_create', { details: order }),
    orders: ({ status, query, page }) => rpc('store_order_list', { desired_status: status, search_text: query, page_number: page }),
    resetOrders: actor => rpc('store_reset_orders', { actor_name: actor }),
    changeOrder: (id, status, actor) => rpc('store_order_status_audited', { order_id: id, next_status: status, actor_name: actor }),
    async putMedia(path, blob) {
      const { response } = await call('/storage/v1/object/store-images/' + objectKey(path), { method: 'POST', blob });
      if (!response.ok) throw new ApiError(503, 'upload_failed');
    },
    async removeMedia(path) {
      const { response } = await call('/storage/v1/object/store-images', { method: 'DELETE', data: { prefixes: [objectKey(path)] } });
      if (!response.ok && response.status !== 404) throw new ApiError(503, 'upload_failed');
    },
    mediaUrl: path => url + '/storage/v1/object/public/store-images/' + objectKey(path)
  };
  const checkoutAvailable = Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);
  const verifyOrder = {
    available: checkoutAvailable,
    siteKey: checkoutAvailable ? env.TURNSTILE_SITE_KEY : null,
    async check(token, request) {
      if (!checkoutAvailable) throw new ApiError(503, 'setup_required');
      if (typeof token !== 'string' || token.length > 2048 || !token) throw new ApiError(400, 'verify_order');
      const params = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token });
      const ip = request.headers.get('CF-Connecting-IP');
      if (ip) params.set('remoteip', ip);
      const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: params });
      if (!response.ok) throw new ApiError(503, 'service_unavailable');
      const result = await response.json();
      if (!result.success || result.action !== 'order' || result.hostname !== new URL(request.url).hostname)
        throw new ApiError(400, 'verify_order');
    }
  };
  return { auth, repo, verifyOrder };
}
