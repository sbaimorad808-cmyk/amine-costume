window.store.ready.then(({ products, live, offline, challenge }) => {
  const key = 'amine-cart-v1';
  const t = (ar, fr) => document.documentElement.lang === 'fr' ? fr : ar;
  const byId = new Map(products.map(product => [product.photo, product]));
  const button = document.createElement('button');
  button.className = 'cart-trigger';
  button.type = 'button';
  button.innerHTML = '<span aria-hidden="true">🛒</span> <span class="cart-label"></span> <span class="cart-count">0</span>';
  document.querySelector('.header').append(button);
  const panel = document.createElement('dialog');
  panel.className = 'cart-dialog';
  panel.setAttribute('aria-labelledby', 'cart-title');
  panel.innerHTML = `
    <div class="cart-head"><h2 id="cart-title"></h2><button type="button" class="cart-close">×</button></div>
    <div class="cart-items"></div><p class="cart-notice"></p>
    <form class="order-form" hidden>
      <label><span class="order-name-label"></span><input name="name" autocomplete="name" maxlength="100" required></label>
      <label><span class="order-phone-label"></span><input name="phone" type="tel" autocomplete="tel" dir="ltr" maxlength="40" required></label>
      <p class="order-privacy"></p><div class="order-challenge"></div>
      <button type="submit" class="cart-send"></button>
    </form>
    <a class="cart-send offline-whatsapp" target="_blank" rel="noopener" hidden></a>
    <div class="order-receipt" hidden tabindex="-1"><h3></h3><p></p><a class="cart-send" target="_blank" rel="noopener"></a></div>
    <p class="cart-status" role="status" aria-live="polite"></p>`;
  document.body.append(panel);
  const find = selector => panel.querySelector(selector);
  const form = find('.order-form');
  let cart = read();
  let pending = false;
  let attempt;
  let receipt;
  function read() {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(saved)) return [];
      return saved.filter(item => item && byId.has(item.id) && (item.intent === undefined || item.intent === 'شراء') &&
        Number.isInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 99)
        .map(({id, quantity}) => ({id, quantity}));
    } catch { return []; }
  }
  function save() {
    try { localStorage.setItem(key, JSON.stringify(cart)); } catch {}
    render();
  }
  function summary(items) {
    return items.map(item => '• ' + t(item.name, item.fr) + ' × ' + item.quantity).join('\n');
  }
  function lines() {
    return cart.map(({id, quantity}) => ({ ...byId.get(id), id, quantity }));
  }
  function control(text, label, run) {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = text;
    node.setAttribute('aria-label', label);
    node.disabled = pending;
    node.addEventListener('click', run);
    return node;
  }
  function row(item) {
    const product = byId.get(item.id);
    const article = document.createElement('article');
    article.className = 'cart-row';
    const image = document.createElement('img');
    image.src = product.image;
    image.alt = '';
    const info = document.createElement('div');
    info.className = 'cart-row-info';
    const title = document.createElement('strong');
    title.textContent = t(product.name, product.fr);
    const controls = document.createElement('div');
    controls.className = 'quantity-controls';
    const minus = control('−', t('نقص الكمية','Diminuer la quantité'), () => {
      item.quantity--;
      if (!item.quantity) cart = cart.filter(entry => entry !== item);
      save();
    });
    const quantity = document.createElement('span');
    quantity.textContent = item.quantity;
    const plus = control('+', t('زد الكمية','Augmenter la quantité'), () => { item.quantity++; save(); });
    plus.disabled ||= item.quantity >= 99;
    const remove = control(t('حذف','Supprimer'), t('حذف المنتج','Retirer cet article'), () => {
      cart = cart.filter(entry => entry !== item);
      save();
    });
    remove.className = 'cart-remove';
    controls.append(minus, quantity, plus, remove);
    info.append(title, controls);
    article.append(image, info);
    return article;
  }
  function render() {
    const count = cart.reduce((total, item) => total + item.quantity, 0);
    button.querySelector('.cart-label').textContent = t('السلة','Panier');
    button.querySelector('.cart-count').textContent = count;
    button.setAttribute('aria-label', t('السلة، ' + count + ' منتجات','Panier, ' + count + ' articles'));
    find('#cart-title').textContent = t('سلة الطلب','Votre panier');
    find('.cart-close').setAttribute('aria-label', t('إغلاق','Fermer'));
    find('.cart-close').disabled = pending;
    const list = find('.cart-items');
    list.hidden = Boolean(receipt);
    list.replaceChildren(...cart.map(row));
    if (!cart.length && !receipt) {
      const empty = document.createElement('p');
      empty.className = 'cart-empty';
      empty.textContent = t('السلة فارغة حالياً.','Votre panier est vide.');
      list.append(empty);
    }
    find('.cart-notice').hidden = Boolean(receipt) || !cart.length;
    find('.cart-notice').textContent = t('الثمن، المقاسات والتوفر يتم تأكيدها مع المحل.','Prix, tailles et disponibilité à confirmer auprès de la boutique.');
    form.hidden = !live || !cart.length || Boolean(receipt);
    find('.order-name-label').textContent = t('الاسم', 'Nom');
    find('.order-phone-label').textContent = t('رقم الهاتف', 'Téléphone');
    find('.order-privacy').textContent = t('غادي نستعملو هاد المعلومات للتواصل معكم على هاد الطلب.', 'Ces informations servent à vous contacter au sujet de cette demande.');
    find('.order-form button').textContent = pending ? t('جارٍ تسجيل الطلب…','Enregistrement…') : t('سجّل الطلب','Envoyer la demande');
    form.querySelectorAll('input,button').forEach(field => { field.disabled = pending; });
    const fallback = find('.offline-whatsapp');
    fallback.hidden = live || !cart.length || offline || Boolean(receipt);
    fallback.textContent = t('استفسر عبر واتساب','Demander via WhatsApp');
    fallback.href = window.store.whatsapp(summary(lines()));
    const confirmation = find('.order-receipt');
    confirmation.hidden = !receipt;
    if (receipt) {
      confirmation.querySelector('h3').textContent = t('توصلنا بطلبكم', 'Demande reçue') + ' · ' + receipt.reference;
      confirmation.querySelector('p').textContent = t(
        'غادي نتواصلو معكم لتأكيد التوفر والثمن. إلا بغيتو تعرفو أكثر، تواصلو معنا عبر واتساب.',
        'Nous vous contacterons pour confirmer la disponibilité et le prix. Pour en savoir plus, contactez-nous sur WhatsApp.'
      );
      const contact = confirmation.querySelector('a');
      contact.textContent = t('تواصل معنا عبر واتساب', 'Nous contacter sur WhatsApp');
      contact.href = window.store.whatsapp(t('السلام عليكم، بخصوص الطلب ', 'Bonjour, au sujet de la demande ') +
        receipt.reference + '\n' + summary(receipt.items));
    }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending || !live || !cart.length) return;
    const fields = new FormData(form);
    const items = cart.slice();
    const data = { name: fields.get('name'), phone: fields.get('phone'), items };
    const signature = JSON.stringify(data);
    if (!attempt || attempt.signature !== signature) attempt = { signature, id: crypto.randomUUID() };
    pending = true;
    find('.cart-status').textContent = '';
    render();
    try {
      const reference = await window.store.submitOrder({ ...data, requestId: attempt.id }, challenge);
      receipt = { reference, items: lines() };
      attempt = null;
      cart = [];
      form.reset();
      save();
    } catch (error) {
      find('.cart-status').textContent = error.message;
    } finally {
      pending = false;
      render();
      if (receipt) find('.order-receipt').focus();
    }
  });
  button.addEventListener('click', () => { render(); panel.showModal(); });
  find('.cart-close').addEventListener('click', () => panel.close());
  panel.addEventListener('cancel', event => { if (pending) event.preventDefault(); });
  panel.addEventListener('click', event => { if (event.target === panel && !pending) panel.close(); });
  document.addEventListener('languagechange', render);
  window.storeCart = { add(id) {
    if (!byId.has(id) || pending) return;
    receipt = null;
    const item = cart.find(entry => entry.id === id);
    if (item) item.quantity = Math.min(99, item.quantity + 1);
    else if (cart.length < 30) cart.push({id,quantity:1});
    else {
      find('.cart-status').textContent = t('الحد الأقصى هو 30 نوع فالطلب.', 'La demande est limitée à 30 articles distincts.');
      if (!panel.open) panel.showModal();
      return;
    }
    save();
    find('.cart-status').textContent = t('تمت الإضافة للسلة.','Ajouté au panier.');
    if (!panel.open) panel.showModal();
  }};
  render();
});
