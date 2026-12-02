import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { Readable } from 'node:stream';
import { runInNewContext } from 'node:vm';
import { createApi, isMediaPath } from '../server/api.mjs';
import { localServices } from '../server/local.mjs';

const project = resolve('.');
const staticRoot = resolve('dist');
const directory = resolve(process.env.LOCAL_SECRET_DIR || '.local');
const email = (process.env.LOCAL_ADMIN_EMAIL || 'admin@example.test').toLowerCase();
const password = process.env.LOCAL_ADMIN_PASSWORD || randomBytes(12).toString('base64url');
if (password.length < 12 || password.length > 128 || password !== password.trim()) throw new Error('Invalid preview password');
const seed = runInNewContext(readFileSync('assets/js/products.js', 'utf8') + '\ncatalog;').map(
  (product, index) => ({ ...product, images: [product.image], published: true, position: index + 1 })
);
const firstRun = !statSync(resolve(directory, 'store.sqlite'), { throwIfNoEntry: false });
const mailpit = process.env.LOCAL_MAILPIT_URL && new URL(process.env.LOCAL_MAILPIT_URL);
if (mailpit && (mailpit.protocol !== 'http:' || mailpit.hostname !== '127.0.0.1' || mailpit.username || mailpit.password)) {
  throw new Error('Mailpit must be on loopback');
}
const deliverMail = mailpit ? async (recipient, code) => {
  const response = await fetch(new URL('/api/v1/send',mailpit), {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(5_000),
    headers:{'Content-Type':'application/json'}, body:JSON.stringify({
      From:{Email:'no-reply@example.test',Name:'AMINE COSTUME'}, To:[{Email:recipient}],
      Subject:'AMINE COSTUME · كود استرجاع كلمة السر', Text:'Recovery code: ' + code + '\nصالح لمدة 10 دقايق.'
    })
  });
  if (!response.ok) throw new Error('Local mail delivery failed');
} : undefined;
const { auth, repo, verifyOrder, close } = localServices({ directory, products: seed, email, password, deliverMail });
const api = createApi(repo, auth, verifyOrder);
const port = Number(process.env.PORT || 4180);
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.jpg':'image/jpeg', '.png':'image/png',
  '.webp':'image/webp', '.wasm':'application/wasm', '.txt':'text/plain; charset=utf-8' };
if (staticRoot !== resolve(project, 'dist')) throw new Error('Invalid static directory');
const staticSecurity = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cache-Control': 'no-store'
};
const hostHeaders = JSON.parse(readFileSync('vercel.json','utf8')).headers;
const htmlSecurity = admin => Object.fromEntries([
  ...hostHeaders.find(entry => entry.source === '/:path*').headers,
  ...hostHeaders.find(entry => admin ? entry.source === '/admin' : entry.source.startsWith('/((?!')).headers
].map(({ key, value }) => [key, value]));
async function handle(request) {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith('/api/')) return api(request);
  if (!['GET','HEAD'].includes(request.method)) return new Response(null, { status: 405 });
  if (pathname === '/_local/mail') {
    if (mailpit) return Response.redirect(mailpit.href, 303);
    const mail = auth.inbox();
    const html = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Local recovery inbox</title>' +
      '<h1>Local recovery inbox</h1><p>Test email stays on this computer.</p><pre>' +
      (mail ? 'Recovery code: ' + mail.code : 'There is no active recovery code.') + '</pre>';
    return new Response(html, { headers: { ...staticSecurity, 'Content-Type': mime['.html'] } });
  }
  if (isMediaPath(pathname)) {
    const file = repo.media(pathname);
    return new Response(file, { status: file ? 200 : 404, headers: { ...staticSecurity, 'Content-Type': mime['.webp'] } });
  }
  const route = pathname === '/' ? '/index.html' : pathname === '/admin' || pathname === '/admin/' ? '/admin.html' : pathname;
  const file = resolve(staticRoot, '.' + decodeURIComponent(route));
  const contentType = mime[extname(file)];
  if (!file.startsWith(staticRoot + sep) || file === resolve(staticRoot, '_worker.js') ||
      !contentType || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
    return new Response(readFileSync(resolve(staticRoot, '404.html')), {
      status: 404, headers: { ...staticSecurity, 'Content-Type': mime['.html'] }
    });
  }
  return new Response(readFileSync(file), { headers: { ...staticSecurity,
    ...(extname(file) === '.html' && htmlSecurity(route === '/admin.html')), 'Content-Type': contentType } });
}
const server = createServer(async (incoming, outgoing) => {
  if (!/^127\.0\.0\.1(?::\d+)?$/.test(incoming.headers.host || '')) {
    outgoing.writeHead(403).end();
    return;
  }
  try {
    const origin = 'http://' + incoming.headers.host;
    const url = new URL(incoming.url, origin);
    if (url.origin !== origin) { outgoing.writeHead(403).end(); return; }
    const init = { method: incoming.method, headers: incoming.headers };
    if (!['GET','HEAD'].includes(init.method)) Object.assign(init, { body: Readable.toWeb(incoming), duplex: 'half' });
    const response = await handle(new Request(url, init));
    outgoing.statusCode = response.status;
    for (const [key, value] of response.headers) if (key !== 'set-cookie') outgoing.setHeader(key, value);
    const cookies = response.headers.getSetCookie();
    if (cookies.length) outgoing.setHeader('Set-Cookie', cookies);
    if (response.body && incoming.method !== 'HEAD') Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  } catch (error) {
    console.error('Preview request failed', error.name);
    if (!outgoing.headersSent) outgoing.writeHead(500);
    outgoing.end();
  }
});
server.listen(port, '127.0.0.1', () => {
  const origin = 'http://127.0.0.1:' + server.address().port;
  console.log('Store:', origin, '\nAdmin:', origin + '/admin', '\nLocal recovery inbox:', origin + '/_local/mail');
  if (firstRun && !process.env.LOCAL_ADMIN_PASSWORD) console.log('Preview admin:', email, '\nOne-time setup password:', password);
  else if (firstRun) console.log('Preview admin:', email, '(password from LOCAL_ADMIN_PASSWORD)');
});
for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => server.close(() => { close(); process.exit(0); }));
