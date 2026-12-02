import '../assets/js/categories.js';
import { imageLimit, readWebp } from './webp.mjs';
import { digestKey } from './security.mjs';

export const statuses = ['new', 'contacted', 'confirmed', 'completed', 'cancelled'];
const categories = new Set(globalThis.amineCategories.map(([id]) => id));
const productId = /^[a-z0-9][a-z0-9-]{0,63}$/;
const requestId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const uploadId = /^\/media\/[a-f0-9-]{36}\.webp$/;
const maxAge = 24 * 60 * 60 * 1000;
const trafficSources = new Set(['instagram', 'facebook', 'tiktok', 'whatsapp', 'search', 'other', 'direct']);
const connectionTypes = new Set(['wifi', 'cellular', 'ethernet', 'other', 'unknown']);

export class ApiError extends Error {
  constructor(status, code, retryAfter) {
    super(code);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}
const reject = (status, code) => { throw new ApiError(status, code); };
const trim = (value, max) => typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value) ? value.trim() : '';
export function phoneNumber(input) {
  let value = trim(input, 40).replace(/[\s().-]/g, '')
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x6f0));
  if (/^0[5-7]\d{8}$/.test(value)) value = '+212' + value.slice(1);
  if (value.startsWith('00')) value = '+' + value.slice(2);
  return /^\+[1-9]\d{7,14}$/.test(value) ? value : '';
}
const listPublic = state => state.products.filter(product => product.published)
  .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));

const payload = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
});
function cookie(request, name) {
  return request.headers.get('Cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(name + '='))?.slice(name.length + 1) ?? '';
}
function setCookie(response, request, name, value, age) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  response.headers.append('Set-Cookie', name + '=' + value + '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' + age + secure);
  return response;
}
async function bytes(request, max) {
  if (Number(request.headers.get('Content-Length')) > max) reject(413, 'request_too_large');
  if (!request.body) reject(400, 'invalid_request');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      reject(413, 'request_too_large');
    }
    chunks.push(value);
  }
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer.buffer;
}
async function body(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) reject(415, 'invalid_request');
  const content = await bytes(request, 32_000);
  let data;
  try { data = JSON.parse(new TextDecoder().decode(content)); }
  catch { reject(400, 'invalid_request'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) reject(400, 'invalid_request');
  return data;
}
function sameOrigin(request) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) reject(403, 'invalid_origin');
}
async function edit(repo, change, audit) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { version, state } = await repo.readState();
    const result = change(state);
    if (await repo.writeState(version, state, audit)) return result;
  }
  reject(409, 'retry');
}
function validImage(state, path) {
  return typeof path === 'string' && (state.stock.includes(path) || state.media[path]?.status === 'ready');
}
function createProduct(state, data, id) {
  const name = trim(data.name, 120);
  const fr = trim(data.fr, 120);
  if (!name || !fr || !categories.has(data.category) ||
      !Number.isInteger(data.position) || data.position < 0 || data.position > 9999 ||
      typeof data.published !== 'boolean' || !Array.isArray(data.images) ||
      data.images.length < 1 || data.images.length > 5 ||
      new Set(data.images).size !== data.images.length ||
      data.images.some(image => !validImage(state, image))) reject(400, 'invalid_product');
  return { photo: id, name, fr, category: data.category, position: data.position, published: data.published,
    images: data.images, image: data.images[0] };
}
function createSettings(state, data) {
  const phone = phoneNumber(data.phone);
  const heroImage = data.heroImage ?? null;
  const heroProduct = data.heroProduct === '' ? null : data.heroProduct ?? null;
  if (!phone || (heroImage !== null && !validImage(state, heroImage)) ||
      (heroProduct !== null && (typeof heroProduct !== 'string' || !productId.test(heroProduct) ||
        !state.products.some(product => product.photo === heroProduct)))) reject(400, 'invalid_settings');
  return { phone, heroImage, heroProduct };
}
function orderData(data) {
  const name = trim(data.name, 100);
  const phone = phoneNumber(data.phone);
  if (!name || !phone || typeof data.requestId !== 'string' || !requestId.test(data.requestId) ||
      !Array.isArray(data.items) || !data.items.length || data.items.length > 30) reject(400, 'invalid_order');
  const seen = new Set();
  const items = data.items.map(item => {
    if (!item || typeof item.id !== 'string' || !productId.test(item.id) || seen.has(item.id) ||
        !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) reject(400, 'invalid_order');
    seen.add(item.id);
    return { id: item.id, quantity: item.quantity };
  });
  return { name, phone, items, requestId: data.requestId };
}
export function snapshotOrder(state, order) {
  const items = order.items.map(item => {
    const product = state.products.find(candidate => candidate.photo === item.id && candidate.published);
    if (!product) reject(409, 'item_unavailable');
    return { ...item, name: product.name, fr: product.fr };
  });
  return { ...order, items };
}
async function cleanMedia(repo) {
  const { state } = await repo.readState();
  const eligible = ([, entry]) => entry.status === 'purging' || Date.now() - entry.created > maxAge;
  if (!Object.entries(state.media).some(eligible)) return;
  const paths = await edit(repo, current => {
    const used = new Set([...current.products.flatMap(product => product.images), current.settings.heroImage]);
    return Object.entries(current.media).filter(entry => eligible(entry) && !used.has(entry[0]))
      .slice(0, 30).map(([path, entry]) => {
        entry.status = 'purging';
        return path;
      });
  });
  for (const path of paths) {
    try { await repo.removeMedia(path); }
    catch { continue; }
    await edit(repo, current => { delete current.media[path]; });
  }
}
async function upload(request, repo) {
  if (request.headers.get('Content-Type') !== 'image/webp') reject(415, 'invalid_image');
  const data = await bytes(request, imageLimit);
  if (!readWebp(data)) reject(400, 'invalid_image');
  const path = '/media/' + crypto.randomUUID() + '.webp';
  await edit(repo, state => { state.media[path] = { status: 'pending', created: Date.now() }; });
  await repo.putMedia(path, data);
  await edit(repo, state => { state.media[path].status = 'ready'; });
  return payload({ path }, 201);
}

export function createApi(repo, auth, verifyOrder) {
  return async request => {
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      const method = request.method;
      const adminSession = cookie(request, 'amine_session');
      if (!['GET', 'HEAD'].includes(method)) sameOrigin(request);
      if (path === '/api/catalog' && method === 'GET') {
        const { state } = await repo.readState();
        return payload({ products: listPublic(state), settings: state.settings, challenge: verifyOrder.siteKey || null, checkout: verifyOrder.available !== false });
      }
      if (path === '/api/analytics' && method === 'POST') {
        if (!adminSession && request.headers.get('Sec-GPC') !== '1' && request.headers.get('DNT') !== '1') {
          await auth.guard('analytics', request);
          const { id, visitor, source, connection } = await body(request);
          if (typeof id !== 'string' || !requestId.test(id) || typeof visitor !== 'string' ||
              !requestId.test(visitor) || !trafficSources.has(source) || !connectionTypes.has(connection)) {
            reject(400, 'invalid_request');
          }
          const visitorKey = await digestKey(visitor);
          await repo.trackView({ id, visitorKey, source, connection });
        }
        return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
      }
      if (path === '/api/orders' && method === 'POST') {
        await auth.guard('orders', request);
        const data = await body(request);
        const order = orderData(data);
        await verifyOrder.check(data.challenge, request);
        return payload(await repo.createOrder(order), 201);
      }
      if (path === '/api/auth/login' && method === 'POST') {
        await auth.guard('login', request);
        const data = await body(request);
        const email = trim(data.email, 254).toLowerCase();
        let session;
        try {
          session = await auth.login(email, trim(data.password, 128));
        } catch (error) {
          if (error.code === 'invalid_login') await repo.audit({ actor: auth.loginActor(email), action: 'login_failure' });
          throw error;
        }
        await repo.audit({ actor: session.email, action: 'login_success' });
        const response = setCookie(payload({ email: session.email }), request, 'amine_session', session.token, session.age);
        return setCookie(response, request, 'amine_recovery', '', 0);
      }
      if (path === '/api/auth/recovery' && method === 'POST') {
        await auth.guard('recovery', request);
        const data = await body(request);
        const verifier = await auth.sendRecovery(trim(data.email, 254).toLowerCase(), url.origin);
        const response = payload({ ok: true, delivery: auth.recoveryLink ? 'link' : 'code' });
        return verifier ? setCookie(response, request, 'amine_verifier', verifier, 600) : response;
      }
      if (path === '/api/auth/recovery-link' && method === 'POST') {
        await auth.guard('verify', request);
        const data = await body(request);
        if (!auth.verifyLink || typeof data.code !== 'string' || !requestId.test(data.code)) reject(400, 'invalid_code');
        const recovery = await auth.verifyLink(data.code, cookie(request, 'amine_verifier'));
        const response = setCookie(payload({ ok: true, email: recovery.email }), request, 'amine_recovery', recovery.token, 600);
        setCookie(response, request, 'amine_session', '', 0);
        return setCookie(response, request, 'amine_verifier', '', 0);
      }
      if (path === '/api/auth/verify' && method === 'POST') {
        const data = await body(request);
        const email = trim(data.email, 254).toLowerCase();
        await auth.guard('verify', request, email);
        if (typeof data.code !== 'string' || !/^\d{6}$/.test(data.code)) reject(400, 'invalid_code');
        const recovery = await auth.verify(email, data.code);
        const response = setCookie(payload({ ok: true }), request, 'amine_recovery', recovery.token, 600);
        return setCookie(response, request, 'amine_session', '', 0);
      }
      if (path === '/api/auth/password' && method === 'PUT') {
        const data = await body(request);
        const password = typeof data.password === 'string' ? data.password : '';
        if (password.length < 12 || password.length > 128 || password !== password.trim()) reject(400, 'invalid_password');
        await auth.changePassword(cookie(request, 'amine_recovery'), password);
        const response = setCookie(payload({ ok: true }), request, 'amine_recovery', '', 0);
        return setCookie(response, request, 'amine_session', '', 0);
      }
      if (path === '/api/auth/logout' && method === 'POST') {
        await auth.logout(adminSession);
        const response = setCookie(payload({ ok: true }), request, 'amine_session', '', 0);
        return setCookie(response, request, 'amine_recovery', '', 0);
      }
      if (!path.startsWith('/api/admin/')) reject(404, 'not_found');
      const user = await auth.user(adminSession);
      if (!user) reject(401, 'unauthorized');
      if (path === '/api/admin/audit' && method === 'GET') return payload(await repo.auditRecent());
      if (path === '/api/admin/analytics' && method === 'GET') {
        const days = Number(url.searchParams.get('days') ?? 7);
        if (![1, 7, 30].includes(days)) reject(400, 'invalid_request');
        return payload(await repo.analytics(days));
      }
      if (path === '/api/admin/analytics' && method === 'DELETE') {
        await repo.resetAnalytics(user.email);
        return payload({ ok: true });
      }
      if (path === '/api/admin/state' && method === 'GET') {
        const { state } = await repo.readState();
        return payload({ email: user.email, products: state.products, settings: state.settings });
      }
      if (path === '/api/admin/media' && method === 'POST') return await upload(request, repo);
      if (path === '/api/admin/cleanup' && method === 'POST') {
        await cleanMedia(repo);
        return payload({ ok: true });
      }
      if (path === '/api/admin/products' && method === 'POST') {
        const data = await body(request);
        const id = crypto.randomUUID();
        const product = await edit(repo, state => {
          const created = createProduct(state, data, id);
          state.products.push(created);
          return created;
        }, { actor: user.email, action: 'product_create', target: id });
        return payload(product, 201);
      }
      const productMatch = path.match(/^\/api\/admin\/products\/([a-z0-9-]+)$/);
      if (productMatch && productId.test(productMatch[1]) && ['PUT', 'DELETE'].includes(method)) {
        const id = productMatch[1];
        const data = method === 'PUT' ? await body(request) : null;
        const updated = await edit(repo, state => {
          const index = state.products.findIndex(product => product.photo === id);
          if (index < 0) reject(404, 'not_found');
          if (method === 'DELETE') {
            state.products.splice(index, 1);
            if (state.settings.heroProduct === id) state.settings.heroProduct = null;
            return { ok: true };
          }
          const product = createProduct(state, data, id);
          state.products[index] = product;
          return product;
        }, { actor: user.email, action: method === 'DELETE' ? 'product_delete' : 'product_update', target: id });
        return payload(updated);
      }
      if (path === '/api/admin/settings' && method === 'PUT') {
        const data = await body(request);
        return payload(await edit(repo, state => {
          state.settings = createSettings(state, data);
          return state.settings;
        }, { actor: user.email, action: 'settings_update', target: null }));
      }
      if (path === '/api/admin/orders' && method === 'GET') {
        const status = url.searchParams.get('status') || null;
        if (status && !statuses.includes(status)) reject(400, 'invalid_status');
        const page = Number(url.searchParams.get('page') || 0);
        if (!Number.isInteger(page) || page < 0 || page > 10_000) reject(400, 'invalid_request');
        const query = trim(url.searchParams.get('q'), 100);
        return payload(await repo.orders({ status, query: phoneNumber(query) || query, page }));
      }
      if (path === '/api/admin/orders' && method === 'DELETE') {
        await repo.resetOrders(user.email);
        return payload({ ok: true });
      }
      const orderMatch = path.match(/^\/api\/admin\/orders\/([a-f0-9-]+)$/);
      if (orderMatch && method === 'PATCH' && requestId.test(orderMatch[1])) {
        const data = await body(request);
        if (!statuses.includes(data.status)) reject(400, 'invalid_status');
        return payload(await repo.changeOrder(orderMatch[1], data.status, user.email));
      }
      reject(404, 'not_found');
    } catch (error) {
      if (error instanceof ApiError) {
        const response = payload({ error: error.code }, error.status);
        if (error.retryAfter) response.headers.set('Retry-After', String(error.retryAfter));
        return response;
      }
      console.error('AMINE API operation failed', error?.code || error?.name);
      return payload({ error: 'server_error' }, 500);
    }
  };
}

export function isMediaPath(path) { return uploadId.test(path); }
