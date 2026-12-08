/* ORION PRO — limpeza visual (v2.19)
   Remove emojis decorativos do INÍCIO de textos (botões, títulos, etiquetas) e troca
   emojis que sozinhos fazem o papel de ícone por ícones de linha.
   Só mexe na exibição (texto da tela); não altera dados nem a lógica do sistema.
   Para desligar: window.ORION_PRO_EMOJI = false antes do carregamento, ou remover este arquivo do index.html. */
(function () {
  'use strict';
  if (window.ORION_PRO_EMOJI === false) return;

  // Símbolos que têm função de texto (aviso, check, estrela) e por isso ficam.
  var KEEP = { 0x2605: 1, 0x2606: 1, 0x2713: 1, 0x2714: 1, 0x2715: 1, 0x2716: 1, 0x26A0: 1, 0x2022: 1 };
  function isDeco(cp) {
    if (KEEP[cp]) return false;
    return cp >= 0x1F000 || (cp >= 0x2600 && cp <= 0x27BF) || cp === 0x2B50 || cp === 0x2B55 || cp === 0x231A || cp === 0x231B || (cp >= 0x23E9 && cp <= 0x23F3);
  }
  // Lê o emoji que começa em i (com seletor de variação, tom de pele e ZWJ). Devolve o índice final ou i se não for emoji.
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
  function leadingEmoji(s) { // devolve { len, emo } do bloco de emojis no começo (após espaços) ou null
    var i = 0; while (i < s.length && /\s/.test(s[i])) i++;
    var j = emojiEnd(s, i); if (j === i) return null;
    var first = s.slice(i, j), k = j;
    while (k < s.length) { var m = k; while (m < s.length && /\s/.test(s[m])) m++; var e = emojiEnd(s, m); if (e === m) break; k = e; }
    var t = k; while (t < s.length && /\s/.test(s[t])) t++;
    return { start: i, end: t, first: first };
  }

  // Ícones de linha (24x24) para emojis usados sozinhos como botão/ícone
  var P = {
    trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6"/>',
    edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>',
    print: '<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z"/>',
    eye: '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
    refresh: '<path d="M21 12a9 9 0 01-15.5 6.2L3 16M3 12A9 9 0 0118.5 5.8L21 8M21 3v5h-5M3 21v-5h5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
    bell: '<path d="M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
    chart: '<path d="M3 3v18h18M7 15l4-5 3 3 5-7"/>',
    clip: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4h6v3H9zM9 12h6M9 16h6"/>',
    mon: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8"/>',
    dot: '<circle cx="12" cy="12" r="3.2"/>'
  };
  var MAP = { '🗑': 'trash', '✏': 'edit', '🖨': 'print', '👁': 'eye', '🔄': 'refresh', '🔃': 'refresh', '➕': 'plus', '🔍': 'search', '📁': 'folder', '📂': 'folder', '📅': 'cal', '📆': 'cal', '🔔': 'bell', '⚙': 'gear', '📊': 'chart', '📈': 'chart', '📋': 'clip', '🖥': 'mon', '📦': 'box', '📥': 'box', '📭': 'box' };
  function svg(name) { return '<svg class="o-ico" viewBox="0 0 24 24" aria-hidden="true">' + (P[name] || P.dot) + '</svg>'; }
  function keyOf(emo) { return emo.replace(/[\uFE0F\uFE0E]/g, ''); }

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
      // o emoji era o "ícone" sozinho: troca por ícone de linha (só em elementos sem outro texto)
      var p = n.parentNode;
      if (p && p.nodeType === 1 && p.textContent.replace(/\s/g, '') === s.replace(/\s/g, '') && p.children.length === 0) {
        var name = MAP[keyOf(L.first)] || (p.classList && p.classList.contains('empty-ico') ? 'box' : 'dot');
        if (p.tagName === 'BUTTON' || p.classList.contains('empty-ico') || p.children.length === 0) { p.innerHTML = svg(name); return; }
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

  function start() {
    walk(document.body);
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === 'characterData') enqueue(m.target);
        else for (var j = 0; j < m.addedNodes.length; j++) enqueue(m.addedNodes[j]);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  // Gráficos do Painel (fundo escuro): textos e linhas de grade mais claros — só para canvas dentro do #page-dashboard
  function registrarGraficos() {
    if (!window.Chart || !Chart.register || window.__orionDarkCharts) return; window.__orionDarkCharts = true;
    Chart.register({
      id: 'orionDark',
      beforeInit: function (chart) { // mexe só na configuração bruta (não no objeto resolvido) e uma única vez
        var c = chart.canvas; if (!c || !c.closest || !c.closest('#page-dashboard')) return;
        var cfg = chart.config && chart.config._config; if (!cfg) return;
        var o = (cfg.options = cfg.options || {}), tick = '#a9bbdd', grid = 'rgba(148,163,184,.14)';
        if (o.scales) Object.keys(o.scales).forEach(function (k) {
          var sc = o.scales[k]; if (!sc || typeof sc !== 'object') return;
          sc.ticks = Object.assign({}, sc.ticks, { color: tick });
          sc.grid = Object.assign({}, sc.grid, { color: grid });
        });
        o.plugins = o.plugins || {}; var lg = (o.plugins.legend = o.plugins.legend || {});
        lg.labels = Object.assign({}, lg.labels, { color: '#d6e4ff' });
      }
    });
  }
  registrarGraficos();
  window.addEventListener('load', registrarGraficos);
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
