const products = catalog;
let intent='شراء', category='all';
const grid=document.querySelector('.grid'), dialog=document.querySelector('dialog'), search=document.querySelector('#search');
function render(){
 const matches=products.filter(p=>(category==='all'||p.category===category)&&(p.name.toLowerCase().includes(search.value.trim().toLowerCase())||p.fr.toLowerCase().includes(search.value.trim().toLowerCase()))); grid.replaceChildren();
 for(const product of matches){
  const card=document.createElement('article'); card.className='card';
  const name=document.documentElement.lang==='fr'?product.fr:product.name;
  const photo=document.createElement('a'); photo.className='photo '+product.photo; photo.href='product.html?id='+product.photo+'&intent='+encodeURIComponent(intent); photo.setAttribute('aria-label',(document.documentElement.lang==='fr'?'Détails : ':'تفاصيل ')+name);
  photo.style.backgroundImage='url("img/catalog/'+product.file+'")';photo.style.backgroundSize='cover';photo.style.backgroundPosition='center 25%';
  const title=document.createElement('h2'); title.textContent=name;
  const price=document.createElement('p');price.className='price-note';price.textContent=document.documentElement.lang==='fr'?'Prix sur demande':'الثمن عند الاستفسار';
  const add=document.createElement('button');add.className='add-cart';add.textContent=document.documentElement.lang==='fr'?'Ajouter au panier':'أضف إلى السلة';add.addEventListener('click',()=>window.storeCart.add(product.photo,intent));
  const details=document.createElement('a'); details.href=photo.href; details.textContent=name; title.replaceChildren(details); card.append(photo,title,price,add); grid.append(card);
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
