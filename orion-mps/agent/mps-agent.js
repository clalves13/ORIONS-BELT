// ORION MPS Agent — Windows (le o spooler e envia os jobs para /mps/jobs).
// Fase 1: contabilidade por usuario (UserName do job).
// Requer: Node 18+; roda no Windows que tem as filas de impressao.
'use strict';
const os = require('os');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { execFileSync } = require('child_process');

const BASE_DIR = process.pkg ? path.dirname(process.execPath) : __dirname;
const CFG_PATH = path.join(BASE_DIR, 'config.json');
const LOG_PATH = path.join(BASE_DIR, 'mps-agent.log');
const AGENT_VERSION = '1.0.0';
let CFG = { serverUrl: 'https://orions-belt-bcpq.onrender.com', clientKey: '', intervalMin: 5 };

function log(m) { const l = `[${new Date().toLocaleString('pt-BR')}] ${m}`; console.log(l); try { fs.appendFileSync(LOG_PATH, l + '\n'); } catch (e) {} }
function loadCfg() { if (!fs.existsSync(CFG_PATH)) return; try { CFG = Object.assign(CFG, JSON.parse(fs.readFileSync(CFG_PATH, 'utf8'))); } catch (e) { log('config invalida: ' + e.message); } }

// Le os jobs impressos recentemente do spooler do Windows (via PowerShell Get-WinEvent / PrintService)
// Retorna array de { usuario, documento, impressora, paginas, paginas_pb, paginas_cor, contador, data, hora }
function lerJobs() {
  if (os.platform() !== 'win32') return [];
  try {
    const cmd = "Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-PrintService/Operational'; Id=307} -MaxEvents 200 -ErrorAction SilentlyContinue | " +
      "Select-Object TimeCreated, @{n='User';e={$_.Properties[2].Value}}, @{n='Doc';e={$_.Properties[1].Value}}, @{n='Printer';e={$_.Properties[4].Value}}, @{n='Pages';e={$_.Properties[7].Value}} | ConvertTo-Json -Compress";
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd], { timeout: 30000, encoding: 'utf8', windowsHide: true });
    const t = (out || '').trim(); if (!t) return [];
    let a = JSON.parse(t); if (!Array.isArray(a)) a = [a];
    return a.map(x => ({
      usuario: String(x.User || '').trim(), documento: String(x.Doc || '').trim(), impressora: String(x.Printer || '').trim(),
      paginas: Number(x.Pages || 0) || 0, paginas_pb: 0, paginas_cor: 0, contador: 0,
      data: x.TimeCreated ? String(x.TimeCreated).slice(0, 10) : '', hora: x.TimeCreated ? String(x.TimeCreated).slice(11, 16) : ''
    })).filter(j => j.usuario && j.paginas > 0);
  } catch (e) { log('lerJobs: ' + e.message); return []; }
}

async function enviar(jobs) {
  if (!jobs.length) return;
  try {
    const r = await axios.post(CFG.serverUrl.replace(/\/+$/, '') + '/mps/jobs', { clientKey: CFG.clientKey, hostname: os.hostname(), agente_ver: AGENT_VERSION, jobs }, { timeout: 30000 });
    log(`Enviados ${jobs.length} job(s) — ${r.data && r.data.ok ? 'OK' : 'resposta'}`);
  } catch (e) { log('Erro ao enviar: ' + e.message); }
}

async function ciclo() {
  log('=== ciclo MPS ===');
  const jobs = lerJobs();
  log(`Jobs lidos: ${jobs.length}`);
  await enviar(jobs);
}

loadCfg();
log(`Orion MPS Agent v${AGENT_VERSION} iniciado — servidor: ${CFG.serverUrl}`);
if (!CFG.clientKey) log('AVISO: clientKey vazia no config.json.');
ciclo();
setInterval(ciclo, (CFG.intervalMin || 5) * 60 * 1000);