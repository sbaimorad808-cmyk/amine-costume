(() => {
  const storageKey = 'amine-analytics-visitor';
  const optOutKey = 'amine-analytics-opt-out';
  const privacy = document.createElement('details');
  privacy.className = 'analytics-privacy';
  const summary = document.createElement('summary');
  const notice = document.createElement('p');
  const label = document.createElement('label');
  const optOut = document.createElement('input');
  const labelText = document.createElement('span');
  optOut.type = 'checkbox';
  label.append(optOut, ' ', labelText);
  privacy.append(summary, notice, label);
  document.querySelector('.footer-inner').append(privacy);

  function translate() {
    const french = document.documentElement.lang === 'fr';
    summary.textContent = french ? 'Confidentialité des statistiques' : 'خصوصية إحصائيات الزيارات';
    notice.textContent = french
      ? 'Un identifiant aléatoire est conservé 30 jours dans ce navigateur pour mesurer les visites. Notre outil de statistiques ne conserve pas votre adresse IP.'
      : 'كنستعملو معرّف عشوائي فهاد المتصفح لمدة 30 يوم باش نحسبو الزيارات. إحصائياتنا ما كتخزّنش عنوان الإنترنت ديالك.';
    labelText.textContent = french ? 'Désactiver les statistiques sur ce navigateur' : 'وقف حساب الزيارات من هاد المتصفح';
  }
  translate();
  document.addEventListener('languagechange', translate);

  const privacySignal = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
  try {
    optOut.checked = privacySignal || localStorage.getItem(optOutKey) === '1';
    optOut.disabled = privacySignal;
    optOut.addEventListener('change', () => {
      if (optOut.checked) {
        localStorage.setItem(optOutKey, '1');
        localStorage.removeItem(storageKey);
        sessionStorage.removeItem('amine-analytics-source');
      } else {
        localStorage.removeItem(optOutKey);
      }
    });
    if (optOut.checked || typeof crypto.randomUUID !== 'function') return;

    const now = Date.now();
    let visitor = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (!visitor || visitor.until <= now || typeof visitor.id !== 'string') {
      visitor = { id: crypto.randomUUID(), until: now + 30 * 86_400_000 };
      localStorage.setItem(storageKey, JSON.stringify(visitor));
    }

    const tagged = new URLSearchParams(location.search).get('utm_source')?.trim().toLowerCase();
    const channels = {
      ig:'instagram', instagram:'instagram', fb:'facebook', facebook:'facebook', messenger:'facebook',
      tiktok:'tiktok', whatsapp:'whatsapp', google:'search', bing:'search', duckduckgo:'search'
    };
    const referrer = document.referrer ? new URL(document.referrer) : null;
    const host = referrer?.hostname ?? '';
    const external = referrer && referrer.origin !== location.origin;
    const recent = JSON.parse(sessionStorage.getItem('amine-analytics-source') || 'null');
    let source = tagged ? (Object.hasOwn(channels, tagged) ? channels[tagged] : 'other') : null;
    if (!source && external) {
      if (/(^|\.)instagram\.com$/.test(host)) source = 'instagram';
      else if (/(^|\.)(facebook\.com|fb\.com|messenger\.com)$/.test(host)) source = 'facebook';
      else if (/(^|\.)tiktok\.com$/.test(host)) source = 'tiktok';
      else if (/(^|\.)(wa\.me|whatsapp\.com)$/.test(host)) source = 'whatsapp';
      else if (/(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com)$/.test(host)) source = 'search';
      else source = 'other';
    }
    source ||= recent?.until > now ? recent.source : 'direct';
    sessionStorage.setItem('amine-analytics-source', JSON.stringify({ source, until: now + 30 * 60_000 }));

    const type = (navigator.connection || navigator.mozConnection || navigator.webkitConnection)?.type;
    const connection = ['wifi', 'cellular', 'ethernet'].includes(type) ? type
      : ['bluetooth', 'wimax', 'other'].includes(type) ? 'other' : 'unknown';
    fetch('/api/analytics', {
      method:'POST', credentials:'same-origin', keepalive:true,
      headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ id:crypto.randomUUID(), visitor:visitor.id, source, connection })
    }).catch(() => {});
  } catch {
    optOut.disabled = true;
  }
})();
