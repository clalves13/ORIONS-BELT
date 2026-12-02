/* ORION UI — melhorias de interação nos formulários (máscaras, CEP, atalhos). Funciona por rótulo, sem depender de ids. */
(()=>{
const dig=v=>(v||'').replace(/\D/g,'');
const fill=(d,p)=>{let o='',i=0;for(const c of p){if(i>=d.length)break;o+=c==='0'?d[i++]:c}return o.replace(/[^0-9]+$/,'')};
const MASK={doc:v=>{const d=dig(v).slice(0,14);return d.length<=11?fill(d,'000.000.000-00'):fill(d,'00.000.000/0000-00')},
 cep:v=>fill(dig(v).slice(0,8),'00000-000'),
 tel:v=>{const d=dig(v).slice(0,11);return d.length>10?fill(d,'(00) 00000-0000'):fill(d,'(00) 0000-0000')}};
const kind=t=>/cnpj|cpf/i.test(t)?'doc':/^\s*cep/i.test(t)?'cep':/telefone|celular|whats|fone/i.test(t)?'tel':null;
const setv=(el,v)=>{if(!el||el.value===v)return;el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))};
const byLabel=(root,re)=>[...root.querySelectorAll('.fg')].find(g=>re.test((g.querySelector('label')||{}).textContent||''))?.querySelector('input,select');
function enhance(g){
  if(g.dataset.oui)return;g.dataset.oui=1;
  const lb=g.querySelector('label'),inp=g.querySelector('input:not([type=checkbox]):not([type=radio]):not([type=date]),select');
  if(lb&&/\*/.test(lb.textContent)&&!lb.querySelector('.req')&&lb.children.length===0)lb.innerHTML=lb.textContent.replace(/\s*\*/,'<span class="req">*</span>');
  if(!lb||!inp||inp.tagName!=='INPUT')return;
  if(inp.id==='c-doc')return;const k=kind(lb.textContent);if(!k)return;
  inp.setAttribute('inputmode','numeric');inp.addEventListener('input',()=>{const m=MASK[k](inp.value);if(m!==inp.value)inp.value=m});
  if(k==='cep')inp.addEventListener('blur',async()=>{
    const c=dig(inp.value);if(c.length!==8)return;
    try{const r=await fetch('https://viacep.com.br/ws/'+c+'/json/');const j=await r.json();if(j.erro)return;
      const root=inp.closest('.modal')||document;
      const bf=byLabel(root,/^\s*bairro/i);setv(byLabel(root,/^\s*(endere[cç]o|logradouro|rua)/i),bf?j.logradouro:[j.logradouro,j.bairro].filter(Boolean).join(' - '));setv(bf,j.bairro);
      setv(byLabel(root,/cidade|munic/i),j.localidade);setv(byLabel(root,/^\s*(uf|estado)/i),j.uf)}catch(e){}});
}
const scan=()=>document.querySelectorAll('.fg').forEach(enhance);
new MutationObserver(scan).observe(document.documentElement,{childList:true,subtree:true});scan();
/* foco automático ao abrir o formulário */
new MutationObserver(ms=>ms.forEach(m=>{const e=m.target;if(e.classList&&e.classList.contains('mov')&&e.classList.contains('open'))
  setTimeout(()=>{const f=e.querySelector('input:not([readonly]):not([disabled]):not([type=hidden]),select');f&&f.focus()},180)}))
 .observe(document.documentElement,{attributes:true,attributeFilter:['class'],subtree:true});
/* atalhos: Ctrl+Enter salva · Esc fecha */
document.addEventListener('keydown',e=>{const m=document.querySelector('.mov.open');if(!m)return;
  if(e.key==='Escape'){const x=m.querySelector('.btnx');x&&x.click()}
  else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){const b=m.querySelector('.mfoot .btn-primary');if(b){e.preventDefault();b.click()}}});
})();
