import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createApi } from '../server/api.mjs';
import { localServices } from '../server/local.mjs';
import { hostedServices } from '../server/supabase.mjs';
import { readWebp } from '../server/webp.mjs';
import worker from '../server/worker.mjs';

const admin = 'admin@example.test';
const originalPassword = 'sample-local-password';
const image = 'assets/images/catalog/suits/navy-jacket.jpg';
const product = { photo:'navy-jacket', name:'سترة كحلية', fr:'Veste bleu marine', category:'suits',
  position:1, published:true, images:[image], image };
const origin = 'http://127.0.0.1:4180';
const webp = Uint8Array.from(Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64')).buffer;
const requestId = () => crypto.randomUUID();
function cookies(response, name) {
  return response.headers.getSetCookie().find(value => value.startsWith(name + '='))?.split(';')[0] ?? '';
}

test('hosted recovery mail relays only a signed code for the configured administrator', async t => {
  const key = Buffer.alloc(32, 7);
  const relaySecret = 'a'.repeat(64);
  const requestTime = Math.floor(Date.now() / 1000);
  const env = {
    ADMIN_EMAIL: admin,
    ADMIN_USER_ID: 'test-admin',
    AUTH_EMAIL_HOOK_SECRET: 'v1,whsec_' + key.toString('base64'),
    AUTH_MAIL_RELAY_SECRET: relaySecret,
    AUTH_MAIL_RELAY_URL: 'https://script.google.com/macros/s/example/exec'
  };
  const mock = t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(url, env.AUTH_MAIL_RELAY_URL);
    assert.deepEqual(JSON.parse(request.body), { secret: relaySecret, id: 'msg_test', code: '012345' });
    return Response.json({ ok: true });
  });
  function send(email, { timestamp = requestTime, valid = true } = {}) {
    const body = JSON.stringify({ user: { id: env.ADMIN_USER_ID, email },
      email_data: { email_action_type: 'recovery', token: '012345' } });
    const mac = createHmac('sha256', valid ? key : Buffer.alloc(32)).update(`msg_test.${timestamp}.${body}`);
    const headers = { 'webhook-id': 'msg_test', 'webhook-timestamp': String(timestamp),
      'webhook-signature': 'v1,' + mac.digest('base64') };
    return worker.fetch(new Request(origin + '/api/auth/send-email', { method: 'POST', headers, body }), env);
  }
  assert.equal((await send(admin, { valid: false })).status, 403);
  assert.equal((await send(admin, { timestamp: requestTime - 301 })).status, 403);
  assert.equal((await send('other@example.test')).status, 400);
  assert.equal(mock.mock.callCount(), 0);
  assert.equal((await send(admin)).status, 200);
  assert.equal(mock.mock.callCount(), 1);
});

test('hosted code recovery requests and verifies a numeric Supabase token', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([new URL(url).pathname, JSON.parse(options.body)]);
    return Response.json({ user: { id: 'test-admin', email: admin }, access_token: 'test-token' });
  });
  const { auth } = hostedServices({
    SUPABASE_URL: 'https://example.test',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
    ADMIN_EMAIL: admin,
    ADMIN_USER_ID: 'test-admin',
    AUTH_RECOVERY_METHOD: 'code'
  });
  assert.equal(auth.recoveryLink, false);
  assert.equal(await auth.sendRecovery(admin, origin), undefined);
  assert.equal(await auth.sendRecovery('other@example.test', origin), undefined);
  await assert.rejects(auth.verifyLink('dummy', 'a'.repeat(43)));
  const grant = await auth.verify(admin, '012345');
  assert.equal(grant.email, admin);
  assert.deepEqual(calls, [
    ['/auth/v1/recover', { email: admin }],
    ['/auth/v1/verify', { email: admin, token: '012345', type: 'recovery' }],
    ['/rest/v1/rpc/store_recovery_issue', { grant_id: grant.token, access: 'test-token' }]
  ]);
});

test('local server contract: admin, media, catalog, checkout, and recovery', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'amine-tests-'));
  const { auth, repo, verifyOrder, close } = localServices({
    directory, products:[product], email:admin, password:originalPassword
  });
  const api = createApi(repo, auth, verifyOrder);
  function send(path, { method = 'GET', data, session = '', input = origin, binary } = {}) {
    const headers = { Cookie: session, Origin: input };
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    if (binary) headers['Content-Type'] = 'image/webp';
    return api(new Request(origin + '/api' + path, { method, headers,
      body: binary ?? (data === undefined ? undefined : JSON.stringify(data)) }));
  }
  const db = new DatabaseSync(join(directory, 'store.sqlite'));
  try {
    assert.equal((await send('/admin/state')).status, 401);
    assert.equal((await send('/admin/orders')).status, 401);
    assert.equal((await send('/auth/login', { method:'POST', input:'https://unrelated.test',
      data:{ email:admin, password:originalPassword } })).status, 403);
    const signIn = await send('/auth/login', { method:'POST', data:{ email:admin, password:originalPassword } });
    assert.equal(signIn.status, 200);
    assert.match(signIn.headers.get('Set-Cookie'), /HttpOnly.*SameSite=Strict/);
    const session = cookies(signIn, 'amine_session');
    const options = { session };
    const catalog = await (await send('/catalog')).json();
    assert.equal(catalog.products[0].image, image);
    assert.equal(catalog.settings.phone, '+212614102807');

    const order = { name:'فاطمة', phone:'06 12 34 56 78', requestId:requestId(), items:[{id:product.photo, quantity:2}] };
    const firstOrder = await send('/orders', { method:'POST', data:order });
    assert.equal(firstOrder.status, 201);
    const { reference } = await firstOrder.json();
    assert.match(reference, /^AC-[A-F0-9]{8}$/);
    const retry = await send('/orders', { method:'POST', data:order });
    assert.deepEqual(await retry.json(), { reference });
    const conflict = await send('/orders', { method:'POST', data:{ ...order, name:'اسم مختلف' } });
    assert.equal(conflict.status, 409);

    assert.deepEqual(readWebp(webp), [1,1]);
    assert.equal((await send('/admin/media', {...options, method:'POST', binary: new ArrayBuffer(350_001) })).status, 413);
    assert.equal((await send('/admin/media', {...options, method:'POST', binary: new ArrayBuffer(40) })).status, 400);
    const file = await send('/admin/media', { ...options, method:'POST', binary:webp });
    assert.equal(file.status, 201);
    const { path } = await file.json();
    assert.equal(repo.media(path).byteLength, webp.byteLength);
    const newcomer = await send('/admin/products', { ...options, method:'POST',
      data:{ ...product, name:'منتج إضافي', category:'shirts', images:[path,image] } });
    assert.equal(newcomer.status, 201);
    const record = await newcomer.json();
    assert.equal(record.image, path);
    assert.equal(record.category, 'shirts');
    const old = await send('/admin/products/' + product.photo, {...options, method:'PUT',
      data:{ ...product, name:'اسم جديد', published:false } });
    assert.equal(old.status, 200);
    const unavailable = await send('/orders', { method:'POST', data:{ ...order, requestId:requestId() } });
    assert.equal(unavailable.status, 409);

    const settings = await send('/admin/settings', { ...options, method:'PUT',
      data:{ phone:'+212 614-102807', heroProduct:record.photo, heroImage:path } });
    assert.equal(settings.status, 200);
    assert.equal((await send('/admin/products/' + record.photo, {...options, method:'DELETE'})).status, 200);
    const result = await (await send('/admin/orders?q=' + reference, options)).json();
    assert.equal(result.orders[0].items[0].name, product.name);
    assert.equal(result.orders[0].phone, '+212612345678');
    assert.equal((await (await send('/admin/orders?status=&q=0612345678', options)).json()).orders.length, 1);
    const patch = await send('/admin/orders/' + result.orders[0].id, { ...options, method:'PATCH',
      data:{ status:'confirmed' } });
    assert.equal((await patch.json()).status,'confirmed');
    assert.equal((await (await send('/admin/orders?status=new', options)).json()).orders.length, 0);

    function recover() { return send('/auth/recovery', { method:'POST', data:{ email:admin } }); }
    function verify(code) { return send('/auth/verify', { method:'POST', data:{ email:admin, code } }); }
    assert.equal((await recover()).status, 200);
    let { code } = auth.inbox();
    assert.match(code, /^\d{6}$/);
    assert.equal((await verify(code === '123456' ? '234567' : '123456')).status, 400);
    db.exec('UPDATE recovery SET expires=0, sent=0');
    assert.equal((await verify(code)).status, 400);
    assert.equal((await recover()).status, 200);
    ({ code } = auth.inbox());
    const verified = await verify(code);
    assert.equal(verified.status, 200);
    assert.equal((await verify(code)).status, 400);
    const recovery = cookies(verified, 'amine_recovery');
    assert.equal((await send('/admin/state', { session:recovery })).status, 401);
    assert.equal((await send('/auth/password', { method:'PUT', session,
      data:{ password:'new-password-local-fixture' } })).status, 401);
    assert.equal((await send('/auth/password', { method:'PUT', session:recovery,
      data:{ password:'new-password-local-fixture' } })).status, 200);
    assert.equal((await send('/admin/state', { session })).status, 401);
    assert.equal((await send('/auth/login', { method:'POST', data:{ email:admin, password:originalPassword } })).status, 401);
    assert.equal((await send('/auth/login', { method:'POST', data:{ email:admin, password:'new-password-local-fixture' } })).status, 200);
  } finally { db.close(); close(); await rm(directory, { recursive:true, force:true }); }
});

test('hosted SQL migration, private roles, atomic order snapshots and one-time grants', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA storage; CREATE TABLE storage.buckets (id text primary key, name text, public bool,
        file_size_limit integer, allowed_mime_types text[]);`);
    for (const file of ['202612010001_store.sql','202612010002_seed.sql','202612010003_categories.sql','202612020004_analytics.sql']) {
      await db.exec(await readFile('supabase/migrations/' + file, 'utf8'));
    }
    await db.exec('SET ROLE anon');
    await assert.rejects(db.query('SELECT public.store_read()'), /permission denied/);
    await assert.rejects(db.query('SELECT * FROM private.store_orders'), /permission denied/);
    await assert.rejects(db.query('SELECT public.store_analytics(7)'), /permission denied/);
    await assert.rejects(db.query("SELECT public.store_track_view(gen_random_uuid(),repeat('a',64),'direct','unknown')"), /permission denied/);
    await db.exec('SET ROLE authenticated');
    await assert.rejects(db.query('SELECT public.store_order_list(null,\'\',0)'), /permission denied/);
    await db.exec('SET ROLE service_role');
    const firstView = requestId();
    await db.query('SELECT public.store_track_view($1,$2,$3,$4)', [firstView, 'a'.repeat(64), 'instagram', 'wifi']);
    await db.query('SELECT public.store_track_view($1,$2,$3,$4)', [firstView, 'a'.repeat(64), 'instagram', 'wifi']);
    await db.query('SELECT public.store_track_view($1,$2,$3,$4)', [requestId(), 'a'.repeat(64), 'instagram', 'wifi']);
    await db.query('SELECT public.store_track_view($1,$2,$3,$4)', [requestId(), 'b'.repeat(64), 'facebook', 'unknown']);
    const analytics = (await db.query('SELECT public.store_analytics(7) AS value')).rows[0].value;
    assert.deepEqual(analytics, { visitors:2, pageviews:3, sources:{ instagram:2, facebook:1 },
      connections:{ wifi:2, unknown:1 } });
    const { rows:[{ value }] } = await db.query('SELECT public.store_read() AS value');
    assert.equal(value.state.products.length, 21);
    assert.equal(value.state.products.filter(item => item.category === 'jackets').length, 4);
    const details = { name:'Test', phone:'+212612345678', requestId:requestId(), items:[{id:product.photo, quantity:1}] };
    const create = async () => (await db.query('SELECT public.store_order_create($1) AS value', [details])).rows[0].value;
    const saved = await create();
    assert.deepEqual(await create(),saved);
    value.state.products.find(item => item.photo === product.photo).published = false;
    const update = async () => (await db.query('SELECT public.store_write($1,$2) AS value', [value.version,value.state])).rows[0].value;
    assert.equal(await update(), true);
    assert.equal(await update(), false);
    const other = { ...details, requestId:requestId() };
    await assert.rejects(db.query('SELECT public.store_order_create($1)', [other]), { code:'AC001' });
    const getOrders = async (page = 0) => (await db.query("SELECT public.store_order_list(null,'', $1) AS value", [page])).rows[0].value;
    const list = await getOrders();
    assert.equal(list.orders[0].items[0].name,product.name);
    assert.equal((await getOrders(1)).orders.length,0);
    const updated = await db.query("SELECT public.store_order_status($1,'contacted') AS value",[list.orders[0].id]);
    assert.equal(updated.rows[0].value.status,'contacted');
    const grant = requestId();
    await db.query("SELECT public.store_recovery_issue($1,'temporary-token')", [grant]);
    const consume = async () => (await db.query('SELECT public.store_recovery_consume($1) AS value', [grant])).rows[0].value;
    assert.equal(await consume(),'temporary-token');
    assert.equal(await consume(),null);
  } finally { await db.close(); }
});
