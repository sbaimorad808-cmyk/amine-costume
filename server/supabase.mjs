import { ApiError } from './api.mjs';

export function hostedServices(env) {
  const url = env.SUPABASE_URL?.replace(/\/$/, '');
  if (!url || !env.SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY ||
      !env.ADMIN_EMAIL || !env.ADMIN_USER_ID) {
    throw new ApiError(503, 'setup_required');
  }
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  const email = env.ADMIN_EMAIL.toLowerCase();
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
  async function recoveryGrant(response, result) {
    rateLimited(response);
    available(response);
    if (!response.ok || !isAdmin(result?.user)) throw new ApiError(400, 'invalid_code');
    const token = crypto.randomUUID();
    await rpc('store_recovery_issue', { grant_id: token, access: result.access_token });
    return { token, email };
  }
  const auth = {
    recoveryLink,
    async login(input, password) {
      if (input !== email) throw new ApiError(401, 'invalid_login');
      const { response, result } = await authRequest('token?grant_type=password', 'POST', { email, password });
      rateLimited(response);
      available(response);
      if (!response.ok || !isAdmin(result?.user)) throw new ApiError(401, 'invalid_login');
      return { email, token: result.access_token, age: Math.min(result.expires_in ?? 3600, 3600) };
    },
    async user(token) {
      if (!token) return null;
      const { response, result } = await authRequest('user', 'GET', undefined, token);
      available(response);
      return response.ok && isAdmin(result) ? { email } : null;
    },
    async logout(token) {
      if (token) await authRequest('logout?scope=local', 'POST', undefined, token);
    },
    async sendRecovery(input, origin) {
      if (!recoveryLink) {
        if (input !== email) return;
        const { response } = await authRequest('recover', 'POST', { email });
        rateLimited(response);
        if (!response.ok) throw new ApiError(503, 'service_unavailable');
        return;
      }
      const random = crypto.getRandomValues(new Uint8Array(32));
      const base64url = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
      const verifier = base64url(random);
      if (input !== email) return verifier;
      const redirect = new URL('/admin', origin);
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      const { response } = await authRequest('recover?redirect_to=' + encodeURIComponent(redirect.href), 'POST', {
        email, code_challenge: base64url(new Uint8Array(digest)), code_challenge_method: 's256'
      });
      rateLimited(response);
      if (!response.ok) throw new ApiError(503, 'service_unavailable');
      return verifier;
    },
    async verify(input, code) {
      if (input !== email) throw new ApiError(400, 'invalid_code');
      const { response, result } = await authRequest('verify', 'POST', { email, token: code, type: 'recovery' });
      return recoveryGrant(response, result);
    },
    async verifyLink(code, verifier) {
      if (!recoveryLink || !/^[\w-]{43}$/.test(verifier)) throw new ApiError(400, 'invalid_code');
      const { response, result } = await authRequest('token?grant_type=pkce', 'POST', {
        auth_code: code, code_verifier: verifier
      });
      return recoveryGrant(response, result);
    },
    async changePassword(token, password) {
      if (!/^[a-f0-9-]{36}$/.test(token)) throw new ApiError(401, 'invalid_code');
      const access = await rpc('store_recovery_consume', { grant_id: token });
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
    writeState: (version, state) => rpc('store_write', { expected_version: version, new_data: state }),
    createOrder: order => rpc('store_order_create', { details: order }),
    orders: ({ status, query, page }) => rpc('store_order_list', { desired_status: status, search_text: query, page_number: page }),
    changeOrder: (id, status) => rpc('store_order_status', { order_id: id, next_status: status }),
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
