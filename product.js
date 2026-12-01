const products=Object.fromEntries(catalog.map(p=>[p.photo,p.name]));
const frenchProducts=Object.fromEntries(catalog.map(p=>[p.photo,p.fr]));
const params=new URLSearchParams(location.search), id=params.get('id'), name=products[id];
if(!name){document.querySelector('#product-detail').hidden=true;document.querySelector('#not-found').hidden=false;document.querySelector('.breadcrumbs').hidden=true;}
else{
 function translateProduct(){const label=document.documentElement.lang==='fr'?frenchProducts[id]:name;document.title=label+' | AMINE COSTUME';document.querySelector('#product-name').textContent=label;document.querySelector('#crumb').textContent=label;document.querySelector('#product-image').setAttribute('aria-label',label);}
 const photo=document.querySelector('#product-image');photo.classList.add(id);photo.setAttribute('aria-label',name);photo.style.backgroundImage='url("img/catalog/'+catalog.find(p=>p.photo===id).file+'")';photo.style.backgroundSize='cover';photo.style.backgroundPosition='center 25%';
 const buttons=document.querySelectorAll('.product-switch button'), contact=document.querySelector('.product-contact');
 let selectedIntent=params.get('intent')==='كراء'?'كراء':'شراء';
 const addButton=document.createElement('button');addButton.className='product-add-cart';contact.before(addButton);addButton.addEventListener('click',()=>window.storeCart.add(id,selectedIntent));
 function selectIntent(intent){selectedIntent=intent;buttons.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.intent===intent)));const message=document.documentElement.lang==='fr'?'Bonjour, je souhaite me renseigner sur '+frenchProducts[id]+' pour '+(intent==='كراء'?'la location':'l’achat')+'. Est-ce disponible ?':'السلام عليكم أمين، بغيت نستفسر على '+name+' '+intent+'. واش متوفرة؟';contact.href='https://wa.me/212614102807?text='+encodeURIComponent(message);}
 function translateAdd(){addButton.textContent=document.documentElement.lang==='fr'?'Ajouter au panier':'أضف إلى السلة';}
 buttons.forEach(button=>button.addEventListener('click',()=>selectIntent(button.dataset.intent)));selectIntent(selectedIntent);translateProduct();translateAdd();document.addEventListener('languagechange',()=>{translateProduct();selectIntent(selectedIntent);translateAdd();});
}
