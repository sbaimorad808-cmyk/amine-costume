(() => {
  const key = 'amine-store-intro-seen';
  const navigation = performance.getEntriesByType('navigation')[0];
  const productPage = new URL('product.html', location.href).href;
  const fromProduct = document.referrer.split(/[?#]/, 1)[0] === productPage;

  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {
    // Skip the intro when the browser cannot remember that it was shown.
    return;
  }
  if (location.hash || fromProduct || (navigation && navigation.type !== 'navigate')) return;

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  if (motion.matches) return;

  const scene = document.createElement('div');
  scene.className = 'tailor-intro';
  scene.setAttribute('role', 'status');
  scene.setAttribute('aria-label', 'AMINE COSTUME');
  // Both halves share a single composition so the lettering splits with the fabric.
  for (const side of ['left', 'right']) {
    const cloth = document.createElement('div');
    cloth.className = 'tailor-cloth ' + side;
    cloth.setAttribute('aria-hidden', 'true');
    cloth.innerHTML = '<div class="tailor-photo"></div><div class="tailor-type"><strong>AMINE</strong><em>Costume</em></div>';
    scene.append(cloth);
  }
  const seam = document.createElement('div');
  seam.className = 'tailor-thread';
  scene.append(seam);
  document.body.prepend(scene);
  const dismiss = () => scene.remove();
  scene.addEventListener('animationend', event => {
    if (event.animationName === 'cloth-open-right') dismiss();
  });
  window.addEventListener('pagehide', dismiss, {once:true});
  setTimeout(dismiss, 2700);
})();
