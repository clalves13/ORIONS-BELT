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
    return cp >= 0x1F000 || (cp >= 0x2600 && cp <= 0x27BF) || cp === 0x2B50 || cp === 0x2B55 || cp === 0x231A || cp === 0x231B || (cp >= 0x23E9 && cp <= 0x23F3);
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
  function fix(n) {
    if (n.nodeType !== 3 || skip(n)) return;
    var s = n.nodeValue; if (!s) return;
    var L = leadingEmoji(s); if (!L) return;
    var rest = s.slice(0, L.start) + s.slice(L.end);
    if (rest.trim() === '') {
      var p = n.parentNode;
      var sozinho = p && p.nodeType === 1 && p.children.length === 0 && p.textContent.replace(/\s/g, '') === s.replace(/\s/g, '');
      if (sozinho) {
        var eBotao = p.tagName === 'BUTTON' || (p.classList && p.classList.contains('btn'));
        if (eBotao) {
          var label = (p.getAttribute('title') || WORD[keyOf(L.first)] || '').trim();
          if (label) { n.nodeValue = label; return; }
          return; // botão sem texto conhecido: mantém como está (não deixa botão em branco)
        }
        n.nodeValue = ''; p.classList.add('pro-empty'); return; // ícone solto: some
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
    var host = pg.querySelector('.tb-right'); if (!host) return;
    var b = document.createElement('button'); b.id = 'pro-tema'; b.type = 'button'; b.className = 'btn btn-ghost btn-sm';
    b.onclick = function () {
      var novo = temaAtual() === 'escuro' ? 'claro' : 'escuro';
      try { localStorage.setItem(TEMA_KEY, novo); } catch (e) {}
      aplicarTema(novo);
      if (typeof window.loadDash === 'function') { try { window.loadDash(); } catch (e) {} } // redesenha os gráficos com as cores do tema
    };
    host.insertBefore(b, host.firstChild); aplicarTema(temaAtual());
  }
  function registrarGraficos() {
    if (!window.Chart || !Chart.register || window.__orionProCharts) return; window.__orionProCharts = true;
    Chart.register({
      id: 'orionPro',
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
          o.cutout = '80%';
          ds.forEach(function (d) { d.borderWidth = 0; d.borderColor = 'transparent'; d.spacing = 3; d.borderRadius = 4; d.hoverOffset = 3; });
        } else if (cfg.type === 'line') {
          ds.forEach(function (d) { d.borderWidth = 2; d.pointRadius = 0; d.pointHoverRadius = 4; d.tension = 0.35; });
        } else if (cfg.type === 'bar') {
          ds.forEach(function (d) { d.borderRadius = 3; d.maxBarThickness = 24; d.borderSkipped = false; });
        }
      }
    });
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
  }
  registrarGraficos();
  window.addEventListener('load', registrarGraficos);
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
