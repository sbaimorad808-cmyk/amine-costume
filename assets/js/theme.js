const themeButton=document.querySelector('.theme-toggle');
const themeControl=document.createElement('select');themeControl.className='theme-select';themeButton.replaceWith(themeControl);
const systemTheme=matchMedia('(prefers-color-scheme: dark)');
let mode;try{mode=localStorage.getItem('amine-theme')||'system';}catch(e){mode='system';}
if(!['light','dark','system'].includes(mode))mode='system';
function applyTheme(){document.documentElement.dataset.theme=mode==='system'?(systemTheme.matches?'dark':'light'):mode;}
function labelThemes(){const fr=document.documentElement.lang==='fr';themeControl.setAttribute('aria-label',fr?'Apparence':'المظهر');themeControl.innerHTML=fr?'<option value="system">◐ Système</option><option value="light">☀ Clair</option><option value="dark">☾ Sombre</option>':'<option value="system">◐ حسب النظام</option><option value="light">☀ فاتح</option><option value="dark">☾ داكن</option>';themeControl.value=mode;}
themeControl.addEventListener('change',()=>{mode=themeControl.value;try{localStorage.setItem('amine-theme',mode);}catch(e){}applyTheme();});
systemTheme.addEventListener('change',()=>{if(mode==='system')applyTheme();});
document.addEventListener('languagechange',labelThemes);labelThemes();applyTheme();
