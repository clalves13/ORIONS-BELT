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
let CFG = { serverUrl: 'https://orions-belt-bcpq.onrender.com', clientKey: '', intervalo_xsa_min: 1440 };

function log(m) { const l = `[${new Date().toLocaleString('pt-BR')}] ${m}`; console.log(l); try { fs.appendFileSync(LOG_PATH, l + '\n'); } catch (e) {} }
function loadCfg() { if (!fs.existsSync(CFG_PATH)) return; try { CFG = Object.assign(CFG, JSON.parse(fs.readFileSync(CFG_PATH, 'utf8'))); } catch (e) { log('config invalida: ' + e.message); } }

const STATE_PATH = path.join(BASE_DIR, 'mps-state.json');
const XSA_STATE_PATH = path.join(BASE_DIR, 'mps-xsa-state.json');
function lerXsaEstado() { try { return Number(JSON.parse(fs.readFileSync(XSA_STATE_PATH, 'utf8')).ultimo) || 0; } catch (e) { return 0; } }
function gravarXsaEstado(ts) { fs.writeFileSync(XSA_STATE_PATH, JSON.stringify({ ultimo: ts })); }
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

// ===== XSA (contabilizacao nativa Xerox) =====
function _xsaSplit(line) {
  const sep = line.indexOf(';') >= 0 ? ';' : ',';
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { q = !q; continue; }
    if (c === sep && !q) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out.map(x => x.trim());
}
function _xsaParseV2(csv) {
  const linhas = csv.split(/\r?\n/).filter(l => l.trim());
  if (linhas.length < 2) return { usuarios: [], cabecalho: [] };
  const cab = _xsaSplit(linhas[0]);
  const norm = x => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const h = cab.map(norm);
  const idx = (nomes) => { for (const n of nomes) { const i = h.findIndex(x => x.includes(n)); if (i >= 0) return i; } return -1; };
  const iNome = idx(['nome da tela', 'nome', 'name']);
  const iId = idx(['nome do usuario', 'id do usuario', 'user id']);
  const iCopCor = idx(['limite de copia em cores', 'copia em cores']);
  const iCopPb = idx(['limite de copia pb', 'copia pb']);
  const iImpCor = idx(['limite de impressoes em cores', 'impressoes em cores', 'impressao em cores']);
  const iImpPb = idx(['limite de impressao pb', 'limite de impressoes pb', 'impressao pb']);
  const iDig = idx(['imagens de rede enviadas', 'digitaliz', 'scan']);
  const semLimite = v => { const n = Number(String(v || '').replace(/\D/g, '')) || 0; return n >= 16000000 ? 0 : n; };
  const usuarios = [];
  for (let k = 1; k < linhas.length; k++) {
    const c = _xsaSplit(linhas[k]);
    if (!c.length) continue;
    const nome = iNome >= 0 ? c[iNome] : '';
    const id = iId >= 0 ? c[iId] : '';
    if (!nome && !id) continue;
    usuarios.push({
      id: id || '', nome: nome || id || '',
      impressoes: 0, copias: 0, digitalizacoes: 0,
      limite_impressoes_pb: iImpPb >= 0 ? semLimite(c[iImpPb]) : 0,
      limite_impressoes_cor: iImpCor >= 0 ? semLimite(c[iImpCor]) : 0,
      limite_copias_pb: iCopPb >= 0 ? semLimite(c[iCopPb]) : 0,
      limite_copias_cor: iCopCor >= 0 ? semLimite(c[iCopCor]) : 0,
      limite_digitalizacoes: iDig >= 0 ? semLimite(c[iDig]) : 0,
      usado_impressoes: 0, usado_copias: 0, usado_digitalizacoes: 0,
      restante_impressoes: 0, restante_copias: 0, restante_digitalizacoes: 0
    });
  }
  return { usuarios, cabecalho: cab };
}
async function lerXsa() {
  if (!Array.isArray(CFG.xsa) || !CFG.xsa.length) return;
  const agora = Date.now();
  const ultimo = lerXsaEstado();
  const intervalo = (CFG.intervalo_xsa_min || 1440) * 60 * 1000;
  if (ultimo && (agora - ultimo) < intervalo) { log('XSA: dentro do intervalo (' + Math.round((agora - ultimo)/60000) + ' min desde o ultimo); pulando.'); return; }
  for (const imp of CFG.xsa) {
    try {
      const base = 'http://' + imp.ip;
      const login = await axios.post(base + '/index.html', 'user=' + encodeURIComponent(imp.admin_user || 'admin') + '&pass=' + encodeURIComponent(imp.admin_pass || '1111') + '&login=1', { timeout: 20000, maxRedirects: 5, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      const cookie = (login.headers['set-cookie'] || []).join('; ');
      const csvRes = await axios.get(base + '/xsa/export.csv', { timeout: 30000, headers: { Cookie: cookie } });
      const csv = typeof csvRes.data === 'string' ? csvRes.data : '';
      const { usuarios, cabecalho } = _xsaParseV2(csv);
      if (!usuarios.length) { log('XSA ' + imp.numero_serie + ': CSV sem usuarios (cabecalho: ' + cabecalho.join(' | ') + ')'); continue; }
      const hoje = new Date().toISOString().slice(0, 10);
      const payload = { clientKey: CFG.clientKey, fabricante: 'xerox', modelo: imp.modelo || '', numero_serie: imp.numero_serie || '', localizacao: imp.localizacao || '', ip: imp.ip || '', data: hoje, usuarios };
      const r = await axios.post(CFG.serverUrl.replace(/\/+$/, '') + '/mps/nativo', payload, { timeout: 30000 });
      log('XSA ' + imp.numero_serie + ': ' + usuarios.length + ' usuario(s) enviado(s) - ' + (r.data && r.data.ok ? 'OK' : 'resposta'));
    } catch (e) { log('XSA ' + (imp.numero_serie || '?') + ' erro: ' + (e && e.message ? e.message : e)); }
  }
  gravarXsaEstado(Date.now());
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
  await lerXsa();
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
