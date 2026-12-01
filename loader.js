(() => {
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
