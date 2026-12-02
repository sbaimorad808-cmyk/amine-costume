import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { readWebp } from '../server/webp.mjs';

const directory = await mkdtemp(join(tmpdir(), 'amine-browser-'));
const password = 'local-browser-test-only';
const email = 'admin@example.test';
const start = spawn(process.execPath, ['scripts/serve.mjs'], { env: { ...process.env,
  PORT:'0', LOCAL_SECRET_DIR:directory, LOCAL_ADMIN_EMAIL:email, LOCAL_ADMIN_PASSWORD:password
}, stdio:['ignore','pipe','inherit'] });
let browser;
try {
  const origin = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Preview did not start')), 7000);
    let output = '';
    start.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/Store: (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) { clearTimeout(timeout); resolve(match[1]); }
    });
    start.once('error', error => { clearTimeout(timeout); reject(error); });
    start.once('exit', code => { clearTimeout(timeout); reject(new Error('Preview exited: ' + code)); });
  });
  const chrome = process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  browser = await chromium.launch({ headless:true, executablePath:existsSync(chrome) ? chrome : undefined,
    args:['--disable-gpu','--renderer-process-limit=1'] });
  const admin = await browser.newPage({ viewport:{width:390,height:844}, reducedMotion:'reduce' });
  admin.setDefaultTimeout(7500);
  const customer = await browser.newPage({ viewport:{width:390,height:844}, reducedMotion:'reduce' });
  customer.setDefaultTimeout(7500);
  async function checkCardActions() {
    const row = customer.locator('.card-actions').first();
    const { rowWidth, cart, details } = await row.evaluate(element => {
      const size = selector => { const {top, bottom, width, height} = element.querySelector(selector).getBoundingClientRect(); return {top,bottom,width,height}; };
      return { rowWidth:element.getBoundingClientRect().width, cart:size('.add-cart'), details:size('.card-details') };
    });
    assert.equal(cart.top,details.top);
    assert.equal(cart.bottom,details.bottom);
    assert.ok(cart.width + details.width <= rowWidth);
    assert.ok(cart.height>=44 && details.height>=44);
  }
  const errors = [];
  for (const page of [admin,customer]) page.on('pageerror', error => errors.push(error.message));
  for (const page of [admin,customer]) await page.addInitScript(() => {
    window.policyViolations = [];
    document.addEventListener('securitypolicyviolation', event => {
      window.policyViolations.push(event.violatedDirective + ': ' + event.blockedURI);
    });
  });
  async function checkPasswordToggle(id, value) {
    const field = admin.locator('#' + id);
    const toggle = admin.locator(`[aria-controls="${id}"]`);
    assert.equal(await field.getAttribute('type'), 'password');
    await toggle.click();
    assert.equal(await field.getAttribute('type'), 'text');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await field.inputValue(), value);
    await toggle.press('Space');
    assert.equal(await field.getAttribute('type'), 'password');
    assert.equal(await field.inputValue(), value);
  }
  await admin.goto(origin + '/admin');
  await admin.locator('#login [name=email]').fill(email);
  await admin.locator('#login [name=password]').fill(password);
  await checkPasswordToggle('login-password', password);
  await admin.locator('#login .primary').click();
  await admin.locator('#dashboard').waitFor();
  assert.equal(await admin.locator('#product-list li').count(),21);
  const adminCategory = admin.locator('#product-category');
  const adminProductSearch = admin.locator('#product-search');
  assert.equal(await adminCategory.locator('option').count(),16);
  await adminCategory.selectOption('shoes');
  await adminProductSearch.fill('bordeaux');
  assert.match(await admin.locator('#product-list').innerText(), /ما كاين حتى منتج مطابق/);
  await adminProductSearch.fill('cuir');
  const shoeRow = admin.locator('#product-list li');
  assert.equal(await shoeRow.count(),1);
  assert.match(await shoeRow.innerText(), /حذاء جلد/);
  await shoeRow.getByRole('button',{name:'تعديل'}).click();
  assert.equal(await admin.locator('#product-form [name=category]').inputValue(),'shoes');
  await admin.locator('#close-editor').click();
  await adminProductSearch.clear();
  await adminCategory.selectOption('');
  assert.equal(await admin.locator('#product-list li').count(),21);
  await customer.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', { configurable:true, value:{ type:'wifi' } });
  });
  const firstAnalytics = customer.waitForResponse(response => response.url().endsWith('/api/analytics'));
  await customer.goto(origin + '/?utm_source=instagram');
  assert.equal((await firstAnalytics).status(),204);
  const refreshedAnalytics = customer.waitForResponse(response => response.url().endsWith('/api/analytics'));
  await customer.reload();
  assert.equal((await refreshedAnalytics).status(),204);
  assert.equal((await customer.request.get(origin + '/api/admin/analytics')).status(),401);
  await admin.locator('[data-panel=analytics]').click();
  await admin.locator('#analytics-results').waitFor();
  assert.equal(await admin.locator('#analytics-visitors').textContent(),'1');
  assert.equal(await admin.locator('#analytics-pageviews').textContent(),'2');
  const firstSource = admin.locator('#analytics-sources .analytics-row').first();
  assert.equal(await firstSource.getAttribute('data-channel'),'instagram');
  assert.equal(await firstSource.locator('.analytics-count').textContent(),'2');
  assert.equal(await firstSource.locator('progress').evaluate(meter => meter.value),1);
  for (const channel of ['instagram','facebook','tiktok','whatsapp']) {
    const icon = admin.locator(`#analytics-sources [data-channel=${channel}] use`);
    assert.equal(await icon.getAttribute('href'),'#analytics-icon-' + channel);
  }
  assert.equal(await admin.locator('#analytics-connections [data-channel=wifi] .analytics-count').textContent(),'2');
  assert.equal(await admin.locator('#analytics-connection-note').isVisible(),false);
  const analyticsViewport = admin.viewportSize();
  await admin.setViewportSize({ width:390, height:844 });
  const cards = await admin.locator('.analytics-totals > div').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
  assert.equal(cards[0],cards[1]);
  assert.equal(await admin.locator('#analytics').evaluate(panel => panel.scrollWidth <= panel.clientWidth),true);
  const monthlyAnalytics = admin.waitForResponse(response => response.url().endsWith('/api/admin/analytics?days=30'));
  await admin.locator('#analytics-range label').filter({ hasText:'30 يوم' }).click();
  assert.equal((await monthlyAnalytics).status(),200);
  await admin.locator('#analytics-results').waitFor();
  assert.equal(await admin.locator('#analytics-pageviews').textContent(),'2');
  await admin.setViewportSize(analyticsViewport);
  const resetUrl = origin + '/api/admin/analytics';
  assert.equal((await customer.request.delete(resetUrl, { headers:{ Origin:origin } })).status(),401);
  assert.equal((await admin.request.delete(resetUrl, { headers:{ Origin:'https://example.test' } })).status(),403);
  await admin.locator('#open-analytics-reset').click();
  await admin.locator('#cancel-analytics-reset').click();
  assert.equal(await admin.locator('#analytics-pageviews').textContent(),'2');
  await admin.locator('#open-analytics-reset').click();
  const removedAnalytics = admin.waitForResponse(response => response.url() === resetUrl && response.request().method() === 'DELETE');
  await admin.locator('#analytics-reset button[type=submit]').click();
  assert.equal((await removedAnalytics).status(),200);
  await admin.locator('#analytics-reset').waitFor({ state:'hidden' });
  await admin.locator('#analytics-status').getByText('ما كايناش مشاهدات مسجّلة فهاد الفترة.').waitFor();
  assert.equal(await admin.locator('#analytics-pageviews').textContent(),'0');
  assert.equal(await admin.locator('#analytics-visitors').textContent(),'0');
  const nextView = customer.waitForResponse(response => response.url().endsWith('/api/analytics'));
  await customer.reload();
  assert.equal((await nextView).status(),204);
  assert.equal((await (await admin.request.get(resetUrl)).json()).pageviews,1);
  await admin.locator('[data-panel=products]').click();
  let releaseCatalog;
  const catalogGate = new Promise(resolve => { releaseCatalog = resolve; });
  await customer.route('**/api/catalog', async route => {
    await catalogGate;
    await route.continue();
  }, { times: 1 });
  await customer.goto(origin);
  await customer.locator('.catalog-loading').waitFor();
  assert.equal(await customer.locator('.grid').getAttribute('aria-busy'),'true');
  assert.equal(await customer.locator('.catalog-skeleton').count(),4);
  releaseCatalog();
  await customer.locator('.product-card').first().waitFor();
  assert.equal(await customer.locator('.catalog-loading').isVisible(),false);
  assert.equal(await customer.locator('.catalog-skeleton').count(),0);
  await checkCardActions();
  assert.equal(await customer.locator('.grid').getAttribute('aria-busy'),null);
  assert.equal(await customer.locator('.product-card').count(),4);
  assert.equal(await customer.locator('.filters button').count(),5);
  assert.equal(await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
  const viewAll = customer.locator('.collection-view-all a');
  assert.equal(await viewAll.getAttribute('href'),'catalog.html');
  await customer.locator('[data-category=suits]').click();
  assert.equal(await customer.locator('.product-card').count(),4);
  assert.equal(await viewAll.getAttribute('href'),'catalog.html?category=suits');
  await viewAll.click();
  await customer.locator('.product-card').first().waitFor();
  assert.equal(await customer.locator('.product-card').count(),11);
  assert.equal(await customer.locator('[data-category=suits]').getAttribute('aria-pressed'),'true');
  await customer.reload();
  await customer.locator('.product-card').first().waitFor();
  assert.equal(await customer.locator('.product-card').count(),11);
  assert.equal(await customer.locator('.hero').count(),0);
  assert.equal(await customer.locator('.collection-view-all').count(),0);
  assert.equal(await customer.locator('.filters button').count(),16);
  const firstCatalogCard = customer.locator('.product-card').first();
  const productUrl = new URL(await firstCatalogCard.locator('.card-media').getAttribute('href'), customer.url()).href;
  for (const target of ['.card-category', '.card-name', '.price-note']) {
    await firstCatalogCard.locator(target).click();
    await customer.waitForURL(productUrl);
    await customer.locator('.product-main-image').waitFor();
    await customer.goBack();
    await firstCatalogCard.waitFor();
  }
  const cardBody = firstCatalogCard.locator('.card-body');
  await cardBody.scrollIntoViewIfNeeded();
  const bodyBounds = await cardBody.boundingBox();
  await customer.mouse.click(bodyBounds.x + 3, bodyBounds.y + 24);
  await customer.waitForURL(productUrl);
  await customer.locator('.product-main-image').waitFor();
  await customer.goBack();
  await firstCatalogCard.waitFor();
  const catalogUrl = customer.url();
  await firstCatalogCard.locator('.add-cart').click();
  await customer.locator('.cart-dialog').waitFor();
  assert.equal(customer.url(),catalogUrl);
  await customer.locator('.cart-row .cart-remove').click();
  await customer.locator('.cart-close').click();
  await customer.setViewportSize({width:320,height:844});
  await customer.locator('.language-picker summary').click();
  await customer.getByRole('button',{name:'Français'}).click();
  await checkCardActions();
  await customer.locator('.language-picker summary').click();
  await customer.locator('.language-options [data-lang=ar]').click();
  await customer.setViewportSize({width:390,height:844});
  await customer.locator('[data-category=all]').click();
  assert.equal(await customer.locator('.product-card').count(),21);
  await customer.locator('[data-category=jackets]').click();
  assert.equal(await customer.locator('.product-card').count(),4);
  assert.equal(await customer.locator('.category-panel').isVisible(), false);
  await customer.locator('.category-more summary').click();
  await customer.locator('[data-category=fragrance]').click();
  assert.equal(await customer.locator('.category-panel').isVisible(), false);
  assert.equal(await customer.locator('.category-more-label').textContent(),'العطور');
  assert.equal(await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
  await customer.locator('.empty').waitFor();
  await customer.locator('.language-picker summary').click();
  await customer.getByRole('button',{name:'Français'}).click();
  assert.equal(await customer.locator('.category-more-label').textContent(),'Parfums');
  await customer.locator('.language-picker summary').click();
  await customer.locator('.language-options [data-lang=ar]').click();
  await customer.locator('[data-category=all]').click();
  await customer.goto(origin);
  assert.equal(await customer.locator('.campaign-portrait img').getAttribute('src'),
    'assets/images/catalog/suits/navy-jacket.jpg');

  if (process.env.AMINE_HEIC_FIXTURE) {
    const heic = await import('node:fs/promises').then(fs=>fs.readFile(process.env.AMINE_HEIC_FIXTURE));
    const decoded = await admin.evaluate(async bytes => {
      const {compressImage} = await import('/assets/app/image-compressor.js');
      const file = new File([Uint8Array.from(bytes)], 'camera.heic', {type:'image/heic'});
      return [...new Uint8Array(await (await compressImage(file)).arrayBuffer())];
    }, [...heic]);
    assert.ok(readWebp(Uint8Array.from(decoded).buffer));
  }

  const fallback = await admin.evaluate(async () => {
    const {compressImage} = await import('/assets/app/image-compressor.js');
    const canvas = document.createElement('canvas');
    canvas.width = 80; canvas.height = 60;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#702538'; ctx.fillRect(0,0,80,60);
    const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const native = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback) { native.call(this,callback,'image/png'); };
    try {
      const image = await compressImage(new File([png],'fallback.png',{type:'image/png'}));
      return [...new Uint8Array(await image.arrayBuffer())];
    } finally { HTMLCanvasElement.prototype.toBlob = native; }
  });
  assert.deepEqual(readWebp(Uint8Array.from(fallback).buffer),[80,60]);

  const picture = Buffer.from(await admin.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1800; canvas.height = 1400;
    const ctx = canvas.getContext('2d');
    const data = ctx.createImageData(canvas.width, canvas.height);
    let value = 1;
    for (let index=0; index<data.data.length; index+=4) {
      value = Math.imul(1664525,value)+1013904223;
      data.data[index] = value >>> 16;
      data.data[index+1] = value >>> 8;
      data.data[index+2] = value;
      data.data[index+3] = 255;
    }
    ctx.putImageData(data,0,0);
    return canvas.toDataURL('image/png').split(',')[1];
  }), 'base64');
  assert.ok(picture.length > 350_000);
  await admin.evaluate(() => {
    window.testUploads = [];
    const send = window.fetch.bind(window);
    window.fetch = async (url, options) => {
      if (url === '/api/admin/media') window.testUploads.push(Array.from(new Uint8Array(await options.body.arrayBuffer())));
      return send(url, options);
    };
  });
  await admin.locator('#new-product').click();
  assert.equal(await admin.locator('#product-form [name=category] option').count(),15);
  await admin.locator('#product-form [name=category]').selectOption('shirts');
  const productTitle = 'سترة تجريبية <img data-security-fixture>';
  await admin.locator('#product-form [name=name]').fill(productTitle);
  await admin.locator('#product-form [name=fr]').fill('Veste de test');
  await admin.locator('#pick-photos').setInputFiles([
    { name:'camera-photo.png',mimeType:'image/png',buffer:picture },
    { name:'navy-jacket.jpg',mimeType:'image/jpeg',buffer:await import('node:fs/promises').then(fs =>
      fs.readFile('assets/images/catalog/suits/navy-jacket.jpg')) }
  ]);
  await admin.locator('#photo-list li').nth(1).waitFor();
  await admin.locator('#photo-list li').nth(1).getByRole('button',{name:'غلاف',exact:true}).click();
  await admin.locator('#product-form button[type=submit]').click();
  await admin.locator('#product-list').getByText('سترة تجريبية').waitFor().catch(async error => {
    console.error('Product save:', await admin.locator('#editor-status').textContent(), errors);
    throw error;
  });
  const uploads = await admin.evaluate(() => window.testUploads);
  assert.equal(await admin.locator('[data-security-fixture]').count(),0);
  assert.equal(uploads.length,2);
  for (const data of uploads) {
    assert.ok(data && data.length <= 350_000);
    assert.ok(readWebp(Uint8Array.from(data).buffer));
  }
  const { products } = await (await customer.request.get(origin + '/api/catalog')).json();
  const item = products.find(product => product.name === productTitle);
  assert.equal(item.images.length,2);
  assert.equal(item.category,'shirts');
  await customer.goto(origin + '/product.html?id=' + item.photo);
  await customer.locator('.product-gallery button').nth(1).click();
  assert.equal(await customer.locator('#product-name').textContent(),productTitle);
  assert.equal(await customer.locator('[data-security-fixture]').count(),0);
  assert.equal(await customer.locator('.product-main-image').getAttribute('src'),item.images[1]);
  await customer.locator('.product-add-cart').click();
  await customer.locator('.order-form [name=name]').fill('Test Customer');
  await customer.locator('.order-form [name=phone]').fill('0612345678');
  await customer.locator('.order-form button').click();
  await customer.locator('.order-receipt').waitFor();
  const link = new URL(await customer.locator('.order-receipt a').getAttribute('href'));
  assert.equal(link.pathname,'/212614102807');
  const reference = link.searchParams.get('text').match(/AC-[\dA-F]{8}/)[0];
  const orderText = await customer.locator('.order-receipt').innerText();
  assert.match(orderText,/غادي نتواصلو/);
  await admin.locator('[data-panel=orders]').click();
  const order = admin.locator('.order-card').filter({hasText:reference});
  await order.waitFor();
  await order.locator('select').selectOption('confirmed');
  await admin.locator('#flash').getByText('تحفظات حالة الطلب.').waitFor();
  const orderEndpoint = origin + '/api/admin/orders';
  assert.equal((await customer.request.delete(orderEndpoint, { headers:{ Origin:origin } })).status(),401);
  assert.equal((await admin.request.delete(orderEndpoint, { headers:{ Origin:'https://example.test' } })).status(),403);
  await admin.locator('#open-orders-reset').click();
  await admin.locator('#cancel-orders-reset').click();
  assert.equal(await order.isVisible(),true);
  await admin.locator('#order-filters [name=status]').selectOption('cancelled');
  await admin.locator('#order-filters button[type=submit]').click();
  await order.waitFor({ state:'detached' });
  await admin.locator('#open-orders-reset').click();
  await admin.locator('#orders-reset button[type=submit]').click();
  await admin.locator('#orders-reset-feedback').getByText('تمسح سجل الطلبات.').waitFor();
  await admin.locator('#order-list').getByText('ما كاين حتى طلب مطابق.').waitFor();
  assert.equal(await admin.locator('#order-filters [name=status]').inputValue(),'');
  assert.deepEqual((await (await admin.request.get(orderEndpoint)).json()).orders,[]);

  await customer.locator('.cart-close').click();
  await customer.locator('.language-picker summary').click();
  await customer.getByRole('button',{name:'Français'}).click();
  assert.equal(await customer.locator('#product-name').textContent(),'Veste de test');
  assert.equal(await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);

  await admin.locator('[data-panel=products]').click();
  const productRow = admin.locator('#product-list li').filter({hasText:'سترة تجريبية'});
  await productRow.getByRole('button',{name:'تعديل'}).click();
  await admin.locator('#photo-list li').first().getByRole('button',{name:'حذف'}).click();
  await admin.locator('#pick-photos').setInputFiles({ name:'new-photo.png',mimeType:'image/png',buffer:picture });
  await admin.locator('#photo-list li').nth(1).waitFor();
  const failUpload = route => route.fulfill({status:503,json:{error:'upload_failed'}});
  await admin.route('**/api/admin/media', failUpload);
  await admin.locator('#product-form button[type=submit]').click();
  await admin.locator('#editor-status').getByText('تعذّر رفع الصورة. عاود المحاولة.').waitFor();
  const unchanged = await (await customer.request.get(origin + '/api/catalog')).json();
  assert.deepEqual(unchanged.products.find(candidate=>candidate.photo===item.photo).images,item.images);
  await admin.unroute('**/api/admin/media', failUpload);
  await admin.locator('#product-form [name=published]').uncheck();
  await admin.locator('#product-form button[type=submit]').click();
  await productRow.getByText(/مخفي/).waitFor();
  await customer.reload();
  await customer.locator('#not-found').waitFor();

  await productRow.getByRole('button',{name:'تعديل'}).click();
  admin.once('dialog', dialog => dialog.accept());
  await admin.locator('#delete-product').click();
  await productRow.waitFor({state:'detached'});

  await admin.locator('[data-panel=settings]').click();
  await admin.locator('#store-settings [name=hero]').setInputFiles('assets/images/catalog/suits/navy-jacket.jpg');
  await admin.locator('#hero-preview img[src^="blob:"]').waitFor();
  await admin.locator('#store-settings [name=phone]').fill('+212 611 223 344');
  await admin.locator('#store-settings button[type=submit]').click();
  await admin.locator('#settings-status').getByText('تحفظات الإعدادات.').waitFor();
  await customer.goto(origin);
  await customer.locator('.product-card').first().waitFor();
  assert.equal(await customer.locator('.floating-whatsapp').getAttribute('href'),'https://wa.me/212611223344');
  assert.equal(await customer.locator('a[href^="tel:"]').getAttribute('href'),'tel:+212611223344');
  assert.match(await customer.locator('.campaign-portrait img').getAttribute('src'),/^\/media\//);

  await admin.locator('[data-panel=security]').click();
  await admin.locator('#start-password-change').click();
  await admin.locator('#send-code .primary').click();
  await admin.locator('#verify-code').waitFor();
  const mailUrl = process.env.LOCAL_MAILPIT_URL;
  const inbox = await (await admin.request.get(mailUrl ? new URL('/view/latest.txt',mailUrl).href : origin + '/_local/mail')).text();
  const code = inbox.match(/Recovery code: (\d{6})/)?.[1];
  assert.ok(code);
  await admin.locator('#verify-code .return-login').click();
  await admin.locator('[data-panel=security]').click();
  await admin.locator('#start-password-change').click();
  let recoveryRequests = 0;
  await admin.route('**/api/auth/recovery', async route => {
    recoveryRequests++;
    await route.fulfill({ status:429, json:{ error:'rate_limit' } });
  });
  await admin.locator('#send-code .primary').click();
  await admin.locator('#auth-status').getByText('وصلتي لحدّ الإرسال.', { exact:false }).waitFor();
  await admin.locator('#use-existing-code').click();
  await admin.locator('#verify-code [name=code]').fill(code);
  assert.equal(recoveryRequests, 1);
  await admin.locator('#verify-code .primary').click();
  const next = 'local-browser-changed';
  await admin.locator('#change-password [name=password]').fill(next);
  await admin.locator('#change-password [name=confirm]').fill(next);
  await checkPasswordToggle('new-password', next);
  await checkPasswordToggle('confirm-password', next);
  await admin.locator('#change-password .primary').click();
  await admin.locator('#login [name=password]').fill(next);
  await admin.locator('#login .primary').click();
  await admin.locator('#dashboard').waitFor();
  await admin.locator('[data-panel=audit]').click();
  await admin.locator('#audit-entries').getByText('دخول ناجح').first().waitFor();
  await admin.locator('#audit-entries').getByText('تبدّلات كلمة السر').waitFor();
  await admin.locator('#audit-entries').getByText('تزاد منتج').waitFor();
  assert.deepEqual(await admin.evaluate(() => window.policyViolations),[]);
  assert.deepEqual(await customer.evaluate(() => window.policyViolations),[]);
  assert.deepEqual(errors,[]);
  console.log('Browser checks passed: admin, large photo compression, gallery, failed replacement, order receipt, statuses, contact settings, Arabic/French, email code.');
} finally {
  await browser?.close();
  if (start.exitCode === null) {
    const closed = once(start,'exit');
    start.kill();
    await closed;
  }
  await rm(directory,{recursive:true,force:true});
}
