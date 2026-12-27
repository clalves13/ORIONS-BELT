/* ORION PRINT — CONSTELACAO INTERATIVA (Etapa F-visual, Opcao B)
 * 9 estrelas (7 principais + Meissa + estrela acima de Betelgeuse), 9 cartoes.
 * Nao executa login, autenticacao ou navegacao.
 * Emite: document.dispatchEvent(new CustomEvent("orion:module-select",{detail:{module,star,source}}))
 */
(() => {
  "use strict";

  const ICONS = {
    dashboard: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    cadastros: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
    bilhetagem: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h6M9 16h6"/></svg>',
    contratos: '<svg viewBox="0 0 24 24"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h5M10 17h3"/></svg>',
    logistica: '<svg viewBox="0 0 24 24"><rect x="2" y="7" width="13" height="10" rx="1"/><path d="M15 10h4l3 3v4h-7z"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></svg>',
    financeiro: '<svg viewBox="0 0 24 24"><path d="M4 19V5M4 19h16"/><path d="M8 15l3-4 3 2 4-6"/></svg>',
    monitoramento: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="M7 10l2 2 3-4 2 3 3-2"/></svg>',
    pontos: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    telegram: '<svg viewBox="0 0 24 24"><path d="M21 4L3 11l6 2 2 6 3-4 5 3z"/></svg>'
  };

  // 9 estrelas: 7 principais + Meissa + estrela acima de Betelgeuse.
  // Posicoes em % do palco (viewBox 0..1000). Constelacao inclinada ~-7 graus.
  const STARS = [
    { star: "betelgeuse", module: "dashboard",     name: "Dashboard",     desc: "Visao central da operacao",        x: 25, y: 20, cx: 32, cy: 10, delay: "0s"   },
    { star: "top",        module: "monitoramento", name: "Monitoramento", desc: "Equipamentos e telemetria",        x: 16, y: 10, cx: 4,  cy: 2,  delay: ".3s"  },
    { star: "meissa",     module: "cadastros",     name: "Cadastros",     desc: "Clientes, equipamentos e dados",   x: 48, y: 14, cx: 50, cy: 4,  delay: ".6s"  },
    { star: "bellatrix",  module: "pontos",        name: "Folha de Pontos", desc: "Controle de franquias e excedentes", x: 70, y: 24, cx: 78, cy: 14, delay: ".9s"  },
    { star: "alnitak",    module: "bilhetagem",    name: "Bilhetagem",    desc: "Leituras, paginas e MPS",          x: 42, y: 50, cx: 28, cy: 42, delay: "1.2s" },
    { star: "alnilam",    module: "telegram",      name: "Telegram",      desc: "Alertas e notificacoes",           x: 49, y: 46, cx: 54, cy: 36, delay: "1.5s" },
    { star: "mintaka",    module: "logistica",     name: "Logistica",     desc: "Rotas, entregas e movimentacoes",  x: 56, y: 42, cx: 66, cy: 30, delay: "1.8s" },
    { star: "saiph",      module: "financeiro",    name: "Financeiro",    desc: "Fechamento e controle financeiro", x: 28, y: 82, cx: 8,  cy: 72, delay: "2.1s" },
    { star: "rigel",      module: "contratos",     name: "Contratos",     desc: "Franquias, servicos e SLAs",       x: 72, y: 78, cx: 78, cy: 72, delay: "2.4s" }
  ];

  // Estrelas so visuais (sem cartao, sem clique).
  const EXTRA_STARS = [
    { star: "meissa", x: 48, y: 14 },
    { star: "top",    x: 16, y: 10 }
  ];

  const SVG_NS = "http://www.w3.org/2000/svg";

  function createConstellation() {
    return `
      <svg class="oc-lines" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid meet"
           xmlns="${SVG_NS}" role="group" aria-label="Constelacao de Orion">
        <defs>
          <linearGradient id="oc-lineGrad" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#8ccaff"/>
            <stop offset="50%" stop-color="#d6eaff"/>
            <stop offset="100%" stop-color="#639fff"/>
          </linearGradient>
          <radialGradient id="oc-blueHalo">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
            <stop offset="12%" stop-color="#e5f7ff" stop-opacity=".95"/>
            <stop offset="35%" stop-color="#78c8ff" stop-opacity=".55"/>
            <stop offset="70%" stop-color="#398eff" stop-opacity=".17"/>
            <stop offset="100%" stop-color="#398eff" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="oc-orangeHalo">
            <stop offset="0%" stop-color="#fff8e9"/>
            <stop offset="18%" stop-color="#ffe7bd"/>
            <stop offset="43%" stop-color="#ffd29b" stop-opacity=".9"/>
            <stop offset="72%" stop-color="#ff9738" stop-opacity=".35"/>
            <stop offset="100%" stop-color="#ff9738" stop-opacity="0"/>
          </radialGradient>
          <filter id="oc-glow" x="-150%" y="-150%" width="400%" height="400%">
            <feGaussianBlur stdDeviation="8" result="blur"/>
            <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
          <filter id="oc-softGlow" x="-150%" y="-150%" width="400%" height="400%">
            <feGaussianBlur stdDeviation="3"/>
          </filter>
        </defs>

        <g class="oc-connection">
          <path d="M250 200 L160 100"/>
          <path d="M250 200 L480 140"/>
          <path d="M480 140 L700 240"/>
          <path d="M250 200 L420 500"/>
          <path d="M480 140 L560 420"/>
          <path d="M420 500 L490 460 L560 420"/>
          <path d="M420 500 L280 820"/>
          <path d="M560 420 L720 780"/>
          <path d="M280 820 L720 780"/>
        </g>
        <g class="oc-flow-group">
          <path d="M250 200 L160 100"/>
          <path d="M250 200 L480 140"/>
          <path d="M480 140 L700 240"/>
          <path d="M250 200 L420 500"/>
          <path d="M480 140 L560 420"/>
          <path d="M420 500 L490 460 L560 420"/>
          <path d="M420 500 L280 820"/>
          <path d="M560 420 L720 780"/>
          <path d="M280 820 L720 780"/>
        </g>

        <!-- Betelgeuse (ambar, sem rotulo) -->
        <g class="oc-star-g oc-star-betelgeuse" transform="translate(250 200)"
           data-star="betelgeuse" data-module="dashboard" tabindex="0" role="button"
           aria-label="Betelgeuse: Dashboard">
          <circle class="oc-star-halo" r="95" fill="url(#oc-orangeHalo)"/>
          <circle class="oc-star-aura" r="44" fill="#ffad62" opacity=".12" filter="url(#oc-softGlow)"/>
          <g class="oc-diffraction"><path d="M-50 0 H50 M0 -50 V50"/><path d="M-20 -20 L20 20 M20 -20 L-20 20"/></g>
          <circle class="oc-star-core" r="8"/>
          <circle class="oc-star-hit" r="40"/>
        </g>

        <!-- Estrela acima de Betelgeuse (visual) -->
        <g class="oc-star-g oc-star-visual" transform="translate(160 100)"
           data-star="top" data-module="monitoramento" aria-hidden="true">
          <circle class="oc-star-halo" r="55" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-28 0 H28 M0 -28 V28"/></g>
          <circle class="oc-star-core" r="5"/>
        </g>

        <!-- Meissa (visual) -->
        <g class="oc-star-g oc-star-visual" transform="translate(480 140)"
           data-star="meissa" data-module="cadastros" aria-hidden="true">
          <circle class="oc-star-halo" r="45" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-22 0 H22 M0 -22 V22"/></g>
          <circle class="oc-star-core" r="4"/>
        </g>

        <!-- Bellatrix -->
        <g class="oc-star-g" transform="translate(700 240)"
           data-star="bellatrix" data-module="pontos" tabindex="0" role="button"
           aria-label="Bellatrix: Folha de Pontos">
          <circle class="oc-star-halo" r="75" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-40 0 H40 M0 -40 V40"/></g>
          <circle class="oc-star-core" r="6"/>
          <circle class="oc-star-hit" r="40"/>
        </g>

        <!-- Alnitak -->
        <g class="oc-star-g" transform="translate(420 500)"
           data-star="alnitak" data-module="bilhetagem" tabindex="0" role="button"
           aria-label="Alnitak: Bilhetagem">
          <circle class="oc-star-halo" r="65" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-34 0 H34 M0 -34 V34"/></g>
          <circle class="oc-star-core" r="5"/>
          <circle class="oc-star-hit" r="40"/>
        </g>

        <!-- Alnilam -->
        <g class="oc-star-g" transform="translate(490 460)"
           data-star="alnilam" data-module="telegram" tabindex="0" role="button"
           aria-label="Alnilam: Telegram">
          <circle class="oc-star-halo" r="72" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-38 0 H38 M0 -38 V38"/></g>
          <circle class="oc-star-core" r="6"/>
          <circle class="oc-star-hit" r="40"/>
        </g>

        <!-- Mintaka -->
        <g class="oc-star-g" transform="translate(560 420)"
           data-star="mintaka" data-module="logistica" tabindex="0" role="button"
           aria-label="Mintaka: Logistica">
          <circle class="oc-star-halo" r="65" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-34 0 H34 M0 -34 V34"/></g>
          <circle class="oc-star-core" r="5"/>
          <circle class="oc-star-hit" r="40"/>
        </g>

        <!-- Saiph -->
        <g class="oc-star-g" transform="translate(280 820)"
           data-star="saiph" data-module="financeiro" tabindex="0" role="button"
           aria-label="Saiph: Financeiro">
          <circle class="oc-star-halo" r="72" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-38 0 H38 M0 -38 V38"/></g>
          <circle class="oc-star-core" r="6"/>
          <circle class="oc-star-hit" r="40"/>
        </g>

        <!-- Rigel -->
        <g class="oc-star-g" transform="translate(720 780)"
           data-star="rigel" data-module="contratos" tabindex="0" role="button"
           aria-label="Rigel: Contratos">
          <circle class="oc-star-halo" r="88" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-46 0 H46 M0 -46 V46"/></g>
          <circle class="oc-star-core" r="7"/>
          <circle class="oc-star-hit" r="40"/>
        </g>
      </svg>
    `;
  }

  function mount() {
    if (document.getElementById("orion-constellation-mount")) return;
    const login = document.querySelector("#login-screen");
    if (!login) return;

    const root = document.createElement("div");
    root.id = "orion-constellation-mount";
    root.setAttribute("aria-label", "Atalhos visuais dos modulos Orion");
    root.innerHTML = `
      <div class="oc-scene">
        <div class="oc-art">
          ${createConstellation()}
          <div class="oc-cards"></div>
        </div>
        <div class="oc-hint">Explore os modulos do Orion</div>
      </div>`;
    login.appendChild(root);

    const svg = root.querySelector(".oc-lines");
    const cards = root.querySelector(".oc-cards");

    function select(item, source) {
      root.querySelectorAll(".oc-star-g, .oc-module-card").forEach(el => {
        const active = el.dataset.module === item.module || el.dataset.star === item.star;
        el.classList.toggle("is-active", active);
        if (el.classList.contains("oc-star-g")) el.setAttribute("aria-pressed", String(active));
      });
      document.dispatchEvent(new CustomEvent("orion:module-select", {
        bubbles: true,
        detail: { module: item.module, star: item.star, source }
      }));
    }

    svg.addEventListener("click", event => {
      const target = event.target.closest(".oc-star-g");
      if (!target || target.classList.contains("oc-star-visual")) return;
      const item = STARS.find(m => m.star === target.dataset.star);
      if (item) select(item, "star");
    });
    svg.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const target = event.target.closest(".oc-star-g");
      if (!target || target.classList.contains("oc-star-visual")) return;
      event.preventDefault();
      const item = STARS.find(m => m.star === target.dataset.star);
      if (item) select(item, "star");
    });

    STARS.forEach(item => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "oc-module-card";
      card.dataset.module = item.module;
      card.dataset.star = item.star;
      card.style.setProperty("--cx", `${item.cx}%`);
      card.style.setProperty("--cy", `${item.cy}%`);
      card.innerHTML = `<span class="oc-ico" aria-hidden="true">${ICONS[item.module] || ""}</span><span class="oc-txt"><strong></strong><span></span></span>`;
      card.querySelector("strong").textContent = item.name;
      card.querySelector(".oc-txt span").textContent = item.desc;
      card.setAttribute("aria-label", `${item.name}: selecionar modulo`);
      card.addEventListener("click", () => select(item, "card"));
      cards.appendChild(card);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  } else {
    mount();
  }
})();