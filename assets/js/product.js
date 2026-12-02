window.store.ready.then(({ products, offline }) => {
  const id = new URLSearchParams(location.search).get('id');
  const product = products.find(item => item.photo === id);
  if (!product) {
    document.querySelector('#product-detail').hidden = true;
    document.querySelector('#not-found').hidden = offline;
    document.querySelector('.breadcrumbs').hidden = true;
    return;
  }
  const photo = document.querySelector('#product-image');
  const contact = document.querySelector('.product-contact');
  const display = document.createElement('img');
  display.className = 'product-main-image';
  display.fetchPriority = 'high';
  photo.replaceChildren(display);
  photo.removeAttribute('role');
  const gallery = document.createElement('div');
  gallery.className = 'product-gallery';
  let active = 0;
  const thumbs = [];
  const add = document.createElement('button');
  add.className = 'product-add-cart';
  add.type = 'button';
  contact.before(add);
  add.addEventListener('click', () => window.storeCart.add(id));
  const t = (ar, fr) => document.documentElement.lang === 'fr' ? fr : ar;
  const sizeRanges = new Map([
    ['navy-knit-half-zip', ['S', 'XXL']],
    ['ecru-knit-polo', ['S', 'XXL']],
    ['brown-knit-half-zip', ['S', 'XXL']],
    ['grey-blazer-elbow-patches', ['46', '54']],
    ['light-grey-blazer', ['46', '54']]
  ]);
  const sizeRange = sizeRanges.get(id);
  const availability = document.querySelector('.availability');
  const sizeLabel = document.createElement('strong');
  if (sizeRange) {
    const sizes = document.createElement('p');
    sizes.className = 'product-sizes';
    const range = document.createElement('bdi');
    range.dir = 'ltr';
    range.textContent = sizeRange.join(' – ');
    sizes.append(sizeLabel, range);
    availability.before(sizes);
  }
  if (product.images.length > 1) {
    for (const [index, path] of product.images.entries()) {
      const thumb = document.createElement('button');
      thumb.type = 'button';
      const miniature = document.createElement('img');
      miniature.src = path;
      miniature.alt = '';
      thumb.append(miniature);
      thumb.addEventListener('click', () => { active = index; render(); });
      thumbs.push(thumb);
      gallery.append(thumb);
    }
    photo.after(gallery);
  }
  function render() {
    const name = t(product.name, product.fr);
    document.title = name + ' | AMINE COSTUME';
    document.querySelector('#product-name').textContent = name;
    document.querySelector('#crumb').textContent = name;
    display.src = product.images[active];
    display.alt = name;
    thumbs.forEach((thumb, index) => {
      thumb.setAttribute('aria-label', t('الصورة ', 'Photo ') + (index + 1) + ' / ' + thumbs.length);
      thumb.setAttribute('aria-pressed', String(index === active));
    });
    add.textContent = t('أضف إلى السلة','Ajouter au panier');
    if (sizeRange) {
      sizeLabel.textContent = t('المقاسات', 'Tailles');
      availability.textContent = t('الثمن والتوفّر عند الاستفسار.', 'Prix et disponibilité sur demande.');
    }
    contact.href = window.store.whatsapp(t(
      'السلام عليكم أمين، بغيت نسول على شراء هاد المنتج: ' + name + '. واش متوفر؟',
      'Bonjour, je souhaite me renseigner sur l’achat de cet article : ' + name + '. Est-ce disponible ?'
    ));
  }
  document.addEventListener('languagechange', render);
  render();
});
