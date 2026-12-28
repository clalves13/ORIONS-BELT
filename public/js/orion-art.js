/* ORION PRINT - arte da tela de login (SVG).
   7 cartoes; Financeiro na ponta esquerda de Betelgeuse;
   Monitoramento em 2 linhas: "Desempenho em" / "tempo real";
   sem as linhas ab (Monitoramento-Cadastros) e cl (Alnilam-Logistica);
   cometa duplo abaixo de "Tudo sob controle";
   rodape #login-foot clicavel (pointer-events:auto).
   Nao altera login nem autenticacao. */
(function () {
  'use strict';
  var T = {
    pt: {
      m: [['Monitoramento','Desempenho em','tempo real'],
          ['Cadastros','Gestão completa de','clientes, equipamentos','e contratos.'],
          ['Financeiro','Controle de custos,','receitas e rentabilidade.'],
          ['Pontos','Controle de franquias','e excedentes.'],
          ['Bilhetagem','Registre e acompanhe','todas as impressões.'],
          ['Logística','Gerencie suprimentos','e entregas.'],
          ['Contratos','Controle a vigência','e as condições.']],
      b: [['Indicadores','e Dashboards'],['Chamados e','Suporte Técnico'],['Equipes e','Produtividade'],['Equipamentos e','Manutenção']],
      s: ['Tudo sob controle,','em uma única plataforma.'], c: 'Sua operação no centro.'
    },
    en: {
      m: [['Monitoring','Real-time','performance'],
          ['Records','Complete management of','customers, devices','and contracts.'],
          ['Finance','Control costs,','revenue and profit.'],
          ['Meters','Control allowances','and overages.'],
          ['Billing','Record and track','every print job.'],
          ['Logistics','Manage supplies','and deliveries.'],
          ['Contracts','Control terms','and validity.']],
      b: [['Indicators','and Dashboards'],['Tickets and','Tech Support'],['Teams and','Productivity'],['Equipment and','Maintenance']],
      s: ['Everything under control,','on a single platform.'], c: 'Your operation at the center.'
    },
    es: {
      m: [['Monitoreo','Rendimiento en','tiempo real'],
          ['Registros','Gestión completa de','clientes, equipos','y contratos.'],
          ['Finanzas','Control de costos,','ingresos y rentabilidad.'],
          ['Contadores','Control de franquicias','y excedentes.'],
          ['Facturación','Registre y siga','todas las impresiones.'],
          ['Logística','Gestione suministros','y entregas.'],
          ['Contratos','Controle la vigencia','y las condiciones.']],
      b: [['Indicadores','y Paneles'],['Tickets y','Soporte Técnico'],['Equipos y','Productividad'],['Equipos y','Mantenimiento']],
      s: ['Todo bajo control,','en una sola plataforma.'], c: 'Su operación en el centro.'
    }
  };

  // 7 cartoes. [x, y, w, h, icone, chave]
  var CARDS = [
    [786,   92, 228, 88, 'mon',   'monitoramento'],
    [1438, 106, 244,108, 'doc',   'cadastros'],
    [840,  250, 238, 89, 'bar',   'financeiro'],
    [1482, 326, 228, 90, 'clock', 'pontos'],
    [795,  514, 254, 89, 'print', 'bilhetagem'],
    [1463, 496, 242, 89, 'truck', 'logistica'],
    [1157, 634, 236, 89, 'doc',   'contratos']
  ];

  var ST = { a:[1075,172], b:[1376,174], g:[1138,312], p:[1411,360], c:[1324,441], d:[1196,483], l:[1363,562], f:[1133,615] };
  var LINES = ['ag','bg','bp','gd','pc','cd','pl','df'];
  var LINKS = ['1013,118 a','1438,128 b','998,336 g','1482,372 p','1049,548 d','1463,534 l','1157,682 f'];
  var ICON = {
    mon:'M-18-15h36v24h-36zM-8 16h16M0 9v7M-12-3h6l4-7 5 14 4-7h5',
    doc:'M-13-18h18l9 9v27h-27zM5-18v9h9M-7-3h13M-7 4h13M-7 11h8',
    bar:'M-15 17v-10M-5 17v-17M5 17v-13M15 17v-24M-17-4l11-9 8 5 13-11',
    clock:'M0-18a18 18 0 1 0 .1 0M0-9v10l8 4',
    print:'M-10-6v-12h20v12M-10 10h-8v-16h36v16h-8M-10 3h20v15h-20z',
    truck:'M-19-12h23v22h-23zM4-4h9l6 7v7H4M-11 9a4 4 0 1 0 .1 0M11 9a4 4 0 1 0 .1 0',
    head:'M-14 8v-9a14 14 0 0 1 28 0v9M-14 2h6v10h-6zM8 2h6v10H8M11 12q-2 6-11 6',
    team:'M0-14a6 6 0 1 0 .1 0M-13 15q0-17 13-17t13 17zM-15-7a4 4 0 1 0 .1 0M15-7a4 4 0 1 0 .1 0',
    gear:'M0-7a7 7 0 1 0 .1 0M0-17v6M0 11v6M-17 0h6M11 0h6M-12-12l4 4M8 8l4 4M-12 12l4-4M8-8l4-4'
  };
  function icon(n, x, y) {
    return '<path d="' + ICON[n] + '" transform="translate(' + x + ',' + y + ')" fill="none" stroke="#35b4ff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  function text(x, y, s, size, fill, weight, extra) {
    return '<text x="' + x + '" y="' + y + '" font-size="' + size + '" fill="' + fill + '" font-weight="' + (weight || 400) + '" ' + (extra || '') + '>' + s + '</text>';
  }
  function bez(p0, p1, p2, t) {
    var u = 1 - t;
    return [u*u*p0[0] + 2*u*t*p1[0] + t*t*p2[0], u*u*p0[1] + 2*u*t*p1[1] + t*t*p2[1]];
  }
  function comet(p0, p1, p2, col, base) {
    var o = '';
    var widths = [base, base * 1.8, base * 3.0];
    var opac   = [0.35, 0.60, 0.90];
    for (var i = 0; i < 3; i++) {
      var t0 = i / 3, t1 = (i + 1) / 3;
      var a = bez(p0, p1, p2, t0), b = bez(p0, p1, p2, t1);
      o += '<line x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '" stroke="' + col + '" stroke-opacity="' + opac[i] + '" stroke-width="' + widths[i].toFixed(2) + '" stroke-linecap="round"/>';
    }
    return o;
  }
  function svg(t) {
    var o = '<svg viewBox="640 70 1150 770" preserveAspectRatio="xMidYMid meet">' +
      '<defs><radialGradient id="oaB"><stop offset="0" stop-color="#fff"/><stop offset=".15" stop-color="#8fd0ff"/><stop offset=".45" stop-color="#1c7dff" stop-opacity=".45"/><stop offset="1" stop-color="#1c7dff" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="oaO"><stop offset="0" stop-color="#fff"/><stop offset=".15" stop-color="#ffd08a"/><stop offset=".45" stop-color="#ff8a1c" stop-opacity=".55"/><stop offset="1" stop-color="#ff8a1c" stop-opacity="0"/></radialGradient></defs>';
    LINES.forEach(function (k) {
      var a = ST[k[0]], b = ST[k[1]], d = 'x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '"';
      o += '<line ' + d + ' stroke="#1e8bff" stroke-width="7" opacity=".25"/><line ' + d + ' stroke="#9bd6ff" stroke-width="1.8"/>';
    });
    LINKS.forEach(function (l) {
      var p = l.split(' '), s = ST[p[1]], xy = p[0].split(',');
      o += '<line class="oa-extra" x1="' + xy[0] + '" y1="' + xy[1] + '" x2="' + s[0] + '" y2="' + s[1] + '" stroke="' + (p[1] === 'g' ? '#ff9b3d' : '#5fb4ff') + '" stroke-width="1.4" opacity=".75"/>';
    });
    Object.keys(ST).forEach(function (k, i) {
      var s = ST[k], big = k === 'g', r = 30;
      o += '<g class="oa-star" style="animation-delay:' + (i * 0.4) + 's"><circle cx="' + s[0] + '" cy="' + s[1] + '" r="' + r + '" fill="url(#' + (big ? 'oaO' : 'oaB') + ')"/>' +
        '<path d="M' + (s[0] - r) + ' ' + s[1] + 'h' + (2 * r) + 'M' + s[0] + ' ' + (s[1] - r) + 'v' + (2 * r) + '" stroke="' + (big ? '#ffd29b' : '#cdeaff') + '" stroke-width="1" opacity=".6"/>' +
        '<circle cx="' + s[0] + '" cy="' + s[1] + '" r="' + (big ? 10 : 6) + '" fill="#fff"/></g>';
    });
    CARDS.forEach(function (c) {
      var key = c[5], idx = 0, i;
      for (i = 0; i < CARDS.length; i++) { if (CARDS[i][5] === key) { idx = i; break; } }
      var m = t.m[idx], x = c[0], y = c[1];
      o += '<g class="oa-card oa-extra" role="button" tabindex="0" data-module="' + key + '"><rect x="' + x + '" y="' + y + '" width="' + c[2] + '" height="' + c[3] + '" rx="16" fill="#0a1f4a" fill-opacity=".82" stroke="#4d8fe0" stroke-opacity=".55"/>' +
        icon(c[4], x + 38, y + 44) + text(x + 76, y + 34, m[0], 17, '#fff', 700);
      m.slice(1).forEach(function (l, j) { o += text(x + 76, y + 58 + j * 18, l, 13, '#d3e6ff'); });
      o += '</g>';
    });
    o += '<g class="oa-extra">' +
         text(1470, 668, t.s[0], 23, '#fff', 700, 'text-anchor="start"') +
         text(1470, 700, t.s[1], 23, '#35b4ff', 700, 'text-anchor="start"') +
         comet([1470, 722], [1620, 712], [1780, 696], '#cfeaff', 0.8) +
         comet([1470, 728], [1620, 718], [1780, 702], '#ffb066', 0.6) +
         '</g>';
    o += '<rect x="726" y="764" width="870" height="67" rx="22" fill="#0a1f4a" fill-opacity=".85" stroke="#4d8fe0" stroke-opacity=".55"/>';
    ['bar', 'head', 'team', 'gear'].forEach(function (n, i) {
      var x = [772, 990, 1217, 1421][i];
      o += icon(n, x, 797) + text(x + 36, 793, t.b[i][0], 14, '#fff', 600) + text(x + 36, 811, t.b[i][1], 14, '#fff', 600);
      if (i) o += '<path d="M' + (x - 58) + ' 780v36" stroke="#4d8fe0" opacity=".6"/>';
    });
    return o + '</svg>';
  }
  var CSS = '#login-screen .orion-constellation,#login-screen #orion-constellation-mount{display:none!important}' +
    '#orion-art{position:absolute;top:64px;bottom:8px;right:1vw;left:calc(6vw + 390px);z-index:2;pointer-events:none}' +
    '#orion-art *{pointer-events:none}' +
    '#orion-art .oa-card,#orion-art .oa-card *{pointer-events:all;cursor:pointer}' +
    '#orion-art .oa-card:hover rect,#orion-art .oa-card:focus-visible rect{stroke:#9ce8ff;stroke-opacity:1}' +
    '#orion-art svg{width:100%;height:100%;font-family:Inter,"Segoe UI",Arial,sans-serif}' +
    '#login-screen .login-langs{display:flex!important;opacity:1!important;visibility:visible!important;z-index:2147483001!important}' +
    '#login-screen .login-langs .lang-btn{display:inline-block!important;opacity:1!important;visibility:visible!important}' +
    '#login-screen .login-langs .lang-btn svg{display:block!important;width:22px!important;height:15px!important;opacity:1!important;visibility:visible!important}' +
    '#login-screen #login-foot,#login-screen #login-foot a{pointer-events:auto!important}' +
    '.oa-star{animation:oa-p 4s ease-in-out infinite}@keyframes oa-p{50%{opacity:.72}}' +
    '@media(max-width:900px){#orion-art .oa-extra{display:none}}' +
    '@media(max-width:620px){#orion-art{display:none}}' +
    '@media(prefers-reduced-motion:reduce){.oa-star{animation:none}}';
  function render() {
    var screen = document.getElementById('login-screen');
    if (!screen) return;
    var box = document.getElementById('orion-art');
    if (!box) {
      var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
      box = document.createElement('div'); box.id = 'orion-art'; screen.appendChild(box);
    }
    var lang = 'pt';
    try { lang = localStorage.getItem('orion_lang') || 'pt'; } catch (e) {}
    box.innerHTML = svg(T[lang] || T.pt);
  }
  function select(e) {
    var card = e.target.closest && e.target.closest('#orion-art .oa-card');
    if (card) document.dispatchEvent(new CustomEvent('orion:module-select', { detail: { module: card.getAttribute('data-module') } }));
  }
  document.addEventListener('click', select);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') select(e);
  });
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.lang-btn')) setTimeout(render, 0);
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();