// Acrescenta uma linha ao PROGRESSO.md a cada envio feito pelo publicar.bat.
// Uso: node registrar-progresso.js "mensagem do envio"
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const msg = (process.argv.slice(2).join(' ') || 'Alteracao').replace(/\s+/g, ' ').trim();
const arq = path.join(__dirname, 'PROGRESSO.md');
const incluir = f => f === 'server.js' || f.startsWith('public/') || f === 'orion-agente/agent.js' || f === 'orion-agente/package.json';

let linhas = [];
try { linhas = execSync('git status --porcelain', { cwd: __dirname, encoding: 'utf8' }).split('\n').filter(Boolean); } catch (e) {}
const arqs = linhas
  .map(l => ({ st: l.slice(0, 2), f: l.slice(3).replace(/^"|"$/g, '').replace(/\\/g, '/') }))
  .filter(x => !x.st.includes('D') && incluir(x.f))
  .map(x => x.f);
if (!arqs.length) { console.log('Registro: nenhum arquivo alterado para registrar.'); process.exit(0); }

const d = new Date(), p = n => String(n).padStart(2, '0');
const data = `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
const cab = '## Registro automático de envios (gerado pelo publicar.bat)';
let txt = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8') : '# Orion AT — Registro de Progresso\n';
if (!txt.includes(cab)) txt = txt.replace(/\s*$/, '\n\n') + cab + '\n_Cada envio feito pelo `publicar.bat` acrescenta uma linha aqui._\n\n';
const L = txt.split('\n');
const i = L.findIndex(l => l.startsWith(cab));
let fim = L.length;
for (let k = i + 1; k < L.length; k++) if (L[k].startsWith('## ')) { fim = k; break; }
while (fim > i + 1 && L[fim - 1].trim() === '') fim--;
L.splice(fim, 0, `- ${data} — ${msg} — arquivos: ${arqs.join(', ')}`);
fs.writeFileSync(arq, L.join('\n').replace(/\s*$/, '\n'), 'utf8');
console.log(`Registro: PROGRESSO.md atualizado (${arqs.length} arquivo(s)).`);
