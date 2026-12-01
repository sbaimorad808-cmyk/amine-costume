(()=>{
 const key='amine-cart-v1';
 const button=document.createElement('button');button.className='cart-trigger';button.type='button';button.innerHTML='<span aria-hidden="true">🛒</span> <span class="cart-label"></span> <span class="cart-count">0</span>';document.querySelector('.header').append(button);
 const panel=document.createElement('dialog');panel.className='cart-dialog';panel.setAttribute('aria-labelledby','cart-title');panel.innerHTML='<div class="cart-head"><h2 id="cart-title"></h2><button type="button" class="cart-close" aria-label="Close">×</button></div><div class="cart-items"></div><p class="cart-notice"></p><a class="cart-send" target="_blank" rel="noopener"></a><p class="cart-status" role="status" aria-live="polite"></p>';document.body.append(panel);
 const t=(ar,fr)=>document.documentElement.lang==='fr'?fr:ar;
 function read(){try{const v=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(v)?v.filter(x=>x&&catalog.some(p=>p.photo===x.id)&&['شراء','كراء'].includes(x.intent)&&Number.isInteger(x.quantity)&&x.quantity>0&&x.quantity<=99):[];}catch(e){return [];}}
 let cart=read();
 function save(){try{localStorage.setItem(key,JSON.stringify(cart));}catch(e){} render();}
 function render(){
  const count=cart.reduce((n,x)=>n+x.quantity,0);button.querySelector('.cart-label').textContent=t('السلة','Panier');button.querySelector('.cart-count').textContent=count;button.setAttribute('aria-label',t('السلة، '+count+' منتجات','Panier, '+count+' articles'));
  panel.querySelector('#cart-title').textContent=t('سلة الطلب','Votre panier');panel.querySelector('.cart-close').setAttribute('aria-label',t('إغلاق','Fermer'));
  const list=panel.querySelector('.cart-items');list.replaceChildren();
  if(!cart.length){const empty=document.createElement('p');empty.className='cart-empty';empty.textContent=t('السلة فارغة حالياً.','Votre panier est vide.');list.append(empty);}
  for(const item of cart){
   const p=catalog.find(p=>p.photo===item.id), row=document.createElement('article');row.className='cart-row';
   const img=document.createElement('img');img.src='img/catalog/'+p.file;img.alt='';const info=document.createElement('div');info.className='cart-row-info';
   const name=document.createElement('strong');name.textContent=t(p.name,p.fr);const mode=document.createElement('small');mode.textContent=item.intent==='كراء'?t('كراء','Location'):t('شراء','Achat');
   const controls=document.createElement('div');controls.className='quantity-controls';
   const minus=document.createElement('button');minus.type='button';minus.textContent='−';minus.setAttribute('aria-label',t('نقص الكمية','Diminuer la quantité'));minus.addEventListener('click',()=>{item.quantity--;if(!item.quantity)cart=cart.filter(x=>x!==item);save();});
   const qty=document.createElement('span');qty.textContent=item.quantity;qty.setAttribute('aria-label',t('الكمية ','Quantité ')+item.quantity);
   const plus=document.createElement('button');plus.type='button';plus.textContent='+';plus.setAttribute('aria-label',t('زد الكمية','Augmenter la quantité'));plus.disabled=item.quantity>=99;plus.addEventListener('click',()=>{item.quantity++;save();});
   const remove=document.createElement('button');remove.type='button';remove.className='cart-remove';remove.textContent=t('حذف','Supprimer');remove.addEventListener('click',()=>{cart=cart.filter(x=>x!==item);save();});
   controls.append(minus,qty,plus,remove);info.append(name,mode,controls);row.append(img,info);list.append(row);
  }
  panel.querySelector('.cart-notice').textContent=t('الثمن، المقاسات والتوفر يتم تأكيدها مع المحل.','Prix, tailles et disponibilité à confirmer auprès de la boutique.');
  const send=panel.querySelector('.cart-send');send.textContent=t('استفسر عن السلة عبر واتساب','Demander via WhatsApp');send.hidden=!cart.length;
  if(cart.length){const lines=cart.map(x=>{const p=catalog.find(p=>p.photo===x.id);return '• '+t(p.name,p.fr)+' × '+x.quantity+' — '+(x.intent==='كراء'?t('كراء','location'):t('شراء','achat'));});const message=t('السلام عليكم، بغيت نستفسر على هاد المنتجات:','Bonjour, je souhaite me renseigner sur ces articles :')+'\n'+lines.join('\n')+'\n'+t('عافاكم أكدوا ليا الثمن والتوفر.','Merci de me confirmer les prix et disponibilités.');send.href='https://wa.me/212614102807?text='+encodeURIComponent(message);}
 }
 button.addEventListener('click',()=>{render();panel.showModal();});panel.querySelector('.cart-close').addEventListener('click',()=>panel.close());panel.addEventListener('click',e=>{if(e.target===panel)panel.close();});document.addEventListener('languagechange',render);
 window.storeCart={add(id,intent){if(!catalog.some(p=>p.photo===id))return;const mode=intent==='كراء'?'كراء':'شراء';const item=cart.find(x=>x.id===id&&x.intent===mode);if(item)item.quantity=Math.min(99,item.quantity+1);else cart.push({id,intent:mode,quantity:1});save();panel.querySelector('.cart-status').textContent=t('تمت الإضافة للسلة.','Ajouté au panier.');panel.showModal();}};
 render();
})();
