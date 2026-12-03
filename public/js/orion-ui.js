/* ícones SVG usados nos botões de ação */
const _I={play:'<polygon points="6 4 20 12 6 20 6 4" fill="currentColor"/>',eye:'<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',edit:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>',print:'<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',x:'<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'};
window.OI=n=>'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(_I[n]||'')+'</svg>';
/* células de ação: junta os botões em uma única linha; títulos de seção sem emoji */
/* rodapé único: botões "+ adicionar / reimportar" de cada seção sobem para o rodapé do formulário */
function dock(){
  document.querySelectorAll('.mov').forEach(m=>{
    const foot=m.querySelector('.mfoot');if(!foot)return;
    m.querySelectorAll('.mbody button').forEach(b=>{
      if(b.closest('table,.o-row,.fg,label')||b.dataset.docked)return;
      const t=(b.textContent||'').trim();if(!/^(\+|📡)|adicionar/i.test(t))return;
      let L=foot.querySelector('.mfoot-l');if(!L){L=document.createElement('div');L.className='mfoot-l';foot.insertBefore(L,foot.firstChild)}
      if([...L.children].some(x=>x.textContent.trim()===t)){b.remove();return}
      b.dataset.docked=1;b.removeAttribute('style');b.className='btn btn-ghost';b.textContent=t.replace(/^📡\s*/,'');
      L.appendChild(b)});
    const sec=m.querySelector('.o-sec');
  });
}
function tidy(){dock();
  document.querySelectorAll('td[style*="display:flex"]').forEach(td=>{
    td.style.display='';td.style.flexWrap='';
    if(td.querySelector('.o-acts')||!td.querySelector('button'))return;
    const d=document.createElement('div');d.className='o-acts';while(td.firstChild)d.appendChild(td.firstChild);td.appendChild(d)});
  document.querySelectorAll('.fsec').forEach(e=>{if(e.dataset.t||e.children.length)return;e.dataset.t=1;e.textContent=e.textContent.replace(/^[^\p{L}\p{N}]+/u,'')});
}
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
const scan=()=>{document.querySelectorAll('.fg').forEach(enhance);tidy()};
new MutationObserver(scan).observe(document.documentElement,{childList:true,subtree:true});scan();
/* foco automático ao abrir o formulário */
new MutationObserver(ms=>ms.forEach(m=>{const e=m.target;if(e.classList&&e.classList.contains('mov')&&e.classList.contains('open'))
  setTimeout(()=>{const f=e.querySelector('input:not([readonly]):not([disabled]):not([type=hidden]),select');f&&f.focus()},180)}))
 .observe(document.documentElement,{attributes:true,attributeFilter:['class'],subtree:true});
/* atalhos: Ctrl+Enter salva · Esc fecha */
document.addEventListener('keydown',e=>{const m=document.querySelector('.mov.open');if(!m)return;
  if(e.key==='Escape'){const x=m.querySelector('.btnx');x&&x.click()}
  else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){const b=m.querySelector('.mfoot .btn-primary');if(b){e.preventDefault();b.click()}}});

/* ══ SELEÇÃO EM LISTAS + BARRA ÚNICA DE AÇÕES ══
   Cada registro ganha uma caixa de seleção; os botões individuais saem da linha e
   passam para uma única barra no rodapé, que age sobre o(s) registro(s) marcado(s). */
(()=>{
const SKIP='.mov,.topbar,.modal,.mfoot,#o-actbar';
const same=(e)=>{const p=e.parentElement;return p&&[...p.children].filter(x=>x!==e&&x.className===e.className&&x.tagName===e.tagName).length>0};
function recordOf(g){
  if(g.closest('tr'))return g.closest('tr');
  let e=g.parentElement;
  while(e&&!e.matches('.page,body')){
    const p=e.parentElement;
    if(p&&(same(e)||/list|lista|body|grid|cards/i.test(p.id||'')))return e;
    e=p}
  return null}
function groups(){
  const out=[];
  document.querySelectorAll('.page button.btn').forEach(b=>{
    const g=b.parentElement;if(!g||g.dataset.og==='1'||b.closest(SKIP))return;
    if([...g.children].filter(x=>x.tagName==='BUTTON'&&x.classList.contains('btn')).length>=2){g.dataset.og='1';out.push(g)}});
  document.querySelectorAll('[data-og="1"]').forEach(g=>{if(!out.includes(g))out.push(g)});
  return out}
function prep(){
  const recs=new Map();
  groups().forEach(g=>{const r=recordOf(g);if(!r||r.closest('.mov'))return;
    if(r.parentElement&&r.parentElement.closest('[data-orec]')&&r.parentElement.closest('[data-orec]')!==r)return; // registros aninhados mantêm seus botões
    recs.set(r,g)});
  recs.forEach((g,r)=>{
    r.dataset.orec='1';r.classList.add('o-rec');
    [...g.children].forEach(b=>{if(b.tagName==='BUTTON')b.classList.add('o-rowbtn')});
    if(r.querySelector(':scope .o-cb,:scope > .o-cb-td'))return;
    const cb=document.createElement('input');cb.type='checkbox';cb.className='o-cb';cb.title='Selecionar';
    cb.addEventListener('click',e=>e.stopPropagation());cb.addEventListener('change',()=>{r.classList.toggle('o-sel',cb.checked);bar()});
    if(r.tagName==='TR'){const td=document.createElement('td');td.className='o-cb-td';td.appendChild(cb);r.insertBefore(td,r.firstChild);
      const hr=r.closest('table').querySelector('thead tr');if(hr&&!hr.querySelector('.o-all')){const th=document.createElement('th');th.className='o-cb-td';th.innerHTML='<input type="checkbox" class="o-cb o-all" title="Selecionar todos">';hr.insertBefore(th,hr.firstChild);hook(th.firstChild,()=>r.closest('table'))}}
    else{let h=g;while(h.parentElement&&h.parentElement!==r)h=h.parentElement;h.insertBefore(cb,h.firstChild);
      const p=r.parentElement;if(!p.querySelector(':scope > .o-selbar')){const s=document.createElement('label');s.className='o-selbar';s.innerHTML='<input type="checkbox" class="o-cb o-all"> <span>Selecionar todos</span>';p.insertBefore(s,p.firstChild);hook(s.firstChild,()=>p)}}});
  document.querySelectorAll('tr.o-rec').forEach(tr=>{const hr=tr.closest('table')?.querySelector('thead tr');if(hr&&!hr.querySelector('.o-all')&&false){}});
}
function hook(all,scope){all.addEventListener('click',e=>e.stopPropagation());all.addEventListener('change',()=>{scope().querySelectorAll('.o-rec .o-cb').forEach(c=>{if(!c.closest('.o-rec .o-rec')||true){c.checked=all.checked;c.closest('.o-rec').classList.toggle('o-sel',all.checked)}});bar()})}
const lbl=b=>{let t=(b.textContent||'').replace(/[^\p{L}\p{N}+ .]/gu,'').trim();if(!/\p{L}/u.test(t))t=b.title||(b.classList.contains('btn-danger')?'Excluir':'Ação');return t};
function bar(){
  let B=document.getElementById('o-actbar');
  const sel=[...document.querySelectorAll('.o-rec.o-sel')].filter(r=>r.isConnected);
  if(!B){B=document.createElement('div');B.id='o-actbar';document.body.appendChild(B)}
  if(!sel.length){B.classList.remove('on');document.body.classList.remove('o-has-bar');return}
  const one=sel.length===1,r=sel[0];
  const btns=one?[...r.querySelectorAll('.o-rowbtn')].filter(b=>!b.disabled):[];
  btns.sort((a,b)=>a.classList.contains('btn-danger')-b.classList.contains('btn-danger'));
  B.innerHTML='<span class="o-n"></span><div class="o-bb"></div><button class="btn btn-ghost btn-sm" data-c>Limpar seleção</button>';
  B.querySelector('.o-n').textContent=sel.length+(one?' selecionado':' selecionados');
  const box=B.querySelector('.o-bb');
  if(one)btns.forEach(o=>{const n=document.createElement('button');n.className='btn '+(o.classList.contains('btn-danger')?'btn-danger':'btn-ghost');n.textContent=lbl(o);n.onclick=()=>o.click();box.appendChild(n)});
  else{const d=sel.every(x=>x.querySelector('.btn-danger.o-rowbtn'));
    if(d){const n=document.createElement('button');n.className='btn btn-danger';n.textContent='Excluir ('+sel.length+')';
      n.onclick=async()=>{for(const x of sel){const o=x.querySelector('.btn-danger.o-rowbtn');if(o)o.click();await new Promise(z=>setTimeout(z,450))}};box.appendChild(n)}
    const s=document.createElement('span');s.className='o-hint';s.textContent='Marque apenas um registro para ver as demais ações';box.appendChild(s)}
  B.querySelector('[data-c]').onclick=()=>{document.querySelectorAll('.o-cb:checked').forEach(c=>c.checked=false);document.querySelectorAll('.o-sel').forEach(x=>x.classList.remove('o-sel'));bar()};
  B.classList.add('on');document.body.classList.add('o-has-bar')}
let t;const run=()=>{clearTimeout(t);t=setTimeout(()=>{try{prep();bar()}catch(e){}},80)};
new MutationObserver(run).observe(document.documentElement,{childList:true,subtree:true});run();
})();
})();
