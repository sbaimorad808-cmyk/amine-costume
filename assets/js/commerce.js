(() => {
  const phone = '+212614102807';
  const legacy = {
    products: catalog.map(product => ({ ...product, images: [product.image] })),
    settings: { phone, heroImage: null, heroProduct: 'navy-jacket' },
    live: false
  };
  let activePhone = phone;
  function whatsapp(text = '') {
    return 'https://wa.me/' + activePhone.slice(1) + (text ? '?text=' + encodeURIComponent(text) : '');
  }
  const french = () => document.documentElement.lang === 'fr';
  const t = (ar, fr) => french() ? fr : ar;
  const errorLabels = {
    invalid_order: ['راجع الاسم والهاتف والكميات.', 'Vérifiez votre nom, votre téléphone et les quantités.'],
    item_unavailable: ['شي منتج ما بقاش متوفر. حدّث الصفحة وراجع السلة.', 'Un article n’est plus disponible. Actualisez la page et vérifiez le panier.'],
    order_conflict: ['تعذّر تأكيد هاد الطلب. حدّث الصفحة وراجع السلة.', 'Actualisez la page et vérifiez votre panier.'],
    verify_order: ['تعذّر التحقق. عاود إرسال الطلب.', 'La vérification a échoué. Réessayez.'],
    rate_limit: ['محاولات كثيرة. تسنّى شوية وعاود.', 'Trop de tentatives. Réessayez dans un instant.']
  };
  let challengeScript;
  async function challengeToken(siteKey) {
    if (!siteKey) return null;
    challengeScript ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      const timeout = setTimeout(() => { script.remove(); reject(new Error('verify_order')); }, 12_000);
      script.onload = () => { clearTimeout(timeout); resolve(); };
      script.onerror = () => { clearTimeout(timeout); script.remove(); reject(new Error('verify_order')); };
      document.head.append(script);
    }).catch(error => { challengeScript = null; throw error; });
    await challengeScript;
    return new Promise((resolve, reject) => {
      let widget;
      const finish = (error, token) => {
        clearTimeout(timeout);
        if (widget !== undefined) window.turnstile.remove(widget);
        if (error) reject(new Error('verify_order'));
        else resolve(token);
      };
      const timeout = setTimeout(() => finish(true), 120_000);
      try {
        widget = window.turnstile.render('.order-challenge', {
          sitekey: siteKey,
          action: 'order',
          language: french() ? 'fr' : 'ar',
          callback: token => finish(false, token),
          'error-callback': () => finish(true),
          'expired-callback': () => finish(true),
          'timeout-callback': () => finish(true)
        });
      } catch { finish(true); }
    });
  }
  async function submitOrder(data, siteKey) {
    try {
      const challenge = await challengeToken(siteKey);
      const response = await fetch('/api/orders', { method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ ...data, challenge }) });
      const result = await response.json();
      if (response.ok && result.reference) return result.reference;
      throw new Error(result.error || 'server_error');
    } catch (error) {
      throw new Error(t(...(errorLabels[error.message] || [
        'تعذّر تسجيل الطلب. راجع الاتصال وعاود المحاولة بنفس المعلومات.',
        'La demande n’a pas pu être confirmée. Vérifiez la connexion puis réessayez avec les mêmes informations.'
      ])));
    }
  }
  function updateContactLinks() {
    for (const anchor of document.querySelectorAll('a[href^="tel:"]')) {
      anchor.href = 'tel:' + activePhone;
      const label = anchor.querySelector('bdi');
      if (label) label.textContent = activePhone.replace(/^(\+212)(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3 $4');
    }
    for (const anchor of document.querySelectorAll('a.footer-whatsapp, a.whatsapp, a.floating-whatsapp')) {
      anchor.href = whatsapp();
    }
  }
  function applyHero(settings, products) {
    const portrait = document.querySelector('.campaign-portrait');
    if (!portrait) return;
    const feature = document.querySelector('.campaign-feature');
    const product = products.find(item => item.photo === settings.heroProduct);
    const image = settings.heroImage || product?.image;
    const img = portrait.querySelector('img');
    const primary = document.querySelector('.hero-link');
    const titleArabic = product ? 'اكتشف المنتج' : 'اكتشف التشكيلة';
    const titleFrench = product ? 'Découvrir le produit' : 'Découvrir la collection';
    const href = product ? 'product.html?id=' + encodeURIComponent(product.photo) : '#collection';
    portrait.href = feature.href = href;
    primary.hidden = !product;
    feature.dataset.ar = titleArabic;
    feature.dataset.fr = titleFrench;
    feature.textContent = t(titleArabic, titleFrench);
    if (image) img.src = image;
    else {
      img.removeAttribute('src');
      portrait.hidden = true;
      document.querySelector('.campaign').classList.add('campaign-text-only');
    }
    img.dataset.altAr = product?.name || 'AMINE COSTUME';
    img.dataset.altFr = product?.fr || 'AMINE COSTUME';
    img.alt = t(img.dataset.altAr, img.dataset.altFr);
  }
  async function load() {
    if (location.protocol === 'file:') return legacy;
    try {
      const response = await fetch('/api/catalog', {cache: 'no-store', signal: AbortSignal.timeout(10_000)});
      if (response.status === 404) return legacy;
      const data = await response.json();
      if (data.error === 'setup_required') return legacy;
      if (!response.ok) throw new Error('Catalog service unavailable');
      if (!Array.isArray(data.products) || !data.settings?.phone) throw new Error('Invalid catalog');
      activePhone = data.settings.phone;
      updateContactLinks();
      applyHero(data.settings, data.products);
      return {...data, live: data.checkout !== false};
    } catch {
      const notice = document.createElement('p');
      notice.className = 'store-offline';
      notice.setAttribute('role','status');
      const update = () => { notice.textContent = t(
        'التشكيلة ما تحمّلاتش دابا. حدّث الصفحة أو تواصل معانا على واتساب.',
        'La collection est momentanément indisponible. Actualisez la page ou contactez-nous sur WhatsApp.'
      ); };
      document.querySelector('main').prepend(notice);
      document.addEventListener('languagechange', update);
      update();
      return { products: [], settings: legacy.settings, live: false, offline: true };
    }
  }
  window.store = { ready: load(), whatsapp, submitOrder };
  document.addEventListener('languagechange', updateContactLinks);
})();
