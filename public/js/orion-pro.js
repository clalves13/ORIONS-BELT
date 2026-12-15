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


// ===== ETAPA 1 FINANCEIRO =====
(function(){
  function el(){ return document.getElementById('finv2-conteudo'); }
  function fmt(v){ return 'R$ ' + (+v||0).toFixed(2).replace('.',','); }
  function pct(v){ return v===null||v===undefined ? '-' : (v>0?'+':'') + v + '%'; }
  window.finV2Desligar = function(){ var p=document.getElementById('fin-painel-v2'); if(p) p.style.display='none'; };
  window.finV2Init = async function(){
    var box = el(); if(!box) return;
    var hoje = new Date(); var mes = hoje.getFullYear() + '-' + String(hoje.getMonth()+1).padStart(2,'0');
    box.innerHTML = '<div style="color:#64748b;font-size:12px">Carregando painel...</div>';
    try {
      var r = await Promise.all([
        api('GET','/api/dashboard/financeiro/kpis?mes='+mes),
        api('GET','/api/dashboard/financeiro/contas?mes='+mes),
        api('GET','/api/dashboard/financeiro/resumo?mes='+mes)
      ]);
      var kpi=r[0], cts=r[1], res=r[2];
      var h = '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin-bottom:14px">';
      h += '<div class="finv2-kpi"><div class="finv2-kpi-l">Receita ('+mes+')</div><div class="finv2-kpi-v" style="color:#15803d">'+fmt(kpi.receita)+'</div><div class="finv2-kpi-s">'+(kpi.vsMesAnterior.receita!==null?pct(kpi.vsMesAnterior.receita)+' vs mes anterior':'sem comparacao')+'</div></div>';
      h += '<div class="finv2-kpi"><div class="finv2-kpi-l">Despesa ('+mes+')</div><div class="finv2-kpi-v" style="color:#b91c1c">'+fmt(kpi.despesa)+'</div><div class="finv2-kpi-s">'+(kpi.vsMesAnterior.despesa!==null?pct(kpi.vsMesAnterior.despesa)+' vs mes anterior':'sem comparacao')+'</div></div>';
      h += '<div class="finv2-kpi"><div class="finv2-kpi-l">Resultado</div><div class="finv2-kpi-v" style="color:'+(kpi.resultado>=0?'#15803d':'#b91c1c')+'">'+fmt(kpi.resultado)+'</div><div class="finv2-kpi-s">receita - despesa</div></div>';
      h += '</div>';
      h += '<div class="finv2-sec"><div class="finv2-sec-t">Resumo</div><div style="font-size:13px;line-height:1.6">'+(res.frase||'Sem dado.')+'</div></div>';
      h += '<div class="finv2-sec"><div class="finv2-sec-t">Contas</div>';
      if(cts.contas.length){
        h += '<table style="width:100%;font-size:12px;border-collapse:collapse"><thead><tr><th style="text-align:left;padding:6px">Conta</th><th style="text-align:right;padding:6px">Recebido</th><th style="text-align:right;padding:6px">Pago</th></tr></thead><tbody>';
        cts.contas.forEach(function(c){ h += '<tr><td style="padding:6px">'+c.nome+(c.ativa?'':' (inativa)')+'</td><td style="text-align:right;padding:6px;color:#15803d">'+fmt(c.recebido)+'</td><td style="text-align:right;padding:6px;color:#b91c1c">'+fmt(c.pago)+'</td></tr>'; });
        h += '</tbody></table>';
      } else { h += '<div style="color:#64748b;font-size:12px">Nenhuma conta cadastrada.</div>'; }
      h += '</div>';
      box.innerHTML = h;
    } catch(e){ box.innerHTML = '<div style="color:#b91c1c;font-size:12px">Erro: '+e.message+'</div>'; }
  };
  document.addEventListener('DOMContentLoaded', function(){ if(document.getElementById('fin-painel-v2')) finV2Init(); });
  var orig = window.switchFinTab;
  if(typeof orig === 'function'){
    window.switchFinTab = function(tab){ orig(tab); if(tab==='paineis' && document.getElementById('fin-painel-v2')) finV2Init(); };
  }
})();
// ===== FIM ETAPA 1 FINANCEIRO =====