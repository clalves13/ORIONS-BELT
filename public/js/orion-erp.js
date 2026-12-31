/* ORION ERP - casca visual: sidebar por categorias + abas internas. */
(function(){
  'use strict';
  var GRUPOS = [
    { titulo:'Operação', itens:['os','agenda','lab','estoque','logistica','historico'] },
    { titulo:'Cadastros', itens:['clientes','equipamentos','tecnicos','contratos','usuarios','supr-cli'] },
    { titulo:'Gestão', itens:['financeiro'] },
    { titulo:'Sistema', itens:['notificacoes','relatorios','configuracoes'] }
  ];
  function montarSidebar(){
    var sb = document.getElementById('sidebar');
    if(!sb) return;
    if(sb.dataset.erpMontada) return;
    var navWrap = sb.querySelector('.nav-sec') ? sb.querySelector('.nav-sec').parentNode : sb;
    var todos = Array.prototype.slice.call(sb.querySelectorAll('.ni[data-modulo]'));
    var porModulo = {};
    todos.forEach(function(el){ porModulo[el.dataset.modulo] = el; });
    sb.querySelectorAll('.nav-sec').forEach(function(s){ s.style.display='none'; });
    todos.forEach(function(el){ el.classList.add('erp-moved'); });
        var RENOMEAR = { clientes:"Clientes", os:"Ordem de Serviços" };
    Object.keys(RENOMEAR).forEach(function(mod){
      var el = porModulo[mod];
      if(!el) return;
      var sp = el.querySelector("span");
      if(sp) sp.textContent = RENOMEAR[mod];
    });
    var dash = porModulo['dashboard'];
    if(dash){ dash.classList.remove('erp-moved'); dash.classList.add('erp-item'); var secDash=document.createElement('div'); secDash.className='nav-sec'; secDash.textContent='Dashboard'; navWrap.insertBefore(secDash,navWrap.firstChild); navWrap.insertBefore(dash,secDash.nextSibling); }
    GRUPOS.forEach(function(g){ var wrap=document.createElement('div'); wrap.className='erp-sidebar-group'; var t=document.createElement('div'); t.className='erp-sidebar-group-title'; t.textContent=g.titulo; wrap.appendChild(t); g.itens.forEach(function(mod){ var el=porModulo[mod]; if(!el) return; el.classList.remove('erp-moved'); el.classList.add('erp-item'); wrap.appendChild(el); }); navWrap.appendChild(wrap); });
    var portais = Array.prototype.slice.call(sb.querySelectorAll('a.ni[href]'));
    if(portais.length){ var wp=document.createElement('div'); wp.className='erp-sidebar-group'; var tp=document.createElement('div'); tp.className='erp-sidebar-group-title'; tp.textContent='Portais'; wp.appendChild(tp); portais.forEach(function(a){ wp.appendChild(a); }); navWrap.appendChild(wp); }
    var cfgParent=document.getElementById('ni-cfg-parent'); var cfgChildren=document.getElementById('ni-cfg-children');
    if(cfgParent&&cfgChildren){ var wc=document.createElement('div'); wc.className='erp-sidebar-group'; wc.appendChild(cfgParent); wc.appendChild(cfgChildren); navWrap.appendChild(wc); }
    sb.dataset.erpMontada='1';
  }
  var ABAS = {
    clientes:[['dados','Dados'],['equip','Equipamentos'],['contratos','Contratos'],['os','OS abertas'],['fin','Financeiro']],
    equipamentos:[['dados','Dados'],['contrato','Contrato'],['os','OS atual'],['hist','Histórico'],['estoque','Estoque']],
    contratos:[['dados','Dados'],['equip','Equipamentos'],['franquia','Franquia'],['fatur','Faturamento'],['doc','Documentos']],
    tecnicos:[['dados','Dados'],['os','OS']],
    usuarios:[['dados','Dados'],['perm','Permissões']],
    financeiro:[['contas','Contas'],['titulos','Títulos'],['boletos','Boletos'],['notas','Notas'],['baixas','Baixas']],
    supr_cli:[['entrada','Entrada'],['saida','Saída'],['saldo','Saldo']]
  };
  function montarAbas(){
    Object.keys(ABAS).forEach(function(pg){
      var page=document.getElementById('page-'+pg);
      if(!page) return;
      if(page.dataset.erpAbas) return;
      var top=page.querySelector('.topbar');
      var bar=document.createElement('div');
      bar.className='erp-tabs';
      ABAS[pg].forEach(function(a,i){
        var b=document.createElement('button');
        b.className='erp-tab'+(i===0?' active':'');
        b.type='button';
        b.textContent=a[1];
        b.dataset.aba=a[0];
        b.onclick=function(){ trocarAba(page,a[0],b); };
        bar.appendChild(b);
      });
      if(top&&top.nextSibling) page.insertBefore(bar,top.nextSibling);
      else page.insertBefore(bar,page.firstChild);
      page.dataset.erpAbas='1';
    });
  }
  function trocarAba(page,aba,btn){
    page.querySelectorAll('.erp-tab').forEach(function(t){ t.classList.remove('active'); });
    btn.classList.add('active');
    page.dataset.erpAbaAtiva=aba;
  }
  function init(){ montarSidebar(); montarAbas(); }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init);
  else init();
  var _origShow=window.showApp||null;
  if(typeof _origShow==='function'){
    window.showApp=function(){ _origShow.apply(this,arguments); setTimeout(init,100); };
  }
  var obs=new MutationObserver(function(){
    var sb=document.getElementById('sidebar');
    if(sb&&sb.style.display!=='none'&&!sb.dataset.erpMontada){ montarSidebar(); montarAbas(); }
  });
  var sbEl=document.getElementById('sidebar');
  if(sbEl) obs.observe(sbEl,{attributes:true,attributeFilter:['style']});
})();