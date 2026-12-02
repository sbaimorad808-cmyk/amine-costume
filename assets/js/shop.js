window.store.ready.then(({ products, offline }) => {
let category='all';
const grid=document.querySelector('.grid'), search=document.querySelector('#search');
const allCategories = [['all', 'الكل', 'Tout'], ...globalThis.amineCategories];
const categoryLabels = new Map(allCategories.map(([id, ar, fr]) => [id, [ar, fr]]));
const filters = document.querySelector('.filters');
for (const [id] of allCategories.slice(1)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.category = id;
  button.setAttribute('aria-pressed', 'false');
  filters.append(button);
}
function translateFilters() {
  const language = Number(document.documentElement.lang === 'fr');
  for (const button of filters.querySelectorAll('button')) {
    button.textContent = categoryLabels.get(button.dataset.category)[language];
  }
}
function render(){
 const matches=products.filter(p=>(category==='all'||p.category===category)&&(p.name.toLowerCase().includes(search.value.trim().toLowerCase())||p.fr.toLowerCase().includes(search.value.trim().toLowerCase()))); grid.replaceChildren();
 for(const product of matches){
  const french = document.documentElement.lang === 'fr';
  const name = french ? product.fr : product.name;
  const url = 'product.html?id=' + product.photo;
  const card = document.createElement('article');
  card.className = 'card product-card';
  card.innerHTML = `
    <a class="card-media"><img decoding="async" alt=""></a>
    <div class="card-body">
      <p class="card-category"></p>
      <h2><a class="card-name"></a></h2>
      <p class="price-note"></p>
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
  const title = card.querySelector('.card-name');
  title.href = url;
  title.textContent = name;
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
 document.querySelector('#result-count').textContent=matches.length+(document.documentElement.lang==='fr'?' modèles':' موديل');
 document.querySelector('.empty').hidden=offline||matches.length!==0;
}
document.querySelectorAll('.filters button').forEach(b=>b.addEventListener('click',()=>{category=b.dataset.category;document.querySelectorAll('.filters button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));render();}));
search.addEventListener('input',render);
document.querySelector('.search-toggle').addEventListener('click',e=>{const box=document.querySelector('.search');box.hidden=!box.hidden;e.currentTarget.setAttribute('aria-expanded',String(!box.hidden));if(!box.hidden)search.focus();});
document.querySelector('.menu').addEventListener('click',e=>{const open=document.querySelector('#nav').classList.toggle('open');e.currentTarget.setAttribute('aria-expanded',String(open));});
document.querySelectorAll('#nav a').forEach(a=>a.addEventListener('click',()=>{document.querySelector('#nav').classList.remove('open');document.querySelector('.menu').setAttribute('aria-expanded','false');}));
translateFilters();
render();
document.addEventListener('languagechange', () => { translateFilters(); render(); });

});
