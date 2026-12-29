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
const AGENT_VERSION = '1.1.0';
let CFG = { serverUrl: 'https://orions-belt-bcpq.onrender.com', clientKey: '' };

function log(m) { const l = `[${new Date().toLocaleString('pt-BR')}] ${m}`; console.log(l); try { fs.appendFileSync(LOG_PATH, l + '\n'); } catch (e) {} }
function loadCfg() { if (!fs.existsSync(CFG_PATH)) return; try { CFG = Object.assign(CFG, JSON.parse(fs.readFileSync(CFG_PATH, 'utf8'))); } catch (e) { log('config invalida: ' + e.message); } }

const STATE_PATH = path.join(BASE_DIR, 'mps-state.json');
function lerEstado() { try { return Number(JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')).ultimoRecordId) || 0; } catch (e) { return 0; } }
function gravarEstado(id) { fs.writeFileSync(STATE_PATH, JSON.stringify({ ultimoRecordId: id })); }

// Le os eventos 307 (documento impresso). Sem eventos = lista vazia, sem erro.
function lerEventos() {
  if (os.platform() !== 'win32') return [];
  const cmd = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; try { " +
    "$e = Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-PrintService/Operational'; Id=307} -MaxEvents 2000 -ErrorAction Stop; " +
    "$e | Select-Object RecordId, @{n='Time';e={$_.TimeCreated.ToString('yyyy-MM-ddTHH:mm:ss')}}, @{n='User';e={$_.Properties[2].Value}}, @{n='Doc';e={$_.Properties[1].Value}}, @{n='Printer';e={$_.Properties[4].Value}}, @{n='Pages';e={$_.Properties[7].Value}} | ConvertTo-Json -Compress " +
    "} catch { if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { Write-Error $_; exit 1 } }; exit 0";
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd], { timeout: 60000, encoding: 'utf8', windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
  const t = (out || '').trim(); if (!t) return [];
  const a = JSON.parse(t); return Array.isArray(a) ? a : [a];
}

function paraJob(x) {
  return {
    usuario: String(x.User || '').trim(), documento: String(x.Doc || '').trim(), impressora: String(x.Printer || '').trim(),
    paginas: Number(x.Pages || 0) || 0, paginas_pb: 0, paginas_cor: 0, contador: 0,
    data: String(x.Time || '').slice(0, 10), hora: String(x.Time || '').slice(11, 16)
  };
}

// Envia so o que ainda nao foi enviado; o estado so avanca se o servidor confirmar.
async function ciclo() {
  log('=== ciclo MPS ===');
  const eventos = lerEventos().sort((a, b) => a.RecordId - b.RecordId);
  let ultimo = lerEstado();
  if (eventos.length && eventos[eventos.length - 1].RecordId < ultimo) ultimo = 0; // log do Windows foi limpo
  const novos = eventos.filter(e => e.RecordId > ultimo);
  log(`Jobs novos: ${novos.length}`);
  const url = CFG.serverUrl.replace(/\/+$/, '') + '/mps/jobs';
  for (let i = 0; i < novos.length; i += 200) {
    const lote = novos.slice(i, i + 200);
    const jobs = lote.map(paraJob).filter(j => j.usuario && j.paginas > 0);
    if (jobs.length) {
      const r = await axios.post(url, { clientKey: CFG.clientKey, hostname: os.hostname(), agente_ver: AGENT_VERSION, jobs }, { timeout: 30000 });
      if (!r.data || !r.data.ok) throw new Error('servidor nao confirmou o recebimento');
      log(`Enviados ${jobs.length} job(s) - OK`);
    }
    gravarEstado(lote[lote.length - 1].RecordId);
  }
}

loadCfg();
log(`Orion MPS Agent v${AGENT_VERSION} iniciado — servidor: ${CFG.serverUrl}`);
if (!CFG.clientKey) log('AVISO: clientKey vazia no config.json.');
// Executa uma vez e encerra: a repeticao fica por conta da tarefa agendada.
ciclo().catch(e => { log('Erro no ciclo: ' + (e && e.message ? e.message : e)); process.exitCode = 1; });
