// ORION MPS Server — router (prefixo /mps). Projeto separado do Orion Print.
// Fase 1: contabilidade por usuario via spooler do Windows.
// Endpoints: POST /mps/jobs, GET /mps/consumo, POST /mps/registrar-agente, GET /mps/ping.
const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');

const router = express.Router();
let db = null;
async function conectar() {
  if (db) return db;
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI nao configurada.');
  const cli = new MongoClient(uri); await cli.connect();
  db = cli.db('orion_mps');
  return db;
}
const col = async (n) => (await conectar()).collection(n);
const now = () => new Date().toISOString();

// POST /mps/registrar-agente — valida a chave do cliente (monitor_key do Orion Print) e registra o agente
router.post('/registrar-agente', async (req, res) => {
  try {
    const { clientKey, hostname, agente_ver } = req.body || {};
    if (!clientKey) return res.status(400).json({ error: 'Chave obrigatoria.' });
    const d = await (await conectar()).collection('mps_agentes');
    await d.updateOne({ clientKey }, { $set: { clientKey, hostname: hostname || '', agente_ver: agente_ver || '', ultimo_contato: now() }, $setOnInsert: { created_at: now() } }, { upsert: true });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /mps/jobs — recebe os jobs do agente (lote)
// body: { clientKey, hostname, agente_ver, jobs: [ { usuario, documento, impressora, paginas, paginas_pb, paginas_cor, contador, data, hora } ] }
router.post('/jobs', async (req, res) => {
  try {
    const { clientKey, hostname, agente_ver, jobs } = req.body || {};
    if (!clientKey) return res.status(401).json({ error: 'Chave ausente.' });
    if (!Array.isArray(jobs) || !jobs.length) return res.status(400).json({ error: 'Nenhum job enviado.' });
    const c = await col('mps_jobs');
    const docs = jobs.map(j => ({
      clientKey, hostname: hostname || '', agente_ver: agente_ver || '',
      usuario: String(j.usuario || '').trim(),
      documento: String(j.documento || '').trim(),
      impressora: String(j.impressora || '').trim(),
      paginas: Number(j.paginas || 0) || 0,
      paginas_pb: Number(j.paginas_pb || 0) || 0,
      paginas_cor: Number(j.paginas_cor || 0) || 0,
      contador: Number(j.contador || 0) || 0,
      data: j.data || '', hora: j.hora || '',
      created_at: now()
    }));
    await c.insertMany(docs);
    res.json({ ok: true, recebidos: docs.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /mps/consumo?clientKey=...&de=YYYY-MM-DD&ate=YYYY-MM-DD
router.get('/consumo', async (req, res) => {
  try {
    const { clientKey, de, ate } = req.query;
    const f = {};
    if (clientKey) f.clientKey = String(clientKey);
    if (de || ate) { f.data = {}; if (de) f.data.$gte = String(de); if (ate) f.data.$lte = String(ate); }
    const c = await col('mps_jobs');
    const l = await c.find(f).toArray();
    const porUsuario = {}, porImpressora = {};
    let total = 0, pb = 0, cor = 0;
    for (const j of l) {
      const u = j.usuario || '(sem usuario)';
      porUsuario[u] = porUsuario[u] || { paginas: 0, pb: 0, cor: 0, jobs: 0 };
      porUsuario[u].paginas += j.paginas; porUsuario[u].pb += j.paginas_pb; porUsuario[u].cor += j.paginas_cor; porUsuario[u].jobs++;
      const m = j.impressora || '(sem impressora)';
      porImpressora[m] = porImpressora[m] || { paginas: 0, pb: 0, cor: 0, jobs: 0 };
      porImpressora[m].paginas += j.paginas; porImpressora[m].pb += j.paginas_pb; porImpressora[m].cor += j.paginas_cor; porImpressora[m].jobs++;
      total += j.paginas; pb += j.paginas_pb; cor += j.paginas_cor;
    }
    res.json({ total, pb, cor, jobs: l.length, porUsuario, porImpressora });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /mps/nativo
router.post('/nativo', async (req, res) => {
  try {
    const { clientKey, fabricante, modelo, numero_serie, localizacao, ip, data, usuarios } = req.body || {};
    if (!clientKey) return res.status(401).json({ error: 'Chave ausente.' });
    if (!numero_serie) return res.status(400).json({ error: 'numero_serie obrigatorio.' });
    if (!Array.isArray(usuarios) || !usuarios.length) return res.status(400).json({ error: 'Nenhum usuario enviado.' });
    const db = await conectar();
    const cNat = db.collection('mps_nativo');
    const cIp = db.collection('mps_ip_hist');
    const agora = now();
    const docs = usuarios.map(u => ({
      clientKey,
      fabricante: String(fabricante || '').trim(),
      modelo: String(modelo || '').trim(),
      numero_serie: String(numero_serie).trim(),
      localizacao: String(localizacao || '').trim(),
      ip: String(ip || '').trim(),
      data: String(data || '').slice(0, 10),
      usuario_id: String(u.id || '').trim(),
      usuario_nome: String(u.nome || '').trim(),
      impressoes: Number(u.impressoes || 0) || 0,
      copias: Number(u.copias || 0) || 0,
      digitalizacoes: Number(u.digitalizacoes || 0) || 0,
      limite_impressoes_pb: Number(u.limite_impressoes_pb || 0) || 0,
      limite_impressoes_cor: Number(u.limite_impressoes_cor || 0) || 0,
      limite_copias_pb: Number(u.limite_copias_pb || 0) || 0,
      limite_copias_cor: Number(u.limite_copias_cor || 0) || 0,
      limite_digitalizacoes: Number(u.limite_digitalizacoes || 0) || 0,
      limite_impressoes: Number(u.limite_impressoes || 0) || 0,
      limite_copias: Number(u.limite_copias || 0) || 0,
      limite_digitalizacoes: Number(u.limite_digitalizacoes || 0) || 0,
      usado_impressoes: Number(u.usado_impressoes || 0) || 0,
      usado_copias: Number(u.usado_copias || 0) || 0,
      usado_digitalizacoes: Number(u.usado_digitalizacoes || 0) || 0,
      restante_impressoes: Number(u.restante_impressoes || 0) || 0,
      restante_copias: Number(u.restante_copias || 0) || 0,
      restante_digitalizacoes: Number(u.restante_digitalizacoes || 0) || 0,
      created_at: agora
    }));
    await cNat.insertMany(docs);
    if (ip) {
      const ult = await cIp.find({ numero_serie: String(numero_serie).trim(), clientKey }).sort({ visto_em: -1 }).limit(1).toArray();
      const ipAtual = ult && ult[0] ? ult[0].ip : '';
      if (ipAtual !== String(ip).trim()) {
        await cIp.insertOne({ clientKey, numero_serie: String(numero_serie).trim(), ip: String(ip).trim(), visto_em: agora });
      }
    }
    res.json({ ok: true, recebidos: docs.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /mps/nativo
router.get('/nativo', async (req, res) => {
  try {
    const { clientKey, de, ate, numero_serie } = req.query;
    const f = {};
    if (clientKey) f.clientKey = String(clientKey);
    if (numero_serie) f.numero_serie = String(numero_serie);
    if (de || ate) { f.data = {}; if (de) f.data.$gte = String(de); if (ate) f.data.$lte = String(ate); }
    const db = await conectar();
    const l = await db.collection('mps_nativo').find(f).toArray();
    const porUsuario = {};
    for (const j of l) {
      const k = (j.usuario_nome || j.usuario_id || '(sem usuario)') + '|' + j.numero_serie;
      porUsuario[k] = porUsuario[k] || {
        usuario: j.usuario_nome || j.usuario_id || '(sem usuario)',
        usuario_id: j.usuario_id || '',
        numero_serie: j.numero_serie || '',
        modelo: j.modelo || '',
        localizacao: j.localizacao || '',
        ip: j.ip || '',
        data: j.data || '',
        impressoes: 0, copias: 0, digitalizacoes: 0,
        limite_impressoes_pb: 0, limite_impressoes_cor: 0, limite_copias_pb: 0, limite_copias_cor: 0, limite_digitalizacoes: 0,
        restante_impressoes: 0, restante_copias: 0, restante_digitalizacoes: 0
      };
      const o = porUsuario[k];
      o.impressoes += j.impressoes; o.copias += j.copias; o.digitalizacoes += j.digitalizacoes;
      o.limite_impressoes_pb = Math.max(o.limite_impressoes_pb, j.limite_impressoes_pb || 0);
      o.limite_impressoes_cor = Math.max(o.limite_impressoes_cor, j.limite_impressoes_cor || 0);
      o.limite_copias_pb = Math.max(o.limite_copias_pb, j.limite_copias_pb || 0);
      o.limite_copias_cor = Math.max(o.limite_copias_cor, j.limite_copias_cor || 0);
      o.limite_digitalizacoes = Math.max(o.limite_digitalizacoes, j.limite_digitalizacoes || 0);
      o.limite_impressoes = Math.max(o.limite_impressoes, j.limite_impressoes);
      o.limite_copias = Math.max(o.limite_copias, j.limite_copias);
      o.limite_digitalizacoes = Math.max(o.limite_digitalizacoes, j.limite_digitalizacoes);
      o.restante_impressoes = j.restante_impressoes;
      o.restante_copias = j.restante_copias;
      o.restante_digitalizacoes = j.restante_digitalizacoes;
    }
    // Calcula os totais (PB + Cor) para o Accounting
    for (const k in porUsuario) {
      const o = porUsuario[k];
      o.limite_impressoes = (o.limite_impressoes_pb || 0) + (o.limite_impressoes_cor || 0);
      o.limite_copias = (o.limite_copias_pb || 0) + (o.limite_copias_cor || 0);
      o.limite_impressoes_total = o.limite_impressoes;
    }
    // Le o mapa de usuarios (Windows -> ID XSA) do arquivo mapa_usuarios.json, se existir
    let mapaUsuarios = {};
    try {
      const mp = require('path').join(__dirname, 'mapa_usuarios.json');
      if (require('fs').existsSync(mp)) mapaUsuarios = JSON.parse(require('fs').readFileSync(mp, 'utf8'));
    } catch (e) { mapaUsuarios = {}; }
    const ipHist = {};
    if (numero_serie) {
      const h = await db.collection('mps_ip_hist').find({ numero_serie: String(numero_serie) }).sort({ visto_em: 1 }).toArray();
      ipHist[numero_serie] = h.map(x => ({ ip: x.ip, visto_em: x.visto_em }));
    }
    res.json({ total: l.length, porUsuario: Object.values(porUsuario), ipHist, mapaUsuarios });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/ping', (req, res) => res.json({ ok: true, timestamp: now() }));

module.exports = router;