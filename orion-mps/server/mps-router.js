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

router.get('/ping', (req, res) => res.json({ ok: true, timestamp: now() }));

module.exports = router;