/**
 * Orion AT — Agente de Monitoramento de Impressoras
 * Versão 1.0.5
 *
 * Coleta dados via SNMP (rede LAN) de impressoras HP, Kyocera, Ricoh,
 * Canon, Xerox e similares. Envia para o servidor Orion AT.
 * Instala-se como tarefa agendada do Windows.
 */

'use strict';

const snmp = require('net-snmp');
const axios = require('axios');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const readline = require('readline');

// ─── CONFIGURAÇÃO ────────────────────────────────────────────────────────────

const AGENT_VERSION = '1.0.8';
const INSTALL_DIR = 'C:\\OrionAgente';
const TASK_NAME = 'OrionAgente';
const URL_PADRAO = 'https://orions-belt-bcpq.onrender.com';

const BASE_DIR = process.pkg
  ? path.dirname(process.execPath)
  : __dirname;

const CONFIG_PATH = path.join(BASE_DIR, 'config.json');
const LOG_FILE = path.join(BASE_DIR, 'agente.log');

// Variáveis mutáveis: recebem os valores depois da configuração inicial.
let SERVER_URL = URL_PADRAO;
let CLIENT_KEY = '';
let CLIENT_ID = '';
let INTERVAL_MIN = 15;
let SUBNET = '';
let SUBNETS = [];
let SNMP_V3 = null;
let SNMP_TIMEOUT = 3000;
let SNMP_RETRIES = 1;
let SNMP_COMMUNITY = 'public';

function aplicarConfig(cfg) {
  SERVER_URL = String(cfg.serverUrl || URL_PADRAO).replace(/\/+$/, '');
  CLIENT_KEY = String(cfg.clientKey || '').trim();
  CLIENT_ID = String(cfg.clientId || '');
  INTERVAL_MIN = Math.max(1, parseInt(cfg.intervalMin, 10) || 15);
  SUBNET = cfg.subnet || '';
  SUBNETS = Array.isArray(cfg.subnets) ? cfg.subnets : [];
  SNMP_V3 = cfg.snmpV3 && cfg.snmpV3.user ? cfg.snmpV3 : null;
  SNMP_TIMEOUT = Math.max(1000, parseInt(cfg.snmpTimeout, 10) || 3000);
  SNMP_RETRIES = Math.max(0, parseInt(cfg.snmpRetries, 10) || 1);
  SNMP_COMMUNITY = cfg.snmpCommunity || 'public';
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) return null;

  try {
    const conteudo = fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^\uFEFF/, '');
    const cfg = JSON.parse(conteudo);

    if (!cfg || typeof cfg !== 'object') return null;

    return cfg;
  } catch (e) {
    console.log(`Configuração inválida: ${e.message}`);
    return null;
  }
}

function salvarConfig(cfg) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
}

function perguntar(rl, pergunta, padrao = '') {
  return new Promise(resolve => {
    const sufixo = padrao ? ` [${padrao}]` : '';

    rl.question(`${pergunta}${sufixo}: `, resposta => {
      resolve(String(resposta || '').trim() || padrao);
    });
  });
}

async function setupConfig() {
  const existente = loadConfig();

  if (existente && existente.clientKey && existente.clientKey !== 'CHAVE_GERADA_NO_SISTEMA') {
    aplicarConfig(existente);
    return existente;
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(
      `Configuração não encontrada em ${CONFIG_PATH}. ` +
      'Execute OrionAgente.exe --configurar em um Prompt de Comando.'
    );
  }

  console.log('\n╔══════════════════════════════════════════════════════╗');
  console.log('║             ORION PRINT — CONFIGURAÇÃO               ║');
  console.log('╚══════════════════════════════════════════════════════╝');
  console.log('\nPrimeira execução. Vamos configurar o agente.\n');

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    const serverUrl = (
      await perguntar(rl, 'URL do servidor', URL_PADRAO)
    ).replace(/\/+$/, '');

    const clientKey = await perguntar(
      rl,
      'Chave do cliente (Orion Print → Clientes)'
    );

    if (!clientKey) {
      throw new Error('A chave do cliente é obrigatória.');
    }

    const intervaloTexto = await perguntar(
      rl,
      'Intervalo de coleta em minutos',
      '15'
    );

    const intervalo = Math.max(1, parseInt(intervaloTexto, 10) || 15);

    console.log('\nConfiguração SNMP:');
    console.log('1 - SNMPv2c');
    console.log('2 - SNMPv3');

    const versao = await perguntar(rl, 'Escolha', '1');

    let snmpCommunity = 'public';
    let snmpV3 = null;

    if (versao === '2') {
      console.log('\nConfiguração SNMPv3');

      const user = await perguntar(rl, 'Usuário SNMPv3');

      if (!user) {
        throw new Error('O usuário SNMPv3 é obrigatório.');
      }

      console.log('\nNíveis de segurança:');
      console.log('1 - noAuthNoPriv');
      console.log('2 - authNoPriv');
      console.log('3 - authPriv');

      const nivelEscolhido = await perguntar(rl, 'Nível', '3');

      const levels = {
        '1': 'noAuthNoPriv',
        '2': 'authNoPriv',
        '3': 'authPriv'
      };

      const level = levels[nivelEscolhido] || 'authPriv';

      snmpV3 = {
        user,
        level,
        authProtocol: 'sha',
        authKey: '',
        privProtocol: 'aes',
        privKey: ''
      };

      if (level !== 'noAuthNoPriv') {
        console.log('\nProtocolo de autenticação:');
        console.log('1 - SHA');
        console.log('2 - MD5');

        const authEscolha = await perguntar(rl, 'Protocolo', '1');

        snmpV3.authProtocol = authEscolha === '2' ? 'md5' : 'sha';

        snmpV3.authKey = await perguntar(
          rl,
          'Senha de autenticação SNMPv3'
        );

        if (!snmpV3.authKey) {
          throw new Error('A senha de autenticação SNMPv3 é obrigatória.');
        }
      }

      if (level === 'authPriv') {
        console.log('\nProtocolo de privacidade:');
        console.log('1 - AES');
        console.log('2 - DES');

        const privEscolha = await perguntar(rl, 'Protocolo', '1');

        snmpV3.privProtocol = privEscolha === '2' ? 'des' : 'aes';

        snmpV3.privKey = await perguntar(
          rl,
          'Senha de privacidade SNMPv3'
        );

        if (!snmpV3.privKey) {
          throw new Error('A senha de privacidade SNMPv3 é obrigatória.');
        }
      }
    } else {
      snmpCommunity = await perguntar(
        rl,
        'Community SNMPv2c',
        'public'
      );
    }

    const cfg = {
      serverUrl,
      clientKey,
      clientId: '',
      intervalMin: intervalo,
      subnet: '',
      subnets: [],
      snmpTimeout: 3000,
      snmpRetries: 1,
      snmpCommunity,
      snmpV3
    };

    console.log('\nValidando chave no servidor...');
    console.log('Aguarde. O servidor pode levar alguns instantes para responder.\n');

    try {
      const resposta = await axios.post(
        `${serverUrl}/api/monitor/registrar-agente`,
        {
          clientKey,
          hostname: os.hostname(),
          agente_ver: AGENT_VERSION
        },
        { timeout: 120000 }
      );

      if (resposta.data && resposta.data.clientId) {
        cfg.clientId = resposta.data.clientId;
        console.log(`Chave validada. Cliente: ${resposta.data.clientNome || 'OK'}`);
      } else {
        console.log('Servidor respondeu, mas não retornou o ID do cliente.');
      }
    } catch (e) {
      const status = e.response?.status;

      if (status === 403) {
        throw new Error('Chave inválida. Confira a chave gerada no Orion Print.');
      }

      if (status === 400) {
        throw new Error(`Servidor recusou a configuração: ${e.response?.data?.error || e.message}`);
      }

      console.log(`Aviso: não foi possível validar agora (${e.message}).`);
      console.log('A configuração será salva e o agente tentará enviar os dados posteriormente.');
    }

    salvarConfig(cfg);
    aplicarConfig(cfg);

    console.log(`\nConfiguração salva em: ${CONFIG_PATH}`);
    console.log('Configuração concluída.\n');

    return cfg;

  } finally {
    rl.close();
  }
}

// ─── OIDs SNMP PADRÃO ────────────────────────────────────────────────────────

const OIDs = {
  sysDescr: '1.3.6.1.2.1.1.1.0',
  sysName: '1.3.6.1.2.1.1.5.0',
  hrDeviceDescr: '1.3.6.1.2.1.25.3.2.1.3.1',

  pagesTotal: '1.3.6.1.2.1.43.10.2.1.4.1.1',
  pagesBW: '1.3.6.1.2.1.43.10.2.1.4.1.2',
  pagesColor: '1.3.6.1.2.1.43.10.2.1.4.1.3',

  printerStatus: '1.3.6.1.2.1.25.3.5.1.1.1',
  printerDetected: '1.3.6.1.2.1.25.3.5.1.2.1',
  deviceStatus: '1.3.6.1.2.1.25.3.2.1.5.1',

  tonerBlackMax: '1.3.6.1.2.1.43.11.1.1.8.1.1',
  tonerBlackCur: '1.3.6.1.2.1.43.11.1.1.9.1.1',
  tonerCyanMax: '1.3.6.1.2.1.43.11.1.1.8.1.2',
  tonerCyanCur: '1.3.6.1.2.1.43.11.1.1.9.1.2',
  tonerMagMax: '1.3.6.1.2.1.43.11.1.1.8.1.3',
  tonerMagCur: '1.3.6.1.2.1.43.11.1.1.9.1.3',
  tonerYelMax: '1.3.6.1.2.1.43.11.1.1.8.1.4',
  tonerYelCur: '1.3.6.1.2.1.43.11.1.1.9.1.4',

  drumMax: '1.3.6.1.2.1.43.11.1.1.8.1.5',
  drumCur: '1.3.6.1.2.1.43.11.1.1.9.1.5',

  serialNumber: '1.3.6.1.2.1.43.5.1.1.17.1',

  paperTrayStatus: '1.3.6.1.2.1.43.8.2.1.10.1.1',
  paperTrayCapMax: '1.3.6.1.2.1.43.8.2.1.9.1.1',
  paperTrayCur: '1.3.6.1.2.1.43.8.2.1.10.1.1'
};

const OIDs_FABRICANTE = {
  HP: {
    pagesTotal: '1.3.6.1.4.1.11.2.3.9.4.2.1.4.1.2.5',
    serialNumber: '1.3.6.1.4.1.11.2.3.9.4.2.1.1.1.11.0'
  },
  KYOCERA: {
    pagesTotal: '1.3.6.1.4.1.1347.42.3.1.1.1.1.1',
    serialNumber: '1.3.6.1.4.1.1347.42.2.1.1.1.6.1.1.0'
  },
  RICOH: {
    pagesTotal: '1.3.6.1.4.1.367.3.2.1.2.19.5.1.5.1',
    serialNumber: '1.3.6.1.4.1.367.3.2.1.2.1.4.0'
  },
  XEROX: {
    pagesTotal: '1.3.6.1.4.1.253.8.53.13.2.1.6.1.20.1',
    pagesBW: '1.3.6.1.4.1.253.8.53.13.2.1.6.1.20.34',
    pagesColor: '1.3.6.1.4.1.253.8.53.13.2.1.6.1.20.33',
    serialNumber: '1.3.6.1.4.1.253.8.53.3.2.1.3.1'
  },
  CANON: {
    pagesTotal: '1.3.6.1.4.1.1602.1.11.1.3.1.4.301',
    serialNumber: '1.3.6.1.4.1.1602.1.1.1.1.0'
  },
  MINOLTA: {
    pagesTotal: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.1.1.6.1',
    pagesBW: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.1.1.6.2',
    pagesColor: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.1.1.6.3',
    serialNumber: '1.3.6.1.4.1.18334.1.1.2.1.2.1.1.4.0',
    tonerBlackMax: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.2.1.5.1',
    tonerBlackCur: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.2.1.6.1',
    tonerCyanMax: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.2.1.5.2',
    tonerCyanCur: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.2.1.6.2',
    tonerMagMax: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.2.1.5.3',
    tonerMagCur: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.2.1.6.3',
    tonerYelMax: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.2.1.5.4',
    tonerYelCur: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.2.1.6.4',
    drumMax: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.2.1.5.5',
    drumCur: '1.3.6.1.4.1.18334.1.1.1.5.7.2.1.2.1.6.5'
  }
};

// ─── SESSÃO SNMP ─────────────────────────────────────────────────────────────

function novaSessao(ip, retries) {
  const opts = { timeout: SNMP_TIMEOUT, retries };

  if (SNMP_V3) {
    const L = snmp.SecurityLevel;

    const niveis = {
      noauthnopriv: L.noAuthNoPriv,
      authnopriv: L.authNoPriv,
      authpriv: L.authPriv
    };

    const nivel = niveis[String(SNMP_V3.level || 'authPriv').toLowerCase()] ?? L.authPriv;

    const user = {
      name: SNMP_V3.user,
      level: nivel
    };

    if (nivel !== L.noAuthNoPriv) {
      const protocolo = String(SNMP_V3.authProtocol || 'sha').toLowerCase();

      user.authProtocol = protocolo === 'md5'
        ? snmp.AuthProtocols.md5
        : snmp.AuthProtocols.sha;

      user.authKey = SNMP_V3.authKey;
    }

    if (nivel === L.authPriv) {
      const protocolo = String(SNMP_V3.privProtocol || 'aes').toLowerCase();

      user.privProtocol = protocolo === 'des'
        ? snmp.PrivProtocols.des
        : snmp.PrivProtocols.aes;

      user.privKey = SNMP_V3.privKey;
    }

    return snmp.createV3Session(ip, user, {
      ...opts,
      version: snmp.Version3
    });
  }

  return snmp.createSession(ip, SNMP_COMMUNITY, {
    ...opts,
    version: snmp.Version2c
  });
}

// ─── DETECÇÃO DE SUB-REDES ───────────────────────────────────────────────────

function normalizarSubnet(v) {
  const m = String(v || '').trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})/);
  return m ? `${m[1]}.${m[2]}.${m[3]}.` : null;
}

function ehEnderecoPrivado(ip) {
  const [a, b] = ip.split('.').map(Number);

  return a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168);
}

function detectSubnets() {
  const manuais = [...SUBNETS, SUBNET]
    .map(normalizarSubnet)
    .filter(Boolean);

  if (manuais.length) return [...new Set(manuais)];

  const virtual = /vmware|virtualbox|vbox|hyper-v|vethernet|wsl|docker|bluetooth|loopback|tap-|tailscale|zerotier|vpn/i;

  const todas = [];
  const reais = [];
  const ifaces = os.networkInterfaces();

  for (const nome of Object.keys(ifaces)) {
    for (const i of ifaces[nome]) {
      if (
        (i.family === 'IPv4' || i.family === 4) &&
        !i.internal &&
        ehEnderecoPrivado(i.address)
      ) {
        const sn = normalizarSubnet(i.address);
        todas.push(sn);

        if (!virtual.test(nome)) reais.push(sn);
      }
    }
  }

  const lista = [...new Set(reais.length ? reais : todas)].slice(0, 4);

  return lista.length ? lista : ['192.168.1.'];
}

// ─── SCAN DE IMPRESSORAS ─────────────────────────────────────────────────────

async function scanRede(subnet) {
  log(`Escaneando rede ${subnet}0/24...`);

  const found = [];
  const ips = Array.from({ length: 254 }, (_, i) => `${subnet}${i + 1}`);
  const concorrencia = 24;

  // Evita abrir 254 sessões SNMP ao mesmo tempo e perder respostas de equipamentos lentos.
  for (let i = 0; i < ips.length; i += concorrencia) {
    const lote = ips.slice(i, i + concorrencia);
    const resultados = await Promise.all(lote.map(ip => pingSnmp(ip)));
    resultados.forEach((online, indice) => {
      if (online) found.push(lote[indice]);
    });
  }

  log(`Dispositivos SNMP encontrados na rede: ${found.length} — IPs: ${found.join(', ')}`);

  return found;
}

function pingSnmp(ip) {
  return new Promise(resolve => {
    const session = novaSessao(ip, 0);
    let finalizado = false;

    const concluir = online => {
      if (finalizado) return;
      finalizado = true;
      try { session.close(); } catch (e) {}
      resolve(online);
    };

    // sysDescr é um identificador SNMP básico. Não exigir pagesTotal aqui:
    // vários fabricantes respondem ao SNMP, mas não implementam esse contador padrão.
    session.get([OIDs.sysDescr], (err, varbinds) => {
      if (err || !Array.isArray(varbinds) || !varbinds.length) {
        concluir(false);
        return;
      }

      const vb = varbinds[0];
      const descricao = vb?.value;

      if (
        snmp.isVarbindError(vb) ||
        descricao === undefined ||
        descricao === null ||
        String(descricao).trim() === ''
      ) {
        concluir(false);
        return;
      }

      concluir(true);
    });
  });
}

// ─── COLETA SNMP ─────────────────────────────────────────────────────────────

function snmpGet(ip, oidMap) {
  return new Promise(resolve => {
    const session = novaSessao(ip, SNMP_RETRIES);
    const oidList = Object.values(oidMap);
    const keys = Object.keys(oidMap);
    const result = {};

    session.get(oidList, (err, varbinds) => {
      try { session.close(); } catch (e) {}

      if (err || !varbinds) {
        resolve(null);
        return;
      }

      varbinds.forEach((vb, i) => {
        if (
          vb.type !== snmp.ObjectType.NoSuchObject &&
          vb.type !== snmp.ObjectType.NoSuchInstance &&
          vb.type !== snmp.ObjectType.EndOfMibView
        ) {
          if (keys[i] === 'printerDetected' && Buffer.isBuffer(vb.value)) {
            result[keys[i]] = vb.value.toString('hex') || null;
          } else {
            result[keys[i]] = vb.value?.toString() || null;
          }
        }
      });

      resolve(result);
    });
  });
}

function detectFabricante(descr = '') {
  const d = descr.toUpperCase();

  if (d.includes('HP') || d.includes('HEWLETT')) return 'HP';
  if (d.includes('KYOCERA') || d.includes('MITA')) return 'KYOCERA';
  if (d.includes('RICOH')) return 'RICOH';
  if (d.includes('XEROX')) return 'XEROX';
  if (d.includes('CANON')) return 'CANON';
  if (d.includes('MINOLTA') || d.includes('KONICA') || d.includes('BIZHUB')) return 'MINOLTA';
  if (d.includes('BROTHER')) return 'BROTHER';
  if (d.includes('EPSON')) return 'EPSON';
  if (d.includes('SAMSUNG')) return 'SAMSUNG';

  return 'GENERICO';
}

function calcPct(cur, max) {
  const c = parseInt(cur, 10);
  const m = parseInt(max, 10);

  if (!m || m <= 0 || isNaN(c) || isNaN(m)) return null;
  if (c < 0) return null; // -1/-2/-3 = nível não informado pela impressora (não é 0%)

  return Math.round((c / m) * 100);
}

function parseStatus(printerCode, deviceCode) {
  const p = parseInt(printerCode, 10);

  const mapPrinter = {
    3: 'idle',
    4: 'printing',
    5: 'warmup'
  };

  if (mapPrinter[p]) return mapPrinter[p];

  const d = parseInt(deviceCode, 10);

  const mapDevice = {
    2: 'idle',
    3: 'warning',
    4: 'testing',
    5: 'down'
  };

  if (mapDevice[d]) return mapDevice[d];

  return p === 1 ? 'other' : 'unknown';
}

function parseErros(hex) {
  if (!hex) return [];

  const b = Buffer.from(hex, 'hex');
  const b0 = b[0] || 0;
  const b1 = b[1] || 0;
  const erros = [];

  if (b0 & 0x80) erros.push('papel-baixo');
  if (b0 & 0x40) erros.push('sem-papel');
  if (b0 & 0x20) erros.push('toner-baixo');
  if (b0 & 0x10) erros.push('sem-toner');
  if (b0 & 0x08) erros.push('tampa-aberta');
  if (b0 & 0x04) erros.push('papel-preso');
  if (b0 & 0x02) erros.push('offline');
  if (b0 & 0x01) erros.push('manutencao');

  if (b1 & 0x80) erros.push('bandeja-ausente');
  if (b1 & 0x40) erros.push('saida-ausente');
  if (b1 & 0x20) erros.push('suprimento-ausente');
  if (b1 & 0x10) erros.push('saida-quase-cheia');
  if (b1 & 0x08) erros.push('saida-cheia');
  if (b1 & 0x04) erros.push('bandeja-vazia');
  if (b1 & 0x02) erros.push('manutencao-vencida');

  return erros;
}

// ─── WALK SNMP ───────────────────────────────────────────────────────────────

function snmpWalk(ip, baseOid, maxItens = 400) {
  return new Promise(resolve => {
    const out = [];
    let fechado = false;
    let t = null;

    const session = novaSessao(ip, SNMP_RETRIES);

    const fim = () => {
      if (fechado) return;

      fechado = true;
      clearTimeout(t);

      try { session.close(); } catch (e) {}

      resolve(out);
    };

    t = setTimeout(fim, 25000);

    try {
      session.subtree(
        baseOid,
        20,
        vbs => {
          for (const vb of vbs) {
            if (snmp.isVarbindError(vb)) continue;

            if (out.length < maxItens) {
              out.push({ oid: vb.oid, value: vb.value });
            }
          }
        },
        () => fim()
      );
    } catch (e) {
      fim();
    }
  });
}

function valorLegivel(v) {
  if (Buffer.isBuffer(v)) {
    const s = v.toString('utf8');

    return /^[\x20-\x7e\u00a0-\uffff]*$/.test(s)
      ? s
      : '0x' + v.toString('hex');
  }

  return String(v);
}

const _numOuNulo = v => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
};

async function lerContadoresPorMarcador(ip) {
  const itens = await snmpWalk(ip, '1.3.6.1.2.1.43.10.2.1', 200);
  const linhas = {};

  for (const it of itens) {
    const m = it.oid.match(
      /^1\.3\.6\.1\.2\.1\.43\.10\.2\.1\.(\d+)\.(\d+)\.(\d+)$/
    );

    if (!m) continue;

    const coluna = +m[1];
    const idx = m[2] + '.' + m[3];

    (linhas[idx] = linhas[idx] || {})[coluna] = it.value;
  }

  let pb = null;
  let cor = null;

  for (const l of Object.values(linhas)) {
    const unidade = parseInt(l[3], 10);
    const vida = parseInt(l[4], 10);
    const corantes = parseInt(l[6], 10);

    if (!Number.isFinite(vida) || !Number.isFinite(corantes)) continue;
    if (unidade !== 7 && unidade !== 8) continue;

    if (corantes <= 1) pb = (pb || 0) + vida;
    else cor = (cor || 0) + vida;
  }

  if (pb !== null && cor !== null) return { pb, cor };
  if (pb !== null && cor === null) return { pb, cor: 0 };

  return null;
}


// ─── SUPRIMENTOS PELA TABELA PADRÃO (identifica a cor pela descrição) ────────
// Cada fabricante usa uma ordem diferente de linhas (a linha 1 nem sempre é o preto).
// Por isso o agente lê a tabela inteira e descobre a cor pelo texto do suprimento.

const RE_SUP_IGNORAR = /waste|res[ií]du|coletor|collect|fuser|fusor|transfer|belt|correia|roller|rolo|developer|revelador|oil|[oó]leo|maintenance|manuten|kit|staple|grampo/i;
const RE_SUP_TAMBOR = /drum|cilindro|imaging|opc|photo|fotocond/i;

function classificarCor(txt) {
  const t = String(txt || '').toLowerCase();

  if (/black|preto|negro|noir|(^|[^a-z])(k|bk)([^a-z]|$)/.test(t)) return 'preto';
  if (/cyan|ciano|(^|[^a-z])c([^a-z]|$)/.test(t)) return 'ciano';
  if (/magenta|(^|[^a-z])m([^a-z]|$)/.test(t)) return 'magenta';
  if (/yellow|amarelo|jaune|(^|[^a-z])y([^a-z]|$)/.test(t)) return 'amarelo';

  return null;
}

async function lerSuprimentos(ip) {
  const itens = await snmpWalk(ip, '1.3.6.1.2.1.43.11.1.1', 400);
  const linhas = {};

  for (const it of itens) {
    const m = it.oid.match(/^1\.3\.6\.1\.2\.1\.43\.11\.1\.1\.(\d+)\.(\d+)\.(\d+)$/);

    if (!m) continue;

    const idx = m[2] + '.' + m[3];

    (linhas[idx] = linhas[idx] || {})[+m[1]] = it.value;
  }

  if (!Object.keys(linhas).length) return null;

  // nomes dos corantes (prtMarkerColorantValue) — apoio quando a descrição não traz a cor
  const corantes = {};
  const cit = await snmpWalk(ip, '1.3.6.1.2.1.43.12.1.1', 100).catch(() => []);

  for (const it of cit) {
    const m = it.oid.match(/^1\.3\.6\.1\.2\.1\.43\.12\.1\.1\.(\d+)\.(\d+)\.(\d+)$/);

    if (m && +m[1] === 4) corantes[m[2] + '.' + m[3]] = valorLegivel(it.value);
  }

  const res = {};

  for (const [idx, l] of Object.entries(linhas)) {
    const desc = l[6] != null ? valorLegivel(l[6]) : '';
    const tipo = parseInt(l[5], 10);
    const max = parseInt(l[8], 10);
    const cur = parseInt(l[9], 10);

    if (!Number.isFinite(max) || !Number.isFinite(cur)) continue;
    if (tipo === 4 || tipo === 8) continue; // resíduo

    if (RE_SUP_TAMBOR.test(desc) && !/waste|res[ií]du/i.test(desc)) {
      if (!res.drum) res.drum = { cur, max };
      continue;
    }

    if (RE_SUP_IGNORAR.test(desc)) continue;

    const dev = idx.split('.')[0];
    const nomeCorante = corantes[dev + '.' + parseInt(l[3], 10)] || '';
    const cor = classificarCor(desc) || classificarCor(nomeCorante);

    if (cor && !res[cor]) res[cor] = { cur, max, desc };
  }

  return res;
}

// ─── CONTADORES XEROX POR DESCRIÇÃO ──────────────────────────────────────────
// A Xerox expõe vários contadores (impressões, cópias, grande formato...). Só aceita
// quando existe UM único candidato claro para P&B e para Color — nunca chuta número.

async function lerContadoresXerox(ip) {
  const itens = await snmpWalk(ip, '1.3.6.1.4.1.253.8.53.13.2.1', 900);
  const linhas = {};

  for (const it of itens) {
    const m = it.oid.match(/^1\.3\.6\.1\.4\.1\.253\.8\.53\.13\.2\.1\.(\d+)\.1\.(\d+)\.(\d+)$/);

    if (!m) continue;

    const chave = m[1] + '.' + m[3];

    (linhas[chave] = linhas[chave] || {})[+m[2]] = it.value;
  }

  const RE_COR = /colou?r|\bcor(es)?\b|colorid/i;
  const RE_PB = /black|preto|mono|b&w|b\/w|\bbw\b|p&b|\bpb\b/i;
  const RE_IMPR = /impress|print|p[aá]gina|page/i;
  const RE_FORA = /large|grande|a3|tabloid|duplex|copy|c[oó]pia|scan|fax|network|rede|total|sheet|folha|usage|cleaning|reset/i;

  const pbs = [];
  const cores = [];

  for (const l of Object.values(linhas)) {
    const valor = parseInt(l[20], 10);

    if (!Number.isFinite(valor)) continue;

    const texto = Object.entries(l)
      .filter(([col]) => +col !== 20)
      .map(([, v]) => (Buffer.isBuffer(v) ? valorLegivel(v) : String(v)))
      .filter(v => /[A-Za-z]{3,}/.test(v))
      .join(' | ');

    if (!texto || !RE_IMPR.test(texto) || RE_FORA.test(texto)) continue;

    const ehCor = RE_COR.test(texto);
    const ehPb = RE_PB.test(texto);

    if (ehCor && !ehPb) cores.push({ valor, texto });
    else if (ehPb && !ehCor) pbs.push({ valor, texto });
  }

  if (pbs.length === 1 && cores.length === 1) {
    return { pb: pbs[0].valor, cor: cores[0].valor };
  }

  return null;
}

// ─── DIAGNÓSTICO MIB ─────────────────────────────────────────────────────────

const _dumpFeito = new Map(); // ip -> quando a última amostra foi enviada
const DUMP_REENVIO_MS = 6 * 60 * 60 * 1000;

const SUBARVORE_FAB = {
  XEROX: '1.3.6.1.4.1.253.8.53.13.2.1',
  HP: '1.3.6.1.4.1.11.2.3.9.4.2',
  KYOCERA: '1.3.6.1.4.1.1347.42',
  RICOH: '1.3.6.1.4.1.367.3.2.1.2.19',
  CANON: '1.3.6.1.4.1.1602.1.11.1.3',
  MINOLTA: '1.3.6.1.4.1.18334.1.1.1.5.7.2'
};

async function montarAmostraMib(ip, fabricante) {
  const partes = [
    `Amostra SNMP de ${ip} (${fabricante}) em ${new Date().toISOString()}`
  ];

  const bases = ['1.3.6.1.2.1.43.10.2.1', '1.3.6.1.2.1.43.11.1.1', '1.3.6.1.2.1.43.12.1.1'];

  if (SUBARVORE_FAB[fabricante]) {
    bases.push(SUBARVORE_FAB[fabricante]);
  }

  for (const base of bases) {
    const itens = await snmpWalk(ip, base, 900);

    partes.push(`# ${base} (${itens.length} itens)`);

    itens.forEach(it => {
      partes.push(`${it.oid} = ${valorLegivel(it.value).slice(0, 80)}`);
    });
  }

  return partes.join('\n').slice(0, 120000);
}

function _confere(pb, cor, total) {
  if (total === null || total <= 0) return true;

  return Math.abs((pb + cor) - total) <= Math.max(10, total * 0.01);
}

function resolverContadores(fabricante, data, marc, ehColor, xer) {
  const total = _numOuNulo(data.pagesTotal);
  const pbV = _numOuNulo(data.pagesBW);
  const corV = _numOuNulo(data.pagesColor);

  if (fabricante === 'XEROX' || fabricante === 'MINOLTA') {
    // 1) OIDs do fabricante, só aceitos se P&B + Color fecham com o total
    if (pbV !== null && corV !== null && _confere(pbV, corV, total)) {
      return { pb: pbV, cor: corV, origem: 'fabricante' };
    }

    // 2) leitura por descrição dos contadores (Xerox), também conferida com o total
    if (xer && _confere(xer.pb, xer.cor, total)) {
      return { pb: xer.pb, cor: xer.cor, origem: 'fabricante-descr' };
    }

    // 3) OIDs do fabricante mesmo sem fechar com o total (fica marcado como divergente)
    if (pbV !== null && corV !== null) {
      return { pb: pbV, cor: corV, origem: 'fabricante' };
    }

    if (pbV !== null && corV === null && !ehColor) {
      return { pb: pbV, cor: 0, origem: 'fabricante-mono' };
    }
  }

  if (marc && _confere(marc.pb, marc.cor, total)) {
    return { pb: marc.pb, cor: marc.cor, origem: 'marcadores' };
  }

  if ((fabricante === 'XEROX' || fabricante === 'MINOLTA') && pbV === null && corV === null && !ehColor && total !== null) {
    return { pb: total, cor: 0, origem: 'inferido-mono' };
  }

  if (fabricante !== 'XEROX' && (pbV !== null || corV !== null)) {
    return { pb: pbV, cor: corV, origem: 'generico' };
  }

  if (marc) {
    return { pb: marc.pb, cor: marc.cor, origem: 'marcadores' };
  }

  // não informado: fica nulo (nunca inventa número)
  return { pb: null, cor: null, origem: null };
}

// ─── COLETA DE UMA IMPRESSORA ─────────────────────────────────────────────────

async function coletarImpressora(ip) {
  const basicData = await snmpGet(ip, {
    sysDescr: OIDs.sysDescr,
    sysName: OIDs.sysName,
    printerStatus: OIDs.printerStatus,
    printerDetected: OIDs.printerDetected
  });

  if (!basicData) return null;

  const fabricante = detectFabricante(basicData.sysDescr || '');
  const oidsFab = OIDs_FABRICANTE[fabricante] || {};
  const oidsFinais = { ...OIDs, ...oidsFab };

  const data = await snmpGet(ip, oidsFinais);

  if (!data) return null;

  // Toner: tabela padrão lida por descrição (cor identificada pelo texto); OIDs fixos só como reserva.
  const sup = fabricante === 'MINOLTA' ? null : await lerSuprimentos(ip).catch(() => null);
  const pctSup = (k, curK, maxK) => {
    const v = sup && sup[k] ? calcPct(sup[k].cur, sup[k].max) : null;

    return v !== null ? v : calcPct(data[curK], data[maxK]);
  };

  const tonerBlackPct = pctSup('preto', 'tonerBlackCur', 'tonerBlackMax');
  const tonerCyanPct = pctSup('ciano', 'tonerCyanCur', 'tonerCyanMax');
  const tonerMagPct = pctSup('magenta', 'tonerMagCur', 'tonerMagMax');
  const tonerYelPct = pctSup('amarelo', 'tonerYelCur', 'tonerYelMax');
  const drumPct = pctSup('drum', 'drumCur', 'drumMax');

  const erros = parseErros(data.printerDetected);
  const marc = await lerContadoresPorMarcador(ip).catch(() => null);

  const ehColor = [
    tonerCyanPct,
    tonerMagPct,
    tonerYelPct
  ].some(v => v !== null);

  const xer = fabricante === 'XEROX' ? await lerContadoresXerox(ip).catch(() => null) : null;
  const cont = resolverContadores(fabricante, data, marc, ehColor, xer);

  const dados = {
    ip,
    fabricante,
    descricao: data.sysDescr || '',
    nome_rede: data.sysName || '',
    serial: data.serialNumber || '',
    status: parseStatus(data.printerStatus, data.deviceStatus),
    status_snmp: `hrPrinterStatus=${data.printerStatus ?? '-'} hrDeviceStatus=${data.deviceStatus ?? '-'}`,
    erros,
    online: true,
    paginas_total: parseInt(data.pagesTotal, 10) || 0,
    paginas_pb: cont.pb,
    paginas_color: cont.cor,
    contadores_origem: cont.origem,
    agente_ver: AGENT_VERSION,
    toner: {
      preto: tonerBlackPct,
      ciano: tonerCyanPct,
      magenta: tonerMagPct,
      amarelo: tonerYelPct
    },
    drum_pct: drumPct,
    papel_nivel: calcPct(data.paperTrayCur, data.paperTrayCapMax),
    coletado_em: new Date().toISOString()
  };

  if (
    dados.paginas_pb !== null &&
    dados.paginas_color !== null &&
    dados.paginas_total > 0
  ) {
    const soma = dados.paginas_pb + dados.paginas_color;

    if (Math.abs(soma - dados.paginas_total) > Math.max(10, dados.paginas_total * 0.01)) {
      dados.contadores_divergentes = true;

      log(
        `⚠️ ${ip}: P&B + Color (${soma}) difere do total ` +
        `(${dados.paginas_total}) — conferir o contador`
      );
    }
  }

  const faltaContador = dados.paginas_total > 0 && cont.origem === null;
  const faltaToner = ehColor && [tonerBlackPct, tonerCyanPct, tonerMagPct, tonerYelPct].some(v => v === null);
  const ultimaAmostra = _dumpFeito.get(ip);

  if (!ultimaAmostra || ((faltaContador || faltaToner) && Date.now() - ultimaAmostra > DUMP_REENVIO_MS)) {
    _dumpFeito.set(ip, Date.now());

    try {
      dados.mib_amostra = await montarAmostraMib(ip, fabricante);
    } catch (e) {
      log(`Amostra SNMP de ${ip} falhou: ${e.message}`);
    }
  }

  return dados;
}

// ─── DETECÇÃO USB ────────────────────────────────────────────────────────────

function detectarImpressorasUSB() {
  if (os.platform() !== 'win32') return [];

  try {
    const comando =
      "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; " +
      "Get-CimInstance Win32_Printer | Where-Object { $_.PortName -like 'USB*' } | " +
      "Select-Object Name,PortName,PrinterStatus,WorkOffline | ConvertTo-Json -Compress";

    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        comando
      ],
      {
        timeout: 20000,
        encoding: 'utf8',
        windowsHide: true
      }
    );

    const txt = (out || '').trim();

    if (!txt) return [];

    let lista = JSON.parse(txt);

    if (!Array.isArray(lista)) lista = [lista];

    return lista.map(p => {
      const offline = p.WorkOffline === true;

      return {
        tipo: 'usb',
        nome: String(p.Name || '').trim(),
        porta: String(p.PortName || '').trim(),
        status_raw: String(p.PrinterStatus ?? ''),
        offline,
        online: !offline,
        ip: null,
        fabricante: detectFabricante(p.Name || ''),
        coletado_em: new Date().toISOString()
      };
    }).filter(p => p.nome);

  } catch (e) {
    log(`USB detect error: ${e.message}`);
    return [];
  }
}

// ─── ENVIO PARA O SERVIDOR ───────────────────────────────────────────────────

const ENVIO_ESPERAS_MS = [0, 15000, 45000];

const dormir = ms => new Promise(resolve => setTimeout(resolve, ms));

async function enviarDados(impressoras, esperas = ENVIO_ESPERAS_MS) {
  if (!impressoras.length) {
    log('Nenhuma impressora para enviar.');
    return false;
  }

  if (!CLIENT_KEY) {
    log('Chave do cliente ausente. Verifique o config.json.');
    return false;
  }

  const payload = {
    clientKey: CLIENT_KEY,
    clientId: CLIENT_ID,
    hostname: os.hostname(),
    platform: os.platform(),
    agente_ver: AGENT_VERSION,
    timestamp: new Date().toISOString(),
    impressoras
  };

  for (let t = 0; t < esperas.length; t++) {
    if (esperas[t]) {
      log(`Nova tentativa de envio em ${Math.round(esperas[t] / 1000)}s...`);
      await dormir(esperas[t]);
    }

    try {
      const res = await axios.post(
        `${SERVER_URL}/api/monitor/telemetria`,
        payload,
        {
          timeout: 60000,
          headers: {
            'Content-Type': 'application/json',
            'X-Theikos-Key': CLIENT_KEY
          }
        }
      );

      log(
        `✅ Dados enviados: ${impressoras.length} impressora(s) — ` +
        `servidor: ${res.data?.ok ? 'OK' : 'resposta recebida'}`
      );

      return true;

    } catch (e) {
      const st = e.response?.status;

      log(
        `❌ Erro ao enviar dados (tentativa ${t + 1}/${esperas.length}): ` +
        `${e.message}${st ? ` [HTTP ${st}]` : ''}`
      );

      if (st && st >= 400 && st < 500 && st !== 408 && st !== 429) {
        break;
      }
    }
  }

  return false;
}

// ─── CICLO PRINCIPAL ─────────────────────────────────────────────────────────

async function ciclo() {
  log('=== Iniciando ciclo de coleta ===');

  const subnets = detectSubnets();

  log(`Sub-redes: ${subnets.map(s => s + '0/24').join(', ')}`);

  const ipsRede = [];

  for (const sn of subnets) {
    for (const ip of await scanRede(sn)) {
      if (!ipsRede.includes(ip)) ipsRede.push(ip);
    }
  }

  const impressorasRede = [];

  for (const ip of ipsRede) {
    log(`Coletando dados de ${ip}...`);

    const dados = await coletarImpressora(ip);

    if (dados) {
      impressorasRede.push(dados);

      log(
        `→ ${dados.fabricante} | ${dados.descricao.substring(0, 40)} | ` +
        `Páginas: ${dados.paginas_total} ` +
        `(P&B ${dados.paginas_pb ?? 'n/d'} / Color ${dados.paginas_color ?? 'n/d'}) | ` +
        `Toner P: ${dados.toner.preto}% | Status: ${dados.status}`
      );
    }
  }

  const impressorasUSB = detectarImpressorasUSB();

  log(`Impressoras USB locais: ${impressorasUSB.length}`);

  await enviarDados([...impressorasRede, ...impressorasUSB]);

  verificarAlertas(impressorasRede);

  log(`=== Ciclo concluído. Próximo em ${INTERVAL_MIN} minutos ===\n`);
}

function verificarAlertas(impressoras) {
  for (const imp of impressoras) {
    if (imp.toner.preto !== null && imp.toner.preto < 10) {
      log(`⚠️ ALERTA: Toner PRETO crítico em ${imp.ip} — ${imp.toner.preto}%`);
    }

    if (imp.erros.length > 0) {
      log(`⚠️ ALERTA: Erros em ${imp.ip} — ${imp.erros.join(', ')}`);
    }

    if (imp.status !== 'idle' && imp.status !== 'printing') {
      log(`⚠️ ALERTA: Status inesperado em ${imp.ip} — ${imp.status}`);
    }
  }
}

// ─── LOG ─────────────────────────────────────────────────────────────────────

function log(msg) {
  const linha = `[${new Date().toLocaleString('pt-BR')}] ${msg}`;

  console.log(linha);

  try {
    const stats = fs.existsSync(LOG_FILE)
      ? fs.statSync(LOG_FILE)
      : null;

    if (stats && stats.size > 5 * 1024 * 1024) {
      fs.truncateSync(LOG_FILE, 0);
    }

    fs.appendFileSync(LOG_FILE, linha + '\n');

  } catch (e) {}
}

// ─── INSTALAÇÃO ──────────────────────────────────────────────────────────────

function aguardarTecla(msg = 'Pressione Enter para fechar...') {
  return new Promise(resolve => {
    if (!process.stdin.isTTY) return resolve();

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    rl.question('\n' + msg, () => {
      rl.close();
      resolve();
    });
  });
}

function ehAdmin(exec = execFileSync) {
  try {
    exec('net', ['session'], {
      stdio: 'ignore',
      windowsHide: true
    });

    return true;

  } catch (e) {
    return false;
  }
}

function encerrarOutrasInstancias(exec = execFileSync) {
  try {
    exec('schtasks', ['/End', '/TN', TASK_NAME], {
      stdio: 'ignore',
      windowsHide: true
    });
  } catch (e) {}

  try {
    exec(
      'taskkill',
      ['/F', '/IM', 'OrionAgente.exe', '/FI', `PID ne ${process.pid}`],
      {
        stdio: 'ignore',
        windowsHide: true
      }
    );
  } catch (e) {}
}

async function instalar({
  exec = execFileSync,
  fsx = fs,
  pausa = aguardarTecla
} = {}) {
  console.log('\n══ ORION AGENTE — INSTALAÇÃO ══\n');

  if (os.platform() !== 'win32') {
    console.log('A instalação automática existe só para Windows.');
    return 1;
  }

  if (!ehAdmin(exec)) {
    console.log('É preciso executar como Administrador.');
    await pausa();
    return 1;
  }

  try {
    const WP = path.win32;

    const origem = process.execPath;
    const destino = WP.join(INSTALL_DIR, 'OrionAgente.exe');

    encerrarOutrasInstancias(exec);

    fsx.mkdirSync(INSTALL_DIR, { recursive: true });

    if (WP.resolve(origem).toLowerCase() !== destino.toLowerCase()) {
      fsx.copyFileSync(origem, destino);
    }

    const cfgOrigem = WP.join(BASE_DIR, 'config.json');
    const cfgDestino = WP.join(INSTALL_DIR, 'config.json');

    if (
      fsx.existsSync(cfgOrigem) &&
      WP.resolve(cfgOrigem).toLowerCase() !== cfgDestino.toLowerCase()
    ) {
      fsx.copyFileSync(cfgOrigem, cfgDestino);
    }

    if (!fsx.existsSync(cfgDestino)) {
      throw new Error('Configuração não encontrada. Execute a configuração inicial primeiro.');
    }

    const exe = destino.replace(/'/g, "''");
    const dir = INSTALL_DIR.replace(/'/g, "''");

    const comando =
      `$a = New-ScheduledTaskAction -Execute '${exe}' -WorkingDirectory '${dir}'; ` +
      `$t = New-ScheduledTaskTrigger -AtStartup; ` +
      `$s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) ` +
      `-RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) ` +
      `-StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries; ` +
      `$p = New-ScheduledTaskPrincipal -UserId 'SYSTEM' ` +
      `-LogonType ServiceAccount -RunLevel Highest; ` +
      `Register-ScheduledTask -TaskName '${TASK_NAME}' -Action $a ` +
      `-Trigger $t -Settings $s -Principal $p -Force | Out-Null; ` +
      `Start-ScheduledTask -TaskName '${TASK_NAME}'; ` +
      `(Get-ScheduledTask -TaskName '${TASK_NAME}').State`;

    const estado = String(
      exec(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          comando
        ],
        {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 90000
        }
      ) || ''
    ).trim();

    console.log(`Agente instalado em ${INSTALL_DIR}.`);
    console.log(`Estado da tarefa "${TASK_NAME}": ${estado || 'desconhecido'}`);
    console.log(`Log: ${WP.join(INSTALL_DIR, 'agente.log')}`);

    await pausa();

    return 0;

  } catch (e) {
    console.log(`Falha na instalação: ${e.message}`);

    await pausa();

    return 1;
  }
}

async function desinstalar({
  exec = execFileSync,
  pausa = aguardarTecla
} = {}) {
  console.log('\n══ ORION AGENTE — REMOÇÃO ══\n');

  if (os.platform() !== 'win32') {
    console.log('Remoção automática existe só para Windows.');
    return 1;
  }

  if (!ehAdmin(exec)) {
    console.log('Execute como Administrador.');
    await pausa();
    return 1;
  }

  encerrarOutrasInstancias(exec);

  try {
    exec('schtasks', ['/Delete', '/TN', TASK_NAME, '/F'], {
      stdio: 'ignore',
      windowsHide: true
    });
  } catch (e) {}

  console.log(
    `Tarefa "${TASK_NAME}" removida. ` +
    `A pasta ${INSTALL_DIR} foi mantida.`
  );

  await pausa();

  return 0;
}

// ─── INICIALIZAÇÃO ───────────────────────────────────────────────────────────

let _emCiclo = false;

async function cicloSeguro() {
  if (_emCiclo) {
    log('Ciclo anterior ainda em andamento — este foi ignorado.');
    return;
  }

  _emCiclo = true;

  try {
    await ciclo();
  } catch (e) {
    log(`❌ Erro no ciclo (o agente continua): ${e.stack || e.message}`);
  } finally {
    _emCiclo = false;
  }
}

function iniciarColeta() {
  process.on('uncaughtException', e => {
    log(`❌ Erro não tratado: ${e.stack || e.message}`);
  });

  process.on('unhandledRejection', e => {
    log(`❌ Promessa rejeitada: ${(e && e.stack) || e}`);
  });

  log(`Orion Agente v${AGENT_VERSION} iniciado`);
  log(`Servidor: ${SERVER_URL}`);
  log(`Cliente ID: ${CLIENT_ID}`);
  log(`Intervalo: ${INTERVAL_MIN} min`);
  log(`SNMP: ${SNMP_V3 ? 'v3' : 'v2c'}`);

  cicloSeguro();

  setInterval(cicloSeguro, INTERVAL_MIN * 60 * 1000);
}


/**
 * Modo seguro de diagnóstico: somente consulta SNMP sysDescr em uma sub-rede.
 * Não lê/grava config.json, não registra o agente, não envia telemetria,
 * não instala tarefas e não encerra outras instâncias.
 * Uso: OrionAgente.exe --teste-descoberta --subnet=192.168.15.0/24 [--community=public]
 */
async function executarTesteDescoberta(args) {
  const subnetArg = args.find(a => a.toLowerCase().startsWith('--subnet='));

  if (!subnetArg) {
    console.log('Informe a rede para testar. Exemplo: --teste-descoberta --subnet=192.168.15.0/24');
    return 2;
  }

  const valor = subnetArg.slice('--subnet='.length);
  const subnet = normalizarSubnet(valor);
  const octetos = valor.split('/')[0].split('.').map(Number);

  if (
    !subnet ||
    !/\/24$/.test(valor) ||
    octetos.length !== 4 ||
    octetos[3] !== 0 ||
    octetos.some(n => !Number.isInteger(n) || n < 0 || n > 255) ||
    !ehEnderecoPrivado(`${subnet}1`)
  ) {
    console.log('Sub-rede inválida. Informe uma rede privada IPv4, por exemplo 192.168.15.0/24.');
    return 2;
  }

  const communityArg = args.find(a => a.toLowerCase().startsWith('--community='));
  SNMP_COMMUNITY = communityArg
    ? communityArg.slice('--community='.length)
    : 'public';
  SNMP_V3 = null;
  SNMP_TIMEOUT = 2500;
  SNMP_RETRIES = 0;
  SUBNET = subnet;
  SUBNETS = [subnet];

  console.log('\n=== ORION PRINT — TESTE ISOLADO DE DESCOBERTA SNMP ===');
  console.log(`Rede: ${subnet}0/24`);
  console.log('Modo somente leitura: sem configuração, instalação ou envio ao servidor.');
  console.log('Consultando sysDescr via SNMPv2c...\n');

  const encontrados = await scanRede(subnet);

  console.log('\n=== RESULTADO DO TESTE ===');
  console.log(`Dispositivos que responderam ao SNMP: ${encontrados.length}`);
  encontrados.forEach(ip => console.log(`  - ${ip}`));
  if (!encontrados.length) console.log('Nenhum dispositivo respondeu à consulta SNMP.');
  console.log('\nTeste concluído. Nenhuma alteração foi feita no agente instalado.');
  return 0;
}

async function main() {
  const args = process.argv.slice(2);
  const argsLower = args.map(a => a.toLowerCase());

  // Este modo precisa ser tratado antes de qualquer leitura de configuração.
  // Ele não chama setupConfig(), instalar(), desinstalar() nem enviarDados().
  if (argsLower.includes('--teste-descoberta')) {
    process.exitCode = await executarTesteDescoberta(args);
    return;
  }

  if (argsLower.includes('--desinstalar') || argsLower.includes('--uninstall')) {
    process.exit(await desinstalar());
  }

  // Configuração explícita ou primeira execução.
  await setupConfig();

  if (argsLower.includes('--configurar')) {
    console.log('Configuração concluída.');
    await aguardarTecla();
    return;
  }

  if (argsLower.includes('--instalar') || argsLower.includes('--install')) {
    process.exit(await instalar());
  }

  const instalada =
    path.resolve(BASE_DIR).toLowerCase() === INSTALL_DIR.toLowerCase();

  // Duplo clique fora da pasta instalada: instala.
  if (
    process.pkg &&
    os.platform() === 'win32' &&
    !instalada &&
    !argsLower.includes('--executar') &&
    process.stdout.isTTY
  ) {
    process.exit(await instalar());
  }

  iniciarColeta();
}

if (require.main === module) {
  main().catch(async e => {
    console.error(`\nERRO NA INICIALIZAÇÃO: ${e.message}`);

    await aguardarTecla();

    process.exit(1);
  });
}

module.exports = {
  novaSessao,
  detectSubnets,
  normalizarSubnet,
  enviarDados,
  instalar,
  desinstalar,
  loadConfig,
  resolverContadores,
  ehEnderecoPrivado,
  setupConfig,
  aplicarConfig
};