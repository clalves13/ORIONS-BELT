/* ORION PRINT - navegacao dos cartoes da constelacao (login).
 * Escuta o evento orion:module-select (emitido pelo orion-art.js) e:
 *  - se nao autenticado (login visivel): foca o campo de usuario.
 *  - se autenticado: navega para o modulo correspondente.
 * Nao altera doLogin(), sessao ou recuperacao de senha.
 */
(function () {
  'use strict';

  // Modulos que abrem portal separado (nova aba)
  var PORTALS = {
    monitoramento: 'https://orions-belt-bcpq.onrender.com/monitor',
    bilhetagem:    'https://orions-belt-bcpq.onrender.com/accounting'
  };

  // Modulos que sao paginas internas (nav(page-...))
  var PAGES = {
    cadastros:  'page-clientes',
    financeiro: 'page-financeiro',
    logistica:  'page-logistica',
    contratos:  'page-contratos'
  };

  // Modulos que ainda nao tem destino (so destacam)
  var NO_NAV = { pontos: true };

  function loginVisivel() {
    var s = document.getElementById('login-screen');
    if (!s) return false;
    try { return getComputedStyle(s).display !== 'none'; } catch (e) { return s.style.display !== 'none'; }
  }

  function focarLogin() {
    var u = document.getElementById('l-user');
    if (u) { try { u.focus(); } catch (e) {} }
  }

  document.addEventListener('orion:module-select', function (ev) {
    var mod = ev && ev.detail && ev.detail.module;
    if (!mod) return;

    if (loginVisivel()) { focarLogin(); return; }

    if (NO_NAV[mod]) return;

    if (PORTALS[mod]) {
      try { window.open(PORTALS[mod], '_blank', 'noopener'); } catch (e) {}
      return;
    }

    if (PAGES[mod]) {
      if (typeof window.nav === 'function') {
        try { window.nav(PAGES[mod]); } catch (e) {}
      }
      return;
    }
  });
})();