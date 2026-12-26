/* ORION PRO v2.20 — limpeza visual
   1) Remove emojis decorativos de botões, títulos, etiquetas e cartões (padrão único: só texto).
      Botão que era só um emoji ganha o texto do seu "title" (ou Excluir/Editar/Imprimir…).
   2) Painel: gráficos com acabamento fino e botão de tema claro/escuro.
   Só mexe na exibição. Desligar: window.ORION_PRO_EMOJI = false (emojis) ou remover este arquivo do index.html. */
(function () {
  'use strict';

  /* ───────── 1) EMOJIS ───────── */
  var KEEP = { 0x2605: 1, 0x2606: 1, 0x2713: 1, 0x2714: 1, 0x2715: 1, 0x2716: 1, 0x26A0: 1, 0x2022: 1 };
  function isDeco(cp) {
    if (KEEP[cp]) return false;
    return cp >= 0x1F000 || (cp >= 0x2600 && cp <= 0x27BF) || cp === 0x2B50 || cp === 0x2B55 || cp === 0x2B1B || cp === 0x2B1C || (cp >= 0x2B05 && cp <= 0x2B07) || cp === 0x231A || cp === 0x231B || (cp >= 0x23E9 && cp <= 0x23F3);
  }
  function emojiEnd(s, i) {
    var cp = s.codePointAt(i);
    if (cp === undefined || !isDeco(cp)) return i;
    var j = i + (cp > 0xFFFF ? 2 : 1);
    for (;;) {
      var c = s.codePointAt(j);
      if (c === 0xFE0F || c === 0xFE0E || (c >= 0x1F3FB && c <= 0x1F3FF)) { j += c > 0xFFFF ? 2 : 1; continue; }
      if (c === 0x200D) { var n = s.codePointAt(j + 1); if (n !== undefined && isDeco(n)) { j += 1 + (n > 0xFFFF ? 2 : 1); continue; } }
      break;
    }
    return j;
  }
  function leadingEmoji(s) {
    var i = 0; while (i < s.length && /\s/.test(s[i])) i++;
    var j = emojiEnd(s, i); if (j === i) return null;
    var first = s.slice(i, j), k = j;
    while (k < s.length) { var m = k; while (m < s.length && /\s/.test(s[m])) m++; var e = emojiEnd(s, m); if (e === m) break; k = e; }
    var t = k; while (t < s.length && /\s/.test(s[t])) t++;
    return { start: i, end: t, first: first };
  }
  var WORD = { '🗑': 'Excluir', '✏': 'Editar', '🖨': 'Imprimir', '👁': 'Ver', '🔄': 'Atualizar', '🔃': 'Atualizar', '➕': 'Adicionar', '🔍': 'Buscar', '📁': 'Abrir', '📂': 'Abrir', '📅': 'Data', '📆': 'Data' };
  function keyOf(e) { return e.replace(/[\uFE0F\uFE0E]/g, ''); }
  function skip(n) {
    var p = n.parentNode; if (!p) return true;
    var t = p.nodeName; return t === 'SCRIPT' || t === 'STYLE' || t === 'TEXTAREA' || t === 'NOSCRIPT' || t === 'TITLE' || (p.closest && p.closest('[data-keep-emoji]'));
  }
  function stripAll(s) {
    var out = '', i = 0, mudou = false;
    while (i < s.length) {
      var e = emojiEnd(s, i);
      if (e > i) { mudou = true; i = e; if (out === '' || /\s$/.test(out)) while (i < s.length && /\s/.test(s[i])) i++; continue; }
      var cp = s.codePointAt(i), w = cp > 0xFFFF ? 2 : 1; out += s.substr(i, w); i += w;
    }
    return mudou ? out : null;
  }
  function fix(n) {
    if (n.nodeType !== 3 || skip(n)) return;
    var s = n.nodeValue; if (!s) return;
    var rest = stripAll(s); if (rest === null) return;
    if (rest.trim() === '') {
      var p = n.parentNode, L = leadingEmoji(s);
      var sozinho = p && p.nodeType === 1 && p.children.length === 0 && p.textContent.replace(/\s/g, '') === s.replace(/\s/g, '');
      if (sozinho) {
        var eBotao = p.tagName === 'BUTTON' || (p.classList && p.classList.contains('btn'));
        if (eBotao) {
          var label = (p.getAttribute('title') || (L && WORD[keyOf(L.first)]) || '').trim();
          if (label) { n.nodeValue = label; }
          return;
        }
        n.nodeValue = ''; p.classList.add('pro-empty'); return;
      }
    }
    n.nodeValue = rest;
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) return fix(root);
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), list = [], x;
    while ((x = w.nextNode())) list.push(x);
    for (var i = 0; i < list.length; i++) fix(list[i]);
  }
  var queue = [], scheduled = false;
  function flush() { scheduled = false; var q = queue; queue = []; for (var i = 0; i < q.length; i++) { try { walk(q[i]); } catch (e) {} } }
  function enqueue(n) { queue.push(n); if (!scheduled) { scheduled = true; requestAnimationFrame(flush); } }

  /* ───────── 2) PAINEL: TEMA + GRÁFICOS ───────── */
  var TEMA_KEY = 'orion_pro_tema';
  function temaAtual() { try { return localStorage.getItem(TEMA_KEY) === 'claro' ? 'claro' : 'escuro'; } catch (e) { return 'escuro'; } }
  function aplicarTema(t) {
    var pg = document.getElementById('page-dashboard'); if (!pg) return;
    pg.classList.remove('tema-escuro', 'tema-claro'); pg.classList.add('tema-' + t);
    var b = document.getElementById('pro-tema'); if (b) b.textContent = t === 'escuro' ? 'Tema claro' : 'Tema escuro';
  }
  function montarBotaoTema() {
    var pg = document.getElementById('page-dashboard'); if (!pg) return;
    aplicarTema(temaAtual());
    if (document.getElementById('pro-tema')) return;
    var sub = pg.querySelector('.topbar .tb-sub'); if (!sub || !sub.parentNode) return;
    var b = document.createElement('button'); b.id = 'pro-tema'; b.type = 'button'; b.className = 'pro-tema-link';
    b.onclick = function () {
      var novo = temaAtual() === 'escuro' ? 'claro' : 'escuro';
      try { localStorage.setItem(TEMA_KEY, novo); } catch (e) {}
      aplicarTema(novo);
      if (typeof window.loadDash === 'function') { try { window.loadDash(); } catch (e) {} }
    };
    sub.parentNode.insertBefore(b, sub.nextSibling); aplicarTema(temaAtual());
  }
  var PALETA = ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#06b6d4'];
  var MAPA = { '#f2994a': '#f59e0b', '#2f80ed': '#3b82f6', '#27ae60': '#10b981', '#eb5757': '#ef4444', '#9b51e0': '#8b5cf6', '#f2c94c': '#fbbf24', '#8898aa': '#94a3b8', '#56ccf2': '#22d3ee', '#0d3b8e': '#6366f1', '#00a8a8': '#14b8a6' };
  function recolor(c) { if (typeof c !== 'string') return c; var m = /^(#[0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(c); if (!m) return c; var b = MAPA[m[1].toLowerCase()]; return b ? b + (m[2] || '') : c; }
  function baseHex(c) { var m = typeof c === 'string' && /^(#[0-9a-fA-F]{6})/.exec(c); return m ? m[1] : null; }
  function rgba(h, a) { var n = parseInt(h.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
  function grad(h, a0, a1) {
    return function (ctx) { var ca = ctx.chart.chartArea; if (!ca) return h; var g = ctx.chart.ctx.createLinearGradient(0, ca.top, 0, ca.bottom); g.addColorStop(0, rgba(h, a0)); g.addColorStop(1, rgba(h, a1)); return g; };
  }
  function registrarGraficos() {
    if (!window.Chart || !Chart.register || window.__orionProCharts) return; window.__orionProCharts = true;
    Chart.register({
      id: 'orionPro',
      afterInit: function (chart) {
        var cv = chart.canvas, id = cv && cv.id;
        if (id !== 'chart-os-pizza' && id !== 'chart-toner-pizza') return;
        cv.__proChart = chart;
        if (cv.__proClick) return;
        cv.__proClick = true; cv.style.cursor = 'pointer';
        cv.addEventListener('click', function (ev) {
          var ch = cv.__proChart; if (!ch || !ch.canvas) return;
          var els = ch.getElementsAtEventForMode(ev, 'nearest', { intersect: true }, true); if (!els.length) return;
          var lab = ch.data.labels[els[0].index];
          if (id === 'chart-os-pizza' && typeof dashGoOS === 'function') dashGoOS(lab);
          else if (typeof dfClienteNome === 'function') dfClienteNome(lab);
        });
      },
      beforeInit: function (chart) {
        var c = chart.canvas, pg = c && c.closest && c.closest('#page-dashboard'); if (!pg) return;
        var cfg = chart.config && chart.config._config; if (!cfg) return;
        var escuro = !pg.classList.contains('tema-claro');
        var tick = escuro ? '#9fb0cf' : '#64748b', grid = escuro ? 'rgba(148,163,184,.12)' : 'rgba(100,116,139,.13)', leg = escuro ? '#cbd5e1' : '#475569';
        var o = (cfg.options = cfg.options || {}), ds = (cfg.data && cfg.data.datasets) || [];
        if (o.scales) Object.keys(o.scales).forEach(function (k) {
          var sc = o.scales[k]; if (!sc || typeof sc !== 'object') return;
          sc.ticks = Object.assign({}, sc.ticks, { color: tick });
          sc.grid = Object.assign({}, sc.grid, { color: grid, drawTicks: false });
          sc.border = Object.assign({}, sc.border, { display: false });
        });
        o.plugins = o.plugins || {};
        var lg = (o.plugins.legend = o.plugins.legend || {}); lg.labels = Object.assign({}, lg.labels, { color: leg, boxWidth: 8, boxHeight: 8, usePointStyle: true, pointStyle: 'circle' });
        var tt = (o.plugins.tooltip = o.plugins.tooltip || {});
        Object.assign(tt, { backgroundColor: escuro ? '#0b1220' : '#1e293b', borderColor: 'rgba(148,163,184,.25)', borderWidth: 1, usePointStyle: true, boxWidth: 8, boxHeight: 8, cornerRadius: 6 });
        if (cfg.type === 'doughnut') {
          o.cutout = '78%';
          ds.forEach(function (d) {
            d.borderWidth = 0; d.borderColor = 'transparent'; d.spacing = 3; d.borderRadius = 4; d.hoverOffset = 3;
            if (Array.isArray(d.backgroundColor)) d.backgroundColor = d.backgroundColor.map(recolor);
          });
        } else if (cfg.type === 'line') {
          ds.forEach(function (d, i) {
            var h = ds.length > 1 ? PALETA[i % PALETA.length] : (baseHex(recolor(d.borderColor)) || PALETA[0]);
            d.borderColor = h; d.borderWidth = 2.5; d.pointRadius = 0; d.pointHoverRadius = 4; d.pointBackgroundColor = h; d.tension = 0.35;
            if (d.fill) d.backgroundColor = grad(h, escuro ? 0.32 : 0.22, 0); else d.backgroundColor = h;
          });
        } else if (cfg.type === 'bar') {
          ds.forEach(function (d, i) {
            var h = ds.length > 1 ? PALETA[i % PALETA.length] : (baseHex(recolor(d.borderColor || d.backgroundColor)) || PALETA[i % PALETA.length]);
            d.backgroundColor = grad(h, 1, escuro ? 0.45 : 0.6); d.borderRadius = 4; d.maxBarThickness = 26; d.borderSkipped = false;
          });
        }
      }
    });
  }

  function semanas(n) {
    var h = new Date(); h.setHours(0, 0, 0, 0); var seg = new Date(h); seg.setDate(h.getDate() - ((h.getDay() + 6) % 7));
    var r = []; for (var i = n - 1; i >= 0; i--) { var d = new Date(seg); d.setDate(seg.getDate() - 7 * i); r.push(d); } return r;
  }
  function idx(iso, sem) {
    if (!iso) return -1; var d = new Date(String(iso).slice(0, 10) + 'T00:00:00'); if (isNaN(d)) return -1;
    var k = Math.floor((d - sem[0]) / (7 * 864e5)); return k >= 0 && k < sem.length ? k : -1;
  }
  function spark(card, serie, rotulo) {
    if (!card) return;
    var old = card.querySelector('.pro-spark'); if (old) old.remove();
    if (!serie.some(function (v) { return v > 0; })) return;
    var W = 100, H = 34, mx = Math.max.apply(null, serie), pts = serie.map(function (v, i) { return [i * (W / (serie.length - 1)), H - 3 - (v / mx) * (H - 8)]; });
    var linha = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
    var ult = pts[pts.length - 1], gid = 'sg' + Math.random().toString(36).slice(2, 7);
    var el = document.createElement('div'); el.className = 'pro-spark'; el.title = rotulo;
    el.innerHTML = '<span class="pro-spark-cap">8 semanas</span><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgb(var(--k))" stop-opacity=".35"/><stop offset="1" stop-color="rgb(var(--k))" stop-opacity="0"/></linearGradient></defs><path d="' + linha + ' L' + W + ' ' + H + ' L0 ' + H + ' Z" fill="url(#' + gid + ')"/><path d="' + linha + '" fill="none" stroke="rgb(var(--k))" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/><circle cx="' + ult[0] + '" cy="' + ult[1].toFixed(1) + '" r="2.6" fill="rgb(var(--k))"/></svg>';
    card.appendChild(el);
  }
  function desenharSparks() {
    if (typeof G === 'undefined') return;
    var cards = document.querySelectorAll('#page-dashboard .dkpi-card'); if (cards.length < 3) return;
    var sem = semanas(8), ab = sem.map(function () { return 0; }), ok = ab.slice(), gs = ab.slice();
    var ids = (typeof dfIds === 'function') ? dfIds() : null;
    (G.ordens || []).filter(function (o) { return !ids || ids.has(o.cliente_id); }).forEach(function (o) {
      var k = idx(o.data_ab, sem); if (k >= 0) { ab[k]++; gs[k] += (+o.viag || 0) + (+o.alim || 0) + (+o.hosp || 0) + (+o.comb || 0) + (+o.ped || 0) + (+o.outros || 0); }
      if (o.status === 'Concluída') { var j = idx(o.data_atend || o.data_ab, sem); if (j >= 0) ok[j]++; }
    });
    (G.logistica || []).filter(function (l) { return !ids || ids.has(l.cliente_id); }).forEach(function (l) { var k = idx(l.data_saida, sem); if (k >= 0) gs[k] += +l.valor_total || 0; });
    spark(cards[0], ab, 'OS registradas por semana (últimas 8 semanas)');
    spark(cards[1], ok, 'OS concluídas por semana (últimas 8 semanas)');
    spark(cards[2], gs, 'Gasto por semana: OS + rotas (últimas 8 semanas)');
  }
  function ligarSparks() {
    if (typeof window.loadDash !== 'function' || window.loadDash.__pro) return;
    var orig = window.loadDash;
    var w = async function () { var r = await orig.apply(this, arguments); try { desenharSparks(); } catch (e) {} return r; };
    w.__pro = true; window.loadDash = w;
  }

  function start() {
    if (window.ORION_PRO_EMOJI !== false) {
      walk(document.body);
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          if (m.type === 'characterData') enqueue(m.target);
          else for (var j = 0; j < m.addedNodes.length; j++) enqueue(m.addedNodes[j]);
        }
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    }
    montarBotaoTema();
    ligarSparks();
  }
  registrarGraficos();
  window.addEventListener('load', registrarGraficos);
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();


// ===== ETAPA 2 FINANCEIRO =====
(function(){
  var estado = { mes:'', conta:'', situacao:'todos' };
  function _el(){ return document.getElementById('finv2-conteudo'); }
  function _fmt(v){ return 'R$ ' + (+v||0).toFixed(2).replace('.',','); }
  function _pct(v){ return (v===null||v===undefined) ? '-' : (v>0?'+':'') + v + '%'; }
  function _hojeMes(){ var d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); }
  function _addMes(iso,n){ var p=iso.split('-').map(Number); var d=new Date(p[0],p[1]-1+n,1); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); }
  function _mesBR(iso){ var p=String(iso||'').split('-'); return p.length>=2 ? (p[1]+'-'+p[0]) : String(iso||''); }
  function _esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function _filtroBase(){ try{ if(typeof G_financeiro!=="undefined" && Array.isArray(G_financeiro)) return G_financeiro; }catch(e){} var G=(window.G && window.G.financeiro) || []; return Array.isArray(G)?G:[]; }
  function _calc(kpi, contas, res, fluxo){
    var G = _filtroBase().filter(function(l){
      if((l.data||'').slice(0,7) !== estado.mes) return false;
      if(estado.situacao !== 'todos' && l.tipo !== estado.situacao) return false;
      if(estado.conta && String(l.conta_id||'') !== String(estado.conta)) return false;
      return true;
    });
    var rec = G.filter(function(l){return l.tipo==='receita';}).reduce(function(s,l){return s+(+l.valor||0);},0);
    var des = G.filter(function(l){return l.tipo==='despesa';}).reduce(function(s,l){return s+(+l.valor||0);},0);
    return { receita: rec, despesa: des, resultado: rec-des,
      vsMesAnterior: (kpi && kpi.vsMesAnterior) ? { receita:(kpi.vsMesAnterior.receita!==undefined?kpi.vsMesAnterior.receita:null), despesa:(kpi.vsMesAnterior.despesa!==undefined?kpi.vsMesAnterior.despesa:null) } : { receita:null, despesa:null },
      contas: (contas && contas.contas) || [],
      frase: (res && res.frase) ? res.frase : (kpi && kpi.mes ? ('Em '+kpi.mes+': receita '+(+kpi.receita||0).toFixed(2)+', despesa '+(+kpi.despesa||0).toFixed(2)+', resultado '+((+kpi.receita||0)-(+kpi.despesa||0)).toFixed(2)).replace(/\./g,',') : 'Sem dado.'),
      fluxo: fluxo || { receitas:{}, despesas:{} } };
  }
  function _renderFiltro(contas){
    var h = '<div class="finv2-filtro">';
    h += '<div class="finv2-fm"><button class="btn btn-ghost btn-sm" onclick="finV2Mes(-1)">&#8249;</button><span class="finv2-mes">'+_esc(_mesBR(estado.mes))+'</span><button class="btn btn-ghost btn-sm" onclick="finV2Mes(1)">&#8250;</button></div>';
    h += '<div class="finv2-contas"><button class="finv2-conta-btn'+(estado.conta===''?' ativo':'')+'" onclick="finV2Conta(\'\')">Todas as contas</button>';
    (contas||[]).forEach(function(c){ h += '<button class="finv2-conta-btn'+(estado.conta===c.id?' ativo':'')+'" onclick="finV2Conta(\''+c.id+'\')">'+_esc(c.nome)+(c.ativa?'':' (inativa)')+'</button>'; });
    h += '</div><div class="finv2-sit">';
    ['todos','receita','despesa'].forEach(function(s){ var lbl = s==='todos'?'Tudo':(s==='receita'?'Receita':'Despesa'); h += '<button class="finv2-conta-btn'+(estado.situacao===s?' ativo':'')+'" onclick="finV2Sit(\''+s+'\')">'+lbl+'</button>'; });
    h += '</div></div>';
    return h;
  }
  function _renderKpis(d){
    var h = '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin-bottom:14px">';
    h += '<div class="finv2-kpi"><div class="finv2-kpi-l">Receita ('+_esc(_mesBR(estado.mes))+')</div><div class="finv2-kpi-v" style="color:#15803d">'+_fmt(d.receita)+'</div><div class="finv2-kpi-s">'+_pct(d.vsMesAnterior && d.vsMesAnterior.receita)+' vs mes anterior</div></div>';
    h += '<div class="finv2-kpi"><div class="finv2-kpi-l">Despesa ('+_esc(_mesBR(estado.mes))+')</div><div class="finv2-kpi-v" style="color:#b91c1c">'+_fmt(d.despesa)+'</div><div class="finv2-kpi-s">'+_pct(d.vsMesAnterior && d.vsMesAnterior.despesa)+' vs mes anterior</div></div>';
    h += '<div class="finv2-kpi"><div class="finv2-kpi-l">Resultado</div><div class="finv2-kpi-v" style="color:'+(d.resultado>=0?'#15803d':'#b91c1c')+'">'+_fmt(d.resultado)+'</div><div class="finv2-kpi-s">receita - despesa</div></div></div>';
    return h;
  }
  function _renderCascata(d){
    var max = Math.max(d.receita, d.despesa, Math.abs(d.resultado), 1);
    var wR = Math.round(d.receita/max*100), wD = Math.round(d.despesa/max*100), wRes = Math.round(Math.abs(d.resultado)/max*100);
    var h = '<div class="finv2-sec"><div class="finv2-sec-t">Cascata do resultado</div><div class="finv2-cascata">';
    h += '<div class="finv2-cascata-l">Receita</div><div class="finv2-cascata-bar"><div class="finv2-cascata-fill" style="width:'+wR+'%;background:#15803d"></div></div><div class="finv2-cascata-v" style="color:#15803d">'+_fmt(d.receita)+'</div>';
    h += '<div class="finv2-cascata-l">(-) Despesa</div><div class="finv2-cascata-bar"><div class="finv2-cascata-fill" style="width:'+wD+'%;background:#b91c1c"></div></div><div class="finv2-cascata-v" style="color:#b91c1c">'+_fmt(d.despesa)+'</div>';
    h += '<div class="finv2-cascata-l"><b>Resultado</b></div><div class="finv2-cascata-bar"><div class="finv2-cascata-fill" style="width:'+wRes+'%;background:'+(d.resultado>=0?'#15803d':'#b91c1c')+'"></div></div><div class="finv2-cascata-v" style="color:'+(d.resultado>=0?'#15803d':'#b91c1c')+'"><b>'+_fmt(d.resultado)+'</b></div></div></div>';
    return h;
  }
  function _renderFluxo(d){
    var cats = d.fluxo.despesas || {};
    var arr = Object.keys(cats).map(function(k){ return {nome:k, valor:+cats[k]||0}; }).sort(function(a,b){ return b.valor-a.valor; });
    var h = '<div class="finv2-sec"><div class="finv2-sec-t">Para onde foi a despesa</div>';
    if(!arr.length){ h += '<div style="color:#64748b;font-size:12px">Sem despesas no mes.</div></div>'; return h; }
    var max = arr[0].valor;
    arr.forEach(function(c){ var w = Math.round(c.valor/max*100); h += '<div class="finv2-cat"><div class="finv2-cat-n">'+_esc(c.nome)+'</div><div class="finv2-cat-bar"><div class="finv2-cat-fill" style="width:'+w+'%"></div></div><div class="finv2-cat-v">'+_fmt(c.valor)+'</div></div>'; });
    h += '</div>'; return h;
  }
  function _renderMatriz(mtz){
    mtz = mtz || [];
    if(!mtz.length){ return '<div class="finv2-sec"><div class="finv2-sec-t">Matriz dos ultimos 12 meses</div><div style="color:#64748b;font-size:12px">Sem dado.</div></div>'; }
    var h = '<div class="finv2-sec"><div class="finv2-sec-t">Matriz dos ultimos 12 meses</div><div style="overflow-x:auto"><table class="finv2-matriz"><thead><tr><th>Mes</th><th style="text-align:right">Receita</th><th style="text-align:right">Despesa</th><th style="text-align:right">Resultado</th></tr></thead><tbody>';
    (mtz||[]).forEach(function(m){ var cor = m.resultado>=0?'#15803d':'#b91c1c'; h += '<tr><td>'+_esc(_mesBR(m.mes))+'</td><td style="text-align:right;color:#15803d">'+_fmt(m.receita)+'</td><td style="text-align:right;color:#b91c1c">'+_fmt(m.despesa)+'</td><td style="text-align:right;color:'+cor+';font-weight:700">'+_fmt(m.resultado)+'</td></tr>'; });
    h += '</tbody></table></div></div>'; return h;
  }
  function _renderContas(contas){
    var h = '<div class="finv2-sec"><div class="finv2-sec-t">Contas</div>';
    if(contas && contas.length){ h += '<table style="width:100%;font-size:12px;border-collapse:collapse"><thead><tr><th style="text-align:left;padding:6px">Conta</th><th style="text-align:right;padding:6px">Recebido</th><th style="text-align:right;padding:6px">Pago</th></tr></thead><tbody>'; contas.forEach(function(c){ h += '<tr><td style="padding:6px">'+_esc(c.nome)+(c.ativa?'':' (inativa)')+'</td><td style="text-align:right;padding:6px;color:#15803d">'+_fmt(c.recebido)+'</td><td style="text-align:right;padding:6px;color:#b91c1c">'+_fmt(c.pago)+'</td></tr>'; }); h += '</tbody></table>'; } else { h += '<div style="color:#64748b;font-size:12px">Nenhuma conta cadastrada.</div>'; }
    h += '</div>'; return h;
  }
  function _renderParque(parq){
    if(!parq || !parq.clientes || !parq.clientes.length) return '<div class="finv2-sec"><div class="finv2-sec-t">Parque de impressao</div><div style="color:#64748b;font-size:12px">Nenhum cliente com monitoramento.</div></div>';
    var h = '<div class="finv2-sec"><div class="finv2-sec-t">Parque de impressao — franquia x consumo ('+_esc(_mesBR(parq.competencia))+')</div>';
    h += '<table class="finv2-matriz"><thead><tr><th>Cliente</th><th style="text-align:right">Franquia P&B</th><th style="text-align:right">Consumo P&B</th><th style="text-align:right">% P&B</th><th style="text-align:right">Franquia Cor</th><th style="text-align:right">Consumo Cor</th><th style="text-align:right">% Cor</th><th style="text-align:right">Excedente</th><th>vs mes ant.</th></tr></thead><tbody>';
    parq.clientes.forEach(function(c){
      var corPb = (c.pct_pb!==null && c.pct_pb>100)?'#b91c1c':'#15803d';
      var corCor = (c.pct_cor!==null && c.pct_cor>100)?'#b91c1c':'#15803d';
      var seta = '';
      if(c.var_pb!==null){ seta += (c.var_pb>0?'&#9650;':'&#9660;') + ' P&B '+Math.abs(c.var_pb)+'% '; }
      if(c.var_cor!==null){ seta += (c.var_cor>0?'&#9650;':'&#9660;') + ' Cor '+Math.abs(c.var_cor)+'%'; }
      if(!seta) seta = '—';
      h += '<tr><td>'+_esc(c.cliente)+(c.tem_contrato?'':' (sem contrato)')+'</td>';
      h += '<td style="text-align:right">'+(c.franq_pb||0)+'</td><td style="text-align:right">'+c.pg_pb+'</td><td style="text-align:right;color:'+corPb+'">'+(c.pct_pb===null?'—':c.pct_pb+'%')+'</td>';
      h += '<td style="text-align:right">'+(c.franq_cor||0)+'</td><td style="text-align:right">'+c.pg_cor+'</td><td style="text-align:right;color:'+corCor+'">'+(c.pct_cor===null?'—':c.pct_cor+'%')+'</td>';
      h += '<td style="text-align:right">'+_fmt(c.excedente)+'</td><td style="font-size:11px">'+seta+'</td></tr>';
    });
    h += '</tbody></table>';
    h += '<div style="font-size:11px;color:#64748b;margin-top:6px">Totais: P&B '+parq.totais.pg_pb+' / '+parq.totais.franq_pb+' &middot; Cor '+parq.totais.pg_cor+' / '+parq.totais.franq_cor+' &middot; Excedente '+_fmt(parq.totais.excedente)+'</div>';
    h += '</div>';
    return h;
  }
  function _renderAcoes(){ return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px"><button class="btn btn-primary btn-sm" onclick="finV2Imprimir()">Imprimir relatorio</button><button class="btn btn-ghost btn-sm" onclick="finV2ExportarCSV()">Exportar CSV</button></div>'; }
  async function _carregar(){
    var boxEl = _el(); if(!boxEl) return;
    if(!estado.mes) estado.mes = _hojeMes();
    boxEl.innerHTML = '<div style="color:#64748b;font-size:12px">Carregando painel...</div>';
    try {
      var q = '?mes='+estado.mes;
      var _pParque = api('GET','/api/dashboard/financeiro/parque?mes='+estado.mes).catch(function(){ return null; });
      var _safe = function(p){ return p.catch(function(){ return null; }); };
      var r = await Promise.all([
        _safe(api('GET','/api/dashboard/financeiro/kpis?mes='+estado.mes)),
        _safe(api('GET','/api/dashboard/financeiro/contas?mes='+estado.mes)),
        _safe(api('GET','/api/dashboard/financeiro/resumo?mes='+estado.mes)),
        _safe(api('GET','/api/dashboard/financeiro/fluxo?mes='+estado.mes)),
        _safe(api('GET','/api/dashboard/financeiro/matriz?meses=12')),
        _safe(api('GET','/api/dashboard/financeiro/parque?mes='+estado.mes))
      ]);
      var kpi=r[0], contas=r[1], res=r[2], fluxo=r[3], mtz=r[4], parq=r[5];
      var d = _calc(kpi, contas, res, fluxo);
      var h = _renderFiltro(contas.contas||[]) + _renderKpis(d) + '<div class="finv2-sec"><div class="finv2-sec-t">Resumo</div><div style="font-size:13px;line-height:1.6">'+_esc(d.frase)+'</div></div>' + _renderCascata(d) + _renderFluxo(d) + _renderContas(d.contas) + _renderMatriz(mtz.meses||[]) + _renderParque(parq) + _renderAcoes();
      boxEl.innerHTML = h;
      window._finV2Dados = d; window._finV2Matriz = mtz.meses||[]; window._finV2Contas = d.contas; window._finV2Parque = parq;
    } catch(e){ boxEl.innerHTML = '<div style="color:#b91c1c;font-size:12px">Erro: '+_esc(e.message||e)+'</div>'; }
  }
  window.finV2Mes = function(delta){ estado.mes = _addMes(estado.mes || _hojeMes(), delta); _carregar(); };
  window.finV2Conta = function(id){ estado.conta = id || ''; _carregar(); };
  window.finV2Sit = function(s){ estado.situacao = s || 'todos'; _carregar(); };
  window.finV2Init = function(){ return _carregar(); };
  window.finV2Imprimir = function(){
    var d = window._finV2Dados || {}, mtz = window._finV2Matriz || [], contas = window._finV2Contas || [];
    var w = window.open('', '_blank', 'width=900,height=700');
    if(!w) return alert('Bloqueador de popup ativo. Permita popups para este site.');
    var hoje = new Date().toLocaleString('pt-BR'), hs='';
    hs += '<html><head><meta charset="utf-8"><title>Relatorio financeiro - '+estado.mes+'</title><style>body{font-family:Arial,Helvetica,sans-serif;color:#111;padding:24px;max-width:900px;margin:0 auto}h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;margin:18px 0 6px;border-bottom:1px solid #ccc;padding-bottom:3px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{padding:5px 6px;border-bottom:1px solid #eee;text-align:left}td.r,th.r{text-align:right}.k{display:inline-block;margin-right:20px;font-size:14px}.muted{color:#666;font-size:11px}.cat{display:flex;align-items:center;gap:8px;margin:4px 0;font-size:12px}.cat .n{width:160px}.cat .b{flex:1;background:#eee;height:10px;border-radius:5px;overflow:hidden}.cat .v{width:90px;text-align:right}</style></head><body>';
    hs += '<h1>Relatorio financeiro - '+_esc(_mesBR(estado.mes))+'</h1><div class="muted">Emitido em '+hoje+' - Conta: '+(estado.conta?'selecionada':'todas')+' - Situacao: '+_esc(estado.situacao)+'</div>';
    hs += '<h2>Indicadores</h2><div><span class="k"><b>Receita:</b> '+_fmt(d.receita)+'</span><span class="k"><b>Despesa:</b> '+_fmt(d.despesa)+'</span><span class="k"><b>Resultado:</b> '+_fmt(d.resultado)+'</span></div><p class="muted">'+_esc(d.frase||'')+'</p>';
    hs += '<h2>Contas</h2>';
    if(contas.length){ hs += '<table><thead><tr><th>Conta</th><th class="r">Recebido</th><th class="r">Pago</th></tr></thead><tbody>'; contas.forEach(function(c){ hs += '<tr><td>'+_esc(c.nome)+'</td><td class="r">'+_fmt(c.recebido)+'</td><td class="r">'+_fmt(c.pago)+'</td></tr>'; }); hs += '</tbody></table>'; } else hs += '<p class="muted">Nenhuma conta cadastrada.</p>';
    hs += '<h2>Para onde foi a despesa</h2>';
    var cats = (d.fluxo && d.fluxo.despesas) || {}, arr = Object.keys(cats).map(function(k){return {nome:k,valor:+cats[k]||0};}).sort(function(a,b){return b.valor-a.valor;});
    if(arr.length){ var max = arr[0].valor; arr.forEach(function(c){ hs += '<div class="cat"><div class="n">'+_esc(c.nome)+'</div><div class="b"><div style="width:'+Math.round(c.valor/max*100)+'%;height:100%;background:#b91c1c"></div></div><div class="v">'+_fmt(c.valor)+'</div></div>'; }); } else hs += '<p class="muted">Sem despesas.</p>';
    hs += '<h2>Matriz dos ultimos 12 meses</h2><table><thead><tr><th>Mes</th><th class="r">Receita</th><th class="r">Despesa</th><th class="r">Resultado</th></tr></thead><tbody>';
    (mtz||[]).forEach(function(m){ hs += '<tr><td>'+_esc(_mesBR(m.mes))+'</td><td class="r">'+_fmt(m.receita)+'</td><td class="r">'+_fmt(m.despesa)+'</td><td class="r">'+_fmt(m.resultado)+'</td></tr>'; });
    hs += '</tbody></table><p class="muted" style="margin-top:20px">Orion AT - relatorio gerado pelo painel financeiro.</p></body></html>';
    w.document.write(hs); w.document.close(); w.focus(); setTimeout(function(){ w.print(); }, 300);
  };
  window.finV2ExportarCSV = function(){
    var d = window._finV2Dados || {}, mtz = window._finV2Matriz || [], linhas = [];
    linhas.push(['Relatorio financeiro', estado.mes]); linhas.push(['Receita', d.receita||0]); linhas.push(['Despesa', d.despesa||0]); linhas.push(['Resultado', d.resultado||0]); linhas.push([]);
    linhas.push(['Matriz 12 meses']); linhas.push(['Mes','Receita','Despesa','Resultado']);
    (mtz||[]).forEach(function(m){ linhas.push([m.mes, m.receita, m.despesa, m.resultado]); }); linhas.push([]);
    linhas.push(['Para onde foi a despesa']); linhas.push(['Categoria','Valor']);
    var cats = (d.fluxo && d.fluxo.despesas) || {}; Object.keys(cats).forEach(function(k){ linhas.push([k, cats[k]]); });
    var csv = linhas.map(function(r){ return r.map(function(c){ var s=String(c==null?'':c); return /[",\n;]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s; }).join(';'); }).join('\n');
    var blob = new Blob(['\ufeff'+csv], {type:'text/csv;charset=utf-8'});
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'financeiro_'+_mesBR(estado.mes)+'.csv'; document.body.appendChild(a); a.click(); setTimeout(function(){ document.body.removeChild(a); }, 200);
  };
  document.addEventListener('DOMContentLoaded', function(){ if(document.getElementById('fin-painel-v2')) window.finV2Init(); });
  var orig = window.switchFinTab;
  if(typeof orig === 'function'){ window.switchFinTab = function(tab){ orig(tab); if(tab==='paineis' && document.getElementById('fin-painel-v2')) window.finV2Init(); }; }
})();
// ===== FIM ETAPA 2 FINANCEIRO =====
/* ===== LOGIN_I18N ===== */
(function(){
  var D = {
    pt:{ title:'Gestão completa do seu Outsourcing de Impressão.', sub:'Sistema de Assistência Técnica', user:'Usuário', pass:'Senha', forgot:'Esqueceu a senha?', btn:'Entrar', foot:'© 2026 Orion Print. Todos os direitos reservados.', link:'Termos e privacidade' },
    en:{ title:'Complete management of your Print Outsourcing.', sub:'Technical Assistance System', user:'User', pass:'Password', forgot:'Forgot your password?', btn:'Login', foot:'© 2026 Orion Print. All rights reserved.', link:'Terms and privacy' },
    es:{ title:'Gestión completa de su Outsourcing de Impresión.', sub:'Sistema de Asistencia Técnica', user:'Usuario', pass:'Contraseña', forgot:'¿Olvidó su contraseña?', btn:'Entrar', foot:'© 2026 Orion Print. Todos los derechos reservados.', link:'Términos y privacidad' }
  };
  function apply(lang){
    var t=D[lang]||D.pt;
    var set=function(id,v){ var e=document.getElementById(id); if(e) e.textContent=v; };
    set('login-title',t.title); set('login-sub',t.sub); set('login-user-lbl',t.user); set('login-pass-lbl',t.pass);
    set('login-forgot',t.forgot); set('login-btn',t.btn);
    var f=document.getElementById('login-foot'); if(f) f.innerHTML=t.foot+'<br><a href="/termos" target="_blank" id="login-foot-link">'+t.link+'</a>';
  }
  window.setLoginLang=function(lang){ try{ localStorage.setItem('orion_lang',lang); }catch(e){} apply(lang); document.querySelectorAll('.lang-btn').forEach(function(b){ b.style.opacity=(b.getAttribute('data-lang')===lang)?'1':'.5'; }); };
  document.addEventListener('DOMContentLoaded', function(){ var l='pt'; try{ l=localStorage.getItem('orion_lang')||'pt'; }catch(e){} window.setLoginLang(l); });
})();