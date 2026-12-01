const products = catalog;
let intent='شراء', category='all';
const grid=document.querySelector('.grid'), search=document.querySelector('#search');
const categoryLabels = {
 suits: ['بدلات وسترات', 'Costumes et vestes'],
 traditional: ['لباس مغربي', 'Tenue marocaine'],
 shoes: ['أحذية', 'Chaussures']
};
function render(){
 const matches=products.filter(p=>(category==='all'||p.category===category)&&(p.name.toLowerCase().includes(search.value.trim().toLowerCase())||p.fr.toLowerCase().includes(search.value.trim().toLowerCase()))); grid.replaceChildren();
 for(const product of matches){
  const french = document.documentElement.lang === 'fr';
  const name = french ? product.fr : product.name;
  const url = 'product.html?id=' + product.photo + '&intent=' + encodeURIComponent(intent);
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
  image.src = 'img/catalog/' + product.file;
  image.alt = name;
  if (grid.children.length >= 4) image.loading = 'lazy';
  const title = card.querySelector('.card-name');
  title.href = url;
  title.textContent = name;
  card.querySelector('.card-category').textContent = categoryLabels[product.category][Number(french)];
  card.querySelector('.price-note').textContent = french ? 'Prix sur demande' : 'الثمن عند الاستفسار';
  const add = card.querySelector('.add-cart');
  add.textContent = french ? 'Ajouter au panier' : 'أضف إلى السلة';
  add.addEventListener('click', () => window.storeCart.add(product.photo, intent));
  const details = card.querySelector('.card-details');
  details.href = url;
  details.firstElementChild.textContent = french ? 'Voir les détails' : 'تفاصيل المنتج';
  details.setAttribute('aria-label', (french ? 'Voir les détails : ' : 'تفاصيل ') + name);
  grid.append(card);
 }
 document.querySelector('#result-count').textContent=matches.length+(document.documentElement.lang==='fr'?' modèles':' موديل');
 document.querySelector('.empty').hidden=matches.length!==0;
}
function selectIntent(button){intent=button.dataset.intent;document.querySelectorAll('.switch button').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));render();}
document.querySelectorAll('.switch button').forEach(b=>b.addEventListener('click',()=>selectIntent(b)));
document.querySelectorAll('.filters button').forEach(b=>b.addEventListener('click',()=>{category=b.dataset.category;document.querySelectorAll('.filters button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));render();}));
document.querySelector('#rental-link').addEventListener('click',()=>selectIntent(document.querySelector('[data-intent="كراء"]')));
search.addEventListener('input',render);
document.querySelector('.search-toggle').addEventListener('click',e=>{const box=document.querySelector('.search');box.hidden=!box.hidden;e.currentTarget.setAttribute('aria-expanded',String(!box.hidden));if(!box.hidden)search.focus();});
document.querySelector('.menu').addEventListener('click',e=>{const open=document.querySelector('#nav').classList.toggle('open');e.currentTarget.setAttribute('aria-expanded',String(open));});
document.querySelectorAll('#nav a').forEach(a=>a.addEventListener('click',()=>{document.querySelector('#nav').classList.remove('open');document.querySelector('.menu').setAttribute('aria-expanded','false');}));
render();
document.addEventListener('languagechange',render);
