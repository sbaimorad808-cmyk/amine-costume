import '../assets/js/categories.js';

const $ = selector => document.querySelector(selector);
const formValue = (form, name) => form.elements.namedItem(name);
const authForms = ['#login', '#send-code', '#verify-code', '#change-password'];
const passwordToggles = document.querySelectorAll('.password-toggle');
function setPasswordVisibility(toggle, visible) {
  document.getElementById(toggle.getAttribute('aria-controls')).type = visible ? 'text' : 'password';
  toggle.setAttribute('aria-pressed', String(visible));
}
for (const toggle of passwordToggles) {
  toggle.addEventListener('click', () => setPasswordVisibility(toggle, toggle.getAttribute('aria-pressed') === 'false'));
}
const labels = {
  new: 'جديد', contacted: 'تم التواصل', confirmed: 'مؤكّد', completed: 'مكتمل', cancelled: 'ملغى'
};
const categoryNames = new Map(globalThis.amineCategories.map(([id, ar, fr]) => [id, ar + ' · ' + fr]));
const categorySelect = formValue($('#product-form'), 'category');
const productCategory = $('#product-category');
for (const [id, label] of categoryNames) {
  categorySelect.add(new Option(label, id));
  productCategory.add(new Option(label, id));
}
const errors = {
  invalid_login: 'الإيميل أو كلمة السر غلط.',
  invalid_code: 'الكود غلط، سالا الوقت ديالو، أو تستعمل من قبل. اطلب كود جديد إذا احتجتيه.',
  recovery_restart: 'تعذّر حفظ كلمة السر. اطلب كود جديد وحاول مرة أخرى.',
  invalid_password: 'دخل كلمة سر فيها 12 حَرف على الأقل، بلا فراغ فالبداية أو النهاية.',
  rate_limit: 'محاولات كثيرة. تسنّى شوية وعاود.',
  invalid_image: 'ما قدرناش نحفظو هاد الصورة. اختار صورة أخرى.',
  upload_failed: 'تعذّر رفع الصورة. عاود المحاولة.',
  request_too_large: 'حجم الملف كبير.',
  invalid_product: 'راجع الاسم والفئة والترتيب وتأكد من وجود صورة وحدة على الأقل.',
  invalid_settings: 'راجع رقم الهاتف وصورة الواجهة.',
  setup_required: 'ربط لوحة الإدارة مازال ما تفعّلش أونلاين. إرسال الكود غير متاح دابا.',
  retry: 'تبدّلات البيانات فهاد اللحظة. عاود الحفظ.',
  service_unavailable: 'الخدمة مؤقتاً ما كتجاوبش. عاود المحاولة.',
  unauthorized: 'انتهات الجلسة. دخل مرة أخرى.',
  not_found: 'هاد العنصر ما بقاش موجود.'
};
let state;
let activePanel = 'products';
let recoveryEmail = '';
let productPhotoList = [];
let editing = null;
let hero = null;
let orderPage = 0;
let orderFetch = 0;
let analyticsFetch = 0;
let orderFilters = { q: '', status: '' };
let editorBusy = false;
let settingsBusy = false;

async function request(path, options = {}) {
  const { method = 'GET', data, blob } = options;
  const body = blob || (data === undefined ? undefined : JSON.stringify(data));
  const headers = blob ? { 'Content-Type': blob.type } :
    data !== undefined ? { 'Content-Type': 'application/json' } : undefined;
  let response;
  try { response = await fetch('/api' + path, { method, headers, body }); }
  catch { throw new Error('تعذّر الاتصال. تأكد من الشبكة وعاود المحاولة.'); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path.startsWith('/admin/') && state) {
      state = null;
      if ($('#editor').open) $('#editor').close();
      $('dialog.reset-dialog[open]')?.close();
      showAuth('#login', errors.unauthorized);
    }
    const retry = Number(response.headers.get('Retry-After'));
    const detail = result.error === 'rate_limit' && Number.isInteger(retry) && retry > 0
      ? 'محاولات كثيرة. تسنّى حوالي ' + Math.ceil(retry / 60) + ' دقيقة وعاود.'
      : errors[result.error];
    const error = new Error(detail || 'وقع مشكل أثناء الحفظ. عاود المحاولة.');
    error.code = result.error;
    throw error;
  }
  return result;
}
function message(selector, text = '', error = false) {
  const status = $(selector);
  status.textContent = text;
  status.dataset.error = String(error);
}
function make(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(text, action) {
  const node = make('button', text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
function source(photo) {
  return typeof photo === 'string' ? (photo.startsWith('/') ? photo : '/' + photo) : photo.preview;
}
function pic(photo, alt = '') {
  const node = make('img');
  node.src = source(photo);
  node.alt = alt;
  node.decoding = 'async';
  return node;
}
function showAuth(which, note = '') {
  for (const toggle of passwordToggles) setPasswordVisibility(toggle, false);
  $('#auth').hidden = false;
  $('#dashboard').hidden = true;
  $('#logout').hidden = !state;
  authForms.forEach(id => { $(id).hidden = id !== which; });
  message('#auth-status', note);
  $(which).querySelector('input')?.focus();
}
function selectPanel(name) {
  activePanel = name;
  for (const tab of document.querySelectorAll('[data-panel]')) {
    $( '#' + tab.dataset.panel ).hidden = tab.dataset.panel !== name;
    tab.setAttribute('aria-pressed', String(tab.dataset.panel === name));
  }
  if (name === 'orders') loadOrders();
  if (name === 'analytics') loadAnalytics();
  if (name === 'audit') loadAudit();
}
const auditLabels = {
  analytics_reset:'تمسحات إحصائيات الزيارات',
  orders_reset:'تمسح سجل الطلبات',
  login_success:'دخول ناجح', login_failure:'محاولة دخول فاشلة', password_change:'تبدّلات كلمة السر',
  product_create:'تزاد منتج', product_update:'تعدّل منتج', product_delete:'تحيّد منتج',
  settings_update:'تبدّلات إعدادات المتجر', order_update:'تبدّلات حالة طلب'
};
const auditDate = new Intl.DateTimeFormat('ar-MA', {
  dateStyle:'medium', timeStyle:'short', timeZone:'Africa/Casablanca'
});
async function loadAudit() {
  const refresh = $('#refresh-audit');
  if (refresh.disabled) return;
  refresh.disabled = true;
  message('#audit-status', 'كنحمّلو سجلّ النشاط…');
  const list = $('#audit-entries');
  list.replaceChildren();
  try {
    const entries = await request('/admin/audit');
    for (const entry of entries) {
      const row = make('li');
      const time = make('time', auditDate.format(new Date(entry.at)));
      time.dateTime = entry.at;
      const actor = make('bdi', entry.actor ?? 'حساب غير معروف');
      row.append(make('strong', auditLabels[entry.action] ?? 'نشاط إداري'), actor, time);
      if (entry.target) row.append(make('small', entry.target));
      list.append(row);
    }
    message('#audit-status', entries.length ? '' : 'ما تسجّل حتى نشاط باقي.');
  } catch (error) {
    message('#audit-status', error.message, true);
  } finally {
    refresh.disabled = false;
  }
}
$('#refresh-audit').addEventListener('click', loadAudit);
const analyticsSources = {
  instagram:'إنستغرام', facebook:'فيسبوك', tiktok:'تيك توك', whatsapp:'واتساب',
  search:'محركات البحث', other:'روابط أخرى', direct:'مباشر أو بلا مصدر ظاهر'
};
const analyticsConnections = {
  wifi:'واي فاي', cellular:'بيانات الهاتف', ethernet:'اتصال سلكي', other:'اتصال آخر', unknown:'غير معروف'
};
const analyticsNumber = new Intl.NumberFormat('ar-MA');
const analyticsPercent = new Intl.NumberFormat('ar-MA', { style:'percent', maximumFractionDigits:1 });
function analyticsIcon(name) {
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const badge = make('span');
  badge.className = 'analytics-icon';
  badge.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(svgNamespace, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const use = document.createElementNS(svgNamespace, 'use');
  use.setAttribute('href', '#analytics-icon-' + name);
  svg.append(use);
  badge.append(svg);
  return badge;
}
function renderBreakdown(selector, labels, counts, total) {
  const categories = Object.entries(labels).map(([key, label]) => ({ key, label, count: counts[key] ?? 0 }));
  categories.sort((first, second) => second.count - first.count);
  $(selector).replaceChildren(...categories.map(({ key, label, count }) => {
    const ratio = total ? count / total : 0;
    const row = make('div');
    row.className = 'analytics-row';
    row.dataset.channel = key;
    const heading = make('dt');
    const name = make('span');
    name.className = 'analytics-row-label';
    const meter = make('progress');
    meter.max = 1;
    meter.value = ratio;
    meter.setAttribute('aria-hidden', 'true');
    name.append(make('span', label), meter);
    heading.append(analyticsIcon(key === 'other' ? 'link' : key), name);
    const measure = make('dd');
    const number = make('strong', analyticsNumber.format(count));
    number.className = 'analytics-count';
    measure.append(number, make('small', analyticsPercent.format(ratio)));
    row.append(heading, measure);
    return row;
  }));
}
async function loadAnalytics() {
  const attempt = ++analyticsFetch;
  const results = $('#analytics-results');
  results.hidden = true;
  message('#analytics-status', 'كنحمّلو الإحصائيات…');
  try {
    const period = $('#analytics-range input:checked').value;
    const stats = await request('/admin/analytics?days=' + period);
    if (attempt !== analyticsFetch) return;
    $('#analytics-visitors').textContent = analyticsNumber.format(stats.visitors);
    $('#analytics-pageviews').textContent = analyticsNumber.format(stats.pageviews);
    renderBreakdown('#analytics-sources', analyticsSources, stats.sources, stats.pageviews);
    renderBreakdown('#analytics-connections', analyticsConnections, stats.connections, stats.pageviews);
    $('#analytics-connection-note').hidden = !stats.connections.unknown;
    message('#analytics-status', stats.pageviews ? '' : 'ما كايناش مشاهدات مسجّلة فهاد الفترة.');
    results.hidden = false;
  } catch {
    if (attempt === analyticsFetch) message('#analytics-status', 'تعذّر تحميل الإحصائيات. عاود فتح القسم.', true);
  }
}
$('#analytics-range').addEventListener('change', loadAnalytics);
bindReset('analytics', 'تمسحات إحصائيات الزيارات.', loadAnalytics);
function bindReset(section, successText, reload) {
  const dialog = $('#' + section + '-reset');
  const cancel = $('#cancel-' + section + '-reset');
  const feedback = '#' + section + '-reset-feedback';
  const error = '#' + section + '-reset-error';
  $('#open-' + section + '-reset').addEventListener('click', () => {
    message(feedback);
    message(error);
    dialog.showModal();
  });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => {
    if (cancel.disabled) event.preventDefault();
  });
  bindForm('#' + section + '-reset-form', error, async () => {
    cancel.disabled = true;
    try {
      await request('/admin/' + section, { method:'DELETE' });
    } finally {
      cancel.disabled = false;
    }
    dialog.close();
    message(feedback, successText);
    reload();
  });
}
async function openDashboard() {
  state = await request('/admin/state');
  $('#auth').hidden = true;
  $('#dashboard').hidden = false;
  $('#logout').hidden = false;
  $('#account').textContent = state.email;
  renderProducts();
  fillSettings();
  selectPanel(activePanel);
  request('/admin/cleanup', { method: 'POST' }).catch(() => {});
}
function bindForm(selector, status, action) {
  const form = $(selector);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('button[type=submit],button:not([type])');
    submit.disabled = true;
    message(status);
    try { await action(form); }
    catch (error) { message(status, error.message, true); }
    finally { submit.disabled = false; }
  });
}
bindForm('#login', '#auth-status', async form => {
  await request('/auth/login', { method: 'POST', data: {
    email: formValue(form, 'email').value, password: formValue(form, 'password').value
  } });
  form.reset();
  await openDashboard();
});
$('#forgot').addEventListener('click', () => {
  formValue($('#send-code'), 'email').value = formValue($('#login'), 'email').value;
  showAuth('#send-code');
});
async function sendRecovery() {
  const result = await request('/auth/recovery', { method: 'POST', data: { email: recoveryEmail } });
  if (result.delivery === 'link') {
    showAuth('#send-code', 'إلا كان الإيميل مرتبط بالحساب، غادي يوصلك رابط صالح 10 دقايق. فتحو فنفس المتصفح باش تبدّل كلمة السر.');
    return;
  }
  $('#verify-code').reset();
  showAuth('#verify-code', 'إلا كان هاد الإيميل مرتبط بالحساب، غادي يوصلك كود صالح لمدة 10 دقايق.');
}
bindForm('#send-code', '#auth-status', async form => {
  recoveryEmail = formValue(form, 'email').value;
  const existingCode = $('#use-existing-code');
  existingCode.disabled = true;
  try {
    await sendRecovery();
  } catch (error) {
    if (error.code === 'rate_limit') {
      throw new Error('وصلتي لحدّ الإرسال. ' + error.message + ' إلا وصلك كود، اضغط «عندي كود».');
    }
    throw error;
  } finally {
    existingCode.disabled = false;
  }
});
$('#use-existing-code').addEventListener('click', () => {
  const email = formValue($('#send-code'), 'email');
  if (!email.reportValidity()) return;
  recoveryEmail = email.value;
  $('#verify-code').reset();
  showAuth('#verify-code', 'دخل آخر كود وصلك فالإيميل.');
});
$('#resend').addEventListener('click', async event => {
  event.currentTarget.disabled = true;
  try { await sendRecovery(); }
  catch (error) { message('#auth-status', error.message, true); }
  finally { $('#resend').disabled = false; }
});
bindForm('#verify-code', '#auth-status', async form => {
  await request('/auth/verify', { method: 'POST', data: { email: recoveryEmail, code: formValue(form, 'code').value } });
  state = null;
  $('#change-password').reset();
  showAuth('#change-password');
});
bindForm('#change-password', '#auth-status', async form => {
  const password = formValue(form, 'password').value;
  if (password !== formValue(form, 'confirm').value) throw new Error('كلمتا السر مختلفتان.');
  await request('/auth/password', { method: 'PUT', data: { password } });
  form.reset();
  formValue($('#login'), 'email').value = recoveryEmail;
  showAuth('#login', 'تبدّلات كلمة السر. دخل بالكلمة الجديدة.');
});
for (const back of document.querySelectorAll('.return-login')) back.addEventListener('click', async () => {
  if (state) {
    try { await openDashboard(); }
    catch (error) { message('#auth-status', error.message, true); }
  } else showAuth('#login');
});
$('#start-password-change').addEventListener('click', () => {
  formValue($('#send-code'), 'email').value = state.email;
  showAuth('#send-code');
});
$('#logout').addEventListener('click', async () => {
  try {
    await request('/auth/logout', { method: 'POST' });
    state = null;
    $('#login').reset();
    showAuth('#login', 'خرجتي من لوحة الإدارة.');
  } catch (error) { message(state && !$('#dashboard').hidden ? '#flash' : '#auth-status', error.message, true); }
});
document.querySelectorAll('[data-panel]').forEach(tab => tab.addEventListener('click', () => {
  message('#flash');
  selectPanel(tab.dataset.panel);
}));

function renderProducts() {
  const category = productCategory.value;
  const query = $('#product-search').value.trim().toLowerCase();
  const list = $('#product-list');
  list.replaceChildren();
  const products = [...state.products].sort((a, b) => a.position - b.position);
  for (const product of products) {
    if (category && product.category !== category) continue;
    const categoryName = categoryNames.get(product.category) ?? product.category;
    if (!(product.name + ' ' + product.fr + ' ' + categoryName).toLowerCase().includes(query)) continue;
    const row = make('li');
    const info = make('div');
    info.append(make('strong', product.name), make('small',
      categoryName + ' · ' + (product.published ? 'ظاهر' : 'مخفي') + ' · ' + product.position));
    row.append(pic(product.image), info, button('تعديل', () => openEditor(product)));
    list.append(row);
  }
  if (!list.children.length) list.append(make('li', 'ما كاين حتى منتج مطابق.'));
}
$('#product-search').addEventListener('input', renderProducts);
productCategory.addEventListener('change', renderProducts);
$('#new-product').addEventListener('click', () => openEditor());
function dropPreview(photo) {
  if (typeof photo !== 'string') URL.revokeObjectURL(photo.preview);
}
function setEditorBusy(busy) {
  editorBusy = busy;
  for (const field of $('#product-form').querySelectorAll('button,input,select')) field.disabled = busy;
  if (!busy) $('#pick-photos').disabled = productPhotoList.length >= 5;
}
function renderPhotos() {
  const list = $('#photo-list');
  list.replaceChildren();
  productPhotoList.forEach((photo, index) => {
    const row = make('li');
    const actions = make('div');
    actions.className = 'photo-actions';
    if (index > 0) actions.append(button('غلاف', () => {
      productPhotoList.splice(index, 1);
      productPhotoList.unshift(photo);
      renderPhotos();
    }), button('↑', () => {
      [productPhotoList[index - 1], productPhotoList[index]] = [photo, productPhotoList[index - 1]];
      renderPhotos();
    }));
    actions.append(button('حذف', () => {
      productPhotoList.splice(index, 1);
      dropPreview(photo);
      renderPhotos();
    }));
    row.append(pic(photo), make('small', index === 0 ? 'الغلاف' : 'صورة ' + (index + 1)), actions);
    list.append(row);
  });
  if (!editorBusy) $('#pick-photos').disabled = productPhotoList.length >= 5;
}
function openEditor(product) {
  const form = $('#product-form');
  form.reset();
  editing = product?.photo ?? null;
  productPhotoList = product ? [...product.images] : [];
  for (const name of ['name', 'fr', 'category', 'position']) {
    formValue(form, name).value = product?.[name] ??
      ({ name:'', fr:'', category:'suits', position: Math.min(9999, Math.max(0, ...state.products.map(item => item.position)) + 1) })[name];
  }
  formValue(form, 'published').checked = product?.published ?? true;
  $('#delete-product').hidden = !editing;
  $('#editor-title').textContent = editing ? 'تعديل المنتج' : 'أضف منتج';
  message('#editor-status');
  renderPhotos();
  $('#editor').showModal();
}
$('#close-editor').addEventListener('click', () => $('#editor').close());
$('#editor').addEventListener('cancel', event => { if (editorBusy) event.preventDefault(); });
$('#editor').addEventListener('close', () => {
  productPhotoList.forEach(dropPreview);
  productPhotoList = [];
});
async function prepare(file) {
  const { compressImage } = await import('./image-compressor.mjs');
  const blob = await compressImage(file);
  return { blob, preview: URL.createObjectURL(blob) };
}
async function uploadPhoto(photo) {
  if (typeof photo === 'string') return photo;
  if (!photo.path) photo.path = (await request('/admin/media', { method: 'POST', blob: photo.blob })).path;
  return photo.path;
}
$('#pick-photos').addEventListener('change', async event => {
  const field = event.target;
  const capacity = 5 - productPhotoList.length;
  const files = [...field.files];
  field.value = '';
  if (files.length > capacity) { message('#editor-status', 'الحد الأقصى هو 5 صور. اختار عدد أقل.', true); return; }
  setEditorBusy(true);
  message('#editor-status', 'جارٍ تجهيز الصور…');
  const errors = [];
  try {
    for (const file of files) {
      try { productPhotoList.push(await prepare(file)); }
      catch (error) { errors.push(error.message); }
    }
    renderPhotos();
    message('#editor-status', errors[0] || '', Boolean(errors.length));
  } finally { setEditorBusy(false); }
});
bindForm('#product-form', '#editor-status', async form => {
  if (!productPhotoList.length) throw new Error('زيد صورة وحدة على الأقل.');
  setEditorBusy(true);
  try {
    const data = Object.fromEntries(['name','fr','category'].map(name => [name, formValue(form, name).value]));
    data.position = Number(formValue(form, 'position').value);
    data.published = formValue(form, 'published').checked;
    data.images = [];
    for (const photo of productPhotoList) {
      if (typeof photo !== 'string' && !photo.path) message('#editor-status', 'جارٍ رفع الصور…');
      data.images.push(await uploadPhoto(photo));
    }
    await request('/admin/products' + (editing ? '/' + editing : ''), { method: editing ? 'PUT' : 'POST', data });
    $('#editor').close();
    await refreshCatalog();
    message('#flash', 'تحفظ المنتج.');
  } finally { setEditorBusy(false); }
});
$('#delete-product').addEventListener('click', async () => {
  if (!editing || !confirm('واش متأكد بغيتي تحذف هاد المنتج من المتجر؟')) return;
  setEditorBusy(true);
  try {
    await request('/admin/products/' + editing, { method: 'DELETE' });
    $('#editor').close();
    await refreshCatalog();
    message('#flash', 'تحذف المنتج.');
  } catch (error) { message('#editor-status', error.message, true); }
  finally { setEditorBusy(false); }
});
async function refreshCatalog() {
  state = await request('/admin/state');
  renderProducts();
  if (!settingsBusy) fillSettings();
  request('/admin/cleanup', { method: 'POST' }).catch(() => {});
}
function renderHero() {
  const form = $('#store-settings');
  const choice = state.products.find(product => product.photo === formValue(form, 'heroProduct').value);
  const photo = hero || choice?.image;
  $('#hero-preview').replaceChildren(...(photo ? [pic(photo, 'معاينة صورة الواجهة')] : []));
}
function fillSettings() {
  const form = $('#store-settings');
  formValue(form, 'phone').value = state.settings.phone;
  const select = formValue(form, 'heroProduct');
  select.replaceChildren(new Option('التشكيلة', ''));
  for (const product of state.products) {
    if (product.published || product.photo === state.settings.heroProduct) {
      select.add(new Option(product.name + (product.published ? '' : ' — مخفي'), product.photo));
    }
  }
  select.value = state.settings.heroProduct ?? '';
  if (hero) dropPreview(hero);
  hero = state.settings.heroImage;
  renderHero();
}
function setSettingsBusy(busy) {
  settingsBusy = busy;
  $('#store-settings').querySelectorAll('button,input,select').forEach(field => { field.disabled = busy; });
}
formValue($('#store-settings'), 'heroProduct').addEventListener('change', renderHero);
formValue($('#store-settings'), 'hero').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  setSettingsBusy(true);
  message('#settings-status', 'جارٍ تجهيز الصورة…');
  try {
    const candidate = await prepare(file);
    if (hero) dropPreview(hero);
    hero = candidate;
    renderHero();
    message('#settings-status');
  } catch (error) { message('#settings-status', error.message, true); }
  finally { setSettingsBusy(false); }
});
$('#clear-hero').addEventListener('click', () => {
  if (hero) dropPreview(hero);
  hero = null;
  renderHero();
});
bindForm('#store-settings', '#settings-status', async form => {
  setSettingsBusy(true);
  try {
    if (hero && typeof hero !== 'string') message('#settings-status', 'جارٍ رفع الصورة…');
    state.settings = await request('/admin/settings', { method: 'PUT', data: {
      phone: formValue(form, 'phone').value,
      heroProduct: formValue(form, 'heroProduct').value,
      heroImage: hero ? await uploadPhoto(hero) : null
    } });
    fillSettings();
    message('#settings-status', 'تحفظات الإعدادات.');
    request('/admin/cleanup', { method: 'POST' }).catch(() => {});
  } finally { setSettingsBusy(false); }
});

const orderStatuses = ['new','contacted','confirmed','completed','cancelled'];
for (const status of orderStatuses) formValue($('#order-filters'), 'status').add(new Option(labels[status], status));
function renderOrder(order) {
  const card = make('article');
  card.className = 'order-card';
  const header = make('div');
  header.className = 'section-heading';
  const reference = make('strong', order.reference);
  reference.dir = 'ltr';
  header.append(reference, make('time', new Date(order.createdAt).toLocaleString('ar-MA', {timeZone:'Africa/Casablanca'})));
  const customer = make('p', order.name + ' · ');
  const call = make('a', order.phone);
  call.href = 'tel:' + order.phone;
  call.dir = 'ltr';
  customer.append(call);
  const items = make('ul');
  for (const item of order.items) items.append(make('li', item.name + ' × ' + item.quantity));
  const actions = make('div');
  actions.className = 'order-actions';
  const statusLabel = make('label', 'الحالة');
  const select = make('select');
  for (const status of orderStatuses) select.add(new Option(labels[status], status));
  select.value = order.status;
  let savedStatus = order.status;
  select.addEventListener('change', async () => {
    select.disabled = true;
    try {
      const result = await request('/admin/orders/' + order.id, { method: 'PATCH', data: { status: select.value } });
      savedStatus = result.status;
      message('#flash', 'تحفظات حالة الطلب.');
      if (orderFilters.status && orderFilters.status !== savedStatus) loadOrders();
    } catch (error) {
      select.value = savedStatus;
      message('#flash', error.message, true);
    } finally { select.disabled = false; }
  });
  statusLabel.append(select);
  const contact = make('a', 'واتساب الزبون');
  contact.href = 'https://wa.me/' + order.phone.slice(1) + '?text=' +
    encodeURIComponent('السلام عليكم، معك AMINE COSTUME بخصوص الطلب ' + order.reference + '.');
  contact.target = '_blank';
  contact.rel = 'noopener';
  actions.append(statusLabel, contact);
  card.append(header, customer, items, actions);
  return card;
}
async function loadOrders() {
  const sequence = ++orderFetch;
  $('#order-list').textContent = 'جارٍ تحميل الطلبات…';
  $('#previous-orders').disabled = true;
  $('#next-orders').disabled = true;
  try {
    const params = new URLSearchParams({ ...orderFilters, page: orderPage });
    const { orders, more } = await request('/admin/orders?' + params);
    if (sequence !== orderFetch) return;
    if (orders.length) $('#order-list').replaceChildren(...orders.map(renderOrder));
    else $('#order-list').textContent = 'ما كاين حتى طلب مطابق.';
    $('#previous-orders').disabled = orderPage === 0;
    $('#next-orders').disabled = !more;
  } catch (error) {
    if (sequence === orderFetch) $('#order-list').textContent = error.message;
  }
}
$('#order-filters').addEventListener('submit', event => {
  event.preventDefault();
  orderPage = 0;
  orderFilters = Object.fromEntries(new FormData(event.currentTarget));
  loadOrders();
});
$('#refresh-orders').addEventListener('click', () => loadOrders());
$('#previous-orders').addEventListener('click', () => { orderPage--; loadOrders(); });
$('#next-orders').addEventListener('click', () => { orderPage++; loadOrders(); });
bindReset('orders', 'تمسح سجل الطلبات.', () => {
  $('#order-filters').reset();
  orderFilters = { q:'', status:'' };
  orderPage = 0;
  loadOrders();
});

const callback = new URL(location.href);
const recoveryCode = callback.searchParams.get('code');
const recoveryError = callback.searchParams.has('error') || new URLSearchParams(location.hash.slice(1)).has('error');
if (recoveryCode || recoveryError) {
  history.replaceState(null, '', location.pathname);
  try {
    if (!recoveryCode) throw new Error('رابط الاسترجاع سالا الوقت ديالو. اطلب رسالة جديدة.');
    const { email } = await request('/auth/recovery-link', { method:'POST', data:{code:recoveryCode} });
    recoveryEmail = email;
    showAuth('#change-password');
  } catch (error) { showAuth('#send-code', error.message); }
} else {
  try { await openDashboard(); }
  catch (error) { showAuth('#login', error.code === 'unauthorized' ? '' : error.message); }
}
