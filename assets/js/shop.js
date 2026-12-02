window.store.ready.then(({ products, offline }) => {
const preview = document.querySelector('#collection').hasAttribute('data-preview');
const viewAll = document.querySelector('.collection-view-all a');
const params = new URLSearchParams(location.search);
const grid=document.querySelector('.grid'), search=document.querySelector('#search');
const allCategories = [['all', 'الكل', 'Tout'], ...globalThis.amineCategories];
const categoryLabels = new Map(allCategories.map(([id, ar, fr]) => [id, [ar, fr]]));
const filters = document.querySelector('.filters');
const requestedCategory = params.get('category');
let category = !preview && categoryLabels.has(requestedCategory) ? requestedCategory : 'all';
if (!preview && params.has('q')) {
  search.value = params.get('q');
  document.querySelector('.search').hidden = false;
  document.querySelector('.search-toggle').setAttribute('aria-expanded', 'true');
}
const shortcuts = filters.querySelector('.category-shortcuts');
const more = filters.querySelector('.category-more');
const summary = more.querySelector('summary');
const panel = more.querySelector('.category-panel');
const featured = new Set(['all', 'suits', 'jackets', 'traditional', 'shoes']);
more.hidden = preview;
for (const [id] of allCategories.slice(1)) {
  if (preview && !featured.has(id)) continue;
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.category = id;
  button.setAttribute('aria-pressed', 'false');
  const group = featured.has(id) ? shortcuts : panel;
  group.append(button);
}
function translateFilters() {
  const language = Number(document.documentElement.lang === 'fr');
  for (const button of filters.querySelectorAll('button')) {
    button.textContent = categoryLabels.get(button.dataset.category)[language];
    button.setAttribute('aria-pressed', String(button.dataset.category === category));
  }
  const extra = !featured.has(category);
  const moreLabel = language ? 'Plus de catégories' : 'المزيد من الفئات';
  const selectedLabel = extra ? categoryLabels.get(category)[language] : null;
  summary.querySelector('.category-more-label').textContent = selectedLabel || moreLabel;
  summary.setAttribute('aria-label', selectedLabel ? moreLabel + ' · ' + selectedLabel : moreLabel);
  summary.classList.toggle('category-selected', extra);
}
function catalogParams() {
  const query = new URLSearchParams();
  if (category !== 'all') query.set('category', category);
  if (search.value.trim()) query.set('q', search.value.trim());
  return query.size ? '?' + query.toString() : '';
}
function updateDestination() {
  if (!preview || !viewAll) return;
  const french = document.documentElement.lang === 'fr';
  viewAll.href = 'catalog.html' + catalogParams();
  viewAll.textContent = french ? 'Voir tous les produits' : 'عرض الكل';
  const label = categoryLabels.get(category)[Number(french)];
  const description = category === 'all' ? viewAll.textContent : viewAll.textContent + ' · ' + label;
  viewAll.setAttribute('aria-label', description);
}
function render(){
 const matches=products.filter(p=>(category==='all'||p.category===category)&&(p.name.toLowerCase().includes(search.value.trim().toLowerCase())||p.fr.toLowerCase().includes(search.value.trim().toLowerCase()))); grid.replaceChildren();
 for(const product of preview ? matches.slice(0,4) : matches){
  const french = document.documentElement.lang === 'fr';
  const name = french ? product.fr : product.name;
  const url = 'product.html?id=' + encodeURIComponent(product.photo);
  const card = document.createElement('article');
  card.className = 'card product-card';
  card.innerHTML = `
    <a class="card-media"><img decoding="async" alt=""></a>
    <div class="card-body">
      <a class="card-info">
        <p class="card-category"></p>
        <h2 class="card-name"></h2>
        <p class="price-note"></p>
      </a>
      <div class="card-actions">
        <button class="add-cart" type="button"></button>
        <a class="card-details"><span></span><span aria-hidden="true" class="card-arrow">↗</span></a>
      </div>
    </div>`;
  const media = card.querySelector('.card-media');
  media.href = url;
  const image = media.querySelector('img');
  image.src = product.image;
  image.alt = name;
  if (grid.children.length >= 4) image.loading = 'lazy';
  card.querySelector('.card-info').href = url;
  card.querySelector('.card-name').textContent = name;
  card.querySelector('.card-category').textContent = categoryLabels.get(product.category)?.[Number(french)] || product.category;
  card.querySelector('.price-note').textContent = french ? 'Prix sur demande' : 'الثمن عند الاستفسار';
  const add = card.querySelector('.add-cart');
  add.textContent = french ? 'Ajouter au panier' : 'أضف إلى السلة';
  add.addEventListener('click', () => window.storeCart.add(product.photo));
  const details = card.querySelector('.card-details');
  details.href = url;
  details.firstElementChild.textContent = french ? 'Voir les détails' : 'تفاصيل المنتج';
  details.setAttribute('aria-label', (french ? 'Voir les détails : ' : 'تفاصيل ') + name);
  grid.append(card);
 }
 document.querySelector('#result-count').textContent=preview ? '' : matches.length+(document.documentElement.lang==='fr'?' modèles':' موديل');
 updateDestination();
 document.querySelector('.empty').hidden=offline||matches.length!==0;
}
filters.addEventListener('click', event => {
  const button = event.target.closest('button[data-category]');
  if (!button) return;
  category = button.dataset.category;
  more.open = false;
  if (panel.contains(button)) summary.focus({ preventScroll: true });
  translateFilters();
  render();
  if (!preview && location.protocol !== 'file:') history.replaceState(null, '', location.pathname + catalogParams());
});
document.addEventListener('click', event => {
  if (more.open && !more.contains(event.target)) more.open = false;
});
more.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !more.open) return;
  more.open = false;
  summary.focus({ preventScroll: true });
});
search.addEventListener('input', () => {
  render();
  if (!preview && location.protocol !== 'file:') history.replaceState(null, '', location.pathname + catalogParams());
});
document.querySelector('.search-toggle').addEventListener('click',e=>{const box=document.querySelector('.search');box.hidden=!box.hidden;e.currentTarget.setAttribute('aria-expanded',String(!box.hidden));if(!box.hidden)search.focus();});
document.querySelector('.menu').addEventListener('click',e=>{const open=document.querySelector('#nav').classList.toggle('open');e.currentTarget.setAttribute('aria-expanded',String(open));});
document.querySelectorAll('#nav a').forEach(a=>a.addEventListener('click',()=>{document.querySelector('#nav').classList.remove('open');document.querySelector('.menu').setAttribute('aria-expanded','false');}));
translateFilters();
render();
grid.removeAttribute('aria-busy');
document.querySelector('.catalog-loading').hidden = true;
document.addEventListener('languagechange', () => { translateFilters(); render(); });

});
