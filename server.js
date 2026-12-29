const express = require('express');
const mpsRouter = require('./orion-mps/server/mps-router');
const multer  = require('multer');
const cloudinary = require('cloudinary').v2;
const streamifier = require('streamifier');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { MongoClient, ObjectId } = require('mongodb');
const MongoStore = require('connect-mongo');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 3000;

// Rate limiting simples para rotas públicas (sem dependência externa)
const _rlMap = new Map();
function rateLimit(maxReqs, windowMs) {
  return (req, res, next) => {
    const key = req.ip || req.headers['x-forwarded-for'] || 'unknown';
    const now = Date.now();
    const entry = _rlMap.get(key) || { count:0, start:now };
    if (now - entry.start > windowMs) { entry.count=1; entry.start=now; }
    else entry.count++;
    _rlMap.set(key, entry);
    if (entry.count > maxReqs) return res.status(429).json({ error:'Muitas requisições. Tente novamente em instantes.' });
    next();
  };
}
const rlPortal  = rateLimit(60,  60*1000);  // 60 req/min por IP (portal)
const rlAgente  = rateLimit(10,  60*1000);  // 10 req/min por IP (agente/telemetria)
const rlLogin   = rateLimit(10,  5*60*1000); // 10 tentativas de login a cada 5 min
// Ã¢â€â‚¬Ã¢â€â‚¬ Cloudinary Ã¢â€â‚¬Ã¢â€â‚¬
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:     process.env.CLOUDINARY_API_KEY,
  api_secret:  process.env.CLOUDINARY_API_SECRET,
});
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
const uploadExe = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } }); // 100MB para o OrionAgente.exe

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) { console.error('Ã¢ÂÅ’ Variável MONGO_URI não configurada.'); process.exit(1); }
const MASTER_HASH = bcrypt.hashSync(process.env.MASTER_PASSWORD || 'trocar_esta_senha', 10);
if (!process.env.MASTER_PASSWORD) console.warn('Ã¢Å¡Â Ã¯Â¸Â  MASTER_PASSWORD não configurada Ã¢â‚¬â€ defina nas variáveis de ambiente.');

let db;
const TENANT_PADRAO = 'default'; // primeiro tenant (sua própria empresa). Novos tenants (clientes do produto) ganham outro _id.
async function connectDB() {
  const client = new MongoClient(MONGO_URI);
  await client.connect();
  db = client.db('orion_at');
  console.log('MongoDB conectado!');
  // Garante que sempre existe o tenant padrão, mesmo em bancos que já existiam antes do multi-tenant.
  await db.collection('tenants').updateOne(
    { _id: TENANT_PADRAO },
    { $setOnInsert: { nome: 'Orion (empresa própria)', ativo: 1, created_at: new Date().toISOString() } },
    { upsert: true }
  );
  // Seed admin apenas se não existir nenhum usuário no sistema
  const totalUsers = await db.collection('users').countDocuments();
  if (totalUsers === 0) {
    const adminPass = process.env.ADMIN_PASSWORD || 'admin123';
    await db.collection('users').insertOne({
      login:'admin', nome:'Administrador',
      senha_hash: bcrypt.hashSync(adminPass,10),
      role:'admin', isMaster:false, ativo:1, tenant_id: TENANT_PADRAO, created_at: new Date().toISOString()
    });
    console.log('Usuário admin criado (primeiro acesso).');
  }
  // OS counter
  await db.collection('counter').updateOne({ _id:'os' }, { $setOnInsert:{ valor:0 } }, { upsert:true });
}

// CORS para permitir cookies
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.header('Access-Control-Allow-Credentials', 'true');
  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});
app.use(express.json({ limit:'50mb' }));
app.use(express.urlencoded({ extended:true }));
app.set('trust proxy', 1);
app.use(session({
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  rolling: true, // renova o prazo a cada uso: só expira após 24h SEM atividade
  store: MongoStore.create({ mongoUrl: MONGO_URI, dbName:'orion_at', collectionName:'sessions', ttl: 24*60*60, touchAfter: 15*60 }),
  cookie: { maxAge: 24*60*60*1000, secure: false, sameSite: 'lax' }
}));
// Contexto do tenant do usuário logado (usado pelo isolamento acima)
app.use((req,res,next)=>{ const u=req.session&&req.session.user; if(!u) return next(); _als.run({ tid: u.tenant_id || TENANT_PADRAO }, next); });
app.use('/dados', express.static(path.join(__dirname,'public','dados'),{maxAge:'1h'}));
app.use(express.static(path.join(__dirname,'public')));

const uid = () => new ObjectId().toString();
const now = () => new Date().toISOString();
// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ ISOLAMENTO POR EMPRESA (tenant) EM TODAS AS COLEÃâ€¡Ãâ€¢ES Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// Liga com a variável de ambiente TENANT_ISOLATION=1. Desligada (padrão) o comportamento é o de sempre.
// Ligada, toda chamada col('x') feita DURANTE uma requisição de usuário logado passa a:
//  - filtrar leituras/alterações/exclusões pelo tenant do usuário;
//  - carimbar o tenant em toda escrita nova.
// O tenant padrão (sua empresa) continua enxergando também os documentos antigos, que ainda não têm tenant_id.
// Rotas sem sessão (agente de monitoramento, tarefas em segundo plano) não mudam.
const { AsyncLocalStorage } = require('async_hooks');
const _als = new AsyncLocalStorage();
const ISOLAR_TENANT = process.env.TENANT_ISOLATION === '1';
const SEM_ISOLAMENTO = new Set(['tenants','counter','sessions']);
function _escopoTenant(c, tid) {
  const f = (x={}) => tid === TENANT_PADRAO
    ? { $and: [x, { $or: [{ tenant_id: TENANT_PADRAO }, { tenant_id: { $exists: false } }] }] }
    : { ...x, tenant_id: tid };
  const m = {
    find:(x,...r)=>c.find(f(x),...r), findOne:(x,...r)=>c.findOne(f(x),...r),
    countDocuments:(x,...r)=>c.countDocuments(f(x),...r),
    updateOne:(x,u,...r)=>c.updateOne(f(x),u,...r), updateMany:(x,u,...r)=>c.updateMany(f(x),u,...r),
    deleteOne:(x,...r)=>c.deleteOne(f(x),...r), deleteMany:(x,...r)=>c.deleteMany(f(x),...r),
    replaceOne:(x,d,...r)=>c.replaceOne(f(x),{...d,tenant_id:tid},...r),
    findOneAndUpdate:(x,u,...r)=>c.findOneAndUpdate(f(x),u,...r), findOneAndDelete:(x,...r)=>c.findOneAndDelete(f(x),...r),
    distinct:(k,x,...r)=>c.distinct(k,f(x),...r),
    insertOne:(d,...r)=>c.insertOne({...d,tenant_id:tid},...r),
    insertMany:(ds,...r)=>c.insertMany(ds.map(d=>({...d,tenant_id:tid})),...r),
    aggregate:(p=[],...r)=>c.aggregate([{ $match: f({}) },...p],...r),
  };
  return new Proxy(c, { get:(t,k)=> k in m ? m[k] : (typeof t[k]==='function' ? t[k].bind(t) : t[k]) });
}
const col = (name) => {
  const c = db.collection(name);
  if (!ISOLAR_TENANT || SEM_ISOLAMENTO.has(name)) return c;
  const st = _als.getStore();
  return st ? _escopoTenant(c, st.tid) : c;
};

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ MULTI-TENANT Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// Em vez de adicionar `tenant_id` manualmente em cada uma das ~170 chamadas de
// col('...') espalhadas pelo arquivo (arriscado, fácil esquecer uma e vazar dado
// entre empresas), esse helper centraliza a regra: toda leitura filtra por
// tenant_id, toda escrita carimba com tenant_id automaticamente.
// Uso: troca `col('clientes')` por `tenantCol('clientes', req)` na rota.
// Rotas que ainda usam `col()` direto continuam funcionando normalmente
// (retrofit está sendo feito coleção por coleção, não tudo de uma vez).
function tenantCol(name, req) {
  const c = col(name);
  const tid = req?.session?.user?.tenant_id || TENANT_PADRAO;
  const comTenant = (filtro={}) => ({ ...filtro, tenant_id: tid });
  return {
    find:            (filtro={}, ...r) => c.find(comTenant(filtro), ...r),
    findOne:         (filtro={}, ...r) => c.findOne(comTenant(filtro), ...r),
    insertOne:       (doc={}, ...r)    => c.insertOne({ ...doc, tenant_id: tid }, ...r),
    insertMany:      (docs=[], ...r)   => c.insertMany(docs.map(d => ({ ...d, tenant_id: tid })), ...r),
    updateOne:       (filtro={}, upd, ...r) => c.updateOne(comTenant(filtro), upd, ...r),
    updateMany:      (filtro={}, upd, ...r) => c.updateMany(comTenant(filtro), upd, ...r),
    deleteOne:       (filtro={}, ...r) => c.deleteOne(comTenant(filtro), ...r),
    deleteMany:      (filtro={}, ...r) => c.deleteMany(comTenant(filtro), ...r),
    countDocuments:  (filtro={}, ...r) => c.countDocuments(comTenant(filtro), ...r),
    aggregate:       (pipeline=[], ...r) => c.aggregate([{ $match: { tenant_id: tid } }, ...pipeline], ...r),
    // Acesso Ã  coleção crua, para casos que precisem de algo fora do padrão acima Ã¢â‚¬â€
    // usar com cuidado, sem esse helper o isolamento por tenant não é automático.
    _raw: c,
  };
}
// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

function requireAuth(req,res,next){ if(req.session.user)return next(); res.status(401).json({error:'Não autenticado'}); }
function requireAdmin(req,res,next){ if(req.session.user&&(req.session.user.role==='admin'||req.session.user.isMaster))return next(); res.status(403).json({error:'Acesso negado'}); }
// Restrito ao usuário coringa "master" Ã¢â‚¬â€ nem admin comum passa. Usado no simulador
// do monitor, que é ferramenta interna de teste, não algo para clientes/equipe.
function requireMaster(req,res,next){ if(req.session.user&&req.session.user.isMaster)return next(); res.status(403).json({error:'Acesso negado'}); }


// PERFIS DE ACESSO
const PERFIS = {
  admin:          { label:'Administrador', modulos:['dashboard','os','lab','historico','estoque','supr-cli','clientes','tecnicos','usuarios','logistica'] },
  tecnico:        { label:'Técnico',       modulos:['dashboard','os','lab','historico','estoque','supr-cli','clientes'] },
  logistica:      { label:'LogÃ­stica',     modulos:['dashboard','logistica','clientes'] },
  rh:             { label:'RH',            modulos:['dashboard','tecnicos','usuarios'] },
  financeiro:     { label:'Financeiro',    modulos:['dashboard','os','historico','logistica'] },
  comercial:      { label:'Comercial',     modulos:['dashboard','os','historico','clientes'] },
  administrativo: { label:'Administrativo',modulos:['dashboard','os','lab','historico','estoque','supr-cli','clientes','logistica'] },
  // Perfil de demonstração: mostra os módulos operacionais (o "produto" em si), mas nunca:
  // usuários (gestão de acesso), financeiro (dinheiro real da empresa), técnicos (dados da equipe)
  // e contratos (valores de contrato/MRR real). Além disso, é 100% somente-leitura Ã¢â‚¬â€ ver middleware
  // bloqueiaEscritaDemo logo abaixo, que barra qualquer POST/PUT/DELETE para esse perfil no backend
  // (não depende só de esconder botão na tela, que poderia ser burlado chamando a API direto).
  demo:           { label:'Demonstração',  modulos:['dashboard','os','lab','historico','estoque','supr-cli','clientes','equipamentos','agenda','logistica','relatorios','notificacoes','financeiro'] },
};
app.get('/api/perfis', requireAuth, (req,res) => {
  res.json(Object.entries(PERFIS).map(([k,v])=>({value:k, label:v.label, modulos:v.modulos})));
});

// Bloqueia qualquer ação de escrita (criar/editar/excluir) para o perfil "demo", no backend Ã¢â‚¬â€
// garante que a restrição vale de verdade, mesmo que alguém tente chamar a API diretamente,
// não só quando usa a tela normal. Fica antes de todas as rotas de API.
function bloqueiaEscritaDemo(req,res,next){
  const u = req.session && req.session.user;
  if (u && u.perfil === 'demo' && req.method !== 'GET' && req.path !== '/logout') {
    return res.status(403).json({ error: 'Perfil de demonstração: somente visualização, sem permissão para criar, editar ou excluir.' });
  }
  next();
}
app.use('/api', bloqueiaEscritaDemo);

// AUTH
app.post('/api/login', rlLogin, async (req,res) => {
  try {
    const {login,senha} = req.body;
    // Master (coringa) Ã¢â‚¬â€ sempre funciona via variável de ambiente, nunca é apagado
    if (login==='master' && bcrypt.compareSync(senha||'', MASTER_HASH)) {
      req.session.user = {id:'master',login:'master',nome:'Master Admin',role:'admin',perfil:'admin',isMaster:true,tenant_id:TENANT_PADRAO};
      return res.json({ok:true,user:req.session.user});
    }
    // Todos os outros usuários (incluindo admin) Ã¢â‚¬â€ consulta o banco
    const user = await col('users').findOne({login, ativo:1});
    if (!user||!bcrypt.compareSync(senha||'',user.senha_hash)) return res.status(401).json({error:'Usuário ou senha incorretos'});
    await col('users').updateOne({_id:user._id},{$set:{ultimo_acesso:now()}});
    req.session.user = {id:user._id.toString(),login:user.login,nome:user.nome,role:user.role,perfil:user.perfil||user.role,isMaster:!!user.isMaster,tenant_id:user.tenant_id||TENANT_PADRAO};
    res.json({ok:true,user:req.session.user});
  } catch(e){res.status(500).json({error:e.message});}
});
app.post('/api/logout',(req,res)=>{req.session.destroy();res.json({ok:true});});
app.get('/api/me',(req,res)=>{ if(!req.session.user)return res.status(401).json({error:'Não autenticado'}); res.json(req.session.user); });

// USERS
app.get('/api/users', requireAuth, requireAdmin, async (req,res) => {
  const u = await col('users').find().toArray();
  // Nunca expõe usuários coringas (dev/master) nem hash de senha
  res.json(u
    .filter(x=>x.login!=='dev'&&x.login!=='master')
    .map(x=>({id:x._id.toString(),login:x.login,nome:x.nome,role:x.role,perfil:x.perfil||x.role,ativo:x.ativo,email:x.email||'',wpp:x.wpp||'',ultimo_acesso:x.ultimo_acesso||''})));
});
app.post('/api/users', requireAuth, requireAdmin, async (req,res) => {
  try {
    const b=req.body;
    if(!b.nome||!b.login||!b.senha) return res.status(400).json({error:'Campos obrigatórios'});
    if(await col('users').findOne({login:b.login})) return res.status(400).json({error:'Login já existe'});
    await col('users').insertOne({
      login:b.login,nome:b.nome,senha_hash:bcrypt.hashSync(b.senha,10),
      role:b.role||'tecnico',perfil:b.perfil||b.role||'tecnico',
      ativo:b.ativo??1,email:b.email||'',wpp:b.wpp||'',created_at:now(),
      tenant_id: req.session.user.tenant_id || TENANT_PADRAO // herda do admin que está criando
    });
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.put('/api/users/:id', requireAuth, async (req,res) => {
  // Permite que o próprio usuário atualize senha_temp (recovery), admin atualiza tudo
  try {
    const b=req.body;
    const upd={};
    if(b.nome!==undefined) upd.nome=b.nome;
    if(b.login!==undefined) upd.login=b.login;
    if(b.role!==undefined) upd.role=b.role;
    if(b.perfil!==undefined) upd.perfil=b.perfil;
    if(b.ativo!==undefined) upd.ativo=b.ativo;
    if(b.email!==undefined) upd.email=b.email;
    if(b.wpp!==undefined) upd.wpp=b.wpp;
    if(b.senha) upd.senha_hash=bcrypt.hashSync(b.senha,10);
    if(b.senha_temp) upd.senha_hash=bcrypt.hashSync(b.senha_temp,10); // recovery
    await col('users').updateOne({_id:new ObjectId(req.params.id)},{$set:upd});
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.delete('/api/users/:id', requireAuth, requireAdmin, async (req,res) => {
  try {
    await col('users').deleteOne({_id:new ObjectId(req.params.id)});
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});

// TECNICOS
app.get('/api/tecnicos', requireAuth, async (req,res) => { const d=await col('tecnicos').find().sort({nome:1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
app.post('/api/tecnicos', requireAuth, async (req,res) => {
  try {
    const b=req.body;
    await col('tecnicos').insertOne({
      nome:b.nome,tel:b.tel||'',email:b.email||'',cpf:b.cpf||'',admissao:b.admissao||'',
      nivel:b.nivel||'Téc. Júnior',funcao:b.funcao||'Técnico de Campo',
      status:b.status||'Ativo',salario:+(b.salario||0),
      end:b.end||'',cidade:b.cidade||'',cep:b.cep||'',estado:b.estado||'',bairro:b.bairro||'',
      obs:b.obs||'',foto:b.foto||'',created_at:now()
    });
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.put('/api/tecnicos/:id', requireAuth, async (req,res) => {
  try {
    const b=req.body;
    await col('tecnicos').updateOne({_id:new ObjectId(req.params.id)},{$set:{
      nome:b.nome,tel:b.tel||'',email:b.email||'',cpf:b.cpf||'',admissao:b.admissao||'',
      nivel:b.nivel||'Téc. Júnior',funcao:b.funcao||'Técnico de Campo',
      status:b.status||'Ativo',salario:+(b.salario||0),
      end:b.end||'',cidade:b.cidade||'',cep:b.cep||'',estado:b.estado||'',bairro:b.bairro||'',
      obs:b.obs||'',foto:b.foto||''
    }});
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.delete('/api/tecnicos/:id', requireAuth, async (req,res) => { try{await col('tecnicos').deleteOne({_id:new ObjectId(req.params.id)}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// CLIENTES
app.get('/api/clientes', requireAuth, async (req,res) => { const d=await tenantCol('clientes', req).find().toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
// Campos fiscais e personalizados do cliente (tipo, CPF/CNPJ, IE, endereço completo, campos dinÃ¢micos)
const clienteExtra = b => ({
  tipo_pessoa: b.tipo_pessoa==='PF'?'PF':'PJ',
  doc: String(b.doc||'').replace(/\D/g,'').slice(0,14),
  razao_social: String(b.razao_social||'').trim().slice(0,160),
  ie: String(b.ie||'').trim().slice(0,30),
  end_numero: String(b.end_numero||'').trim().slice(0,20),
  bairro: String(b.bairro||'').trim().slice(0,80),
  complemento: String(b.complemento||'').trim().slice(0,80),
  campos_extras: (Array.isArray(b.campos_extras)?b.campos_extras:[]).slice(0,30).map(x=>({k:String((x&&x.k)||'').trim().slice(0,60),v:String((x&&x.v)||'').trim().slice(0,300)})).filter(x=>x.k)
});
app.post('/api/clientes', requireAuth, async (req,res) => { const b=req.body; await tenantCol('clientes', req).insertOne({nome:b.nome,end_logradouro:b.end||'',cidade:b.cidade||'',uf:b.uf||'',cep:b.cep||'',contato:b.contato||'',tel:b.tel||'',email:b.email||'',obs:b.obs||'',...clienteExtra(b),monitor_ativo:false,monitor_key_criada:now(),created_at:now()}); res.json({ok:true}); });
app.put('/api/clientes/:id', requireAuth, async (req,res) => { try{const b=req.body; await tenantCol('clientes', req).updateOne({_id:new ObjectId(req.params.id)},{$set:{nome:b.nome,end_logradouro:b.end||'',cidade:b.cidade||'',uf:b.uf||'',cep:b.cep||'',contato:b.contato||'',tel:b.tel||'',email:b.email||'',obs:b.obs||'',...clienteExtra(b)}}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/clientes/:id', requireAuth, async (req,res) => { try{await tenantCol('clientes', req).deleteOne({_id:new ObjectId(req.params.id)}); await tenantCol('equipamentos', req).deleteMany({cliente_id:req.params.id}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// EQUIPAMENTOS
// Migração: converte OS com num numérico para formato OS-YYYY-NNNN
app.post('/api/admin/migrar-os-num', requireAuth, requireAdmin, async (req,res) => {
  try {
    const ordens = await tenantCol('ordens', req).find().toArray();
    let corrigidas = 0;
    for (const o of ordens) {
      // Só corrige se o num for número puro (ex: 4) ou string numérica
      if (typeof o.num === 'number' || (typeof o.num === 'string' && /^\d+$/.test(o.num.trim()))) {
        const n = parseInt(o.num);
        // Pega o ano da data de abertura ou ano atual
        const ano = o.data_ab ? o.data_ab.slice(0,4) : new Date().getFullYear();
        const novoNum = `OS-${ano}-${String(n).padStart(4,'0')}`;
        await tenantCol('ordens', req).updateOne({_id:o._id}, {$set:{num: novoNum}});
        // Atualiza também no histórico
        await col('historico').updateMany({os_num: o.num}, {$set:{num: novoNum, os_num: novoNum}});
        corrigidas++;
      }
    }
    res.json({ok:true, total: ordens.length, corrigidas});
  } catch(e) { res.status(500).json({error:e.message}); }
});

app.get('/api/equipamentos', requireAuth, async (req,res) => { const d=await tenantCol('equipamentos', req).find().toArray(); const _mm=await eqMonitorMap(d); res.json(d.map(x=>({...x,id:x._id.toString(),monitor:_mm(x)}))); });
app.get('/api/equipamentos/cliente/:cid', requireAuth, async (req,res) => { const d=await tenantCol('equipamentos', req).find({cliente_id:req.params.cid}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ SITUAÃâ€¡ÃÆ’O DO EQUIPAMENTO: fluxo de movimentação e histórico Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// No cliente Ã¢â€ â€™ (baixa) Ã¢â€ â€™ DisponÃ­vel Ã¢â€ â€™ (revisão) Ã¢â€ â€™ Em estoque Ã¢â€ â€™ (instalação) Ã¢â€ â€™ No cliente
// Qualquer situação, exceto Baixado, pode ir para Em manutenção (laboratório) ou Baixado (Sucata/Descarte).
const EQ_FLUXO = {
  'No cliente':    ['DisponÃ­vel'],
  'DisponÃ­vel':    ['Em manutenção','Em estoque','Baixado'],
  'Em manutenção': ['DisponÃ­vel','Em estoque','Baixado'],
  'Em estoque':    ['No cliente','Em manutenção','Baixado'],
  'Baixado':       []
};
async function eqMoverImpl(ec, baixCol, usuario, id, b) {
  const eq = await ec.findOne({ _id:new ObjectId(id) });
  if (!eq) { const e=new Error('Equipamento não encontrado'); e.status=404; throw e; }
  const de = eq.localizacao_status || eq.status || 'No cliente', para = b.destino;
  if (!(EQ_FLUXO[de]||[]).includes(para)) { const e=new Error(`Movimentação não permitida: ${de} Ã¢â€ â€™ ${para||'?'}`); e.status=400; throw e; }
  const hoje = new Date().toISOString().slice(0,10);
  const set = { localizacao_status:para, status:para };
  if (para === 'No cliente') {
    if (!b.cliente_id) { const e=new Error('Informe o cliente para instalar o equipamento'); e.status=400; throw e; }
    set.cliente_id = b.cliente_id; set.data_inst = b.data || hoje;
  } else if (de === 'No cliente') { set.cliente_anterior_id = eq.cliente_id || ''; set.cliente_id = ''; }
  if (para === 'Baixado') {
    if (!['Sucata','Descarte'].includes(b.tipo_baixa)) { const e=new Error('Informe se a baixa é Sucata ou Descarte'); e.status=400; throw e; }
    await baixCol.insertOne({ data:hoje, nome:eq.nome||'', marca:eq.marca||'', modelo:eq.modelo||'', nserie:eq.nserie||'', contador_final:eq.contador||'', motivo:b.motivo||'', destino:b.tipo_baixa, os_id:'', lab_id:'', pecas_aproveitadas:'', obs:b.obs||'', equipamento_id:id, created_at:now() });
  }
  const mov = { data:now(), de, para, motivo:b.motivo||'', obs:b.obs||'', tipo_baixa:b.tipo_baixa||'', usuario:usuario||'', cliente_id:(set.cliente_id!==undefined?set.cliente_id:(eq.cliente_id||'')) };
  await ec.updateOne({ _id:new ObjectId(id) }, { $set:set, $push:{ movimentos:mov } });
  return { de, para };
}
app.post('/api/equipamentos/:id/mover', requireAuth, async (req,res) => {
  try { const u=req.session.user||{}; res.json({ ok:true, ...(await eqMoverImpl(tenantCol('equipamentos',req), col('eq_baixados'), u.nome||u.login, req.params.id, req.body||{})) }); }
  catch(e){ res.status(e.status||500).json({ error:e.message }); }
});
// Baixa do cliente: equipamentos voltam como DisponÃ­veis (aguardam revisão) e os contratos ativos são encerrados
app.post('/api/clientes/:id/baixar', requireAuth, async (req,res) => {
  try {
    const cid=req.params.id, b=req.body||{}, u=req.session.user||{}, ec=tenantCol('equipamentos',req);
    const eqs=await ec.find({ cliente_id:cid, $or:[{localizacao_status:'No cliente'},{localizacao_status:{$exists:false}}] }).toArray();
    for (const e of eqs) await eqMoverImpl(ec, col('eq_baixados'), u.nome||u.login, e._id.toString(), { destino:'DisponÃ­vel', motivo:b.motivo||'Baixa do cliente' });
    const r=await col('contratos').updateMany({ cliente_id:cid, status:{ $ne:'Encerrado' } }, { $set:{ status:'Encerrado', encerrado_em:now(), motivo_encerramento:b.motivo||'Baixa do cliente' } });
    await tenantCol('clientes',req).updateOne({ _id:new ObjectId(cid) }, { $set:{ status:'Inativo', data_baixa:now(), motivo_baixa:b.motivo||'' } });
    res.json({ ok:true, equipamentos:eqs.length, contratos:r.modifiedCount||0 });
  } catch(e){ res.status(500).json({ error:e.message }); }
});
// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ ENCERRAR CONTRATO: devolve SÃâ€œ os equipamentos desse contrato Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// Libera como "DisponÃ­vel" (aguardando revisão) os equipamentos do contrato que estão "No cliente".
// VÃ­nculo: itens[].equipamento_id; para contratos antigos (sem id), cai para o nÃ‚Âº de série dentro do mesmo cliente.
// Equipamento que também consta em OUTRO contrato ainda ativo do mesmo cliente é mantido no cliente.
async function ctLiberarEquipamentos(ec, ct, usuario, motivo) {
  const cid = String(ct.cliente_id || '');
  const norm = s => String(s || '').trim().toLowerCase();
  const chaves = c => {
    const itens = (Array.isArray(c.itens) && c.itens.length) ? c.itens : (c.serie ? [{ serie:c.serie }] : []);
    const ids = new Set(), series = new Set();
    itens.forEach(i => { if (i.equipamento_id) ids.add(String(i.equipamento_id)); else if (norm(i.serie)) series.add(norm(i.serie)); });
    return { ids, series, itens };
  };
  const meu = chaves(ct);
  const out = { liberados:[], mantidos:[], falhas:[], sem_vinculo:[] };
  if (!cid) return out;
  const doCliente = await ec.find({ cliente_id:cid }).toArray();
  const pertence = (k, e) => k.ids.has(String(e._id)) || (norm(e.nserie) && k.series.has(norm(e.nserie)));
  const outrosAtivos = (await col('contratos').find({ cliente_id:cid }).toArray())
    .filter(c => String(c._id) !== String(ct._id) && !['Encerrado','Cancelado'].includes(c.status)).map(chaves);
  const achadas = new Set();
  for (const e of doCliente) {
    if (!pertence(meu, e)) continue;
    achadas.add(String(e._id)); if (norm(e.nserie)) achadas.add('s:' + norm(e.nserie));
    const desc = { id:String(e._id), nome:e.nome || '', marca:e.marca || '', modelo:e.modelo || '', serie:e.nserie || '' };
    const st = e.localizacao_status || e.status || 'No cliente';
    if (st !== 'No cliente') continue; // já foi movido (manutenção, estoque, baixadoÃ¢â‚¬Â¦): não mexe
    if (outrosAtivos.some(k => pertence(k, e))) { out.mantidos.push(desc); continue; }
    try { await eqMoverImpl(ec, col('eq_baixados'), usuario, String(e._id), { destino:'DisponÃ­vel', motivo:motivo || 'Encerramento de contrato' }); out.liberados.push(desc); }
    catch (err) { out.falhas.push({ ...desc, erro:err.message }); }
  }
  meu.itens.forEach(i => {
    if (i.equipamento_id || !norm(i.serie) || achadas.has('s:' + norm(i.serie))) return; // só itens antigos (sem id) que não achamos no cadastro
    out.sem_vinculo.push({ marca:i.marca || '', modelo:i.modelo || '', serie:i.serie || '' });
  });
  return out;
}
app.post('/api/contratos/:id/encerrar', requireAuth, async (req,res) => {
  try {
    const b = req.body || {}, u = req.session.user || {};
    const ct = await col('contratos').findOne({ _id:new ObjectId(req.params.id) });
    if (!ct) return res.status(404).json({ error:'Contrato não encontrado.' });
    if (['Encerrado','Cancelado'].includes(ct.status)) return res.status(400).json({ error:'Este contrato já está ' + ct.status.toLowerCase() + '.' });
    const motivo = String(b.motivo || 'Encerramento de contrato').slice(0,200);
    const r = await ctLiberarEquipamentos(tenantCol('equipamentos', req), ct, u.nome || u.login, motivo);
    await col('contratos').updateOne({ _id:ct._id }, { $set:{ status:'Encerrado', encerrado_em:now(), motivo_encerramento:motivo } });
    res.json({ ok:true, ...r });
  } catch (e) { res.status(500).json({ error:e.message }); }
});
app.post('/api/equipamentos', requireAuth, async (req,res) => { const b=req.body; const r=await tenantCol('equipamentos', req).insertOne({cliente_id:b.clienteId,nome:b.nome,marca:b.marca||'',modelo:b.modelo||'',nserie:b.nserie||'',contador:b.contador||0,data_inst:b.dataInst||'',contrato_ate:b.contrato||'',localizacao:b.local||b.localizacao||'',localizacao_status:b.localizacao_status||b.status||'No cliente',status:b.localizacao_status||b.status||'No cliente',obs:b.obs||'',rendimento_nominal_pb:+(b.rendimento_nominal_pb||0),rendimento_nominal_cor:+(b.rendimento_nominal_cor||0),created_at:now()}); res.json({ok:true,id:r.insertedId.toString()}); });
app.put('/api/equipamentos/:id', requireAuth, async (req,res) => { try{const b=req.body; await tenantCol('equipamentos', req).updateOne({_id:new ObjectId(req.params.id)},{$set:{cliente_id:b.clienteId,nome:b.nome,marca:b.marca||'',modelo:b.modelo||'',nserie:b.nserie||'',contador:b.contador||0,data_inst:b.dataInst||'',contrato_ate:b.contrato||'',localizacao:b.local||b.localizacao||'',localizacao_status:b.localizacao_status||b.status||'No cliente',status:b.localizacao_status||b.status||'No cliente',obs:b.obs||''}}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/equipamentos/:id', requireAuth, async (req,res) => { try{await tenantCol('equipamentos', req).deleteOne({_id:new ObjectId(req.params.id)}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// ORDENS DE SERVICO (unifica atendimento)
app.get('/api/ordens', requireAuth, async (req,res) => { const d=await tenantCol('ordens', req).find().sort({data_ab:-1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
app.post('/api/ordens', requireAuth, async (req,res) => {
  try {
    const b=req.body;
    const ctr=await col('counter').findOneAndUpdate({_id:'os'},{$inc:{valor:1}},{returnDocument:'after',upsert:true});
    const num=`OS-${new Date().getFullYear()}-${String(ctr.valor).padStart(4,'0')}`;
    const total=(b.viag||0)+(b.alim||0)+(b.hosp||0)+(b.comb||0)+(b.ped||0)+(b.outros||0);
    const result=await tenantCol('ordens', req).insertOne({num,data_ab:b.dataAb,tecnico_id:b.tecnicoId||'',cliente_id:b.clienteId,contato:b.contato||'',tel:b.tel||'',end_logradouro:b.end||'',cep:b.cep||'',cidade:b.cidade||'',uf:b.uf||'',equip_id:b.equipId||'',modelo:b.modelo||'',nserie:b.nserie||'',contador:b.contador||'',defeito:b.defeito||'',procedimento:b.procedimento||'',pecas:b.pecas||'',obs:b.obs||'',data_chamado:b.dataChamado||'',data_atend:b.dataAtend||'',hora_chegada:b.horaChegada||'',hora_saida:b.horaSaida||'',viag:b.viag||0,alim:b.alim||0,hosp:b.hosp||0,comb:b.comb||0,ped:b.ped||0,outros:b.outros||0,total_os:total,status:'Aberta',tipo:b.tipo||'',sla_prazo:b.sla_prazo||'',sla_deadline:b.sla_deadline||null,origem:b.origem||'sistema',created_at:now()});
    const id=result.insertedId.toString();
    const cli=await tenantCol('clientes', req).findOne({_id:new ObjectId(b.clienteId)});
    const tec=b.tecnicoId?await col('tecnicos').findOne({_id:new ObjectId(b.tecnicoId)}):null;
    await col('historico').insertOne({tipo:'chamado',os_id:id,os_num:num,data:b.dataAb,cliente:cli?.nome||'',tecnico:tec?.nome||'',modelo:b.modelo||'',nserie:b.nserie||'',contador:b.contador||'',defeito:b.defeito||'',procedimento:'',pecas:'',status:'Aberta',created_at:now()});
    res.json({ok:true,num,id});
  }catch(e){res.status(500).json({error:e.message});}
});
app.put('/api/ordens/:id', requireAuth, async (req,res) => {
  try {
    const b=req.body;
    const old=await tenantCol('ordens', req).findOne({_id:new ObjectId(req.params.id)});
    const total=(b.viag||0)+(b.alim||0)+(b.hosp||0)+(b.comb||0)+(b.ped||0)+(b.outros||0);
    const cliSnap = b.clienteId ? await tenantCol('clientes', req).findOne({_id:new ObjectId(b.clienteId)}) : null;
    const tecSnap = b.tecnicoId ? await col('tecnicos').findOne({_id:new ObjectId(b.tecnicoId)}) : null;
    await tenantCol('ordens', req).updateOne({_id:new ObjectId(req.params.id)},{$set:{data_ab:b.dataAb,tecnico_id:b.tecnicoId||'',tecnico_nome:tecSnap?.nome||'',cliente_id:b.clienteId,cliente_nome:cliSnap?.nome||'',contato:b.contato||'',tel:b.tel||'',end_logradouro:b.end||'',cep:b.cep||'',cidade:b.cidade||'',uf:b.uf||'',equip_id:b.equipId||'',modelo:b.modelo||'',nserie:b.nserie||'',contador:b.contador||'',defeito:b.defeito||'',procedimento:b.procedimento||'',pecas:b.pecas||'',obs:b.obs||'',data_chamado:b.dataChamado||'',data_atend:b.dataAtend||'',hora_chegada:b.horaChegada||'',hora_saida:b.horaSaida||'',viag:b.viag||0,alim:b.alim||0,hosp:b.hosp||0,comb:b.comb||0,ped:b.ped||0,outros:b.outros||0,total_os:total,status:b.status||'Aberta',checklist:Array.isArray(b.checklist)?b.checklist:[],sig_tec:b.sig_tec||'',sig_cli:b.sig_cli||'',tipo:b.tipo||'',sla_prazo:b.sla_prazo||'',sla_deadline:b.sla_deadline||null,origem:b.origem||'sistema'}});
    if(old&&old.status!=='ConcluÃ­da'&&b.status==='ConcluÃ­da'){
      const os=await tenantCol('ordens', req).findOne({_id:new ObjectId(req.params.id)});
      const cli=await tenantCol('clientes', req).findOne({_id:new ObjectId(os.cliente_id)});
      const tec=os.tecnico_id?await col('tecnicos').findOne({_id:new ObjectId(os.tecnico_id)}):null;
      await col('historico').insertOne({tipo:'atendimento',os_id:os._id.toString(),num:os.num,os_num:os.num,cliente_id:os.cliente_id||'',tecnico_id:os.tecnico_id||'',equip_id:os.equip_id||'',data:b.dataAtend||b.dataAb||os.data_ab||'',data_atend:b.dataAtend||os.data_atend||'',data_ab:os.data_ab||'',cliente:cli?.nome||'',tecnico:tec?.nome||'',modelo:os.modelo||'',nserie:os.nserie||'',contador:os.contador||'',defeito:os.defeito||'',procedimento:b.procedimento||os.procedimento||'',pecas:b.pecas||os.pecas||'',status:'ConcluÃ­da',total_os:total,total:total,retrabalho:false,created_at:now()});
    }
    // Notifica portal do cliente em tempo real
    try { const _osUpd=await tenantCol('ordens', req).findOne({_id:new ObjectId(req.params.id)}); if(_osUpd?.cliente_id) notificarPortalCliente(_osUpd.cliente_id,'os_atualizada',{id:req.params.id,status:_osUpd.status,num:_osUpd.num,procedimento:_osUpd.procedimento||''}); } catch(_){}
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.delete('/api/ordens/:id', requireAuth, async (req,res) => { try{await tenantCol('ordens', req).deleteOne({_id:new ObjectId(req.params.id)}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// Histórico técnico de um equipamento (por nserie ou equip_id)
app.get('/api/historico-tecnico', requireAuth, async (req,res) => {
  try {
    const { nserie, equip_id, cliente_id } = req.query;
    let filter = {};
    if (nserie) filter.nserie = { $regex: nserie, $options: 'i' };
    else if (equip_id) filter.equip_id = equip_id;
    else if (cliente_id) filter.cliente_id = cliente_id;
    else return res.json([]);
    const ordens = await tenantCol('ordens', req).find(filter).sort({ data_ab: -1 }).toArray();
    const tecnicos = await col('tecnicos').find().toArray();
    res.json(ordens.map(o => ({
      id: o._id.toString(), num: o.num,
      data_ab: o.data_ab, data_atend: o.data_atend||'',
      status: o.status, tipo: o.tipo||'',
      defeito: o.defeito||'', procedimento: o.procedimento||'',
      pecas: o.pecas||'', obs: o.obs||'',
      tecnico_nome: tecnicos.find(t=>t._id.toString()===o.tecnico_id)?.nome||'Ã¢â‚¬â€',
      contador: o.contador||'', total_os: o.total_os||0,
      sla_prazo: o.sla_prazo||'', sla_deadline: o.sla_deadline||null,
    })));
  } catch(e) { res.status(500).json({error:e.message}); }
});


// LABORATÃâ€œRIO Ã¢â‚¬â€ BANCADA
app.get('/api/laboratorio', requireAuth, async (req,res) => { const d=await col('laboratorio').find().sort({data_entrada:-1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
app.post('/api/laboratorio', requireAuth, async (req,res) => {
  try {
    const b=req.body; const total=(b.gPecas||0)+(b.gSupr||0)+(b.gOutros||0);
    const r=await col('laboratorio').insertOne({data_entrada:b.dataEntrada,data_saida:b.dataSaida||'',tecnico_id:b.tecnicoId||'',os_id:b.osId||'',origem:b.origem||'campo',nome:b.nome,equipamento_id:b.equipamentoId||'',marca:b.marca||'',modelo:b.modelo||'',nserie:b.nserie||'',contador_entrada:b.contadorEntrada||'',contador_saida:b.contadorSaida||'',tipo_manutencao:b.tipoManutencao||'Corretiva',tempo_horas:b.tempoHoras||0,problemas:b.problemas||'',procedimento:b.procedimento||'',pecas_retiradas:b.pecasRetiradas||'',obs_retiradas:b.obsRetiradas||'',escopo:b.escopo||[],g_pecas:b.gPecas||0,g_supr:b.gSupr||0,g_outros:b.gOutros||0,total,checklist:b.checklist||[],status:b.status||'Em análise',status_final:b.statusFinal||'',obs:b.obs||'',created_at:now()});
    res.json({ok:true,id:r.insertedId.toString()});
  }catch(e){res.status(500).json({error:e.message});}
});
app.put('/api/laboratorio/:id', requireAuth, async (req,res) => {
  try {
    const b=req.body; const total=(b.gPecas||0)+(b.gSupr||0)+(b.gOutros||0);
    await col('laboratorio').updateOne({_id:new ObjectId(req.params.id)},{$set:{data_entrada:b.dataEntrada,data_saida:b.dataSaida||'',tecnico_id:b.tecnicoId||'',os_id:b.osId||'',origem:b.origem||'campo',nome:b.nome,equipamento_id:b.equipamentoId||'',marca:b.marca||'',modelo:b.modelo||'',nserie:b.nserie||'',contador_entrada:b.contadorEntrada||'',contador_saida:b.contadorSaida||'',tipo_manutencao:b.tipoManutencao||'Corretiva',tempo_horas:b.tempoHoras||0,problemas:b.problemas||'',procedimento:b.procedimento||'',pecas_retiradas:b.pecasRetiradas||'',obs_retiradas:b.obsRetiradas||'',escopo:b.escopo||[],g_pecas:b.gPecas||0,g_supr:b.gSupr||0,g_outros:b.gOutros||0,total,checklist:b.checklist||[],status:b.status||'Em análise',status_final:b.statusFinal||'',obs:b.obs||''}});
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.delete('/api/laboratorio/:id', requireAuth, async (req,res) => { try{await col('laboratorio').deleteOne({_id:new ObjectId(req.params.id)}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// LABORATÃâ€œRIO Ã¢â‚¬â€ PEDIDOS DE PEÃâ€¡AS
app.get('/api/pedidos-pecas', requireAuth, async (req,res) => { const d=await col('pedidos_pecas').find().sort({created_at:-1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
app.post('/api/pedidos-pecas', requireAuth, async (req,res) => {
  try {
    const b=req.body;
    const r=await col('pedidos_pecas').insertOne({lab_id:b.labId||'',os_id:b.osId||'',tecnico_id:b.tecnicoId||'',estoque_id:b.estoqueId||'',nome_peca:b.nomePeca||'',quantidade:+(b.quantidade||1),status:'Solicitado',obs:b.obs||'',created_at:now()});
    res.json({ok:true,id:r.insertedId.toString()});
  }catch(e){res.status(500).json({error:e.message});}
});
app.put('/api/pedidos-pecas/:id', requireAuth, async (req,res) => {
  try {
    const b=req.body; const pid=req.params.id;
    // Se confirmando uso Ã¢â€ â€™ dar baixa no estoque
    if(b.status==='Utilizado' && b.estoqueId) {
      const item=await col('estoque').findOne({_id:new ObjectId(b.estoqueId)});
      if(item) {
        const novaQtd=Math.max(0,(item.quantidade||0)-(b.quantidade||1));
        await col('estoque').updateOne({_id:new ObjectId(b.estoqueId)},{$set:{quantidade:novaQtd}});
        await col('estoque_movs').insertOne({estoque_id:b.estoqueId,tipo:'saida',quantidade:b.quantidade||1,motivo:`Pedido #${pid} Ã¢â‚¬â€ ${b.osId?'OS':'Lab'}`,data:now(),created_at:now()});
      }
    }
    await col('pedidos_pecas').updateOne({_id:new ObjectId(pid)},{$set:{status:b.status||'Solicitado',obs:b.obs||'',data_uso:b.status==='Utilizado'?now():''}});
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.delete('/api/pedidos-pecas/:id', requireAuth, async (req,res) => { try{await col('pedidos_pecas').deleteOne({_id:new ObjectId(req.params.id)});res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// LABORATÃâ€œRIO Ã¢â‚¬â€ EQUIPAMENTOS BAIXADOS
app.get('/api/eq-baixados', requireAuth, async (req,res) => { const d=await col('eq_baixados').find().sort({data:-1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
app.post('/api/eq-baixados', requireAuth, async (req,res) => {
  try {
    const b=req.body;
    const r=await col('eq_baixados').insertOne({data:b.data||'',nome:b.nome||'',equipamento_id:b.equipamentoId||'',marca:b.marca||'',modelo:b.modelo||'',nserie:b.nserie||'',contador_final:b.contadorFinal||'',motivo:b.motivo||'',destino:b.destino||'Descarte',os_id:b.osId||'',lab_id:b.labId||'',pecas_aproveitadas:b.pecasAproveitadas||'',obs:b.obs||'',created_at:now()});
    res.json({ok:true,id:r.insertedId.toString()});
  }catch(e){res.status(500).json({error:e.message});}
});
app.put('/api/eq-baixados/:id', requireAuth, async (req,res) => {
  try {
    const b=req.body;
    await col('eq_baixados').updateOne({_id:new ObjectId(req.params.id)},{$set:{data:b.data||'',nome:b.nome||'',equipamento_id:b.equipamentoId||'',marca:b.marca||'',modelo:b.modelo||'',nserie:b.nserie||'',contador_final:b.contadorFinal||'',motivo:b.motivo||'',destino:b.destino||'Descarte',os_id:b.osId||'',lab_id:b.labId||'',pecas_aproveitadas:b.pecasAproveitadas||'',obs:b.obs||''}});
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.delete('/api/eq-baixados/:id', requireAuth, async (req,res) => { try{await col('eq_baixados').deleteOne({_id:new ObjectId(req.params.id)});res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// HISTORICO
app.get('/api/historico', requireAuth, async (req,res) => { const d=await col('historico').find().sort({created_at:-1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });

// ESTOQUE
app.get('/api/estoque', requireAuth, async (req,res) => { const d=await col('estoque').find().sort({categoria:1,nome:1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
app.post('/api/estoque', requireAuth, async (req,res) => {
  try {
    const b=req.body;
    const r=await col('estoque').insertOne({nome:b.nome,categoria:b.categoria||'Peça',marca:b.marca||'',modelo_compat:b.modeloCompat||'',condicao:b.condicao||'Nova',testada:b.testada?1:0,quantidade:+(b.quantidade||0),quantidade_min:+(b.quantidadeMin||1),custo:+(b.custo||0),localizacao:b.localizacao||'',obs:b.obs||'',created_at:now()});
    const eid=r.insertedId.toString();
    if(+(b.quantidade||0)>0){
      await col('estoque_movs').insertOne({estoque_id:eid,nome_item:b.nome,tipo:'entrada',quantidade:+(b.quantidade||0),motivo:'Cadastro inicial',usuario:req.session.user?.nome||'',data:now().slice(0,10),obs:b.obs||'',created_at:now()});
    }
    res.json({ok:true,id:eid});
  }catch(e){res.status(500).json({error:e.message});}
});
app.put('/api/estoque/:id', requireAuth, async (req,res) => {
  try {
    const b=req.body;
    const old=await col('estoque').findOne({_id:new ObjectId(req.params.id)});
    await col('estoque').updateOne({_id:new ObjectId(req.params.id)},{$set:{nome:b.nome,categoria:b.categoria||'Peça',marca:b.marca||'',modelo_compat:b.modeloCompat||'',condicao:b.condicao||'Nova',testada:b.testada?1:0,quantidade:+(b.quantidade||0),quantidade_min:+(b.quantidadeMin||1),custo:+(b.custo||0),localizacao:b.localizacao||'',obs:b.obs||''}});
    // Registrar movimentação se quantidade mudou
    if(old && +(b.quantidade||0) !== +(old.quantidade||0)) {
      const diff = +(b.quantidade||0) - +(old.quantidade||0);
      await col('estoque_movs').insertOne({estoque_id:req.params.id,nome_item:b.nome,tipo:diff>0?'entrada':'saida',quantidade:Math.abs(diff),motivo:b.motivo_mov||'Ajuste manual',usuario:req.session.user?.nome||'',data:now().slice(0,10),obs:b.obs_mov||'',created_at:now()});
    }
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.delete('/api/estoque/:id', requireAuth, async (req,res) => { try{await col('estoque').deleteOne({_id:new ObjectId(req.params.id)}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// ESTOQUE Ã¢â‚¬â€ MOVIMENTAÃâ€¡Ãâ€¢ES
app.get('/api/estoque-movs', requireAuth, async (req,res) => {
  try {
    const {estoque_id, limit=200} = req.query;
    const filter = estoque_id ? {estoque_id} : {};
    const d=await col('estoque_movs').find(filter).sort({created_at:-1}).limit(+limit).toArray();
    res.json(d.map(x=>({...x,id:x._id.toString()})));
  }catch(e){res.status(500).json({error:e.message});}
});
app.post('/api/estoque-movs', requireAuth, async (req,res) => {
  try {
    const b=req.body;
    const item=await col('estoque').findOne({_id:new ObjectId(b.estoqueId)});
    if(!item) return res.status(404).json({error:'Item não encontrado'});
    const qtd=+(b.quantidade||1);
    const tipo=b.tipo||'entrada';
    const delta = tipo==='entrada' ? qtd : -qtd;
    const novaQtd = Math.max(0, (item.quantidade||0)+delta);
    await col('estoque').updateOne({_id:new ObjectId(b.estoqueId)},{$set:{quantidade:novaQtd}});
    const r=await col('estoque_movs').insertOne({estoque_id:b.estoqueId,nome_item:item.nome,tipo,quantidade:qtd,motivo:b.motivo||'',usuario:req.session.user?.nome||'',data:b.data||now().slice(0,10),obs:b.obs||'',created_at:now()});
    res.json({ok:true,id:r.insertedId.toString(),nova_quantidade:novaQtd});
  }catch(e){res.status(500).json({error:e.message});}
});

// SUPRIMENTOS CLIENTE
// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ HISTÃâ€œRICO MENSAL SUPRIMENTOS Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
app.get('/api/estoque-supr/historico-mensal', requireAuth, async (req,res) => {
  try {
    const hist=await col('supr_hist_mensal').find().sort({ano:-1,mes:-1}).toArray();
    res.json(hist.map(x=>({...x,id:x._id.toString()})));
  } catch(e){res.status(500).json({error:e.message});}
});

app.post('/api/admin/arquivar-mes-supr', requireAuth, requireAdmin, async (req,res) => {
  try {
    const {ano,mes}=req.body;
    if(!ano||!mes) return res.status(400).json({error:'Informe ano e mes'});
    const prefixo=`${ano}-${String(mes).padStart(2,'0')}`;
    const movs=await col('supr_movs').find().toArray();
    const clientes=await tenantCol('clientes', req).find().toArray();
    const ITEMS=['toner_preto','toner_magenta','toner_ciano','toner_amarelo','grampos'];
    const normData=d=>{if(!d)return '';const s=String(d).trim();if(/^\d{4}-\d{2}/.test(s))return s.slice(0,7);if(/^\d{2}\/\d{2}\/\d{4}/.test(s)){const[dd,mm,yyyy]=s.split('/');return `${yyyy}-${mm}`;}return s.slice(0,7);};
    const tonerMap={};
    movs.filter(m=>m.tipo==='saida'&&normData(m.data)===prefixo).forEach(m=>{
      if(!tonerMap[m.cliente_id])tonerMap[m.cliente_id]={toner_preto:0,toner_magenta:0,toner_ciano:0,toner_amarelo:0,grampos:0};
      if(ITEMS.includes(m.item))tonerMap[m.cliente_id][m.item]+=(m.quantidade||1);
    });
    for(const[cid,dados]of Object.entries(tonerMap)){
      const cli=clientes.find(c=>c._id.toString()===cid);
      await col('supr_hist_mensal').updateOne({cliente_id:cid,ano:+ano,mes:+mes},{$set:{cliente_id:cid,cliente_nome:cli?.nome||'',ano:+ano,mes:+mes,prefixo,...dados,arquivado_em:now()}},{upsert:true});
    }
    res.json({ok:true,clientes_arquivados:Object.keys(tonerMap).length});
  } catch(e){res.status(500).json({error:e.message});}
});

app.get('/api/estoque-supr', requireAuth, async (req,res) => {
  const all=await col('supr_cli').find().toArray();
  const clientes=await tenantCol('clientes', req).find().toArray();
  const movs=await col('supr_movs').find().toArray();
  const ITEMS=['toner_preto','toner_magenta','toner_ciano','toner_amarelo','grampos'];
  // Recalcula saldo real pelas movimentações
  const saldos={};
  movs.forEach(m=>{
    if(!saldos[m.cliente_id])saldos[m.cliente_id]={toner_preto:0,toner_magenta:0,toner_ciano:0,toner_amarelo:0,grampos:0};
    const delta=m.tipo==='entrada'?+(m.quantidade||1):-(m.quantidade||1);
    if(ITEMS.includes(m.item))saldos[m.cliente_id][m.item]=(saldos[m.cliente_id][m.item]||0)+delta;
  });
  Object.values(saldos).forEach(s=>ITEMS.forEach(k=>{if(s[k]<0)s[k]=0;}));
  res.json(all.map(s=>{
    const sal=saldos[s.cliente_id]||{toner_preto:0,toner_magenta:0,toner_ciano:0,toner_amarelo:0,grampos:0};
    return{...s,...sal,id:s._id.toString(),cliente_nome:clientes.find(c=>c._id.toString()===s.cliente_id)?.nome||''};
  }));
});
// Trocas automáticas antigas não guardaram série/IP. Quando o modelo do texto bate com UMA única impressora do cliente
// no monitor, completa série e IP (dados que existem hoje; não inventa o que não existe, como contador na época).
async function suprCompletarTrocasAntigas(cid, movs) {
  const antigas = movs.filter(m => m.origem === 'agente_auto' && m.serie === undefined);
  if (!antigas.length) return;
  const imps = await col('monitor_impressoras').find({ cliente_id: cid, _sim: { $ne: true } }).toArray();
  for (const m of antigas) {
    const modelo = ((/\(([^;)]+)/.exec(m.obs || '') || [])[1] || '').trim();
    if (!modelo) continue;
    const achadas = imps.filter(i => String(i.descricao || '').split(';')[0].trim() === modelo);
    if (achadas.length === 1) { m.serie = String(achadas[0].serial || ''); m.ip = achadas[0].ip || ''; m.impressora = modelo; }
  }
}
app.get('/api/estoque-supr/:clienteId', requireAuth, async (req,res) => {
  let row=await col('supr_cli').findOne({cliente_id:req.params.clienteId});
  if(!row){await col('supr_cli').insertOne({cliente_id:req.params.clienteId,toner_preto:0,toner_magenta:0,toner_ciano:0,toner_amarelo:0,grampos:0}); row=await col('supr_cli').findOne({cliente_id:req.params.clienteId});}
  const mov=await col('supr_movs').find({cliente_id:req.params.clienteId}).sort({created_at:-1}).limit(50).toArray();
  await suprCompletarTrocasAntigas(req.params.clienteId, mov);
  res.json({estoque:{...row,id:row._id.toString()},movimentos:mov.map(x=>({...x,id:x._id.toString()}))});
});
app.post('/api/estoque-supr/:clienteId/movimento', requireAuth, async (req,res) => {
  try {
    const {tipo,item,quantidade,data,tecnicoId,obs}=req.body;
    const cid=req.params.clienteId;
    const valid=['toner_preto','toner_magenta','toner_ciano','toner_amarelo','grampos'];
    if(!valid.includes(item))return res.status(400).json({error:'Item inválido'});
    let row=await col('supr_cli').findOne({cliente_id:cid});
    if(!row){await col('supr_cli').insertOne({cliente_id:cid,toner_preto:0,toner_magenta:0,toner_ciano:0,toner_amarelo:0,grampos:0}); row=await col('supr_cli').findOne({cliente_id:cid});}
    const delta=tipo==='entrada'?+(quantidade||1):-(quantidade||1);
    const upd={};upd[item]=Math.max(0,(row[item]||0)+delta);
    await col('supr_cli').updateOne({cliente_id:cid},{$set:upd});
    const tec=tecnicoId?await col('tecnicos').findOne({_id:new ObjectId(tecnicoId)}):null;
    await col('supr_movs').insertOne({cliente_id:cid,tipo,item,quantidade:quantidade||1,data:data||new Date().toISOString().slice(0,10),tecnico_id:tecnicoId||'',tecnico_nome:tec?.nome||'',obs:obs||'',created_at:now()});
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});

app.delete('/api/estoque-supr/movimento/:id', requireAuth, async (req,res) => {
  try {
    await col('supr_movs').deleteOne({_id:new ObjectId(req.params.id)});
    res.json({ok:true});
  } catch(e){res.status(500).json({error:e.message});}
});

// DASHBOARD
app.get('/api/dashboard', requireAuth, async (req,res) => {
  try {
    const [atends,ordens,labs,tecnicos,clientes,suprCli,suprMovs]=await Promise.all([
      tenantCol('ordens', req).find().toArray(),
      tenantCol('ordens', req).find().toArray(),
      col('laboratorio').find().toArray(),
      col('tecnicos').find().toArray(),
      tenantCol('clientes', req).find().toArray(),
      col('supr_cli').find().toArray(),
      col('supr_movs').find().sort({created_at:-1}).toArray()
    ]);
    const total_os=ordens.length;
    const os_abertas=ordens.filter(o=>o.status==='Aberta'||o.status==='Em andamento').length;
    const os_concluidas=ordens.filter(o=>o.status==='ConcluÃ­da').length;
    const total_lab=labs.length;
    // Por tecnico
    const tmap={};
    ordens.forEach(o=>{const t=tecnicos.find(x=>x._id.toString()===o.tecnico_id);const n=t?.nome||'Sem técnico';tmap[n]=(tmap[n]||0)+1;});
    const por_tecnico=Object.entries(tmap).map(([nome,qtd])=>({nome,qtd})).sort((a,b)=>b.qtd-a.qtd);
    // Gastos por tecnico
    const gmap={};
    ordens.forEach(o=>{const t=tecnicos.find(x=>x._id.toString()===o.tecnico_id);const n=t?.nome||'Sem técnico';if(!gmap[n])gmap[n]=0;gmap[n]+=(o.viag||0)+(o.alim||0)+(o.hosp||0)+(o.comb||0)+(o.ped||0)+(o.outros||0);});
    const gastos_tecnico=Object.entries(gmap).map(([nome,total])=>({nome,total})).sort((a,b)=>b.total-a.total);
    // Gastos categorias
    const gastos={viag:0,alim:0,hosp:0,comb:0,ped:0,outros:0};
    ordens.forEach(o=>{gastos.viag+=o.viag||0;gastos.alim+=o.alim||0;gastos.hosp+=o.hosp||0;gastos.comb+=o.comb||0;gastos.ped+=o.ped||0;gastos.outros+=o.outros||0;});
    // Consumo de suprimentos Ã¢â‚¬â€ SEMPRE mês atual, independente do filtro de perÃ­odo do dashboard.
    // Motivo: esse card mostra "o que está sendo substituÃ­do agora nos clientes". Se seguisse o
    // filtro de perÃ­odo (que pode ser meses/anos), o total cresceria sem limite conforme a base
    // de dados aumenta, virando um número gigante e sem utilidade prática (ex.: "1.000.000 toners").
    const agora = new Date();
    const mesAtual = `${agora.getFullYear()}-${String(agora.getMonth()+1).padStart(2,'0')}`;
    const normData = d => {
      if (!d) return '';
      if (typeof d === 'object') return d.toISOString ? d.toISOString().slice(0,7) : '';
      const s = String(d).trim();
      if (/^\d{4}-\d{2}/.test(s)) return s.slice(0,7);
      if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) { const [dd,mm,yyyy]=s.split('/'); return `${yyyy}-${mm}`; }
      if (/^\d{2}\/\d{2}\/\d{2}$/.test(s)) { const [dd,mm,yy]=s.split('/'); return `20${yy}-${mm}`; }
      return s.slice(0,7);
    };
    const tonerMap={};
    const debugMovs = suprMovs.filter(m=>m.tipo==='saida').slice(0,5).map(m=>({data:m.data, normada:normData(m.data), item:m.item}));
    suprMovs.filter(m=>m.tipo==='saida' && normData(m.data)===mesAtual).forEach(m=>{
      const c=clientes.find(x=>x._id.toString()===m.cliente_id);
      const nome=c?.nome||'Desconhecido';
      if(!tonerMap[nome])tonerMap[nome]={preto:0,magenta:0,ciano:0,amarelo:0,grampos:0,auto:0};
      if(m.origem==='agente_auto')tonerMap[nome].auto+=m.quantidade||1;
      if(m.item==='toner_preto')tonerMap[nome].preto+=m.quantidade||1;
      if(m.item==='toner_magenta')tonerMap[nome].magenta+=m.quantidade||1;
      if(m.item==='toner_ciano')tonerMap[nome].ciano+=m.quantidade||1;
      if(m.item==='toner_amarelo')tonerMap[nome].amarelo+=m.quantidade||1;
      if(m.item==='grampos')tonerMap[nome].grampos+=m.quantidade||1;
    });
    // Ranking: total por cliente, ordenado do maior para o menor, só os 4 primeiros.
    const consumo_toner = Object.entries(tonerMap)
      .map(([cliente,v]) => ({ cliente, ...v, total: v.preto+v.magenta+v.ciano+v.amarelo+v.grampos }))
      .sort((a,b) => b.total - a.total)
      .slice(0,4);
    const debug_toner={mesAtual, total_clientes_no_mes: Object.keys(tonerMap).length, total_movs_saida:suprMovs.filter(m=>m.tipo==='saida').length, amostras:debugMovs};
    // Retrabalho
    const nsmap={};
    ordens.forEach(os=>{if(!os.nserie)return;if(!nsmap[os.nserie])nsmap[os.nserie]={nserie:os.nserie,modelo:os.modelo,qtd:0,ultimo:os.data_ab,cliente_id:os.cliente_id};nsmap[os.nserie].qtd++;if(os.data_ab>nsmap[os.nserie].ultimo)nsmap[os.nserie].ultimo=os.data_ab;});
    const retrabalho=Object.values(nsmap).filter(x=>x.qtd>1).sort((a,b)=>b.qtd-a.qtd).slice(0,10);
    // Gastos mensais (ultimos 6 meses)
    const meses={};
    ordens.forEach(o=>{
      if(!o.data_ab)return;
      const mes=o.data_ab.slice(0,7);
      if(!meses[mes])meses[mes]=0;
      meses[mes]+=(o.viag||0)+(o.alim||0)+(o.hosp||0)+(o.comb||0)+(o.ped||0)+(o.outros||0);
    });
    const gastos_mensais=Object.entries(meses).sort((a,b)=>a[0].localeCompare(b[0])).slice(-6).map(([mes,total])=>({mes,total}));
    res.json({total_os,total_atend:total_os,os_abertas,os_concluidas,total_lab,por_tecnico,gastos_tecnico,gastos,consumo_toner,debug_toner,retrabalho,gastos_mensais});
  }catch(e){res.status(500).json({error:e.message});}
});

// BACKUP
app.get('/api/backup', requireAuth, requireAdmin, async (req,res) => {
  try {
    const [users,tecnicos,clientes,equipamentos,ordens,laboratorio,logistica,historico,estoque,suprCli,suprMovs,estMovs,lancamentos,contratos,financeiro,agenda,veiculos,financeiroTitulos,financeiroConfig,financeiroFiscal,financeiroServicos,financeiroNotas,financeiroPedidos,financeiroFechamentos,financeiroContratosCfg,financeiroAuditoria,financeiroContas,financeiroExtrato,financeiroImportacoes,financeiroDreMap]=await Promise.all([
      col('users').find().toArray(),
      col('tecnicos').find().toArray(),
      tenantCol('clientes', req).find().toArray(),
      tenantCol('equipamentos', req).find().toArray(),
      tenantCol('ordens', req).find().toArray(),
      col('laboratorio').find().toArray(),
      col('logistica').find().toArray(),
      col('historico').find().toArray(),
      col('estoque').find().toArray(),
      col('supr_cli').find().toArray(),
      col('supr_movs').find().toArray(),
      col('estoque_movs').find().toArray(),
      col('lancamentos').find().toArray(),
      col('contratos').find().toArray(),
      col('financeiro').find().toArray(),
      col('agenda').find().toArray(),
      col('veiculos').find().toArray(),
      col('financeiro_titulos').find().toArray(),
      col('financeiro_config').find().toArray(),
      col('financeiro_fiscal').find().toArray(),
      col('financeiro_servicos').find().toArray(),
      col('financeiro_notas').find().toArray(),
      col('financeiro_pedidos').find().toArray(),
      col('financeiro_fechamentos').find().toArray(),
      col('financeiro_contratos_cfg').find().toArray(),
      col('financeiro_auditoria').find().toArray(),
      col('financeiro_contas').find().toArray(),
      col('financeiro_extrato').find().toArray(),
      col('financeiro_importacoes').find().toArray(),
      col('financeiro_dre_map').find().toArray(),
    ]);
    // Converte _id ObjectId para string para preservar referências no restore
    const toStr = arr => arr.map(d => ({...d, _id: d._id?.toString(), id: d._id?.toString()}));
    const backup = {
      version:'5.2', gerado_em:now(),
      usuarios:      users.map(u=>({...toStr([u])[0], senha_hash:undefined})),
      tecnicos:      toStr(tecnicos),
      clientes:      toStr(clientes),
      equipamentos:  toStr(equipamentos),
      ordens:        toStr(ordens),
      laboratorio:   toStr(laboratorio),
      logistica:     toStr(logistica),
      historico:     toStr(historico),
      estoque:       toStr(estoque),
      estoque_movs:  toStr(estMovs),
      estoque_supr:  toStr(suprCli),
      estoque_movs_supr: toStr(suprMovs),
      lancamentos_manuais: toStr(lancamentos),
      contratos:     toStr(contratos),
      financeiro:    toStr(financeiro),
      agenda:        toStr(agenda),
      veiculos:      toStr(veiculos),
      financeiro_titulos: toStr(financeiroTitulos),
      financeiro_config:  toStr(financeiroConfig),
      financeiro_fiscal:  toStr(financeiroFiscal),
      financeiro_servicos: toStr(financeiroServicos),
      financeiro_notas:   toStr(financeiroNotas),
      financeiro_pedidos: toStr(financeiroPedidos),
      financeiro_fechamentos: toStr(financeiroFechamentos),
      financeiro_contratos_cfg: toStr(financeiroContratosCfg),
      financeiro_auditoria: toStr(financeiroAuditoria),
      financeiro_contas: toStr(financeiroContas),
      financeiro_extrato: toStr(financeiroExtrato),
      financeiro_importacoes: toStr(financeiroImportacoes),
      financeiro_dre_map: toStr(financeiroDreMap),
    };
    res.setHeader('Content-Disposition',`attachment; filename="orion_backup_${new Date().toISOString().slice(0,10)}.json"`);
    res.json(backup);
  }catch(e){res.status(500).json({error:e.message});}
});

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ RESTAURAR BACKUP Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
app.post('/api/restore', requireAuth, requireAdmin, async (req, res) => {
  try {
    const d = req.body;
    if (!d || !d.version) return res.status(400).json({ error: 'Arquivo de backup inválido.' });

    // Converte _id string de volta para ObjectId quando possÃ­vel
    const toDoc = obj => {
      const { _id, id, ...rest } = obj;
      const rawId = _id || id;
      try {
        return rawId && rawId.length === 24
          ? { _id: new ObjectId(rawId), ...rest }
          : { ...rest };
      } catch { return { ...rest }; }
    };

    const mapa = [
      { key: 'tecnicos',            col: 'tecnicos' },
      { key: 'clientes',            col: 'clientes' },
      { key: 'equipamentos',        col: 'equipamentos' },
      { key: 'ordens',              col: 'ordens' },
      { key: 'laboratorio',         col: 'laboratorio' },
      { key: 'logistica',           col: 'logistica' },
      { key: 'historico',           col: 'historico' },
      { key: 'estoque',             col: 'estoque' },
      { key: 'estoque_movs',        col: 'estoque_movs' },
      { key: 'estoque_supr',        col: 'supr_cli' },
      { key: 'estoque_movs_supr',   col: 'supr_movs' },
      { key: 'lancamentos_manuais', col: 'lancamentos' },
      { key: 'contratos',           col: 'contratos' },
      { key: 'financeiro',          col: 'financeiro' },
      { key: 'agenda',              col: 'agenda' },
      { key: 'veiculos',            col: 'veiculos' },
      { key: 'financeiro_titulos',  col: 'financeiro_titulos' },
      { key: 'financeiro_fiscal',   col: 'financeiro_fiscal' },
      { key: 'financeiro_servicos', col: 'financeiro_servicos' },
      { key: 'financeiro_notas',    col: 'financeiro_notas' },
      { key: 'financeiro_pedidos',  col: 'financeiro_pedidos' },
      { key: 'financeiro_fechamentos', col: 'financeiro_fechamentos' },
      { key: 'financeiro_contratos_cfg', col: 'financeiro_contratos_cfg' },
      { key: 'financeiro_contas', col: 'financeiro_contas' },
      { key: 'financeiro_extrato', col: 'financeiro_extrato' },
      { key: 'financeiro_importacoes', col: 'financeiro_importacoes' },
      { key: 'financeiro_dre_map', col: 'financeiro_dre_map' },
    ];

    const resultados = {};
    for (const { key, col: colName } of mapa) {
      const dados = d[key];
      if (!Array.isArray(dados) || dados.length === 0) { resultados[colName] = 0; continue; }
      const docs = dados.map(toDoc);
      await col(colName).deleteMany({});
      const r = await col(colName).insertMany(docs);
      resultados[colName] = r.insertedCount;
    }

    // Configuração financeira por empresa Ã¢â‚¬â€ o _id é texto ('principal'), então não passa pelo toDoc
    if (Array.isArray(d.financeiro_config) && d.financeiro_config.length > 0) {
      await col('financeiro_config').deleteMany({});
      const r = await col('financeiro_config').insertMany(d.financeiro_config.map(({ id, ...rest }) => rest));
      resultados['financeiro_config'] = r.insertedCount;
    }

    // Restaurar usuários Ã¢â‚¬â€ preserva master, reimporta os demais com _id original
    if (Array.isArray(d.usuarios) && d.usuarios.length > 0) {
      await col('users').deleteMany({ isMaster: { $ne: true } });
      const paraImportar = d.usuarios
        .filter(u => u.login !== 'master' && !u.isMaster)
        .map(u => ({
          ...toDoc(u),
          senha_hash: u.senha_hash || bcrypt.hashSync('mudar123', 10),
        }));
      if (paraImportar.length > 0) await col('users').insertMany(paraImportar);
      resultados['users'] = paraImportar.length;
    }

    // Ajusta counter de OS para máximo encontrado
    const maxNum = (d.ordens||[]).reduce((m, o) => Math.max(m, o.num||0), 0);
    await col('counter').updateOne({ _id: 'os' }, { $set: { valor: maxNum } }, { upsert: true });

    res.json({ ok: true, msg: 'Backup restaurado com sucesso!', resultados });
  } catch(e) { res.status(500).json({ error: e.message }); }
});


// LOGISTICA Ã¢â‚¬â€ ROTAS
app.get('/api/logistica', requireAuth, async (req,res) => { const d=await col('logistica').find().sort({data_saida:-1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
app.post('/api/logistica', requireAuth, async (req,res) => { try{ const b=req.body; const r=await col('logistica').insertOne({data_saida:b.data_saida||'',hora_saida:b.hora_saida||'',data_retorno:b.data_retorno||'',hora_retorno:b.hora_retorno||'',motorista:b.motorista||'',veiculo:b.veiculo||'',placa:b.placa||'',km_inicial:+(b.km_inicial||0),km_final:+(b.km_final||0),rota:b.rota||'',os_ids:b.os_ids||[],pedagio:+(b.pedagio||0),combustivel:+(b.combustivel||0),alimentacao:+(b.alimentacao||0),hospedagem:+(b.hospedagem||0),outros:+(b.outros||0),valor_total:+(b.valor_total||0),litros:+(b.litros||0),tipo_combustivel:b.tipo_combustivel||'',obs:b.obs||'',assinatura:b.assinatura||'',created_at:now()}); res.json({ok:true,id:r.insertedId.toString()});}catch(e){res.status(500).json({error:e.message});} });
app.put('/api/logistica/:id', requireAuth, async (req,res) => { try{ const b=req.body; await col('logistica').updateOne({_id:new ObjectId(req.params.id)},{$set:{data_saida:b.data_saida||'',hora_saida:b.hora_saida||'',data_retorno:b.data_retorno||'',hora_retorno:b.hora_retorno||'',motorista:b.motorista||'',veiculo:b.veiculo||'',placa:b.placa||'',km_inicial:+(b.km_inicial||0),km_final:+(b.km_final||0),rota:b.rota||'',os_ids:b.os_ids||[],pedagio:+(b.pedagio||0),combustivel:+(b.combustivel||0),alimentacao:+(b.alimentacao||0),hospedagem:+(b.hospedagem||0),outros:+(b.outros||0),valor_total:+(b.valor_total||0),litros:+(b.litros||0),tipo_combustivel:b.tipo_combustivel||'',obs:b.obs||'',assinatura:b.assinatura||''}}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/logistica/:id', requireAuth, async (req,res) => { try{await col('logistica').deleteOne({_id:new ObjectId(req.params.id)});res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// LOGISTICA Ã¢â‚¬â€ ABASTECIMENTO
app.get('/api/abastecimento', requireAuth, async (req,res) => { const d=await col('abastecimento').find().sort({data:-1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
app.post('/api/abastecimento', requireAuth, async (req,res) => { try{ const b=req.body; const r=await col('abastecimento').insertOne({data:b.data||'',hora:b.hora||'',motorista:b.motorista||'',veiculo:b.veiculo||'',placa:b.placa||'',posto:b.posto||'',tipo:b.tipo||'Gasolina',litros:+(b.litros||0),valor_litro:+(b.valor_litro||0),valor_total:+(b.valor_total||0),odometro:+(b.odometro||0),obs:b.obs||'',created_at:now()}); res.json({ok:true,id:r.insertedId.toString()});}catch(e){res.status(500).json({error:e.message});} });
app.put('/api/abastecimento/:id', requireAuth, async (req,res) => { try{ const b=req.body; await col('abastecimento').updateOne({_id:new ObjectId(req.params.id)},{$set:{data:b.data||'',hora:b.hora||'',motorista:b.motorista||'',veiculo:b.veiculo||'',placa:b.placa||'',posto:b.posto||'',tipo:b.tipo||'Gasolina',litros:+(b.litros||0),valor_litro:+(b.valor_litro||0),valor_total:+(b.valor_total||0),odometro:+(b.odometro||0),obs:b.obs||''}}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/abastecimento/:id', requireAuth, async (req,res) => { try{await col('abastecimento').deleteOne({_id:new ObjectId(req.params.id)});res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// LOGISTICA Ã¢â‚¬â€ CHECKLIST
app.get('/api/checklist', requireAuth, async (req,res) => { const d=await col('checklist').find().sort({data:-1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
app.post('/api/checklist', requireAuth, async (req,res) => { try{ const b=req.body; const r=await col('checklist').insertOne({data:b.data||'',motorista:b.motorista||'',veiculo:b.veiculo||'',placa:b.placa||'',rota_id:b.rota_id||'',itens_saida:b.itens_saida||[],itens_retorno:b.itens_retorno||[],obs_saida:b.obs_saida||'',obs_retorno:b.obs_retorno||'',created_at:now()}); res.json({ok:true,id:r.insertedId.toString()});}catch(e){res.status(500).json({error:e.message});} });
app.put('/api/checklist/:id', requireAuth, async (req,res) => { try{ const b=req.body; await col('checklist').updateOne({_id:new ObjectId(req.params.id)},{$set:{data:b.data||'',motorista:b.motorista||'',veiculo:b.veiculo||'',placa:b.placa||'',rota_id:b.rota_id||'',itens_saida:b.itens_saida||[],itens_retorno:b.itens_retorno||[],obs_saida:b.obs_saida||'',obs_retorno:b.obs_retorno||''}}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/checklist/:id', requireAuth, async (req,res) => { try{await col('checklist').deleteOne({_id:new ObjectId(req.params.id)});res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// LOGISTICA Ã¢â‚¬â€ MANUTENÃâ€¡ÃÆ’O
app.get('/api/manutencao', requireAuth, async (req,res) => { const d=await col('manutencao').find().sort({data:-1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
app.post('/api/manutencao', requireAuth, async (req,res) => { try{ const b=req.body; const r=await col('manutencao').insertOne({data:b.data||'',veiculo:b.veiculo||'',placa:b.placa||'',tipo:b.tipo||'',descricao:b.descricao||'',km_atual:+(b.km_atual||0),km_proxima:+(b.km_proxima||0),data_proxima:b.data_proxima||'',valor:+(b.valor||0),oficina:b.oficina||'',obs:b.obs||'',created_at:now()}); res.json({ok:true,id:r.insertedId.toString()});}catch(e){res.status(500).json({error:e.message});} });
app.put('/api/manutencao/:id', requireAuth, async (req,res) => { try{ const b=req.body; await col('manutencao').updateOne({_id:new ObjectId(req.params.id)},{$set:{data:b.data||'',veiculo:b.veiculo||'',placa:b.placa||'',tipo:b.tipo||'',descricao:b.descricao||'',km_atual:+(b.km_atual||0),km_proxima:+(b.km_proxima||0),data_proxima:b.data_proxima||'',valor:+(b.valor||0),oficina:b.oficina||'',obs:b.obs||''}}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/manutencao/:id', requireAuth, async (req,res) => { try{await col('manutencao').deleteOne({_id:new ObjectId(req.params.id)});res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ VEÃCULOS Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
app.get('/api/veiculos', requireAuth, async (req,res) => { const d=await col('veiculos').find().sort({placa:1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
app.post('/api/veiculos', requireAuth, async (req,res) => { try{ const b=req.body; await col('veiculos').insertOne({placa:b.placa||'',tipo:b.tipo||'Carro',marca:b.marca||'',modelo:b.modelo||'',ano:b.ano||'',cor:b.cor||'',km:+(b.km||0),resp:b.resp||'',renavam:b.renavam||'',crlv_venc:b.crlv_venc||'',crlv_alerta:+(b.crlv_alerta||30),seg_empresa:b.seg_empresa||'',seg_apolice:b.seg_apolice||'',seg_valor:+(b.seg_valor||0),seg_inicio:b.seg_inicio||'',seg_venc:b.seg_venc||'',seg_alerta:+(b.seg_alerta||30),obs:b.obs||'',created_at:now()}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });
app.put('/api/veiculos/:id', requireAuth, async (req,res) => { try{ const b=req.body; await col('veiculos').updateOne({_id:new ObjectId(req.params.id)},{$set:{placa:b.placa||'',tipo:b.tipo||'Carro',marca:b.marca||'',modelo:b.modelo||'',ano:b.ano||'',cor:b.cor||'',km:+(b.km||0),resp:b.resp||'',renavam:b.renavam||'',crlv_venc:b.crlv_venc||'',crlv_alerta:+(b.crlv_alerta||30),seg_empresa:b.seg_empresa||'',seg_apolice:b.seg_apolice||'',seg_valor:+(b.seg_valor||0),seg_inicio:b.seg_inicio||'',seg_venc:b.seg_venc||'',seg_alerta:+(b.seg_alerta||30),obs:b.obs||''}}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/veiculos/:id', requireAuth, async (req,res) => { try{await col('veiculos').deleteOne({_id:new ObjectId(req.params.id)});res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// ATENDIMENTOS alias (compatibilidade com ordens)
app.get('/api/atendimentos', requireAuth, async (req,res) => { const d=await tenantCol('ordens', req).find().sort({created_at:-1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
app.post('/api/atendimentos', requireAuth, async (req,res) => { try{ const b=req.body; const ctr=(await col('counter').findOneAndUpdate({_id:'os'},{$inc:{valor:1}},{upsert:true,returnDocument:'after'})); const num=`OS-${new Date().getFullYear()}-${String(ctr.valor).padStart(4,'0')}`; const cliente=b.clienteId?await tenantCol('clientes', req).findOne({_id:new ObjectId(b.clienteId)}):null; const tecnico=b.tecnicoId?await col('tecnicos').findOne({_id:new ObjectId(b.tecnicoId)}):null; const total=(b.viag||0)+(b.alim||0)+(b.hosp||0)+(b.comb||0)+(b.ped||0)+(b.outros||0); await tenantCol('ordens', req).insertOne({num,data_ab:b.data||b.data_ab||'',tecnico_id:b.tecnicoId||'',cliente_id:b.clienteId||'',equip_id:b.equipId||'',contato:b.contato||'',tel:b.tel||'',end_logradouro:b.end||'',cep:b.cep||'',cidade:b.cidade||'',uf:b.uf||'',modelo:b.modelo||'',nserie:b.nserie||'',contador:b.contador||'',defeito:b.descricao||b.defeito||'',procedimento:b.procedimento||'',pecas:b.pecas||'',obs:b.obs||'',viag:b.viag||0,alim:b.alim||0,hosp:b.hosp||0,comb:b.comb||0,ped:b.ped||0,outros:b.outros||0,total,data_chamado:b.data_chamado||'',data_atend:b.data_atend||'',hora_chegada:b.hora_chegada||'',hora_saida:b.hora_saida||'',status:b.status||'Aberta',checklist:b.checklist||[],sig_tec:b.sig_tec||'',sig_cli:b.sig_cli||'',tipo:b.tipo||'',sla_prazo:b.sla_prazo||'',sla_deadline:b.sla_deadline||null,created_at:new Date().toISOString()}); if(b.status==='ConcluÃ­da'||b.status==='ConcluÃ­do'){await col('historico').insertOne({tipo:'atendimento',os_num:num,num,cliente_id:b.clienteId||'',tecnico_id:b.tecnicoId||'',equip_id:b.equipId||'',data:b.data_atend||b.data||b.data_ab||'',data_atend:b.data_atend||'',data_ab:b.data||b.data_ab||'',cliente:cliente?.nome||'',tecnico:tecnico?.nome||'',modelo:b.modelo||'',nserie:b.nserie||'',contador:b.contador||'',defeito:b.descricao||b.defeito||'',procedimento:b.procedimento||'',pecas:b.pecas||'',status:'ConcluÃ­da',total_os:total,total,retrabalho:false,created_at:new Date().toISOString()});} res.json({ok:true,num});}catch(e){res.status(500).json({error:e.message});} });
app.put('/api/atendimentos/:id', requireAuth, async (req,res) => { try{ const b=req.body; const total=(b.viag||0)+(b.alim||0)+(b.hosp||0)+(b.comb||0)+(b.ped||0)+(b.outros||0); await tenantCol('ordens', req).updateOne({_id:new ObjectId(req.params.id)},{$set:{data_ab:b.data||b.data_ab||'',tecnico_id:b.tecnicoId||'',cliente_id:b.clienteId||'',equip_id:b.equipId||'',modelo:b.modelo||'',nserie:b.nserie||'',contador:b.contador||'',defeito:b.descricao||b.defeito||'',procedimento:b.procedimento||'',pecas:b.pecas||'',obs:b.obs||'',viag:b.viag||0,alim:b.alim||0,hosp:b.hosp||0,comb:b.comb||0,ped:b.ped||0,outros:b.outros||0,total,status:b.status||'Aberta',checklist:b.checklist||[],sig_tec:b.sig_tec||'',sig_cli:b.sig_cli||'',tipo:b.tipo||'',sla_prazo:b.sla_prazo||'',sla_deadline:b.sla_deadline||null}}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/atendimentos/:id', requireAuth, async (req,res) => { try{await tenantCol('ordens', req).deleteOne({_id:new ObjectId(req.params.id)});res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });


// CONTRATOS
app.get('/api/contratos', requireAuth, async (req,res) => { const d=await col('contratos').find().sort({vencimento:1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); });
// Campos do equipamento e datas do contrato (usados na impressão do contrato)
const contratoExtra = b => ({
  marca:String(b.marca||'').trim().slice(0,60), modelo:String(b.modelo||'').trim().slice(0,80), serie:String(b.serie||'').trim().slice(0,60),
  local:String(b.local||'').trim().slice(0,240), valor_rep:+(b.valor_rep||0)||0,
  dia_leit:(+b.dia_leit>=1&&+b.dia_leit<=31)?+b.dia_leit:'', dia_pgto:(+b.dia_pgto>=1&&+b.dia_pgto<=31)?+b.dia_pgto:'', area_faixa_1:+(b.area_faixa_1||0), area_faixa_2:+(b.area_faixa_2||0), area_faixa_3:+(b.area_faixa_3||0), area_faixa_4:+(b.area_faixa_4||0),
  itens:(Array.isArray(b.itens)?b.itens:[]).slice(0,50).map(x=>({marca:String(x.marca||'').trim().slice(0,60),modelo:String(x.modelo||'').trim().slice(0,80),serie:String(x.serie||'').trim().slice(0,60),equipamento_id:String(x.equipamento_id||'').slice(0,40),local:String(x.local||'').trim().slice(0,240),valor_rep:+x.valor_rep||0,valor_loc:+x.valor_loc||0,franq_pb:+x.franq_pb||0,franq_cor:+x.franq_cor||0}))
});
app.post('/api/contratos', requireAuth, async (req,res) => {
  try{const b=req.body;
    const r=await col('contratos').insertOne({...contratoExtra(b),cliente_id:b.cliente_id,tipo:b.tipo||'Fixo Mensal',equipamentos:b.equipamentos||'',valor_mensal:+(b.valor_mensal||0),franq_pb:+(b.franq_pb||0),exc_pb:+(b.exc_pb||0),franq_cor:+(b.franq_cor||0),exc_cor:+(b.exc_cor||0),inicio:b.inicio||'',vencimento:b.vencimento||'',periodicidade:b.periodicidade||'Mensal',status:b.status||'Ativo',obs:b.obs||'',created_at:now()});
    res.json({ok:true,id:r.insertedId.toString()});
  }catch(e){res.status(500).json({error:e.message});}
});
app.put('/api/contratos/:id', requireAuth, async (req,res) => {
  try{const b=req.body;
    const ant=await col('contratos').findOne({_id:new ObjectId(req.params.id)});
    await col('contratos').updateOne({_id:new ObjectId(req.params.id)},{$set:{...contratoExtra(b),cliente_id:b.cliente_id,tipo:b.tipo,equipamentos:b.equipamentos||'',valor_mensal:+(b.valor_mensal||0),franq_pb:+(b.franq_pb||0),exc_pb:+(b.exc_pb||0),franq_cor:+(b.franq_cor||0),exc_cor:+(b.exc_cor||0),inicio:b.inicio||'',vencimento:b.vencimento||'',periodicidade:b.periodicidade,status:b.status,obs:b.obs||''}});
    // Mudou para Encerrado/Cancelado pela edição: devolve os equipamentos do contrato, igual ao botão Encerrar
    let liberacao=null;
    if(ant && !['Encerrado','Cancelado'].includes(ant.status) && ['Encerrado','Cancelado'].includes(b.status)){
      const u=req.session.user||{}, ct=await col('contratos').findOne({_id:ant._id});
      liberacao=await ctLiberarEquipamentos(tenantCol('equipamentos',req), ct, u.nome||u.login, 'Contrato '+String(b.status).toLowerCase());
    }
    res.json({ok:true, liberacao});
  }catch(e){res.status(500).json({error:e.message});}
});
app.delete('/api/contratos/:id', requireAuth, async (req,res) => { try{await col('contratos').deleteOne({_id:new ObjectId(req.params.id)});res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// FINANCEIRO Ã¢â‚¬â€ base multiempresa. Registros antigos sem tenant_id ficam visÃ­veis
// exclusivamente ao tenant padrão até que a titularidade seja conferida/migrada.
function filtroFinanceiroTenant(req, id) {
  const tid = req.session?.user?.tenant_id || TENANT_PADRAO;
  const base = tid === TENANT_PADRAO
    ? { $or: [{ tenant_id: tid }, { tenant_id: { $exists: false } }] }
    : { tenant_id: tid };
  return id ? { $and: [base, { _id: id }] } : base;
}
// Acesso Ã s rotas financeiras novas (config e tÃ­tulos): somente admin, supervisor,
// perfil financeiro e master Ã¢â‚¬â€ espelha quem enxerga o módulo Financeiro na tela.
// As rotas antigas /api/financeiro (lançamentos) NÃÆ’O usam isto de propósito: o módulo
// de OS e de Contratos grava receita automática nelas com qualquer perfil logado.
function requireFinanceiroAcesso(req,res,next){
  const u=req.session&&req.session.user;
  if(u&&(u.isMaster||u.role==='admin'||['admin','supervisor','financeiro'].includes(u.perfil)))return next();
  res.status(403).json({error:'Acesso negado ao módulo Financeiro.'});
}

// CONFIGURAÃâ€¡ÃÆ’O FISCAL/FINANCEIRA POR EMPRESA Ã¢â‚¬â€ não armazena certificado nem senha bancária.
// AUDITORIA Ã¢â‚¬â€ registra (sem rota de edição ou exclusão) toda alteração bem-sucedida feita nas rotas /api/financeiro: quem, quando, o quê, antes e dados enviados
const ID24='([a-f0-9]{24})', AUDIT_ROTAS=[
  ['POST',/^\/?$/,'lancamento','criar'],['PUT',new RegExp('^\\/'+ID24+'$'),'lancamento','editar','financeiro'],['DELETE',new RegExp('^\\/'+ID24+'$'),'lancamento','excluir','financeiro'],
  ['POST',/^\/titulos$/,'titulo','criar'],['PUT',new RegExp('^\\/titulos\\/'+ID24+'$'),'titulo','editar','financeiro_titulos'],['DELETE',new RegExp('^\\/titulos\\/'+ID24+'$'),'titulo','excluir','financeiro_titulos'],
  ['POST',new RegExp('^\\/titulos\\/'+ID24+'\\/baixar$'),'titulo','baixa','financeiro_titulos'],['POST',new RegExp('^\\/titulos\\/'+ID24+'\\/estornar$'),'titulo','estorno','financeiro_titulos'],['DELETE',/^\/titulos\/grupo\/([\w-]+)$/,'titulo','excluir série'],
  ['PUT',/^\/config$/,'config','configurar'],['PUT',/^\/fiscal\/(\w+)\/([\w-]+)$/,'fiscal','configurar'],
  ['POST',/^\/servicos$/,'servico','criar'],['PUT',new RegExp('^\\/servicos\\/'+ID24+'$'),'servico','editar','financeiro_servicos'],['DELETE',new RegExp('^\\/servicos\\/'+ID24+'$'),'servico','excluir','financeiro_servicos'],
  ['POST',/^\/notas$/,'nota','criar'],['PUT',new RegExp('^\\/notas\\/'+ID24+'$'),'nota','editar','financeiro_notas'],['DELETE',new RegExp('^\\/notas\\/'+ID24+'$'),'nota','excluir','financeiro_notas'],
  ['POST',/^\/pedidos$/,'pedido','criar'],['PUT',new RegExp('^\\/pedidos\\/'+ID24+'$'),'pedido','editar','financeiro_pedidos'],['DELETE',new RegExp('^\\/pedidos\\/'+ID24+'$'),'pedido','excluir','financeiro_pedidos'],['POST',new RegExp('^\\/pedidos\\/'+ID24+'\\/faturar$'),'pedido','faturar','financeiro_pedidos'],
  ['POST',/^\/fechamentos$/,'fechamento','salvar'],['POST',new RegExp('^\\/fechamentos\\/'+ID24+'\\/faturar$'),'fechamento','faturar','financeiro_fechamentos'],['DELETE',new RegExp('^\\/fechamentos\\/'+ID24+'$'),'fechamento','excluir','financeiro_fechamentos'],
  ['POST',/^\/contas$/,'conta','criar'],['PUT',new RegExp('^\\/contas\\/'+ID24+'$'),'conta','editar','financeiro_contas'],['DELETE',new RegExp('^\\/contas\\/'+ID24+'$'),'conta','excluir','financeiro_contas'],
  ['POST',/^\/extrato\/importar$/,'extrato','importar'],['POST',/^\/extrato\/conciliar-sugeridos$/,'extrato','conciliar em lote'],['PUT',/^\/dre-map$/,'dre','classificar'],['POST',/^\/extrato\/remover-pendentes$/,'extrato','remover pendentes'],['POST',new RegExp('^\\/extrato\\/'+ID24+'\\/conciliar$'),'extrato','conciliar','financeiro_extrato'],['POST',new RegExp('^\\/extrato\\/'+ID24+'\\/lancar$'),'extrato','lançar','financeiro_extrato'],['POST',new RegExp('^\\/extrato\\/'+ID24+'\\/ignorar$'),'extrato','ignorar','financeiro_extrato'],['POST',new RegExp('^\\/extrato\\/'+ID24+'\\/desfazer$'),'extrato','desfazer','financeiro_extrato'],
  ['PUT',/^\/contratos-cfg\/padrao$/,'previsao','configurar'],['PUT',/^\/contratos-cfg\/contrato\/([\w-]+)$/,'previsao','configurar']];
const slimFin=o=>{ if(o==null)return null; let t; try{t=JSON.stringify(o);}catch(e){return null;} return t.length>6000?{_truncado:true,tamanho:t.length}:JSON.parse(t); };
app.use('/api/financeiro', async (req,res,next) => {
  try{ const u=req.session&&req.session.user; if(!u||req.method==='GET'||req.method==='OPTIONS')return next();
    const r=AUDIT_ROTAS.find(x=>x[0]===req.method&&x[1].test(req.path)); if(!r)return next();
    const m=req.path.match(r[1]), refPath=(m&&m[1])?m.slice(1).join('/'):''; let antes=null;
    if(r[4]&&/^[a-f0-9]{24}$/.test(refPath)){ try{ antes=await tenantCol(r[4],req).findOne({_id:new ObjectId(refPath)}); }catch(e){} }
    const body=req.body, orig=res.json.bind(res); let resp=null; res.json=function(b){resp=b;return orig(b);};
    res.on('finish',()=>{ try{ if(res.statusCode>=400)return; const b=body||{}, acaoCorpo={emitida:'emitir',cancelada:'cancelar',vincular_nota:'vincular nota'}[b.acao], acao=acaoCorpo||r[3];
      const nome=(antes&&(antes.descricao||antes.nome))||b.descricao||b.nome||b.razao_social||'', v=b.valor_pago!=null?b.valor_pago:(b.valor!=null?b.valor:(antes&&antes.valor));
      const ref=refPath||(resp&&(resp.id||resp.titulo_id))||'';
      tenantCol('financeiro_auditoria',req).insertOne({em:now(),usuario_id:String(u.id||u._id||''),usuario:u.nome||u.login||'',perfil:u.perfil||u.role||'',ip:req.ip||'',metodo:req.method,rota:(req.baseUrl||'')+req.path,entidade:r[2],acao,ref_id:String(ref),resumo:[acao,nome&&('Ã¢â‚¬â€ '+nome),Number.isFinite(Number(v))&&v!==''&&v!=null?('Ã‚Â· R$ '+Number(v).toFixed(2)):''].filter(Boolean).join(' '),antes:slimFin(antes),dados:slimFin(b)}).catch(e=>console.error('auditoria:',e.message));
    }catch(e){console.error('auditoria:',e.message);} });
  }catch(e){console.error('auditoria:',e.message);} next(); });
app.get('/api/financeiro/auditoria', requireAuth, requireAdmin, async (req,res) => { try{ const q=req.query, f={}, ate=/^\d{4}-\d{2}-\d{2}$/.test(q.ate||'')?q.ate:null, de=/^\d{4}-\d{2}-\d{2}$/.test(q.de||'')?q.de:new Date(Date.now()-30*86400000).toISOString().slice(0,10);
  f.em={$gte:de+'T00:00:00.000Z'}; if(ate)f.em.$lte=ate+'T23:59:59.999Z'; if(q.entidade)f.entidade=String(q.entidade).slice(0,20); if(q.acao)f.acao=String(q.acao).slice(0,20);
  let l=await tenantCol('financeiro_auditoria',req).find(f).sort({em:-1}).toArray(); const u=String(q.usuario||'').toLowerCase().trim(); if(u)l=l.filter(x=>(x.usuario||'').toLowerCase().includes(u)); const total=l.length;
  res.json({total,limitado:total>1000,itens:l.slice(0,1000).map(x=>({...x,id:x._id.toString()}))}); }catch(e){res.status(500).json({error:e.message});} });

// CNAE (0000-0/00) e municÃ­pio IBGE (7 dÃ­gitos, prefixo = código da UF)
const CNAE_RE_FIN=/^\d{4}-\d\/\d{2}$/;
const normCnaeFin=v=>{ const t=String(v||'').trim(); const d=t.replace(/\D/g,''); return (/^\d{7}$/.test(d)&&t.length<=14)?`${d.slice(0,4)}-${d[4]}/${d.slice(5)}`:t; };
const UF_IBGE_FIN={RO:'11',AC:'12',AM:'13',RR:'14',PA:'15',AP:'16',TO:'17',MA:'21',PI:'22',CE:'23',RN:'24',PB:'25',PE:'26',AL:'27',SE:'28',BA:'29',MG:'31',ES:'32',RJ:'33',SP:'35',PR:'41',SC:'42',RS:'43',MS:'50',MT:'51',GO:'52',DF:'53'};
app.get('/api/financeiro/config', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try { const cfg=await tenantCol('financeiro_config',req).findOne({_id:'principal'}); res.json(cfg?.dados||{}); }
  catch(e){res.status(500).json({error:e.message});}
});
app.put('/api/financeiro/config', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try {
    const b=req.body||{};
    const regime=['MEI','Simples Nacional','Lucro Presumido','Lucro Real','Não definido','Outro'].includes(b.regime)?b.regime:'Não definido';
    const situacao=['Ativa','Em abertura','Suspensa','Inativa'].includes(b.situacao)?b.situacao:'Ativa';
    const emissao=['NFS-e','NF-e','NFC-e','NFS-e e NF-e','Não definido'].includes(b.emissao)?b.emissao:'Não definido';
    const uf=String(b.uf||'').trim().toUpperCase().slice(0,2);
    const cnaes_secundarios=[...new Set((Array.isArray(b.cnaes_secundarios)?b.cnaes_secundarios:[]).map(normCnaeFin).filter(x=>CNAE_RE_FIN.test(x)))].slice(0,50);
    let municipio_ibge=String(b.municipio_ibge||'').replace(/\D/g,'');
    if(!/^\d{7}$/.test(municipio_ibge)||(UF_IBGE_FIN[uf]&&!municipio_ibge.startsWith(UF_IBGE_FIN[uf])))municipio_ibge='';
    const dados={razao_social:String(b.razao_social||'').trim(),nome_fantasia:String(b.nome_fantasia||'').trim(),cnpj:String(b.cnpj||'').replace(/\D/g,''),inscricao_estadual:String(b.inscricao_estadual||'').trim(),inscricao_municipal:String(b.inscricao_municipal||'').trim(),cnae:normCnaeFin(b.cnae).slice(0,20),cnaes_secundarios,municipio:String(b.municipio||'').trim(),municipio_ibge,uf,regime,situacao,atividade:b.atividade||'Serviços',emissao,provedor_fiscal:b.provedor_fiscal||'A definir',integracao_bancaria:b.integracao_bancaria||'Não configurada',updated_at:now()};
    await tenantCol('financeiro_config',req).updateOne({_id:'principal'},{$set:{dados,updated_at:now()},$setOnInsert:{created_at:now()}},{upsert:true});
    res.json({ok:true,dados});
  } catch(e){res.status(500).json({error:e.message});}
});

// CLASSIFICAÃâ€¡ÃÆ’O DA DRE Ã¢â‚¬â€ em qual linha da DRE gerencial cada categoria entra (o padrão é assumido na tela até o usuário ajustar)
const GRUPOS_DRE_FIN={receita:['operacional','financeira'],despesa:['deducoes','custos','operacionais','depreciacao','financeiro','ir']};
app.get('/api/financeiro/dre-map', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const l=await tenantCol('financeiro_dre_map',req).find({}).toArray(); res.json(l.map(x=>({natureza:x.natureza,categoria:x.categoria,grupo:x.grupo}))); }catch(e){res.status(500).json({error:e.message});} });
app.put('/api/financeiro/dre-map', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const it=(req.body||{}).itens; if(!Array.isArray(it)||!it.length||it.length>200)return res.status(400).json({error:'Informe de 1 a 200 categorias.'});
  for(const x of it){ if(!GRUPOS_DRE_FIN[x.natureza]||!GRUPOS_DRE_FIN[x.natureza].includes(x.grupo)||!strFin(x.categoria,60))return res.status(400).json({error:'Classificação inválida: '+strFin(x.categoria,60)}); }
  const tc=tenantCol('financeiro_dre_map',req); for(const x of it){ const c=strFin(x.categoria,60), ex=await tc.findOne({natureza:x.natureza,categoria:c}); if(ex)await tc.updateOne({_id:ex._id},{$set:{grupo:x.grupo,updated_at:now()}}); else await tc.insertOne({natureza:x.natureza,categoria:c,grupo:x.grupo,created_at:now(),updated_at:now()}); }
  res.json({ok:true,salvas:it.length}); }catch(e){res.status(500).json({error:e.message});} });

app.get('/api/financeiro', requireAuth, async (req,res) => {
  try { const d=await col('financeiro').find(filtroFinanceiroTenant(req)).sort({data:-1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); }
  catch(e){res.status(500).json({error:e.message});}
});
app.post('/api/financeiro', requireAuth, async (req,res) => {
  try{const b=req.body; const tid=req.session?.user?.tenant_id||TENANT_PADRAO;
    const valor=Number(b.valor); if(!Number.isFinite(valor)||valor<=0) return res.status(400).json({error:'Informe um valor maior que zero.'});
    const r=await col('financeiro').insertOne({tenant_id:tid,tipo:b.tipo==='despesa'?'despesa':'receita',data:b.data||'',categoria:b.categoria||'Outros',descricao:String(b.descricao||'').trim(),valor,cliente_id:b.cliente_id||'',ref:b.ref||'',forma:b.forma||'',obs:b.obs||'',origem:b.origem||'manual',created_at:now(),updated_at:now()});
    res.json({ok:true,id:r.insertedId.toString()});
  }catch(e){res.status(500).json({error:e.message});}
});
app.put('/api/financeiro/:id', requireAuth, async (req,res) => {
  try{const b=req.body; const valor=Number(b.valor); if(!Number.isFinite(valor)||valor<=0) return res.status(400).json({error:'Informe um valor maior que zero.'});
    const r=await col('financeiro').updateOne(filtroFinanceiroTenant(req,new ObjectId(req.params.id)),{$set:{tipo:b.tipo==='despesa'?'despesa':'receita',data:b.data||'',categoria:b.categoria||'Outros',descricao:String(b.descricao||'').trim(),valor,cliente_id:b.cliente_id||'',ref:b.ref||'',forma:b.forma||'',obs:b.obs||'',updated_at:now()}});
    if(!r.matchedCount)return res.status(404).json({error:'Lançamento não encontrado nesta empresa.'}); res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.delete('/api/financeiro/:id', requireAuth, async (req,res) => { try{const r=await col('financeiro').deleteOne(filtroFinanceiroTenant(req,new ObjectId(req.params.id))); if(!r.deletedCount)return res.status(404).json({error:'Lançamento não encontrado nesta empresa.'}); res.json({ok:true});}catch(e){res.status(500).json({error:e.message});} });

// TÃTULOS A PAGAR/RECEBER Ã¢â‚¬â€ separados do caixa realizado. O caixa (lançamentos) só é afetado na baixa.
const round2Fin = n => Math.round((Number(n)+Number.EPSILON)*100)/100;
const statusTituloFin = (valor, pago) => { valor=round2Fin(valor); pago=round2Fin(pago); return pago>=valor ? 'pago' : (pago>0 ? 'parcial' : 'aberto'); };
const dataIsoFin = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const nonNegFin = v => { const n=Number(v||0); return Number.isFinite(n)&&n>=0 ? round2Fin(n) : NaN; };
app.get('/api/financeiro/titulos', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try { const filtro={}; if(req.query.tipo && ['pagar','receber'].includes(req.query.tipo))filtro.tipo=req.query.tipo; const d=await tenantCol('financeiro_titulos',req).find(filtro).sort({vencimento:1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); }
  catch(e){res.status(500).json({error:e.message});}
});
app.post('/api/financeiro/titulos', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try { const b=req.body||{}; const valor=round2Fin(b.valor);
    if(!Number.isFinite(valor)||valor<=0)return res.status(400).json({error:'Valor do tÃ­tulo inválido.'});
    if(!['pagar','receber'].includes(b.tipo))return res.status(400).json({error:'Tipo deve ser pagar ou receber.'});
    if(!b.descricao||!String(b.descricao).trim())return res.status(400).json({error:'Informe a descrição.'});
    if(!dataIsoFin(b.vencimento))return res.status(400).json({error:'Informe a data de vencimento.'});
    const doc={tipo:b.tipo,descricao:String(b.descricao).trim(),categoria:b.categoria||'Outros',cliente_id:b.cliente_id||'',fornecedor:String(b.fornecedor||'').trim(),documento:String(b.documento||'').trim(),emissao:b.emissao||'',competencia:b.competencia||'',vencimento:b.vencimento,valor,valor_pago:0,status:'aberto',forma_pagamento:b.forma_pagamento||'',centro_custo:String(b.centro_custo||'').trim(),parcela:String(b.parcela||'').slice(0,20),grupo_id:String(b.grupo_id||'').slice(0,60),baixas:[],observacoes:b.observacoes||'',origem:b.origem||'manual',origem_id:b.origem_id||'',created_at:now(),updated_at:now()};
    const r=await tenantCol('financeiro_titulos',req).insertOne(doc); res.json({ok:true,id:r.insertedId.toString(),titulo:doc});
  } catch(e){res.status(500).json({error:e.message});}
});
app.put('/api/financeiro/titulos/:id', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try { const b=req.body||{}; const valor=round2Fin(b.valor);
    if(!Number.isFinite(valor)||valor<=0)return res.status(400).json({error:'Valor do tÃ­tulo inválido.'});
    if(!String(b.descricao||'').trim())return res.status(400).json({error:'Informe a descrição.'});
    if(!dataIsoFin(b.vencimento))return res.status(400).json({error:'Informe a data de vencimento.'});
    const tc=tenantCol('financeiro_titulos',req); const t=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!t)return res.status(404).json({error:'TÃ­tulo não encontrado.'});
    const pago=round2Fin(t.valor_pago||0); if(valor<pago)return res.status(400).json({error:'O valor não pode ser menor que o já baixado (R$ '+pago.toFixed(2).replace('.',',')+').'});
    await tc.updateOne({_id:t._id},{$set:{descricao:String(b.descricao).trim(),categoria:b.categoria||'Outros',cliente_id:b.cliente_id||'',fornecedor:String(b.fornecedor||'').trim(),documento:String(b.documento||'').trim(),emissao:b.emissao||'',competencia:b.competencia||'',vencimento:b.vencimento,valor,status:statusTituloFin(valor,pago),forma_pagamento:b.forma_pagamento||'',centro_custo:String(b.centro_custo||'').trim(),observacoes:b.observacoes||'',updated_at:now()}});
    res.json({ok:true});
  } catch(e){res.status(500).json({error:e.message});}
});
app.delete('/api/financeiro/titulos/:id', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try { const tc=tenantCol('financeiro_titulos',req); const t=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!t)return res.status(404).json({error:'TÃ­tulo não encontrado.'});
    if(round2Fin(t.valor_pago||0)>0||(t.baixas||[]).length)return res.status(409).json({error:'TÃ­tulo com baixa registrada não pode ser excluÃ­do.'});
    await tc.deleteOne({_id:t._id}); res.json({ok:true});
  } catch(e){res.status(500).json({error:e.message});}
});
// Baixa (pagamento/recebimento). valor_pago = principal quitado; juros/multa somam e desconto subtrai do valor que entra no caixa.
app.post('/api/financeiro/titulos/:id/baixar', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try {
    const b=req.body||{};
    const tc=tenantCol('financeiro_titulos',req);
    const t=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!t)return res.status(404).json({error:'TÃ­tulo não encontrado.'}); if(t.status==='pago')return res.status(409).json({error:'Este tÃ­tulo já foi baixado.'});
    const jaPago=round2Fin(t.valor_pago||0); const saldo=Math.max(0,round2Fin(Number(t.valor)-jaPago)); const valorPago=round2Fin(b.valor_pago??saldo);
    if(!Number.isFinite(valorPago)||valorPago<=0||valorPago>saldo)return res.status(400).json({error:'Valor pago inválido ou superior ao saldo do tÃ­tulo.'});
    const juros=nonNegFin(b.juros), multa=nonNegFin(b.multa), desconto=nonNegFin(b.desconto);
    if([juros,multa,desconto].some(Number.isNaN))return res.status(400).json({error:'Juros, multa e desconto devem ser valores positivos.'});
    const valorCaixa=round2Fin(valorPago+juros+multa-desconto);
    if(valorCaixa<0)return res.status(400).json({error:'O desconto não pode ser maior que o total a pagar.'});
    const acumulado=round2Fin(jaPago+valorPago); const dataPg=dataIsoFin(b.data_pagamento)?b.data_pagamento:now().slice(0,10); const forma=b.forma_pagamento||t.forma_pagamento||'';
    const baixasAntes=Array.isArray(t.baixas)?[...t.baixas]:[];
    const antes={status:t.status||'aberto',data_pagamento:t.data_pagamento||'',forma_pagamento:t.forma_pagamento||''};
    const u=req.session&&req.session.user; const nova={data:dataPg,principal:valorPago,juros,multa,desconto,valor_caixa:valorCaixa,forma,por:(u&&(u.nome||u.login))||'',em:now()};
    const upd=await tc.updateOne({_id:t._id,status:{$ne:'pago'},valor_pago: t.valor_pago ?? {$in:[null,0]}},{$set:{status:statusTituloFin(t.valor,acumulado),valor_pago:acumulado,data_pagamento:dataPg,forma_pagamento:forma,baixas:[...baixasAntes,nova],updated_at:now()}});
    if(!upd.modifiedCount)return res.status(409).json({error:'O tÃ­tulo foi alterado por outra operação. Atualize e tente novamente.'});
    if(valorCaixa>0){
      try {
        const extras=[juros?`juros R$ ${juros.toFixed(2)}`:'',multa?`multa R$ ${multa.toFixed(2)}`:'',desconto?`desconto R$ ${desconto.toFixed(2)}`:''].filter(Boolean).join(', ');
        await tenantCol('financeiro',req).insertOne({tipo:t.tipo==='receber'?'receita':'despesa',data:dataPg,categoria:t.categoria||'Outros',descricao:t.descricao,valor:valorCaixa,cliente_id:t.cliente_id||'',ref:`TÃ­tulo ${req.params.id}`,forma,obs:'Baixa de tÃ­tulo a pagar/receber'+(extras?` (principal R$ ${valorPago.toFixed(2)}; ${extras})`:''),origem:'baixa_titulo',origem_id:req.params.id,created_at:now()});
      } catch(errCaixa) {
        // desfaz a baixa do tÃ­tulo para não ficar tÃ­tulo pago sem o lançamento no caixa
        await tc.updateOne({_id:t._id},{$set:{status:antes.status,valor_pago:jaPago,data_pagamento:antes.data_pagamento,forma_pagamento:antes.forma_pagamento,baixas:baixasAntes,updated_at:now()}});
        throw errCaixa;
      }
    }
    res.json({ok:true,valor_caixa:valorCaixa});
  } catch(e){res.status(500).json({error:e.message});}
});

// Desfazer a última baixa de um tÃ­tulo (remove também o lançamento correspondente no caixa) e excluir série de contas manuais sem baixa
app.post('/api/financeiro/titulos/:id/estornar', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try{ const tc=tenantCol('financeiro_titulos',req), t=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!t)return res.status(404).json({error:'TÃ­tulo não encontrado.'});
    const bx=Array.isArray(t.baixas)?[...t.baixas]:[]; if(!bx.length)return res.status(409).json({error:'Este tÃ­tulo não tem baixa para estornar.'});
    const ult=bx[bx.length-1], pagoAntes=round2Fin(t.valor_pago||0), novoPago=Math.max(0,round2Fin(pagoAntes-(ult.principal||0))), novas=bx.slice(0,-1), u=req.session&&req.session.user;
    const est=[...(Array.isArray(t.estornos)?t.estornos:[]),{em:now(),por:(u&&(u.nome||u.login))||'',data:ult.data||'',principal:ult.principal||0,valor_caixa:ult.valor_caixa||0,motivo:strFin(req.body&&req.body.motivo,200)}];
    const r=await tc.updateOne({_id:t._id,valor_pago:t.valor_pago},{$set:{valor_pago:novoPago,status:statusTituloFin(t.valor,novoPago),baixas:novas,data_pagamento:novas.length?(novas[novas.length-1].data||''):'',estornos:est,updated_at:now()}});
    if(!r.modifiedCount)return res.status(409).json({error:'O tÃ­tulo foi alterado por outra operação. Atualize e tente novamente.'});
    let removido=false; try{ const fc=tenantCol('financeiro',req), vc=round2Fin(ult.valor_caixa!=null?ult.valor_caixa:ult.principal), l=vc>0?await fc.findOne({origem:'baixa_titulo',origem_id:req.params.id,valor:vc,data:ult.data}):null; if(l){await fc.deleteOne({_id:l._id});removido=true;} }
    catch(err){ await tc.updateOne({_id:t._id},{$set:{valor_pago:t.valor_pago||0,status:t.status,baixas:bx,data_pagamento:t.data_pagamento||'',estornos:Array.isArray(t.estornos)?t.estornos:[],updated_at:now()}}); throw err; }
    res.json({ok:true,lancamento_removido:removido});
  }catch(e){res.status(500).json({error:e.message});}
});
app.delete('/api/financeiro/titulos/grupo/:gid', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try{ const gid=strFin(req.params.gid,60); if(!gid)return res.status(400).json({error:'Série inválida.'}); const tc=tenantCol('financeiro_titulos',req), l=await tc.find({grupo_id:gid}).toArray();
    const del=l.filter(t=>(t.origem||'manual')==='manual'&&!(round2Fin(t.valor_pago||0)>0)&&!(t.baixas||[]).length); for(const t of del)await tc.deleteOne({_id:t._id});
    res.json({ok:true,excluidas:del.length,mantidas:l.length-del.length});
  }catch(e){res.status(500).json({error:e.message});}
});

// FISCAL Ã¢â‚¬â€ complementos dos cadastros existentes (cliente/peça), serviços tributáveis e notas (emissão assistida)
const strFin=(v,n=120)=>String(v==null?'':v).trim().slice(0,n);
const pctFin=v=>{const n=Number(v||0);return Number.isFinite(n)&&n>=0&&n<=100?round2Fin(n):NaN;};
const listFin=(nome,sort)=>async(req,res)=>{try{const d=await tenantCol(nome,req).find({}).sort(sort).toArray();res.json(d.map(x=>({...x,id:x._id.toString()})));}catch(e){res.status(500).json({error:e.message});}};
app.get('/api/financeiro/fiscal', requireAuth, requireFinanceiroAcesso, listFin('financeiro_fiscal',{tipo:1}));
app.put('/api/financeiro/fiscal/:tipo/:ref', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try { const tipo=req.params.tipo, ref=strFin(req.params.ref,40), b=req.body||{}; if(!['cliente','peca'].includes(tipo)||!ref)return res.status(400).json({error:'Cadastro inválido.'});
    let d;
    if(tipo==='cliente'){ const p=['irrf','pis','cofins','csll'].map(k=>pctFin(b['ret_'+k])); if(p.some(Number.isNaN))return res.status(400).json({error:'Percentuais de retenção devem estar entre 0 e 100.'});
      d={documento:String(b.documento||'').replace(/\D/g,'').slice(0,14),ie:strFin(b.ie,30),im:strFin(b.im,30),email_fiscal:strFin(b.email_fiscal),ret_irrf:p[0],ret_pis:p[1],ret_cofins:p[2],ret_csll:p[3],iss_retido:!!b.iss_retido,obs:strFin(b.obs,300)};
      if(d.documento&&![11,14].includes(d.documento.length))return res.status(400).json({error:'CPF deve ter 11 dÃ­gitos e CNPJ 14.'}); }
    else d={ncm:String(b.ncm||'').replace(/\D/g,'').slice(0,8),cfop:String(b.cfop||'').replace(/\D/g,'').slice(0,4),unidade:strFin(b.unidade,6),obs:strFin(b.obs,300)};
    const tc=tenantCol('financeiro_fiscal',req), ex=await tc.findOne({tipo,ref_id:ref});
    if(ex)await tc.updateOne({_id:ex._id},{$set:{...d,updated_at:now()}}); else await tc.insertOne({tipo,ref_id:ref,...d,created_at:now(),updated_at:now()});
    res.json({ok:true});
  } catch(e){res.status(500).json({error:e.message});}
});
const servFin=b=>{ if(!strFin(b.nome))return{erro:'Informe o nome do serviço.'}; const al=(b.aliquota_iss===''||b.aliquota_iss==null)?null:pctFin(b.aliquota_iss); if(Number.isNaN(al))return{erro:'AlÃ­quota de ISS deve estar entre 0 e 100.'};
  return{d:{nome:strFin(b.nome),codigo:strFin(b.codigo,12),cnae:normCnaeFin(strFin(b.cnae,12)),aliquota_iss:al,descricao_padrao:strFin(b.descricao_padrao,500),ativo:b.ativo!==false}}; };
app.get('/api/financeiro/servicos', requireAuth, requireFinanceiroAcesso, listFin('financeiro_servicos',{nome:1}));
app.post('/api/financeiro/servicos', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const r=servFin(req.body||{}); if(r.erro)return res.status(400).json({error:r.erro}); const x=await tenantCol('financeiro_servicos',req).insertOne({...r.d,created_at:now()}); res.json({ok:true,id:x.insertedId.toString()}); }catch(e){res.status(500).json({error:e.message});} });
app.put('/api/financeiro/servicos/:id', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const r=servFin(req.body||{}); if(r.erro)return res.status(400).json({error:r.erro}); const u=await tenantCol('financeiro_servicos',req).updateOne({_id:new ObjectId(req.params.id)},{$set:{...r.d,updated_at:now()}}); if(!u.matchedCount)return res.status(404).json({error:'Serviço não encontrado.'}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/financeiro/servicos/:id', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const id=req.params.id; if(await tenantCol('financeiro_notas',req).findOne({servico_id:id}))return res.status(409).json({error:'Serviço usado em notas. Desative em vez de excluir.'}); await tenantCol('financeiro_servicos',req).deleteOne({_id:new ObjectId(id)}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });
// Notas (emissão assistida): o Orion monta os dados; a emissão oficial é feita pelo Emissor Nacional e o número é registrado aqui.
const notaFin=b=>{ const valor=round2Fin(b.valor); if(!strFin(b.cliente_id,40))return{erro:'Selecione o cliente.'}; if(!Number.isFinite(valor)||valor<=0)return{erro:'Informe um valor maior que zero.'}; if(!strFin(b.descricao))return{erro:'Informe a descrição do serviço.'};
  const c={}; for(const k of ['iss','irrf','pis','cofins','csll','liquido']){const n=Number(b.calculo&&b.calculo[k]); c[k]=Number.isFinite(n)?round2Fin(n):0;}
  return{d:{tipo:'nfse',cliente_id:strFin(b.cliente_id,40),servico_id:strFin(b.servico_id,40),descricao:strFin(b.descricao,1000),valor,competencia:strFin(b.competencia,7),titulo_id:strFin(b.titulo_id,40),calculo:c,aliquota_iss:b.aliquota_iss==null?null:pctFin(b.aliquota_iss)}}; };
app.get('/api/financeiro/notas', requireAuth, requireFinanceiroAcesso, listFin('financeiro_notas',{created_at:-1}));
app.post('/api/financeiro/notas', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const r=notaFin(req.body||{}); if(r.erro)return res.status(400).json({error:r.erro}); const x=await tenantCol('financeiro_notas',req).insertOne({...r.d,status:'rascunho',created_at:now(),updated_at:now()}); res.json({ok:true,id:x.insertedId.toString()}); }catch(e){res.status(500).json({error:e.message});} });
app.put('/api/financeiro/notas/:id', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try{ const b=req.body||{}, tc=tenantCol('financeiro_notas',req), n=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!n)return res.status(404).json({error:'Nota não encontrada.'}); const acao=b.acao||'salvar';
    if(acao==='salvar'){ if(n.status!=='rascunho')return res.status(409).json({error:'Só rascunhos podem ser editados.'}); const r=notaFin(b); if(r.erro)return res.status(400).json({error:r.erro}); await tc.updateOne({_id:n._id},{$set:{...r.d,updated_at:now()}}); return res.json({ok:true}); }
    if(acao==='emitida'){ if(n.status!=='rascunho')return res.status(409).json({error:'Esta nota já foi registrada.'}); const num=strFin(b.numero,20), chave=String(b.chave||'').replace(/\D/g,'').slice(0,50); if(!num)return res.status(400).json({error:'Informe o número da NFS-e emitida.'}); if(!dataIsoFin(b.data_emissao))return res.status(400).json({error:'Informe a data de emissão.'});
      await tc.updateOne({_id:n._id},{$set:{status:'emitida',numero:num,chave,data_emissao:b.data_emissao,updated_at:now()}}); return res.json({ok:true}); }
    if(acao==='cancelada'){ if(n.status!=='emitida')return res.status(409).json({error:'Só notas emitidas podem ser marcadas como canceladas.'}); await tc.updateOne({_id:n._id},{$set:{status:'cancelada',motivo_cancelamento:strFin(b.motivo,300),updated_at:now()}}); return res.json({ok:true}); }
    res.status(400).json({error:'Ação inválida.'}); }catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/financeiro/notas/:id', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const tc=tenantCol('financeiro_notas',req), n=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!n)return res.status(404).json({error:'Nota não encontrada.'}); if(n.status!=='rascunho')return res.status(409).json({error:'Só rascunhos podem ser excluÃ­dos.'}); await tc.deleteOne({_id:n._id}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });

// PEDIDOS AVULSOS Ã¢â‚¬â€ serviços prestados e venda de produtos/peças. Faturar gera as contas a receber (sem baixar estoque).
const itensFin=a=>{ if(!Array.isArray(a)||!a.length||a.length>60)return{erro:'Inclua de 1 a 60 itens.'}; const it=[]; for(const x of a){ const qtd=Number(x.qtd), vu=round2Fin(x.valor_unit);
  if(!['servico','peca','outro'].includes(x.tipo)||!strFin(x.descricao)||!Number.isFinite(qtd)||qtd<=0||!Number.isFinite(vu)||vu<0)return{erro:'Confira os itens: descrição, quantidade e valor.'};
  it.push({tipo:x.tipo,ref_id:strFin(x.ref_id,40),descricao:strFin(x.descricao,200),qtd:round2Fin(qtd),valor_unit:vu,total:round2Fin(qtd*vu)}); } return{it}; };
const pedFin=b=>{ if(!strFin(b.cliente_id,40))return{erro:'Selecione o cliente.'}; const r=itensFin(b.itens); if(r.erro)return r; const desc=nonNegFin(b.desconto); if(Number.isNaN(desc))return{erro:'Desconto inválido.'};
  const sub=round2Fin(r.it.reduce((s,x)=>s+x.total,0)), total=round2Fin(sub-desc); if(total<=0)return{erro:'O total deve ser maior que zero.'}; if(!dataIsoFin(b.data))return{erro:'Informe a data.'};
  return{d:{cliente_id:strFin(b.cliente_id,40),data:b.data,categoria:strFin(b.categoria,40)||'Outros',itens:r.it,subtotal:sub,desconto:desc,total,obs:strFin(b.obs,500)}}; };
app.get('/api/financeiro/pedidos', requireAuth, requireFinanceiroAcesso, listFin('financeiro_pedidos',{created_at:-1}));
app.post('/api/financeiro/pedidos', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const r=pedFin(req.body||{}); if(r.erro)return res.status(400).json({error:r.erro}); const x=await tenantCol('financeiro_pedidos',req).insertOne({...r.d,status:'aberto',titulo_ids:[],nota_id:'',created_at:now(),updated_at:now()}); res.json({ok:true,id:x.insertedId.toString()}); }catch(e){res.status(500).json({error:e.message});} });
app.put('/api/financeiro/pedidos/:id', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const b=req.body||{}, tc=tenantCol('financeiro_pedidos',req), p=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!p)return res.status(404).json({error:'Lançamento não encontrado.'});
  if(b.acao==='vincular_nota'){ await tc.updateOne({_id:p._id},{$set:{nota_id:strFin(b.nota_id,40),updated_at:now()}}); return res.json({ok:true}); }
  if(p.status!=='aberto')return res.status(409).json({error:'Só lançamentos ainda não faturados podem ser editados.'}); const r=pedFin(b); if(r.erro)return res.status(400).json({error:r.erro}); await tc.updateOne({_id:p._id},{$set:{...r.d,updated_at:now()}}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/financeiro/pedidos/:id', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const tc=tenantCol('financeiro_pedidos',req), p=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!p)return res.status(404).json({error:'Lançamento não encontrado.'}); if(p.status!=='aberto')return res.status(409).json({error:'Lançamento já faturado não pode ser excluÃ­do.'}); await tc.deleteOne({_id:p._id}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });
app.post('/api/financeiro/pedidos/:id/faturar', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try{ const b=req.body||{}, tc=tenantCol('financeiro_pedidos',req), tt=tenantCol('financeiro_titulos',req), p=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!p)return res.status(404).json({error:'Lançamento não encontrado.'}); if(p.status!=='aberto')return res.status(409).json({error:'Este lançamento já foi faturado.'});
    const n=parseInt(b.parcelas||1,10); if(!(n>=1&&n<=60))return res.status(400).json({error:'Parcelas de 1 a 60.'}); if(!dataIsoFin(b.vencimento))return res.status(400).json({error:'Informe o primeiro vencimento.'});
    const u=await tc.updateOne({_id:p._id,status:'aberto'},{$set:{status:'faturado',faturado_em:now(),updated_at:now()}}); if(!u.modifiedCount)return res.status(409).json({error:'Este lançamento já foi faturado.'});
    const base=Math.floor(p.total*100/n)/100, vals=Array(n).fill(base); vals[n-1]=round2Fin(p.total-base*(n-1));
    const addMes=(iso,k)=>{const [y,m,d]=iso.split('-').map(Number), t=new Date(y,m-1+k,1), ult=new Date(t.getFullYear(),t.getMonth()+1,0).getDate(); return `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(Math.min(d,ult)).padStart(2,'0')}`;};
    const ids=[], resumo=p.itens.map(i=>i.descricao).join(', ').slice(0,100);
    try{ for(let i=0;i<n;i++){ const r=await tt.insertOne({tipo:'receber',descricao:`Pedido ${p.data} Ã¢â‚¬â€ ${resumo}`+(n>1?` (${i+1}/${n})`:''),categoria:p.categoria||'Outros',cliente_id:p.cliente_id,fornecedor:'',documento:'',emissao:p.data,competencia:p.data.slice(0,7),vencimento:addMes(b.vencimento,i),valor:vals[i],valor_pago:0,status:'aberto',forma_pagamento:strFin(b.forma_pagamento,30),centro_custo:'',parcela:n>1?`${i+1}/${n}`:'',grupo_id:'ped'+String(p._id),baixas:[],observacoes:'',origem:'pedido',origem_id:String(p._id),created_at:now(),updated_at:now()}); ids.push(r.insertedId); }
      await tc.updateOne({_id:p._id},{$set:{titulo_ids:ids.map(String)}}); }
    catch(err){ for(const id of ids)await tt.deleteOne({_id:id}); await tc.updateOne({_id:p._id},{$set:{status:'aberto',updated_at:now()}}); throw err; }
    res.json({ok:true,titulos:n});
  }catch(e){res.status(500).json({error:e.message});}
});

// PREVISÃÆ’O DE CONTRATOS Ã¢â‚¬â€ dia de vencimento padrão, dia próprio por contrato e itens fixos mensais (guardados Ã  parte: a aba Contratos não é alterada)
const diaFin=v=>{ if(v===''||v===null||v===undefined)return null; const n=parseInt(v,10); return (n>=1&&n<=31)?n:NaN; };
const MESES_PERIODO_FIN={Mensal:1,Trimestral:3,Semestral:6,Anual:12};
app.get('/api/financeiro/contratos-cfg', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const l=await tenantCol('financeiro_contratos_cfg',req).find({}).toArray(), p=l.find(x=>x.kind==='padrao');
  res.json({padrao:p?p.dia:null,contratos:l.filter(x=>x.kind==='contrato').map(x=>({contrato_id:x.contrato_id,dia:x.dia===undefined?null:x.dia,itens_fixos:x.itens_fixos||[]}))}); }catch(e){res.status(500).json({error:e.message});} });
app.put('/api/financeiro/contratos-cfg/padrao', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const d=diaFin((req.body||{}).dia); if(d===null||Number.isNaN(d))return res.status(400).json({error:'Informe um dia de vencimento de 1 a 31.'});
  const tc=tenantCol('financeiro_contratos_cfg',req), ex=await tc.findOne({kind:'padrao'}); if(ex)await tc.updateOne({_id:ex._id},{$set:{dia:d,updated_at:now()}}); else await tc.insertOne({kind:'padrao',dia:d,created_at:now(),updated_at:now()}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });
app.put('/api/financeiro/contratos-cfg/contrato/:id', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const b=req.body||{}, id=strFin(req.params.id,40), d=diaFin(b.dia); if(!id||Number.isNaN(d))return res.status(400).json({error:'Dia de vencimento deve ser de 1 a 31 (ou vazio para usar o padrão).'});
  const itens=Array.isArray(b.itens_fixos)?b.itens_fixos:[]; if(itens.length>20)return res.status(400).json({error:'No máximo 20 itens fixos.'}); const it=[];
  for(const x of itens){ const v=round2Fin(x.valor); if(!strFin(x.descricao,80)||!Number.isFinite(v)||v<=0)return res.status(400).json({error:'Cada item fixo precisa de descrição e valor maior que zero.'}); it.push({descricao:strFin(x.descricao,80),valor:v}); }
  const tc=tenantCol('financeiro_contratos_cfg',req), ex=await tc.findOne({kind:'contrato',contrato_id:id}); if(ex)await tc.updateOne({_id:ex._id},{$set:{dia:d,itens_fixos:it,updated_at:now()}}); else await tc.insertOne({kind:'contrato',contrato_id:id,dia:d,itens_fixos:it,created_at:now(),updated_at:now()}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });

// FECHAMENTO DE CONTRATOS Ã¢â‚¬â€ leitura de contador por máquina (importada do monitoramento ou digitada), excedente e fatura única por cliente
const numFin=v=>{const n=Number(v);return Number.isFinite(n)&&n>=0?n:0;};
function calcFechFin(ct,modo,linhas,mens){
  const L=linhas.map(l=>({...l,pg_pb:Math.max(0,numFin(l.fim_pb)-numFin(l.ini_pb)),pg_cor:Math.max(0,numFin(l.fim_cor)-numFin(l.ini_cor))}));
  const tp=L.reduce((s,l)=>s+l.pg_pb,0), tc=L.reduce((s,l)=>s+l.pg_cor,0); let ep=0, ec=0;
  if(modo==='maquina'){ L.forEach(l=>{l.exc_pb_qtd=Math.max(0,l.pg_pb-numFin(l.franq_pb)); l.exc_cor_qtd=Math.max(0,l.pg_cor-numFin(l.franq_cor)); ep+=l.exc_pb_qtd; ec+=l.exc_cor_qtd;}); }
  else { ep=Math.max(0,tp-numFin(ct.franq_pb)); ec=Math.max(0,tc-numFin(ct.franq_cor)); L.forEach(l=>{l.exc_pb_qtd=tp>0?round2Fin(ep*l.pg_pb/tp):0; l.exc_cor_qtd=tc>0?round2Fin(ec*l.pg_cor/tc):0;}); } // em modo somado o rateio por máquina é apenas informativo
  L.forEach(l=>{l.valor_exc=round2Fin(l.exc_pb_qtd*numFin(ct.exc_pb)+l.exc_cor_qtd*numFin(ct.exc_cor));});
  // P5 AREA COBERTA
  const vp=round2Fin(ep*numFin(ct.exc_pb)), vc=round2Fin(ec*numFin(ct.exc_cor)), exc=round2Fin(vp+vc), m=round2Fin(numFin(mens));
  // Area coberta estimada: consumo de toner real (rendimento real) x nominal 5% do equipamento, por cor.
  // Faixas: 1=5-25%, 2=26-50%, 3=51-75%, 4=76-100%. Se a faixa tiver valor no contrato, soma no total.
  const _gasto = (typeof _p5GastoArea === 'function') ? _p5GastoArea(ct, linhas) : null;
  const area_pct = _gasto ? _gasto.pct : null;
  const area_faixa = area_pct == null ? null : (area_pct <= 25 ? 1 : area_pct <= 50 ? 2 : area_pct <= 75 ? 3 : 4);
  const area_valor = area_faixa ? numFin(ct['area_faixa_' + area_faixa] || 0) : 0;
  return {linhas:L,pg_pb_total:tp,pg_cor_total:tc,exc_pb_qtd:ep,exc_cor_qtd:ec,valor_exc_pb:vp,valor_exc_cor:vc,excedente:exc,mensalidade:m,area_coberta_pct:area_pct,area_faixa:area_faixa,area_valor:area_valor,total:round2Fin(m+exc+area_valor)};
}
// Lê do monitoramento (telemetria) o contador de cada impressora do cliente no inÃ­cio e no fim da competência
// Nome curto da impressora: o agente grava a descrição SNMP inteira ("Xerox WorkCentre 7855 v1; SS 075.040..."),
// e para o fechamento basta o modelo, que vem antes do primeiro ";".
const nomeCurtoImp = v => String(v||'').split(';')[0].replace(/\s+/g,' ').trim().slice(0,60);
async function leituraMonitorFin(req,cid,comp){
  const [y,m]=comp.split('-').map(Number), ini=new Date(Date.UTC(y,m-1,1)).toISOString(), fimD=new Date(Date.UTC(y,m,1)-1).toISOString(), desde=new Date(Date.UTC(y,m-1,1)-45*86400000).toISOString();
  const am=await col('monitor_telemetria').find({cliente_id:cid,created_at:{$gte:desde,$lte:fimD}},{projection:{created_at:1,'impressoras.ip':1,'impressoras.nome':1,'impressoras.descricao':1,'impressoras.serial':1,'impressoras.paginas_total':1,'impressoras.paginas_pb':1,'impressoras.paginas_color':1,'impressoras.contadores_origem':1,'impressoras.contadores_divergentes':1}}).sort({created_at:1}).toArray();
  const eqs=await tenantCol('equipamentos',req).find({cliente_id:cid}).toArray(), por={}, ignorados=new Set(), n=v=>(v===null||v===undefined||v===''||!Number.isFinite(Number(v)))?null:Number(v);
  for(const a of am)for(const imp of (a.impressoras||[])){
    const k=imp.serial||imp.ip||imp.nome; if(!k)continue;
    let pb=n(imp.paginas_pb), cor=n(imp.paginas_color); const tot=n(imp.paginas_total);
    if(tot>0&&!pb&&!cor){pb=null;cor=null;} /* 0+0 com total = divisão não informada (agente antigo) */
    // sem nenhum contador (impressora USB, etiquetadora...): não há como cobrar por página, fica fora do fechamento
    if(tot===null&&pb===null&&cor===null){ ignorados.add(nomeCurtoImp(imp.descricao||imp.nome||imp.ip||k)); continue; }
    const r=por[k]=por[k]||{antes:null,primeiro:null,ultimo:null}; r.imp=imp;
    const l={t:a.created_at,pb,cor,tot,orig:imp.contadores_origem||'',div:!!imp.contadores_divergentes};
    if(a.created_at<ini)r.antes=l; else{ if(!r.primeiro)r.primeiro=l; r.ultimo=l; }
  }
  const linhas=[], avisos=[], dia=t=>t.slice(8,10)+'/'+t.slice(5,7), G={inicio:[],so_total:[],sem_cadastro:[],mono:[],div:[],diminuiu:[],defasada:[]};
  for(const [k,r] of Object.entries(por)){
    const eq=eqs.find(e=>e.nserie&&e.nserie===r.imp.serial), nome=eq?[eq.nome,eq.modelo].filter(Boolean).join(' '):nomeCurtoImp(r.imp.descricao||r.imp.nome||r.imp.ip||k), av=[];
    if(!r.ultimo){ avisos.push(`${nome}: sem leitura do monitoramento neste mês.`); continue; }
    const a=r.antes||r.primeiro;
    if(!r.antes){ av.push('inÃ­cio aproximado'); G.inicio.push(nome); }
    const temDiv=x=>x.pb!==null||x.cor!==null, apenasTotal=!(temDiv(a)&&temDiv(r.ultimo));
    const ipb=apenasTotal?(a.tot||0):(a.pb||0), fpb=apenasTotal?(r.ultimo.tot||0):(r.ultimo.pb||0), icor=apenasTotal?0:(a.cor||0), fcor=apenasTotal?0:(r.ultimo.cor||0);
    if(apenasTotal){ av.push(temDiv(a)||temDiv(r.ultimo)?'divisão P&B/Color só em uma das leituras (inÃ­cio ou fim)':'só o total de páginas (sem divisão P&B/Color; lançado como P&B)'); G.so_total.push(nome); }
    if(r.ultimo.orig==='inferido-mono'){ av.push('P&B inferido (monocromática)'); G.mono.push(nome); }
    if(r.ultimo.div){ av.push('P&B + Color difere do total'); G.div.push(nome); }
    if(fpb<ipb||fcor<icor){ av.push('contador diminuiu (troca ou zeragem?)'); G.diminuiu.push(nome); }
    if(new Date(fimD)-new Date(r.ultimo.t)>7*86400000){ av.push(`última leitura em ${dia(r.ultimo.t)}`); G.defasada.push(`${nome} (${dia(r.ultimo.t)})`); }
    if(!eq){ av.push('fora do cadastro de equipamentos'); G.sem_cadastro.push(nome); }
    let _rendReal=null; try{ const _mvs=await col('supr_movs').find({ cliente_id:String(cid), origem:'agente_auto' }).sort({ created_at:-1 }).limit(20).toArray(); const _mv=_mvs.find(m=>m.serie&&m.serie===r.imp.serial&&m.rendimento_anterior&&m.rendimento_anterior.paginas); if(_mv) _rendReal=_mv.rendimento_anterior.paginas; }catch(e){}
    linhas.push({equip_id:eq?eq._id.toString():'',nome,serial:r.imp.serial||'',origem:'monitoramento',rendimento_real_pb:_rendReal,rendimento_nominal_pb:(eq&&eq.rendimento_nominal_pb)||0,ini_pb:ipb,fim_pb:fpb,ini_cor:icor,fim_cor:fcor,franq_pb:0,franq_cor:0,leitura_ini:a.t,leitura_fim:r.ultimo.t,aviso:av.join(' Ã‚Â· ')});
  }
  // avisos agrupados e curtos (os detalhes por máquina ficam na tabela de leituras)
  const q=l=>`${l.length} máquina${l.length>1?'s':''}`;
  if(G.inicio.length)avisos.push(`InÃ­cio aproximado (sem leitura do mês anterior): ${q(G.inicio)}.`);
  if(G.so_total.length)avisos.push(`Sem divisão P&B/Color (lançado o total como P&B): ${q(G.so_total)}.`);
  if(G.mono.length)avisos.push(`P&B inferido (monocromática): ${G.mono.join(', ')}.`);
  if(G.sem_cadastro.length)avisos.push(`Fora do cadastro de equipamentos (série não encontrada): ${q(G.sem_cadastro)}.`);
  if(G.div.length)avisos.push(`P&B + Color difere do total: ${G.div.join(', ')}.`);
  if(G.diminuiu.length)avisos.push(`Contador diminuiu (troca ou zeragem?): ${G.diminuiu.join(', ')}.`);
  if(G.defasada.length)avisos.push(`ÃÅ¡ltima leitura antiga: ${G.defasada.join(', ')}.`);
  if(ignorados.size)avisos.push(`Ignorados (sem contador de páginas): ${[...ignorados].join(', ')}.`);
  if(!linhas.length)avisos.push('Nenhuma leitura do monitoramento encontrada para este cliente no perÃ­odo. Digite as leituras manualmente.');
  return {linhas,avisos};
}
const compFin=v=>/^\d{4}-(0[1-9]|1[0-2])$/.test(String(v||''));
const linhasFin=a=>{ if(!Array.isArray(a)||!a.length||a.length>60)return null; return a.map(l=>({equip_id:strFin(l.equip_id,40),nome:strFin(l.nome,120),serial:strFin(l.serial,40),origem:l.origem==='monitoramento'?'monitoramento':'manual',ini_pb:numFin(l.ini_pb),fim_pb:numFin(l.fim_pb),ini_cor:numFin(l.ini_cor),fim_cor:numFin(l.fim_cor),franq_pb:numFin(l.franq_pb),franq_cor:numFin(l.franq_cor),leitura_ini:strFin(l.leitura_ini,30),leitura_fim:strFin(l.leitura_fim,30),aviso:strFin(l.aviso,300)})); };
app.get('/api/financeiro/fechamentos', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const f=compFin(req.query.competencia)?{competencia:req.query.competencia}:{}; const d=await tenantCol('financeiro_fechamentos',req).find(f).sort({created_at:-1}).toArray(); res.json(d.map(x=>({...x,id:x._id.toString()}))); }catch(e){res.status(500).json({error:e.message});} });
app.post('/api/financeiro/fechamentos/preparar', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const b=req.body||{}; if(!compFin(b.competencia))return res.status(400).json({error:'Competência inválida.'});
  const ct=await col('contratos').findOne({_id:new ObjectId(b.contrato_id)}); if(!ct)return res.status(404).json({error:'Contrato não encontrado.'});
  const ex=await tenantCol('financeiro_fechamentos',req).findOne({contrato_id:b.contrato_id,competencia:b.competencia}); const prop=await leituraMonitorFin(req,ct.cliente_id,b.competencia);
  const cc=await tenantCol('financeiro_contratos_cfg',req).findOne({kind:'contrato',contrato_id:b.contrato_id}), meses=MESES_PERIODO_FIN[ct.periodicidade||'Mensal']||1, fixos=round2Fin(((cc&&cc.itens_fixos)||[]).reduce((s,x)=>s+numFin(x.valor),0)*meses);
  res.json({contrato:{id:b.contrato_id,cliente_id:ct.cliente_id,tipo:ct.tipo,valor_mensal:ct.valor_mensal||0,franq_pb:ct.franq_pb||0,exc_pb:ct.exc_pb||0,franq_cor:ct.franq_cor||0,exc_cor:ct.exc_cor||0,periodicidade:ct.periodicidade||'Mensal',itens_fixos_total:fixos},existente:ex?{...ex,id:ex._id.toString()}:null,proposta:{...prop,modo:'somada',mensalidade:round2Fin((ct.valor_mensal||0)+fixos)}}); }catch(e){res.status(500).json({error:e.message});} });
// Resumo enxuto de um fechamento: lista de impressoras com cópias, excedente, fixos e total
const resumoFechFin=f=>({impressoras:(f.linhas||[]).map(l=>({nome:l.nome,pg_pb:l.pg_pb||0,pg_cor:l.pg_cor||0})),pg_pb:f.pg_pb_total||0,pg_cor:f.pg_cor_total||0,excedente:f.excedente||0,fixos:f.mensalidade||0,total:f.total||0});
// Prepara de uma vez o RASCUNHO de fechamento dos contratos ativos com franquia que ainda não têm fechamento no mês.
// Nada é faturado nem enviado: cada fechamento continua exigindo conferência e o botão "Faturar".
app.post('/api/financeiro/fechamentos/preparar-todos', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{
  const comp=(req.body||{}).competencia; if(!compFin(comp))return res.status(400).json({error:'Competência inválida.'});
  const tc=tenantCol('financeiro_fechamentos',req), cts=await col('contratos').find({status:'Ativo'}).toArray(), out=[];
  for(const ct of cts){
    if(ct.tipo==='Fixo Mensal')continue; // sem contador não há fechamento por leitura
    const cid=ct.cliente_id, ctid=ct._id.toString(); let cli=null;
    try{ cli=await tenantCol('clientes',req).findOne({_id:new ObjectId(cid)}); }catch(e){}
    if(!cli)continue; // cliente de outra empresa (tenant) ou removido
    const nome=cli.nome||'Ã¢â‚¬â€', ex=await tc.findOne({contrato_id:ctid,competencia:comp});
    if(ex){ out.push({contrato_id:ctid,cliente:nome,situacao:ex.status==='faturado'?'faturado':'ja_existe',...resumoFechFin(ex)}); continue; }
    const prop=await leituraMonitorFin(req,cid,comp), L=linhasFin(prop.linhas);
    if(!L){ out.push({contrato_id:ctid,cliente:nome,situacao:'sem_leitura',avisos:prop.avisos}); continue; }
    const cc=await tenantCol('financeiro_contratos_cfg',req).findOne({kind:'contrato',contrato_id:ctid}), meses=MESES_PERIODO_FIN[ct.periodicidade||'Mensal']||1;
    const fixos=round2Fin(((cc&&cc.itens_fixos)||[]).reduce((x,i)=>x+numFin(i.valor),0)*meses), c=calcFechFin(ct,'somada',L,round2Fin((ct.valor_mensal||0)+fixos));
    const r=await tc.insertOne({contrato_id:ctid,cliente_id:cid,competencia:comp,modo:'somada',...c,status:'rascunho',titulo_id:'',origem_auto:true,created_at:now(),updated_at:now()});
    out.push({contrato_id:ctid,cliente:nome,situacao:'criado',id:r.insertedId.toString(),...resumoFechFin(c),avisos:prop.avisos});
  }
  res.json({competencia:comp,resultados:out}); }catch(e){res.status(500).json({error:e.message});} });
// Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â CONSUMO DE CÃâ€œPIAS POR CLIENTE NO MÃÅ S (P&B e cor, a partir do apontamento do monitor) Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â
// Usa EXATAMENTE a mesma leitura (leituraMonitorFin) e a mesma conta (calcFechFin) do fechamento de contratos,
// para o painel nunca divergir do que será faturado. Nada é gravado: é só consulta.
function copResumirCliente(prop, ct){
  const L = linhasFin(prop.linhas);
  const linhas = (prop.linhas||[]).map(l=>({ nome:l.nome, pg_pb:Math.max(0,numFin(l.fim_pb)-numFin(l.ini_pb)), pg_cor:Math.max(0,numFin(l.fim_cor)-numFin(l.ini_cor)), aviso:l.aviso||'' }));
  const pb = linhas.reduce((s,l)=>s+l.pg_pb,0), cor = linhas.reduce((s,l)=>s+l.pg_cor,0);
  const temFranquia = !!(ct && ct.tipo!=='Fixo Mensal');
  let c = null; if (L && temFranquia) c = calcFechFin(ct,'somada',L,0);
  const _fpb = temFranquia ? numFin(ct.franq_pb) : 0, _fcor = temFranquia ? numFin(ct.franq_cor) : 0;
  const _pctInt = (u,f)=> f>0 ? (u/f*100>6 ? Math.ceil(u/f*100) : Math.floor(u/f*100)) : null;
  return { pg_pb:pb, pg_cor:cor, pg_total:pb+cor, franq_pb_pag:_fpb, franq_cor_pag:_fcor, pct_pb:_pctInt(pb,_fpb), pct_cor:_pctInt(cor,_fcor), impressoras:linhas, avisos:prop.avisos||[],
    contrato_id: ct ? String(ct._id) : '', tem_contrato:!!ct, franq_pb: temFranquia ? numFin(ct.franq_pb) : 0, franq_cor: temFranquia ? numFin(ct.franq_cor) : 0,
    exc_pb_qtd: c ? c.exc_pb_qtd : 0, exc_cor_qtd: c ? c.exc_cor_qtd : 0, excedente: c ? c.excedente : 0, exc_pb: temFranquia ? numFin(ct.exc_pb) : 0, exc_cor: temFranquia ? numFin(ct.exc_cor) : 0, area_coberta_pct: c ? c.area_coberta_pct : null, area_faixa: c ? c.area_faixa : null, area_valor: c ? c.area_valor : 0 };
}
const _copCache = new Map();
let _telIdx = false;
app.get('/api/financeiro/consumo-copias', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{
  const comp = req.query.competencia; if(!compFin(comp)) return res.status(400).json({error:'Competência inválida.'});
  if(!_telIdx){ _telIdx=true; try{ await col('monitor_telemetria').createIndex({cliente_id:1,created_at:1}); }catch(e){} }
  const u=(req.session&&req.session.user)||{}, chave=String(u.tenant_id||u.tenantId||'')+'|'+comp, ag=_copCache.get(chave);
  if(!req.query.refresh && ag && Date.now()-ag.t<5*60*1000) return res.json(ag.v);
  const clientes = await tenantCol('clientes',req).find().toArray();
  const comMonitor = new Set((await col('monitor_impressoras').distinct('cliente_id',{_sim:{$ne:true}})).map(String));
  const cts = await col('contratos').find({status:'Ativo'}).toArray();
  const fech = await tenantCol('financeiro_fechamentos',req).find({competencia:comp}).toArray();
  const hoje = new Date(), parcial = comp === hoje.getFullYear()+'-'+String(hoje.getMonth()+1).padStart(2,'0');
  const out = [];
  for(const cli of clientes){
    const cid=String(cli._id); if(!comMonitor.has(cid)) continue;
    const doCli=cts.filter(c=>c.cliente_id===cid), ct=doCli.find(c=>c.tipo!=='Fixo Mensal')||doCli[0]||null;
    const prop = await leituraMonitorFin(req,cid,comp);
    const r = copResumirCliente(prop,ct), f = ct ? fech.find(x=>x.contrato_id===String(ct._id)) : null;
    out.push({ cliente_id:cid, cliente:cli.nome||'Ã¢â‚¬â€', ...r, fechamento: f ? {status:f.status, total:f.total||0} : null });
  }
  out.sort((a,b)=>b.pg_total-a.pg_total);
  const tot = { pb:out.reduce((s,x)=>s+x.pg_pb,0), cor:out.reduce((s,x)=>s+x.pg_cor,0), excedente:round2Fin(out.reduce((s,x)=>s+x.excedente,0)), com_aviso:out.filter(x=>x.avisos.length).length };
  const v = { competencia:comp, parcial, atualizado_em:now(), clientes:out, totais:{...tot,total:tot.pb+tot.cor} };
  _copCache.set(chave,{t:Date.now(),v}); res.json(v);
}catch(e){ res.status(500).json({error:e.message}); } });

app.post('/api/financeiro/fechamentos', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const b=req.body||{}; if(!compFin(b.competencia))return res.status(400).json({error:'Competência inválida.'});
  const ct=await col('contratos').findOne({_id:new ObjectId(b.contrato_id)}); if(!ct)return res.status(404).json({error:'Contrato não encontrado.'}); const L=linhasFin(b.linhas); if(!L)return res.status(400).json({error:'Inclua de 1 a 60 máquinas.'});
  const modo=b.modo==='maquina'?'maquina':'somada', c=calcFechFin(ct,modo,L,b.mensalidade), tc=tenantCol('financeiro_fechamentos',req), ex=await tc.findOne({contrato_id:b.contrato_id,competencia:b.competencia});
  if(ex&&ex.status==='faturado')return res.status(409).json({error:'Este fechamento já foi faturado.'});
  const doc={contrato_id:b.contrato_id,cliente_id:ct.cliente_id,competencia:b.competencia,modo,...c,updated_at:now()};
  if(ex){ await tc.updateOne({_id:ex._id},{$set:doc}); return res.json({ok:true,id:ex._id.toString(),...c}); }
  const r=await tc.insertOne({...doc,status:'rascunho',titulo_id:'',created_at:now()}); res.json({ok:true,id:r.insertedId.toString(),...c}); }catch(e){res.status(500).json({error:e.message});} });
app.post('/api/financeiro/fechamentos/:id/faturar', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const b=req.body||{}, tc=tenantCol('financeiro_fechamentos',req), f=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!f)return res.status(404).json({error:'Fechamento não encontrado.'}); if(f.status!=='rascunho')return res.status(409).json({error:'Este fechamento já foi faturado.'});
  if(!dataIsoFin(b.vencimento))return res.status(400).json({error:'Informe o vencimento.'}); if(!(f.total>0))return res.status(400).json({error:'O total do fechamento deve ser maior que zero.'});
  const u=await tc.updateOne({_id:f._id,status:'rascunho'},{$set:{status:'faturado',faturado_em:now(),updated_at:now()}}); if(!u.modifiedCount)return res.status(409).json({error:'Este fechamento já foi faturado.'});
  const [y,m]=f.competencia.split('-'), det=[`Mensalidade R$ ${f.mensalidade.toFixed(2)}`]; if(f.exc_pb_qtd)det.push(`excedente P&B ${f.exc_pb_qtd} pág. R$ ${f.valor_exc_pb.toFixed(2)}`); if(f.exc_cor_qtd)det.push(`excedente Color ${f.exc_cor_qtd} pág. R$ ${f.valor_exc_cor.toFixed(2)}`);
  try{ const r=await tenantCol('financeiro_titulos',req).insertOne({tipo:'receber',descricao:`Contrato Ã¢â‚¬â€ fechamento ${m}/${y}`,categoria:'Contrato',cliente_id:f.cliente_id,fornecedor:'',documento:'',emissao:now().slice(0,10),competencia:f.competencia,vencimento:b.vencimento,valor:f.total,valor_pago:0,status:'aberto',forma_pagamento:strFin(b.forma_pagamento,30),centro_custo:'',parcela:'',grupo_id:'',baixas:[],observacoes:det.join('; '),origem:'fechamento',origem_id:String(f._id),created_at:now(),updated_at:now()});
    await tc.updateOne({_id:f._id},{$set:{titulo_id:r.insertedId.toString()}}); res.json({ok:true,titulo_id:r.insertedId.toString()});
  }catch(err){ await tc.updateOne({_id:f._id},{$set:{status:'rascunho',updated_at:now()}}); throw err; } }catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/financeiro/fechamentos/:id', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const tc=tenantCol('financeiro_fechamentos',req), f=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!f)return res.status(404).json({error:'Fechamento não encontrado.'}); if(f.status!=='rascunho')return res.status(409).json({error:'Fechamento faturado não pode ser excluÃ­do.'}); await tc.deleteOne({_id:f._id}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });

// BANCOS Ã¢â‚¬â€ contas, extrato importado de arquivo OFX e conciliação com os lançamentos de caixa. Não guarda senha nem acesso bancário.
const dataOfxFin=v=>{const m=String(v||'').match(/^(\d{4})(\d{2})(\d{2})/);return m?`${m[1]}-${m[2]}-${m[3]}`:'';};
const valorOfxFin=v=>{let t=String(v||'').replace(/\s/g,''); if(!t)return NaN; const vi=t.lastIndexOf(','), po=t.lastIndexOf('.');
  if(vi>-1&&po>-1)t=vi>po?t.replace(/\./g,'').replace(',','.'):t.replace(/,/g,''); else if(vi>-1)t=t.replace(',','.'); const n=Number(t); return Number.isFinite(n)?round2Fin(n):NaN;};
const entOfxFin=s=>String(s==null?'':s).replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&apos;/gi,"'").trim();
// Lê OFX nos dois formatos (SGML 1.x sem tags de fechamento nos campos, e XML 2.x); suporta conta corrente (STMTRS) e cartão (CCSTMTRS)
function parseOfxFin(txt){
  const t=String(txt||'').replace(/^\uFEFF/,''), i=t.search(/<OFX[>\s]/i); if(i<0)throw new Error('Este arquivo não parece ser um OFX (tag <OFX> não encontrada).');
  const corpo=t.slice(i), tag=(b,n)=>{const m=b.match(new RegExp('<'+n+'>\\s*([^<\\r\\n]*)','i'));return m?entOfxFin(m[1]):'';}, contas=[]; let m; const re=/<(STMTRS|CCSTMTRS)>([\s\S]*?)<\/\1>/gi;
  while((m=re.exec(corpo))){ const b=m[2], tr=[]; let x; const rt=/<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi; let seq=0;
    while((x=rt.exec(b))){ const c=x[1], data=dataOfxFin(tag(c,'DTPOSTED')), valor=valorOfxFin(tag(c,'TRNAMT')); if(!data||Number.isNaN(valor))continue; seq++;
      const nome=tag(c,'NAME'), memo=tag(c,'MEMO'), fitid=tag(c,'FITID')||`h:${data}|${valor}|${(memo||nome).slice(0,40)}|${seq}`;
      tr.push({fitid,data,valor,tipo:tag(c,'TRNTYPE'),descricao:(memo&&memo.length>=nome.length?memo:nome)||memo||nome,doc:tag(c,'CHECKNUM')||tag(c,'REFNUM')}); }
    const bal=b.match(/<LEDGERBAL>([\s\S]*?)<\/LEDGERBAL>/i), saldo=bal?valorOfxFin(tag(bal[1],'BALAMT')):NaN;
    contas.push({cartao:m[1].toUpperCase()==='CCSTMTRS',bankid:tag(b,'BANKID'),acctid:tag(b,'ACCTID'),tipo:tag(b,'ACCTTYPE'),moeda:tag(b,'CURDEF').toUpperCase(),dtini:dataOfxFin(tag(b,'DTSTART')),dtfim:dataOfxFin(tag(b,'DTEND')),saldo:Number.isNaN(saldo)?null:saldo,data_saldo:bal?dataOfxFin(tag(bal[1],'DTASOF')):'',transacoes:tr}); }
  if(!contas.length)throw new Error('Nenhum extrato foi encontrado dentro do arquivo OFX.'); return contas; }
const contaFin=b=>{ if(!strFin(b.nome))return{erro:'Informe o nome da conta.'}; const si=Number(b.saldo_inicial||0); if(!Number.isFinite(si))return{erro:'Saldo inicial inválido.'}; const tipo=['corrente','poupanca','caixa','cartao'].includes(b.tipo)?b.tipo:'corrente';
  return{d:{nome:strFin(b.nome),tipo,banco:strFin(b.banco,60),agencia:strFin(b.agencia,20),conta:strFin(b.conta,30),saldo_inicial:round2Fin(si),data_saldo_inicial:dataIsoFin(b.data_saldo_inicial)?b.data_saldo_inicial:'',ativa:b.ativa!==false}}; };
app.get('/api/financeiro/contas', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const cs=await tenantCol('financeiro_contas',req).find({}).sort({nome:1}).toArray(), ex=await tenantCol('financeiro_extrato',req).find({}).toArray();
  res.json(cs.map(c=>{ const id=c._id.toString(), l=ex.filter(e=>e.conta_id===id), mov=round2Fin(l.reduce((a,e)=>a+e.valor,0)), us=c.ultimo_saldo||null, ate=us?round2Fin(l.filter(e=>e.data<=us.data).reduce((a,e)=>a+e.valor,0)):0, pend=l.filter(e=>e.status==='pendente');
    return {...c,id,saldo_extrato:round2Fin((c.saldo_inicial||0)+mov),qtd_extrato:l.length,pendentes:pend.length,valor_pendente:round2Fin(pend.reduce((a,e)=>a+e.valor,0)),data_ultimo_mov:l.reduce((a,e)=>e.data>a?e.data:a,''),dif_saldo:us?round2Fin(us.valor-((c.saldo_inicial||0)+ate)):null}; })); }catch(e){res.status(500).json({error:e.message});} });
app.post('/api/financeiro/contas', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const r=contaFin(req.body||{}); if(r.erro)return res.status(400).json({error:r.erro}); const x=await tenantCol('financeiro_contas',req).insertOne({...r.d,created_at:now(),updated_at:now()}); res.json({ok:true,id:x.insertedId.toString()}); }catch(e){res.status(500).json({error:e.message});} });
app.put('/api/financeiro/contas/:id', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const b=req.body||{}; const r=contaFin(b); if(r.erro)return res.status(400).json({error:r.erro}); const tc=tenantCol('financeiro_contas',req), c=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!c)return res.status(404).json({error:'Conta não encontrada.'});
  let d=r.d;
  if(b.ajustar_saldo_para_banco&&c.ultimo_saldo){ const ex=await tenantCol('financeiro_extrato',req).find({conta_id:req.params.id}).toArray(); d={...d,saldo_inicial:round2Fin(c.ultimo_saldo.valor-ex.filter(e=>e.data<=c.ultimo_saldo.data).reduce((a,e)=>a+e.valor,0))}; }
  await tc.updateOne({_id:c._id},{$set:{...d,updated_at:now()}}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });
app.delete('/api/financeiro/contas/:id', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const tc=tenantCol('financeiro_contas',req), c=await tc.findOne({_id:new ObjectId(req.params.id)}); if(!c)return res.status(404).json({error:'Conta não encontrada.'});
  if(await tenantCol('financeiro_extrato',req).findOne({conta_id:req.params.id}))return res.status(409).json({error:'Conta com extrato importado não pode ser excluÃ­da. Desative-a.'}); await tc.deleteOne({_id:c._id}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });
app.post('/api/financeiro/extrato/importar', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const b=req.body||{}, tcc=tenantCol('financeiro_contas',req), conta=await tcc.findOne({_id:new ObjectId(b.conta_id)}); if(!conta)return res.status(404).json({error:'Escolha a conta que receberá o extrato.'});
  let ofx; try{ ofx=parseOfxFin(b.conteudo); }catch(e){ return res.status(400).json({error:e.message}); }
  let ex=ofx.length===1?ofx[0]:(ofx.find(x=>conta.ofx_acctid&&x.acctid===conta.ofx_acctid)||ofx[parseInt(b.indice,10)]); if(!ex)return res.status(409).json({codigo:'varias',error:'O arquivo tem mais de uma conta. Escolha qual importar.',contas:ofx.map((x,i)=>({indice:i,acctid:x.acctid,tipo:x.tipo,qtd:x.transacoes.length}))});
  if(ex.moeda&&ex.moeda!=='BRL'&&!b.confirmar_moeda&&conta.moeda_aceita!==ex.moeda)return res.status(409).json({codigo:'moeda',error:`A moeda deste arquivo é ${ex.moeda}, e não BRL (real). Confirme se deseja importar mesmo assim.`});
  if(conta.ofx_acctid&&ex.acctid&&conta.ofx_acctid!==ex.acctid&&!b.confirmar_conta)return res.status(409).json({codigo:'conta',error:`Este arquivo é da conta ${ex.acctid}, mas a conta escolhida está vinculada Ã  ${conta.ofx_acctid}. Confirme para importar mesmo assim.`});
  const te=tenantCol('financeiro_extrato',req), ja=new Set((await te.find({conta_id:req.body.conta_id,fitid:{$in:ex.transacoes.map(t=>t.fitid)}}).toArray()).map(x=>x.fitid)); let novas=0;
  for(const t of ex.transacoes){ if(ja.has(t.fitid))continue; ja.add(t.fitid); await te.insertOne({conta_id:b.conta_id,fitid:t.fitid,data:t.data,valor:t.valor,tipo:t.tipo,descricao:strFin(t.descricao,200),doc:strFin(t.doc,30),status:'pendente',vinculo:null,created_at:now()}); novas++; }
  const up={updated_at:now()}; if(ex.moeda&&ex.moeda!=='BRL')up.moeda_aceita=ex.moeda; if(!conta.ofx_acctid&&ex.acctid){up.ofx_acctid=ex.acctid;up.ofx_bankid=ex.bankid;} if(ex.saldo!==null&&ex.data_saldo&&(!conta.ultimo_saldo||ex.data_saldo>=conta.ultimo_saldo.data))up.ultimo_saldo={valor:ex.saldo,data:ex.data_saldo};
  await tcc.updateOne({_id:conta._id},{$set:up}); await tenantCol('financeiro_importacoes',req).insertOne({conta_id:b.conta_id,arquivo:strFin(b.arquivo,120),periodo_ini:ex.dtini,periodo_fim:ex.dtfim,moeda:ex.moeda,total:ex.transacoes.length,novas,duplicadas:ex.transacoes.length-novas,saldo_arquivo:ex.saldo,data_saldo:ex.data_saldo,created_at:now()});
  res.json({ok:true,total:ex.transacoes.length,novas,duplicadas:ex.transacoes.length-novas,periodo:[ex.dtini,ex.dtfim],saldo:ex.saldo,moeda:ex.moeda}); }catch(e){res.status(500).json({error:e.message});} });
app.get('/api/financeiro/extrato', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const q=req.query, f={}; if(q.conta_id)f.conta_id=String(q.conta_id).slice(0,40); if(['pendente','conciliado','lancado','ignorado'].includes(q.status))f.status=q.status; if(dataIsoFin(q.de)||dataIsoFin(q.ate)){f.data={}; if(dataIsoFin(q.de))f.data.$gte=q.de; if(dataIsoFin(q.ate))f.data.$lte=q.ate;}
  const l=await tenantCol('financeiro_extrato',req).find(f).sort({data:-1}).toArray(); res.json({total:l.length,itens:l.slice(0,1000).map(x=>({...x,id:x._id.toString()}))}); }catch(e){res.status(500).json({error:e.message});} });
// Sugestões: lançamentos de caixa de mesmo valor e tipo (crédito=receita, débito=despesa), até 7 dias de diferença, ainda não ligados a outro item do extrato
async function sugestoesFin(req,contaId){ const te=tenantCol('financeiro_extrato',req), todos=await te.find({conta_id:contaId}).toArray(), pend=todos.filter(e=>e.status==='pendente'); if(!pend.length)return {};
  const usados=new Set(todos.filter(e=>e.vinculo&&e.vinculo.ref_id).map(e=>e.vinculo.ref_id)), ds=pend.map(e=>e.data).sort(), dia=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
  const l=await col('financeiro').find({$and:[filtroFinanceiroTenant(req),{data:{$gte:dia(ds[0],-7),$lte:dia(ds[ds.length-1],7)}}]}).toArray(), out={};
  for(const e of pend){ const tipo=e.valor>=0?'receita':'despesa', cand=l.filter(x=>x.tipo===tipo&&!usados.has(x._id.toString())&&Math.abs(round2Fin(x.valor)-Math.abs(e.valor))<0.005).map(x=>({id:x._id.toString(),data:x.data,descricao:x.descricao||'',valor:x.valor,origem:x.origem||'',dias:Math.abs(Math.round((Date.parse(x.data+'T00:00:00Z')-Date.parse(e.data+'T00:00:00Z'))/86400000))})).filter(x=>x.dias<=7).sort((a,b)=>a.dias-b.dias).slice(0,4);
    if(cand.length)out[e._id.toString()]={candidatos:cand,auto:cand.length===1&&cand[0].dias<=3}; } return out; }
app.get('/api/financeiro/extrato/sugestoes', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ res.json({sugestoes:await sugestoesFin(req,String(req.query.conta_id||'').slice(0,40))}); }catch(e){res.status(500).json({error:e.message});} });
const itemExtratoFin=async(req,res)=>{ const te=tenantCol('financeiro_extrato',req), e=await te.findOne({_id:new ObjectId(req.params.id)}); if(!e){res.status(404).json({error:'Item do extrato não encontrado.'});return null;} return {te,e}; };
async function vincularFin(req,te,e,ref_id,status){ const u=await te.updateOne({_id:e._id,status:'pendente'},{$set:{status,vinculo:{tipo:'lancamento',ref_id},conciliado_em:now(),updated_at:now()}}); return u.modifiedCount>0; }
app.post('/api/financeiro/extrato/:id/conciliar', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const it=await itemExtratoFin(req,res); if(!it)return; const {te,e}=it; if(e.status!=='pendente')return res.status(409).json({error:'Este item já foi tratado.'});
  const ref=strFin((req.body||{}).ref_id,40), l=await col('financeiro').findOne({$and:[filtroFinanceiroTenant(req),{_id:new ObjectId(ref)}]}); if(!l)return res.status(404).json({error:'Lançamento não encontrado.'});
  if((l.tipo==='receita')!==(e.valor>=0)||Math.abs(round2Fin(l.valor)-Math.abs(e.valor))>=0.005)return res.status(400).json({error:'O lançamento não tem o mesmo tipo e valor do item do extrato.'});
  if(await te.findOne({'vinculo.ref_id':ref}))return res.status(409).json({error:'Este lançamento já está conciliado com outro item do extrato.'});
  if(!(await vincularFin(req,te,e,ref,'conciliado')))return res.status(409).json({error:'Este item já foi tratado.'}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });
app.post('/api/financeiro/extrato/:id/lancar', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const it=await itemExtratoFin(req,res); if(!it)return; const {te,e}=it, b=req.body||{}; if(e.status!=='pendente')return res.status(409).json({error:'Este item já foi tratado.'});
  const d=strFin(b.descricao,200)||e.descricao; const r=await tenantCol('financeiro',req).insertOne({tipo:e.valor>=0?'receita':'despesa',data:e.data,categoria:strFin(b.categoria,40)||'Outros',descricao:d,valor:Math.abs(e.valor),cliente_id:strFin(b.cliente_id,40),ref:'Extrato '+e.fitid.slice(0,30),forma:'Transferência',obs:'Lançado a partir do extrato bancário',origem:'extrato',origem_id:req.params.id,created_at:now(),updated_at:now()});
  if(!(await vincularFin(req,te,e,r.insertedId.toString(),'lancado'))){ await tenantCol('financeiro',req).deleteOne({_id:r.insertedId}); return res.status(409).json({error:'Este item já foi tratado.'}); } res.json({ok:true,id:r.insertedId.toString()}); }catch(e){res.status(500).json({error:e.message});} });
app.post('/api/financeiro/extrato/:id/ignorar', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const it=await itemExtratoFin(req,res); if(!it)return; const {te,e}=it; if(e.status!=='pendente')return res.status(409).json({error:'Este item já foi tratado.'});
  await te.updateOne({_id:e._id,status:'pendente'},{$set:{status:'ignorado',motivo:strFin((req.body||{}).motivo,200),updated_at:now()}}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });
app.post('/api/financeiro/extrato/:id/desfazer', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const it=await itemExtratoFin(req,res); if(!it)return; const {te,e}=it; if(e.status==='pendente')return res.status(409).json({error:'Este item já está pendente.'});
  if(e.status==='lancado'&&e.vinculo&&e.vinculo.ref_id){ const fc=tenantCol('financeiro',req), l=await fc.findOne({_id:new ObjectId(e.vinculo.ref_id)}); if(l&&l.origem==='extrato')await fc.deleteOne({_id:l._id}); }
  await te.updateOne({_id:e._id},{$set:{status:'pendente',vinculo:null,motivo:'',updated_at:now()}}); res.json({ok:true}); }catch(e){res.status(500).json({error:e.message});} });
app.post('/api/financeiro/extrato/conciliar-sugeridos', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const cid=String((req.body||{}).conta_id||'').slice(0,40), sg=await sugestoesFin(req,cid), te=tenantCol('financeiro_extrato',req), usados=new Set(); let n=0;
  for(const [id,s] of Object.entries(sg)){ if(!s.auto||usados.has(s.candidatos[0].id))continue; const e=await te.findOne({_id:new ObjectId(id)}); if(e&&await vincularFin(req,te,e,s.candidatos[0].id,'conciliado')){usados.add(s.candidatos[0].id);n++;} } res.json({ok:true,conciliados:n}); }catch(e){res.status(500).json({error:e.message});} });

app.post('/api/financeiro/extrato/remover-pendentes', requireAuth, requireFinanceiroAcesso, async (req,res) => { try{ const cid=strFin((req.body||{}).conta_id,40), tcc=tenantCol('financeiro_contas',req), conta=await tcc.findOne({_id:new ObjectId(cid)}); if(!conta)return res.status(404).json({error:'Conta não encontrada.'});
  const te=tenantCol('financeiro_extrato',req), l=await te.find({conta_id:cid}).toArray(), pend=l.filter(e=>e.status==='pendente'); for(const e of pend)await te.deleteOne({_id:e._id});
  if(l.length&&pend.length===l.length)await tcc.updateOne({_id:conta._id},{$set:{ultimo_saldo:null,updated_at:now()}}); res.json({ok:true,removidos:pend.length,mantidos:l.length-pend.length}); }catch(e){res.status(500).json({error:e.message});} });

// LANÃâ€¡AMENTOS MANUAIS (histórico sem OS)
app.get('/api/lancamentos', requireAuth, async (req,res) => {
  const d=await col('lancamentos').find().sort({data:-1}).toArray();
  res.json(d.map(x=>({...x,id:x._id.toString()})));
});
app.post('/api/lancamentos', requireAuth, async (req,res) => {
  try {
    const b=req.body;
    const r=await col('lancamentos').insertOne({
      data:b.data||'', tipo:b.tipo||'Visita Técnica',
      cliente_id:b.cliente_id||'', cliente_nome:b.cliente_nome||'',
      tecnico_id:b.tecnico_id||'', tecnico_nome:b.tecnico_nome||'',
      equipamento:b.equipamento||'', nserie:b.nserie||'',
      descricao:b.descricao||'', procedimento:b.procedimento||'',
      custo:+(b.custo||0), status:b.status||'ConcluÃ­do',
      obs:b.obs||'', created_at:now()
    });
    res.json({ok:true,id:r.insertedId.toString()});
  }catch(e){res.status(500).json({error:e.message});}
});
app.put('/api/lancamentos/:id', requireAuth, async (req,res) => {
  try {
    const b=req.body;
    await col('lancamentos').updateOne({_id:new ObjectId(req.params.id)},{$set:{
      data:b.data||'', tipo:b.tipo||'Visita Técnica',
      cliente_id:b.cliente_id||'', cliente_nome:b.cliente_nome||'',
      tecnico_id:b.tecnico_id||'', tecnico_nome:b.tecnico_nome||'',
      equipamento:b.equipamento||'', nserie:b.nserie||'',
      descricao:b.descricao||'', procedimento:b.procedimento||'',
      custo:+(b.custo||0), status:b.status||'ConcluÃ­do', obs:b.obs||''
    }});
    res.json({ok:true});
  }catch(e){res.status(500).json({error:e.message});}
});
app.delete('/api/lancamentos/:id', requireAuth, async (req,res) => {
  try{await col('lancamentos').deleteOne({_id:new ObjectId(req.params.id)});res.json({ok:true});}
  catch(e){res.status(500).json({error:e.message});}
});

// RESET DE SENHA
// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ RECUPERAÃâ€¡ÃÆ’O DE SENHA Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// Gera código de 6 dÃ­gitos numéricos (mais amigável que token hex)
function gerarCodigo() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

// Envia email via Yahoo SMTP
async function enviarEmail(destinatario, nome, codigo) {
  const nodemailer = require('nodemailer');
  const smtpUser = process.env.SMTP_USER || 'clairtonalves@yahoo.com.br';
  const smtpPass = process.env.SMTP_PASS; // Senha de app Yahoo em variável de ambiente
  if (!smtpPass) throw new Error('SMTP_PASS não configurado nas variáveis de ambiente.');
  const transporter = nodemailer.createTransport({
    host: 'smtp.mail.yahoo.com',
    port: 587,
    secure: false,
    auth: { user: smtpUser, pass: smtpPass },
    tls: { rejectUnauthorized: false }
  });
  await transporter.sendMail({
    from: `"Orion Print" <${smtpUser}>`,
    to: destinatario,
    subject: 'Ã°Å¸â€Â Código de Recuperação Ã¢â‚¬â€ Orion Print',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #ddd;border-radius:10px">
        <div style="text-align:center;margin-bottom:20px">
          <div style="background:#0d1f3c;display:inline-block;padding:10px 20px;border-radius:8px">
            <span style="color:#e07818;font-size:20px;font-weight:800;letter-spacing:2px">ORION PRINT</span>
          </div>
        </div>
        <p style="color:#333;font-size:15px">Olá, <b>${nome}</b>!</p>
        <p style="color:#555;font-size:14px">Recebemos uma solicitação para redefinir sua senha. Use o código abaixo:</p>
        <div style="background:#f4f6fb;border:2px dashed #1e4080;border-radius:10px;text-align:center;padding:24px;margin:20px 0">
          <span style="font-size:40px;font-weight:900;letter-spacing:10px;color:#0d1f3c">${codigo}</span>
        </div>
        <p style="color:#888;font-size:12px">Ã¢ÂÂ± Este código expira em <b>15 minutos</b>.</p>
        <p style="color:#888;font-size:12px">Se você não solicitou isso, ignore este email.</p>
        <hr style="border:none;border-top:1px solid #eee;margin:20px 0">
        <p style="color:#aaa;font-size:11px;text-align:center">Orion Soluções Ã¢â‚¬â€ Sistema de Assistência Técnica</p>
      </div>
    `
  });
}

// Envia mensagem via Telegram Bot API
// Setup: criar bot via @BotFather Ã¢â€ â€™ obter TOKEN Ã¢â€ â€™ usuário inicia conversa com o bot Ã¢â€ â€™ obter CHAT_ID via /api/telegram-updates
async function enviarTelegram(chatId, nome, codigo) {
  const https = require('https');
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN não configurado. Crie um bot via @BotFather no Telegram e adicione o token nas variáveis de ambiente do Railway.');
  if (!chatId) throw new Error('Chat ID do Telegram não cadastrado para este usuário.');
  const text = encodeURIComponent(
    `Ã°Å¸â€Â Orion Print Ã¢â‚¬â€ Recuperação de Senha\n\nOlá, ${nome}!\n\nSeu código de verificação é:\n\n${codigo}\n\nÃ¢ÂÂ± Expira em 15 minutos.\n\nSe não foi você, ignore esta mensagem.`
  );
  const url = `https://api.telegram.org/bot${token}/sendMessage?chat_id=${chatId}&text=${text}`;
  return new Promise((resolve, reject) => {
    https.get(url, (r) => {
      let data = '';
      r.on('data', d => data += d);
      r.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.ok) resolve(json);
          else reject(new Error(`Telegram API: ${json.description || 'Erro desconhecido'}`));
        } catch(e) { reject(new Error('Resposta inválida do Telegram: ' + data)); }
      });
    }).on('error', reject);
  });
}

// Endpoint auxiliar: lista os últimos contatos do bot (para obter chat_id dos usuários)
app.get('/api/telegram-updates', requireAuth, requireAdmin, async (req, res) => {
  const https = require('https');
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  if (!token) return res.status(400).json({ error: 'TELEGRAM_BOT_TOKEN não configurado.' });
  const url = `https://api.telegram.org/bot${token}/getUpdates?limit=20`;
  https.get(url, (r) => {
    let data = '';
    r.on('data', d => data += d);
    r.on('end', () => {
      try {
        const json = JSON.parse(data);
        if (!json.ok) return res.status(500).json({ error: json.description });
        const updates = (json.result || []).map(u => ({
          chat_id: u.message?.chat?.id,
          username: u.message?.chat?.username || '',
          nome: (u.message?.chat?.first_name || '') + ' ' + (u.message?.chat?.last_name || ''),
          texto: u.message?.text || '',
          data: u.message?.date ? new Date(u.message.date * 1000).toLocaleString('pt-BR') : ''
        })).filter(u => u.chat_id);
        res.json(updates);
      } catch(e) { res.status(500).json({ error: 'Resposta inválida do Telegram.' }); }
    });
  }).on('error', e => res.status(500).json({ error: e.message }));
});

app.post('/api/forgot-password', rlLogin, async (req, res) => {
  try {
    const { login, canal } = req.body; // canal: 'email' | 'whatsapp'
    if (!login) return res.status(400).json({ error: 'Informe o login ou email.' });
    const user = await col('users').findOne({ $or: [{ login }, { email: login }] });
    // Segurança: não revelar se usuário existe
    if (!user) return res.json({ ok: true, msg: 'Se o cadastro for encontrado, o código será enviado.' });

    const codigo = gerarCodigo();
    const expiry = Date.now() + 15 * 60 * 1000; // 15 min
    await col('users').updateOne(
      { _id: user._id },
      { $set: { reset_codigo: codigo, reset_expiry: expiry, reset_tentativas: 0 } }
    );

    if (canal === 'telegram') {
      const chatId = user.telegram_chat_id || '';
      if (!chatId) return res.status(400).json({ error: 'Este usuário não tem Telegram cadastrado no sistema. Tente pelo email.' });
      try {
        await enviarTelegram(chatId, user.nome, codigo);
        const chatMask = String(chatId).slice(-4);
        return res.json({ ok: true, msg: `Código enviado via Telegram (conta com final ...${chatMask}). Verifique o app!` });
      } catch(e) {
        console.error('Telegram error:', e.message);
        return res.status(500).json({ error: 'Erro ao enviar via Telegram: ' + e.message });
      }
    } else {
      // Canal email (padrão)
      const emailDest = user.email || '';
      if (!emailDest) return res.status(400).json({ error: 'Este usuário não tem email cadastrado. Tente pelo WhatsApp.' });
      try {
        await enviarEmail(emailDest, user.nome, codigo);
        // Mascarar email: c***@yahoo.com.br
        const [eu, ed] = emailDest.split('@');
        const emailMask = eu[0] + '***@' + ed;
        return res.json({ ok: true, msg: `Código enviado para ${emailMask}. Verifique sua caixa de entrada!` });
      } catch(e) {
        console.error('Email error:', e.message);
        return res.status(500).json({ error: 'Erro ao enviar email: ' + e.message });
      }
    }
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/reset-password', rlLogin, async (req, res) => {
  try {
    const { login, codigo, nova_senha } = req.body;
    if (!login || !codigo || !nova_senha) return res.status(400).json({ error: 'Dados incompletos.' });
    if (nova_senha.length < 4) return res.status(400).json({ error: 'A senha deve ter ao menos 4 caracteres.' });
    const user = await col('users').findOne({ $or: [{ login }, { email: login }] });
    if (!user) return res.status(400).json({ error: 'Usuário não encontrado.' });
    // Verificar expiração
    if (!user.reset_codigo || !user.reset_expiry || Date.now() > user.reset_expiry) {
      return res.status(400).json({ error: 'Código expirado. Solicite um novo.' });
    }
    // Limitar tentativas (máx 5)
    const tentativas = (user.reset_tentativas || 0) + 1;
    if (tentativas > 5) {
      await col('users').updateOne({ _id: user._id }, { $unset: { reset_codigo: '', reset_expiry: '', reset_tentativas: '' } });
      return res.status(400).json({ error: 'Muitas tentativas. Solicite um novo código.' });
    }
    if (user.reset_codigo !== String(codigo).trim()) {
      await col('users').updateOne({ _id: user._id }, { $set: { reset_tentativas: tentativas } });
      return res.status(400).json({ error: `Código incorreto. Tentativa ${tentativas}/5.` });
    }
    // Código correto Ã¢â‚¬â€ atualiza senha e limpa campos de reset
    await col('users').updateOne(
      { _id: user._id },
      {
        $set: { senha_hash: bcrypt.hashSync(nova_senha, 10) },
        $unset: { reset_codigo: '', reset_expiry: '', reset_tentativas: '' }
      }
    );
    res.json({ ok: true, msg: 'Senha redefinida com sucesso! Você já pode fazer login.' });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// Teste de envio Telegram
app.post('/api/test-telegram', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { chat_id } = req.body;
    if (!chat_id) return res.status(400).json({ error: 'Informe o Chat ID.' });
    await enviarTelegram(String(chat_id), 'Administrador', '123456');
    res.json({ ok: true, msg: `Mensagem de teste enviada para o chat ${chat_id}!` });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ AGENDA / CALENDÃRIO Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
app.get('/api/agenda', requireAuth, async (req,res) => {
  try {
    const { mes, ano } = req.query;
    let filter = {};
    if (mes && ano) {
      // Filtra pelo mês/ano
      const prefixo = `${ano}-${String(mes).padStart(2,'0')}`;
      filter = { $or: [
        { data_inicio: { $regex: '^' + prefixo } },
        { data_fim: { $regex: '^' + prefixo } }
      ]};
    }
    const d = await col('agenda').find(filter).sort({ data_inicio: 1, hora_inicio: 1 }).toArray();
    res.json(d.map(x => ({ ...x, id: x._id.toString() })));
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/agenda', requireAuth, async (req,res) => {
  try {
    const b = req.body;
    const r = await col('agenda').insertOne({
      titulo: b.titulo || '',
      tipo: b.tipo || 'Visita', // Visita, OS, Preventiva, Reunião, Outros
      data_inicio: b.data_inicio || '',
      hora_inicio: b.hora_inicio || '',
      data_fim: b.data_fim || b.data_inicio || '',
      hora_fim: b.hora_fim || '',
      tecnico_id: b.tecnico_id || '',
      tecnico_nome: b.tecnico_nome || '',
      cliente_id: b.cliente_id || '',
      cliente_nome: b.cliente_nome || '',
      os_id: b.os_id || '',
      os_num: b.os_num || '',
      descricao: b.descricao || '',
      local: b.local || '',
      status: b.status || 'Agendado', // Agendado, Confirmado, ConcluÃ­do, Cancelado
      cor: b.cor || '',
      criado_por: req.session.user?.nome || '',
      created_at: now()
    });
    res.json({ ok: true, id: r.insertedId.toString() });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/agenda/:id', requireAuth, async (req,res) => {
  try {
    const b = req.body;
    await col('agenda').updateOne({ _id: new ObjectId(req.params.id) }, { $set: {
      titulo: b.titulo || '',
      tipo: b.tipo || 'Visita',
      data_inicio: b.data_inicio || '',
      hora_inicio: b.hora_inicio || '',
      data_fim: b.data_fim || b.data_inicio || '',
      hora_fim: b.hora_fim || '',
      tecnico_id: b.tecnico_id || '',
      tecnico_nome: b.tecnico_nome || '',
      cliente_id: b.cliente_id || '',
      cliente_nome: b.cliente_nome || '',
      os_id: b.os_id || '',
      os_num: b.os_num || '',
      descricao: b.descricao || '',
      local: b.local || '',
      status: b.status || 'Agendado',
      cor: b.cor || ''
    }});
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/agenda/:id', requireAuth, async (req,res) => {
  try { await col('agenda').deleteOne({ _id: new ObjectId(req.params.id) }); res.json({ ok: true }); }
  catch(e) { res.status(500).json({ error: e.message }); }
});

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ RESET DO SISTEMA Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// Apaga TODOS os dados, preservando APENAS o usuário master (coringa)
app.post('/api/reset-system', requireAuth, async (req, res) => {
  try {
    const u = req.session.user;
    if (!u?.isMaster && u?.login !== 'master') {
      return res.status(403).json({ error: 'Acesso negado. Apenas o usuário master pode executar esta operação.' });
    }
    const { confirmacao } = req.body;
    if (confirmacao !== 'APAGAR TUDO') {
      return res.status(400).json({ error: 'Confirmação inválida. Digite exatamente: APAGAR TUDO' });
    }
    const colecoes = [
      'users','tecnicos','clientes','equipamentos',
      'ordens','laboratorio','historico',
      'estoque','estoque_movs',
      'supr_cli','supr_movs',
      'logistica','abastecimento','checklist','manutencao',
      'pedidos_pecas','eq_baixados',
      'lancamentos','contratos','financeiro',
      'counter','sessions','notificacoes','configuracoes','agenda'
    ];
    const resultados = {};
    for (const nome of colecoes) {
      try {
        const r = await db.collection(nome).deleteMany({});
        resultados[nome] = r.deletedCount;
      } catch(e) { resultados[nome] = `erro: ${e.message}`; }
    }

    // Recriar apenas o usuário master (coringa) e o counter de OS
    const masterPass = process.env.MASTER_PASSWORD || process.env.ADMIN_PASSWORD || 'admin123';
    await db.collection('users').insertOne({
      login: u.login, nome: u.nome || 'Master',
      senha_hash: u.senha_hash,
      role: 'admin', isMaster: true, ativo: 1,
      created_at: now()
    });
    await db.collection('counter').insertOne({ _id: 'os', valor: 0 });

    // Destruir sessão atual (todas as outras já foram apagadas da collection)
    req.session.destroy(() => {});
    res.json({ ok: true, msg: 'Sistema zerado. Todos os dados foram apagados. Faça login novamente.', resultados });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ PORTAL DO CLIENTE Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

function requirePortal(req,res,next){
  if(req.session.portal_cliente) return next();
  res.status(401).json({error:'Não autenticado no portal'});
}

// Servir portal.html em /portal e /portal/*
app.get('/portal', (req,res) => res.sendFile(path.join(__dirname,'public','portal.html')));
app.get('/portal/*', (req,res) => res.sendFile(path.join(__dirname,'public','portal.html')));

// Login do portal (cliente)
app.post('/api/portal/login', rlPortal, async (req,res) => {
  try {
    const { login, senha } = req.body;
    if (!login || !senha) return res.status(400).json({error:'Informe login e senha.'});
    const cliente = await col('clientes').findOne({ portal_login: login });
    if (!cliente) return res.status(401).json({error:'Usuário ou senha inválidos.'});
    if (!cliente.portal_ativo) return res.status(403).json({error:'Acesso ao portal desativado. Contate o suporte.'});
    const ok = await bcrypt.compare(senha, cliente.portal_senha_hash||'');
    if (!ok) return res.status(401).json({error:'Usuário ou senha inválidos.'});
    await col('clientes').updateOne({_id:cliente._id},{$set:{portal_ultimo_acesso:now()}});
    req.session.portal_cliente = { id: cliente._id.toString(), nome: cliente.nome, email: cliente.email||'' };
    res.json({ ok:true, nome: cliente.nome });
  } catch(e) { res.status(500).json({error:e.message}); }
});

// Logout do portal
app.post('/api/portal/logout', (req,res) => {
  req.session.portal_cliente = null;
  res.json({ok:true});
});

// Sessão atual do portal
app.get('/api/portal/me', (req,res) => {
  if (!req.session.portal_cliente) return res.status(401).json({error:'Não autenticado'});
  res.json(req.session.portal_cliente);
});

// OS do cliente logado
app.get('/api/portal/ordens', requirePortal, async (req,res) => {
  try {
    const cid = req.session.portal_cliente.id;
    const ordens = await col('ordens').find({cliente_id: cid}).sort({data_ab:-1}).toArray();
    const tecnicos = await col('tecnicos').find().toArray();
    res.json(ordens.map(o => ({
      id: o._id.toString(),
      num: o.num,
      data_ab: o.data_ab,
      data_atend: o.data_atend||'',
      modelo: o.modelo||'',
      nserie: o.nserie||'',
      defeito: o.defeito||'',
      status: o.status,
      sla_deadline: o.sla_deadline||null,
      tecnico_nome: tecnicos.find(t=>t._id.toString()===o.tecnico_id)?.nome||'Em definição',
      tipo: o.tipo||'',
      procedimento: o.procedimento||'',
      pecas: o.pecas||'',
      obs: o.obs||'',
      total: o.total||0,
    })));
  } catch(e) { res.status(500).json({error:e.message}); }
});

// Abrir chamado pelo portal
app.post('/api/portal/chamado', requirePortal, async (req,res) => {
  try {
    const cid = req.session.portal_cliente.id;
    const b = req.body;
    const cliente = await col('clientes').findOne({_id: new ObjectId(cid)});
    if (!cliente) return res.status(404).json({error:'Cliente não encontrado.'});
    const ctr = await col('counter').findOneAndUpdate({_id:'os'},{$inc:{valor:1}},{upsert:true,returnDocument:'after'});
    const num = `OS-${new Date().getFullYear()}-${String(ctr.valor).padStart(4,'0')}`;
    await col('ordens').insertOne({
      num, data_ab: now().slice(0,10),
      tecnico_id:'', cliente_id: cid,
      contato: b.contato||cliente.contato||'',
      tel: b.tel||cliente.tel||'',
      end_logradouro: cliente.end_logradouro||'',
      modelo: b.modelo||'', nserie: b.nserie||'',
      contador: b.contador||'',
      defeito: b.defeito||'', procedimento:'', pecas:'', obs: b.obs||'',
      viag:0, alim:0, hosp:0, comb:0, ped:0, outros:0, total:0,
      data_chamado: now().slice(0,10), data_atend:'',
      hora_chegada:'', hora_saida:'',
      status:'Aberta', checklist:[], sig_tec:'', sig_cli:'',
      tipo: b.tipo||'Corretiva',
      sla_prazo: b.sla_prazo||'24h',
      sla_deadline: null,
      origem: 'portal',
      // Sem o tenant_id a OS ficava no banco mas não aparecia na lista de OS do sistema (que filtra por empresa)
      tenant_id: cliente.tenant_id || TENANT_PADRAO,
      created_at: now()
    });
    res.json({ok:true, num});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// Equipamentos do cliente
app.get('/api/portal/equipamentos', requirePortal, async (req,res) => {
  try {
    const cid = req.session.portal_cliente.id;
    const eqs = await col('equipamentos').find({cliente_id: cid}).toArray();
    res.json(eqs.map(e=>({id:e._id.toString(), nome:e.nome, marca:e.marca||'', modelo:e.modelo||'', nserie:e.nserie||'', status:e.status||'Ativo'})));
  } catch(e) { res.status(500).json({error:e.message}); }
});

// PDF de uma OS especÃ­fica (somente do cliente logado)
app.get('/api/portal/ordens/:id/pdf', requirePortal, async (req,res) => {
  try {
    const cid = req.session.portal_cliente.id;
    const ordem = await col('ordens').findOne({_id: new ObjectId(req.params.id), cliente_id: cid});
    if (!ordem) return res.status(404).json({error:'OS não encontrada.'});
    const cliente = await col('clientes').findOne({_id: new ObjectId(cid)});
    const tecnico = ordem.tecnico_id ? await col('tecnicos').findOne({_id: new ObjectId(ordem.tecnico_id)}) : null;
    const cfg = await col('configuracoes').findOne({}) || {};
    // Retorna dados para o frontend gerar o PDF (via print)
    res.json({
      ordem: {...ordem, id:ordem._id.toString()},
      cliente: {...cliente, id:cliente._id.toString()},
      tecnico: tecnico ? {...tecnico, id:tecnico._id.toString()} : null,
      empresa: { nome: cfg.nome||'Orion Soluções', cnpj: cfg.cnpj||'', tel: cfg.tel||'', email: cfg.email_empresa||'' }
    });
  } catch(e) { res.status(500).json({error:e.message}); }
});

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ PORTAL: Acompanhamento em tempo real das OS (SSE) Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// Mapa de clientes conectados via SSE: clienteId Ã¢â€ â€™ [res, ...]
const _sseClientes = new Map();

app.get('/api/portal/ordens/stream', requirePortal, (req, res) => {
  const cid = req.session.portal_cliente.id;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  // Registra o cliente
  if (!_sseClientes.has(cid)) _sseClientes.set(cid, []);
  _sseClientes.get(cid).push(res);

  // Heartbeat a cada 25s para manter conexão viva
  const hb = setInterval(() => { try { res.write(':heartbeat\n\n'); } catch(_){} }, 25000);

  req.on('close', () => {
    clearInterval(hb);
    const arr = _sseClientes.get(cid)||[];
    const idx = arr.indexOf(res);
    if (idx > -1) arr.splice(idx, 1);
  });
});

// Função auxiliar: notifica cliente via SSE quando uma OS muda
function notificarPortalCliente(clienteId, evento, dados) {
  const arr = _sseClientes.get(clienteId);
  if (!arr || !arr.length) return;
  const msg = `event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`;
  arr.forEach(res => { try { res.write(msg); } catch(_){} });
}

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ ADMIN: Gerenciar acesso portal dos clientes Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// Criar/atualizar credenciais do portal para um cliente
app.post('/api/clientes/:id/portal-acesso', requireAuth, requireAdmin, async (req,res) => {
  try {
    const { login, senha, ativo } = req.body;
    if (!login || !senha) return res.status(400).json({error:'Login e senha são obrigatórios.'});
    // Verifica se login já existe em outro cliente
    const existe = await col('clientes').findOne({portal_login: login, _id:{$ne: new ObjectId(req.params.id)}});
    if (existe) return res.status(400).json({error:'Este login já está em uso por outro cliente.'});
    const hash = await bcrypt.hash(senha, 10);
    await col('clientes').updateOne({_id: new ObjectId(req.params.id)},{$set:{
      portal_login: login,
      portal_senha_hash: hash,
      portal_ativo: ativo !== false,
      portal_criado_em: now()
    }});
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// Enviar link/credenciais por email
app.post('/api/clientes/:id/portal-enviar-email', requireAuth, requireAdmin, async (req,res) => {
  try {
    const cliente = await col('clientes').findOne({_id: new ObjectId(req.params.id)});
    if (!cliente) return res.status(404).json({error:'Cliente não encontrado.'});
    if (!cliente.email) return res.status(400).json({error:'Cliente não tem email cadastrado.'});
    if (!cliente.portal_login) return res.status(400).json({error:'Cliente não tem acesso ao portal configurado.'});
    const cfg = await col('configuracoes').findOne({}) || {};
    const empresa = cfg.nome || 'Orion Soluções';
    const url = req.body.url || `${req.protocol}://${req.get('host')}/portal`;
    await enviarEmailPortal(cliente.email, cliente.nome, cliente.portal_login, req.body.senha_temp||'', url, empresa);
    res.json({ok:true, msg:`Email enviado para ${cliente.email}`});
  } catch(e) { res.status(500).json({error:e.message}); }
});

async function enviarEmailPortal(dest, nome, login, senha, url, empresa) {
  const nodemailer = require('nodemailer');
  const smtpUser = process.env.SMTP_USER || 'clairtonalves@yahoo.com.br';
  const smtpPass = process.env.SMTP_PASS;
  if (!smtpPass) throw new Error('SMTP_PASS não configurado.');
  const transporter = nodemailer.createTransport({
    host:'smtp.mail.yahoo.com', port:587, secure:false,
    auth:{ user:smtpUser, pass:smtpPass },
    tls:{ rejectUnauthorized:false }
  });
  await transporter.sendMail({
    from:`"${empresa}" <${smtpUser}>`,
    to: dest,
    subject:`Ã°Å¸â€â€˜ Seu acesso ao Portal do Cliente Ã¢â‚¬â€ ${empresa}`,
    html:`
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #ddd;border-radius:10px">
        <div style="text-align:center;margin-bottom:24px">
          <div style="background:#0d1f3c;display:inline-block;padding:10px 24px;border-radius:8px">
            <span style="color:#e07818;font-size:20px;font-weight:800;letter-spacing:2px">${empresa.toUpperCase()}</span>
          </div>
        </div>
        <p style="color:#333;font-size:15px">Olá, <b>${nome}</b>!</p>
        <p style="color:#555;font-size:14px">Seu acesso ao <b>Portal do Cliente</b> foi criado. Use as credenciais abaixo para acompanhar seus chamados:</p>
        <div style="background:#f4f6fb;border:1.5px solid #d0d8ee;border-radius:10px;padding:20px;margin:20px 0">
          <table style="width:100%;font-size:14px;color:#333">
            <tr><td style="padding:6px 0;color:#666">Ã°Å¸â€— Link de acesso:</td><td><a href="${url}" style="color:#1e4080;font-weight:700">${url}</a></td></tr>
            <tr><td style="padding:6px 0;color:#666">Ã°Å¸â€˜Â¤ Usuário:</td><td><b style="font-family:monospace;font-size:15px">${login}</b></td></tr>
            ${senha?`<tr><td style="padding:6px 0;color:#666">Ã°Å¸â€Â Senha:</td><td><b style="font-family:monospace;font-size:15px">${senha}</b></td></tr>`:''}
          </table>
        </div>
        <p style="color:#888;font-size:12px">Recomendamos que você altere sua senha após o primeiro acesso.</p>
        <hr style="border:none;border-top:1px solid #eee;margin:20px 0">
        <p style="color:#aaa;font-size:11px;text-align:center">${empresa} Ã¢â‚¬â€ Portal do Cliente</p>
      </div>`
  });
}

// Listar clientes com info de acesso ao portal (para tela de admin)
app.get('/api/portal/clientes-acesso', requireAuth, requireAdmin, async (req,res) => {
  try {
    const clientes = await tenantCol('clientes', req).find().sort({nome:1}).toArray();
    res.json(clientes.map(c=>({
      id: c._id.toString(), nome: c.nome, email: c.email||'',
      portal_login: c.portal_login||'',
      portal_ativo: c.portal_ativo||false,
      portal_criado_em: c.portal_criado_em||'',
      portal_ultimo_acesso: c.portal_ultimo_acesso||''
    })));
  } catch(e) { res.status(500).json({error:e.message}); }
});

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ DOWNLOAD DO AGENTE Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ DOWNLOAD PACOTE AGENTE (agente + config personalizado em ZIP) Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

// Gerador de ZIP mÃ­nimo sem dependência externa
function gerarZip(arquivos) {
  // arquivos = [{ nome, conteudo: Buffer }]
  const partes = [];
  const centralDir = [];
  let offset = 0;

  const crc32 = (buf) => {
    let crc = 0xffffffff;
    const table = [];
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[i] = c;
    }
    for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };

  const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

  for (const { nome, conteudo } of arquivos) {
    const nBuf  = Buffer.from(nome, 'utf8');
    const crc   = crc32(conteudo);
    const local = Buffer.concat([
      Buffer.from([0x50,0x4b,0x03,0x04]), // signature
      u16(20), u16(0), u16(0),            // version, flags, compression (store)
      u16(0), u16(0),                     // mod time, mod date
      u32(crc), u32(conteudo.length), u32(conteudo.length),
      u16(nBuf.length), u16(0),           // name len, extra len
      nBuf, conteudo,
    ]);
    partes.push(local);
    centralDir.push(Buffer.concat([
      Buffer.from([0x50,0x4b,0x01,0x02]), // central dir signature
      u16(20), u16(20), u16(0), u16(0),  // ver_made, ver_needed, flags, compression
      u16(0), u16(0),                    // mod time, mod date
      u32(crc), u32(conteudo.length), u32(conteudo.length),
      u16(nBuf.length), u16(0), u16(0),  // name, extra, comment len
      u16(0), u16(0), u32(0),            // disk, attrs
      u32(offset),                        // local header offset
      nBuf,
    ]));
    offset += local.length;
  }

  const cdBuf  = Buffer.concat(centralDir);
  const eocd   = Buffer.concat([
    Buffer.from([0x50,0x4b,0x05,0x06]),  // end of central dir
    u16(0), u16(0),                       // disk numbers
    u16(arquivos.length), u16(arquivos.length),
    u32(cdBuf.length), u32(offset),
    u16(0),                               // comment len
  ]);

  return Buffer.concat([...partes, cdBuf, eocd]);
}



// Consulta se já existe um OrionAgente.exe enviado, e quando.
app.get('/api/monitor/exe-info', requireAuth, requireAdmin, async (req, res) => {
  try {
    const cfg = await col('configuracoes').findOne({ chave: 'agente_exe_url' });
    res.json({ url: cfg?.valor || null, atualizado_em: cfg?.atualizado_em || null });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// Recebe o OrionAgente.exe compilado (via pkg) e publica como asset de uma
// Release fixa no GitHub Ã¢â‚¬â€ é esse arquivo que /download/pacote-agente/:clienteId
// empacota pros clientes baixarem.
// Publica o OrionAgente.exe como asset de uma Release fixa no GitHub Ã¢â‚¬â€ sem
// limite de 10MB (GitHub aceita até 2GB por asset), sem custo, sem cartão.
// Precisa de GITHUB_TOKEN (fine-grained PAT, permissão Contents: Read and write)
// e GITHUB_REPO (formato "owner/repo") nas variáveis de ambiente.
const GITHUB_REPO  = process.env.GITHUB_REPO  || 'clalves13/ORIONS-BELT';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GITHUB_RELEASE_TAG = 'agente-exe';

async function ghApi(path, opts = {}) {
  const r = await fetch(`https://api.github.com${path}`, {
    ...opts,
    headers: {
      'Authorization': `Bearer ${GITHUB_TOKEN}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'orion-at-server',
      ...(opts.headers || {}),
    },
  });
  return r;
}

app.post('/api/monitor/upload-exe', requireAuth, requireAdmin, uploadExe.single('exe'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
    if (!req.file.originalname.toLowerCase().endsWith('.exe')) {
      return res.status(400).json({ error: 'O arquivo precisa ser um .exe' });
    }
    if (!GITHUB_TOKEN) {
      return res.status(400).json({ error: 'GITHUB_TOKEN não configurado nas variáveis de ambiente do servidor.' });
    }

    // 1. Acha (ou cria) a release fixa que sempre guarda a versão mais recente
    let releaseRes = await ghApi(`/repos/${GITHUB_REPO}/releases/tags/${GITHUB_RELEASE_TAG}`);
    let release;
    if (releaseRes.status === 404) {
      const createRes = await ghApi(`/repos/${GITHUB_REPO}/releases`, {
        method: 'POST',
        body: JSON.stringify({
          tag_name: GITHUB_RELEASE_TAG,
          name: 'OrionAgente.exe (versão atual)',
          body: 'Release fixa Ã¢â‚¬â€ sempre contém a versão mais recente do OrionAgente.exe. Gerenciada automaticamente pelo sistema.',
          draft: false,
          prerelease: false,
        }),
      });
      if (!createRes.ok) {
        const errBody = await createRes.text();
        throw new Error(`Falha ao criar release no GitHub: ${createRes.status} ${errBody}`);
      }
      release = await createRes.json();
    } else if (releaseRes.ok) {
      release = await releaseRes.json();
    } else {
      throw new Error(`Falha ao consultar release no GitHub: ${releaseRes.status}`);
    }

    // 2. Se já existe um asset com esse nome, apaga antes (GitHub não deixa
    // reenviar com o mesmo nome sem apagar o anterior primeiro)
    const existente = (release.assets || []).find(a => a.name === 'OrionAgente.exe');
    if (existente) {
      await ghApi(`/repos/${GITHUB_REPO}/releases/assets/${existente.id}`, { method: 'DELETE' });
    }

    // 3. Sobe o arquivo novo como asset da release
    const uploadRes = await fetch(
      `https://uploads.github.com/repos/${GITHUB_REPO}/releases/${release.id}/assets?name=OrionAgente.exe`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${GITHUB_TOKEN}`,
          'Content-Type': 'application/octet-stream',
          'User-Agent': 'orion-at-server',
        },
        body: req.file.buffer,
      }
    );
    if (!uploadRes.ok) {
      const errBody = await uploadRes.text();
      throw new Error(`Falha ao enviar .exe pro GitHub: ${uploadRes.status} ${errBody}`);
    }
    const asset = await uploadRes.json();

    await col('configuracoes').updateOne(
      { chave: 'agente_exe_url' },
      { $set: { chave: 'agente_exe_url', valor: asset.browser_download_url, atualizado_em: now(), tamanho: req.file.size } },
      { upsert: true }
    );

    res.json({ ok: true, tamanho_mb: (req.file.size / 1024 / 1024).toFixed(1), url: asset.browser_download_url });
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/download/pacote-agente/:clienteId', requireAuth, async (req, res) => {
  try {
    const cliente = await tenantCol('clientes', req).findOne({ _id: new ObjectId(req.params.clienteId) });
    if (!cliente) return res.status(404).json({ error: 'Cliente não encontrado' });
    if (!cliente.monitor_key) return res.status(400).json({ error: 'Este cliente não possui chave de monitoramento. Gere a chave primeiro.' });

    // Busca URL do .exe no Cloudinary
    const exeCfg = await col('configuracoes').findOne({ chave: 'agente_exe_url' });
    if (!exeCfg?.valor) {
      return res.status(400).json({
        error: 'O executável OrionAgente.exe ainda não foi enviado ao servidor. ' +
               'Compile o agente e faça o upload em: Configurações Ã¢â€ â€™ Monitor Ã¢â€ â€™ Enviar Executável.'
      });
    }

    const nomeSeguro = (cliente.nome || 'cliente').toLowerCase().replace(/[^a-z0-9]/g, '_');
    // Deriva a URL do próprio request, em vez de hardcode Ã¢â‚¬â€ evita quebrar de novo
    // numa próxima migração de host (já quebrou indo de Railway pro Render).
    const baseUrl = `${req.protocol}://${req.get('host')}`;

    const config = {
      serverUrl:   baseUrl,
      clientKey:   cliente.monitor_key,
      clientId:    cliente._id.toString(),
      clientNome:  cliente.nome,
      intervalMin: 15,
      subnet:      '',
      snmpTimeout: 3000,
      snmpRetries: 1,
      snmpCommunity: 'public',
    };

    // Baixa o .exe do GitHub Releases (em memória) Ã¢â‚¬â€ segue redirecionamento,
    // já que o browser_download_url do GitHub redireciona (302) pra CDN.
    function baixarComRedirect(url, tentativas = 5) {
      return new Promise((resolve, reject) => {
        if (tentativas <= 0) return reject(new Error('Muitos redirecionamentos ao baixar o .exe'));
        https.get(url, { headers: { 'User-Agent': 'orion-at-server' } }, (r) => {
          if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
            r.resume();
            return resolve(baixarComRedirect(r.headers.location, tentativas - 1));
          }
          const chunks = [];
          r.on('data', c => chunks.push(c));
          r.on('end', () => resolve(Buffer.concat(chunks)));
          r.on('error', reject);
        }).on('error', reject);
      });
    }
    const exeBuffer = await baixarComRedirect(exeCfg.valor);

    const LEIA_ME =
`Orion Agente Ã¢â‚¬â€ Pacote de Instalação
Cliente: ${cliente.nome}
Gerado em: ${new Date().toLocaleString('pt-BR')}

INSTALAÃâ€¡ÃÆ’O (apenas 2 passos):
  1. Extraia esta pasta para qualquer lugar do PC (mantenha OrionAgente.exe e config.json juntos)
  2. Clique com o botão direito em "OrionAgente.exe" Ã¢â€ â€™ Executar como administrador
     Ã¢â€ â€™ se o Windows avisar, clique em "Mais informações" Ã¢â€ â€™ "Executar assim mesmo"

  O instalador faz automaticamente:
    Ã¢â‚¬Â¢ Copia os arquivos para C:\\OrionAgente
    Ã¢â‚¬Â¢ Agenda o agente como tarefa do Windows (conta SYSTEM, sem janela), iniciando junto com o PC
    Ã¢â‚¬Â¢ Inicia o agente imediatamente
    Ã¢â‚¬Â¢ Substitui qualquer versão anterior do agente
  O registro de atividade fica em C:\\OrionAgente\\agente.log

COMANDOS ÃÅ¡TEIS (prompt como Administrador):
  schtasks /Query /TN OrionAgente   Ã¢â‚¬â€ mostra se a tarefa existe
  schtasks /Run   /TN OrionAgente   Ã¢â‚¬â€ inicia
  schtasks /End   /TN OrionAgente   Ã¢â‚¬â€ para

DESINSTALAÃâ€¡ÃÆ’O:
  OrionAgente.exe --desinstalar   (como Administrador)

PARA TESTAR SEM INSTALAR:
  OrionAgente.exe --executar

AJUSTES OPCIONAIS (edite C:\\OrionAgente\\config.json e reinicie a tarefa):
  "subnets": ["192.168.5", "192.168.6"]
      Redes a varrer. Vazio = automático (todas as redes privadas reais do PC).
  "snmpCommunity": "..."
      Se a impressora não responde com a community padrão "public".
  "snmpV3": { "user": "...", "level": "authPriv", "authProtocol": "sha", "authKey": "...", "privProtocol": "aes", "privKey": "..." }
      Para impressoras que só aceitam SNMP v3. Sem este campo, o agente usa SNMP v2c.

Suporte: Orion Soluções Ã¢â‚¬â€ ${baseUrl}
`;

    const arquivos = [
      { nome: 'OrionAgente.exe', conteudo: exeBuffer },
      { nome: 'config.json',     conteudo: Buffer.from(JSON.stringify(config, null, 2), 'utf8') },
      { nome: 'LEIA-ME.txt',     conteudo: Buffer.from(LEIA_ME, 'utf8') },
    ];

    const zip = gerarZip(arquivos);

    res.setHeader('Content-Disposition', `attachment; filename="orion-agente-${nomeSeguro}.zip"`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', zip.length);
    res.send(zip);

  } catch(e) { res.status(500).json({ error: e.message }); }
});


// Rota legada mantida por compatibilidade (redireciona para explicação)
app.get('/download/agente/:clienteId?', requireAuth, async (req, res) => {
  try {

    const clienteId = req.params.clienteId || req.query.clienteId;

    if (!clienteId) {
      return res.status(400).json({
        error: 'Cliente ID obrigatório.'
      });
    }

    return res.redirect(`/download/pacote-agente/${clienteId}`);

  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ MONITORAMENTO DE IMPRESSORAS Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

app.post('/api/monitor/registrar-agente', rlAgente, async (req,res) => {
  try {
    const { clientKey, hostname, agente_ver } = req.body;
    if (!clientKey) return res.status(400).json({ error: 'Chave obrigatória' });
    const cliente = await col('clientes').findOne({ monitor_key: clientKey });
    if (!cliente) return res.status(403).json({ error: 'Chave inválida' });
    await col('clientes').updateOne({ _id: cliente._id }, { $set: { monitor_ativo: true, monitor_hostname: hostname||'', monitor_agente_ver: agente_ver||'', monitor_ultimo_registro: now() } });
    res.json({ ok: true, clientId: cliente._id.toString(), clientNome: cliente.nome });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/monitor/ping', (req,res) => {
  const key = req.headers['x-orion-key'] || req.query.key;
  res.json({ status: 'ok', timestamp: now(), key_recebida: !!key });
});

// Sem contato do agente por mais que isso = impressora tratada como OFFLINE (intervalo padrão do agente: 15 min).
const MON_LIMITE_MS = 45*60*1000;
const monOnline = i => i.online !== false && !!i.ultimo_contato && (Date.now() - new Date(i.ultimo_contato).getTime()) < MON_LIMITE_MS;
app.post('/api/monitor/telemetria', rlAgente, async (req,res) => {
  try {
    const { clientKey, clientId, hostname, platform, agente_ver, timestamp, impressoras } = req.body;
    if (!clientKey) return res.status(401).json({ error: 'Chave ausente.' });
    const cliente = await col('clientes').findOne({ monitor_key: clientKey });
    if (!cliente) return res.status(403).json({ error: 'Chave inválida.' });
    const cid = cliente._id.toString();
    // Agentes 1.0.1 mandavam 0 em P&B e Color quando a impressora não informa a divisão: 0 + 0 com total > 0 = "não informado"
    for (const i of (impressoras||[])) {
      if (i && Number(i.paginas_total) > 0 && !Number(i.paginas_pb) && !Number(i.paginas_color)) { i.paginas_pb = null; i.paginas_color = null; }
    }
    await col('monitor_telemetria').insertOne({ cliente_id:cid, cliente_nome:cliente.nome, monitor_key:clientKey, hostname:hostname||'', platform:platform||'', agente_ver:agente_ver||'', timestamp:timestamp||now(), impressoras:impressoras||[], created_at:now() });
    for (const imp of (impressoras||[])) {
      // Identidade do card: rede = IP; USB = tipo + nome (USB não tem IP; antes o filtro usava o nome mas o
      // documento gravava ip:null, então a cada rodada era criado um card novo).
      const ehUsb = imp.tipo === 'usb';
      let filtro = ehUsb ? { cliente_id:cid, tipo:'usb', nome: imp.nome||'' } : { cliente_id:cid, ip: imp.ip||imp.nome||'' };
      const serie = String(imp.serial||'').trim();
      if (!ehUsb && serie.length >= 5) {
        // O dado real substitui o card simulado do mesmo equipamento (mesmo nÃ‚Âº de série)
        await col('monitor_impressoras').deleteMany({ cliente_id:cid, serial:serie, _sim:true });
        // Mesmo equipamento com IP novo: atualiza o card existente em vez de criar outro
        if (!(await col('monitor_impressoras').findOne(filtro))) {
          const porSerie = await col('monitor_impressoras').findOne({ cliente_id:cid, serial:serie, _sim:{ $ne:true } });
          if (porSerie) filtro = { _id: porSerie._id };
        }
      }
      const anterior = await col('monitor_impressoras').findOne(filtro); // leitura da rodada passada, ANTES de sobrescrever
      await col('monitor_impressoras').updateOne(filtro, { $set:{ ...imp, cliente_id:cid, cliente_nome:cliente.nome, monitor_key:clientKey, ultimo_contato:now(), online:true }}, { upsert:true });
      if (ehUsb) { // limpa duplicados antigos da mesma impressora USB (mantém o mais recente)
        const dup = await col('monitor_impressoras').find(filtro).sort({ ultimo_contato:-1 }).toArray();
        if (dup.length > 1) await col('monitor_impressoras').deleteMany({ _id:{ $in: dup.slice(1).map(d=>d._id) } });
      }

      // Ã¢â€â‚¬Ã¢â€â‚¬ Detecção automática de troca de toner (consumo real, não lançamento manual) Ã¢â€â‚¬Ã¢â€â‚¬
      // Sinal: nÃ­vel estava baixo (<=15%) na leitura anterior e subiu muito (+40 pontos) agora.
      // Esse salto só acontece em um cenário real: alguém trocou o cartucho.
      if (anterior && anterior.toner) {
        const CORES = [
          { chave:'preto',   item:'toner_preto'   },
          { chave:'magenta', item:'toner_magenta' },
          { chave:'ciano',   item:'toner_ciano'   },
          { chave:'amarelo', item:'toner_amarelo' },
        ];
        for (const { chave, item } of CORES) {
          const antes  = anterior.toner[chave];
          const agoraN = imp.toner?.[chave];
          if (antes===null || antes===undefined || agoraN===null || agoraN===undefined) continue;
          const trocou = antes <= 15 && (agoraN - antes) >= 40;
          if (!trocou) continue;
          const modelo = String(imp.descricao || imp.nome || imp.ip || 'Impressora').split(';')[0].trim();
          const horario = timestamp || now();
          const contTotal = Number(imp.paginas_total) || null;
          const serie = String(imp.serial || '');
          // Estoque do cliente: baixa 1 unidade (mesma lógica da saÃ­da manual)
          let row = await col('supr_cli').findOne({ cliente_id: cid });
          if (!row) { await col('supr_cli').insertOne({ cliente_id:cid, toner_preto:0, toner_magenta:0, toner_ciano:0, toner_amarelo:0, grampos:0 }); row = await col('supr_cli').findOne({ cliente_id:cid }); }
          const estAntes = row[item] || 0;
          const upd = {}; upd[item] = Math.max(0, estAntes - 1);
          await col('supr_cli').updateOne({ cliente_id: cid }, { $set: upd });
          // Rendimento do cartucho anterior: páginas impressas desde a troca anterior desta cor nesta impressora
          const fPrev = { cliente_id:cid, item, origem:'agente_auto' };
          if (serie) fPrev.serie = serie; else fPrev.ip = imp.ip || '';
          const prev = (await col('supr_movs').find(fPrev).sort({ created_at:-1 }).limit(1).toArray())[0];
          const rendimento = (prev && prev.contador_total && contTotal && contTotal > prev.contador_total)
            ? { paginas: contTotal - prev.contador_total, desde: prev.detectado_em || prev.created_at } : null;
          // Registros próximos (só fatos encontrados nos dados; não provam quem trocou o cartucho)
          const d3 = new Date(Date.now() - 3*864e5).toISOString().slice(0,10);
          const relacionados = [];
          (await col('supr_movs').find({ cliente_id:cid, item, tipo:'saida', origem:{ $ne:'agente_auto' }, data:{ $gte:d3 } }).toArray())
            .forEach(m => relacionados.push({ tipo:'saida_manual', data:m.data, tecnico:m.tecnico_nome || '' }));
          if (serie) {
            for (const o of await col('ordens').find({ cliente_id:cid, nserie:serie, data_ab:{ $gte:d3 } }).toArray()) {
              let tn = ''; try { if (o.tecnico_id) tn = (await col('tecnicos').findOne({ _id:new ObjectId(o.tecnico_id) }))?.nome || ''; } catch (e) {}
              relacionados.push({ tipo:'os', num:o.num || '', data:o.data_ab, tecnico:tn });
            }
          }
          await col('supr_movs').insertOne({
            cliente_id: cid, tipo:'saida', item, quantidade:1,
            data: String(horario).slice(0,10),
            tecnico_id:'', tecnico_nome:'Detecção automática (Agente SNMP)',
            obs:`Troca automática do toner ${chave} Ã¢â‚¬â€ ${modelo}${serie?` (série ${serie})`:''}${imp.ip?` Ã‚Â· IP ${imp.ip}`:''}. NÃ­vel ${antes}% Ã¢â€ â€™ ${agoraN}%.`,
            origem:'agente_auto', cor:chave, nivel_antes:antes, nivel_depois:agoraN,
            impressora:modelo, fabricante:imp.fabricante||'', ip:imp.ip||'', serie,
            contador_total:contTotal, contador_pb:Number(imp.paginas_pb)||null, contador_cor:Number(imp.paginas_color)||null,
            detectado_em:horario, estoque_antes:estAntes, estoque_depois:upd[item], rendimento_anterior:rendimento, relacionados,
            created_at: now()
          });
          await col('notificacoes').insertOne({
            tipo:'info', modulo:'monitor', titulo:`Troca de toner detectada Ã¢â‚¬â€ ${cliente.nome}`,
            msg:`${modelo}: toner ${chave} de ${antes}% para ${agoraN}%. SaÃ­da automática lançada (estoque do cliente: ${estAntes} Ã¢â€ â€™ ${upd[item]}).`,
            cliente_id: cid, lida:false, created_at: now()
          });
        }
      }

      // Atualiza contador do equipamento cadastrado pelo número de série
      if (imp.serial && imp.paginas_total) {
        await col('equipamentos').updateOne(
          { cliente_id: cid, nserie: imp.serial },
          { $set: { contador: imp.paginas_total, ultimo_contador_em: now() } }
        );
      }

      // Equipamento ligado manualmente (série ausente ou diferente): também recebe o contador
      if (imp.paginas_total) {
        try {
          const regLig = await col('monitor_impressoras').findOne(imp.serial ? { cliente_id:cid, serial:imp.serial } : { cliente_id:cid, ip:imp.ip });
          if (regLig?.equipamento_id) await col('equipamentos').updateOne({ _id:new ObjectId(regLig.equipamento_id), cliente_id:cid }, { $set:{ contador:imp.paginas_total, ultimo_contador_em:now() } });
        } catch (e) {}
      }

      // Notificação interna
      if (imp.toner?.preto !== null && imp.toner?.preto < 10) {
        await col('notificacoes').insertOne({ tipo:'critico', modulo:'monitor', titulo:`Toner crÃ­tico Ã¢â‚¬â€ ${cliente.nome}`, msg:`Impressora ${imp.ip||imp.nome} com toner preto em ${imp.toner.preto}%`, cliente_id:cid, lida:false, created_at:now() });
      }
      if (imp.erros?.length > 0) {
        await col('notificacoes').insertOne({ tipo:'aviso', modulo:'monitor', titulo:`Erro na impressora Ã¢â‚¬â€ ${cliente.nome}`, msg:`${imp.ip||imp.nome}: ${imp.erros.join(', ')}`, cliente_id:cid, lida:false, created_at:now() });
      }

      // Alertas por e-mail (anti-spam: 1 alerta por impressora a cada 4h)
      const _emailDest = cliente.email;
      const _impId = `${cid}:${imp.ip||imp.serial||''}`;
      if (imp.toner?.preto !== null && imp.toner?.preto < 10 && _podeAlertar(`toner:${_impId}`)) {
        enviarAlertaMonitor(_emailDest, cliente.nome,
          `Ã¢Å¡Â  Toner crÃ­tico Ã¢â‚¬â€ ${imp.descricao||imp.ip}`,
          `<p style="color:#c00;font-size:14px">Ã°Å¸–Â¨ <b>${imp.descricao||imp.ip}</b> (${imp.ip})</p>
           <p>Toner preto em <b style="color:#c00">${imp.toner.preto}%</b> Ã¢â‚¬â€ necessita reposição urgente.</p>`
        ).catch(()=>{});
      }
      if (!imp.online && _podeAlertar(`offline:${_impId}`)) {
        enviarAlertaMonitor(_emailDest, cliente.nome,
          `Ã°Å¸â€Â´ Impressora offline Ã¢â‚¬â€ ${imp.descricao||imp.ip}`,
          `<p style="color:#c00;font-size:14px">Ã°Å¸–Â¨ <b>${imp.descricao||imp.ip}</b> (${imp.ip})</p>
           <p>A impressora está <b>offline</b> e não está respondendo na rede.</p>`
        ).catch(()=>{});
      }
      if (imp.erros?.includes('sem-papel') && _podeAlertar(`papel:${_impId}`)) {
        enviarAlertaMonitor(_emailDest, cliente.nome,
          `Ã°Å¸â€œâ€ž Sem papel Ã¢â‚¬â€ ${imp.descricao||imp.ip}`,
          `<p style="color:#c06000;font-size:14px">Ã°Å¸–Â¨ <b>${imp.descricao||imp.ip}</b> (${imp.ip})</p>
           <p>A impressora está <b>sem papel</b>.</p>`
        ).catch(()=>{});
      }
    }
    const limite = new Date(Date.now() - MON_LIMITE_MS).toISOString();
    await col('monitor_impressoras').updateMany({ cliente_id:cid, ultimo_contato:{ $lt:limite } }, { $set:{ online:false } });
    _monClienteCache = null; // invalida cache de integração
    res.json({ ok:true, recebido:(impressoras||[]).length });
  } catch(e) { res.status(500).json({ error:e.message }); }
});

app.post('/api/clientes/:id/monitor-key', requireAuth, requireAdmin, async (req,res) => {
  try {
    const key = require('crypto').randomBytes(24).toString('hex');
    const r = await tenantCol('clientes', req).updateOne({ _id:new ObjectId(req.params.id) }, { $set:{ monitor_key:key, monitor_ativo:true, monitor_key_criada:now() } });
    if (!r.matchedCount) return res.status(404).json({ error:'Cliente não encontrado' });
    _monClienteCache = null;
    res.json({ ok:true, key });
  } catch(e) { res.status(500).json({ error:e.message }); }
});

// Ã¢â€â‚¬Ã¢â€â‚¬ INTEGRAÃâ€¡ÃÆ’O ORION VIEW Ã¢â€ â€ ORION PRINT Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// Cache leve de clientes (monitor_key Ã¢â€ â€™ { id, nome }) para evitar N+1 queries
let _monClienteCache = null;
let _monClienteCacheAt = 0;
async function getMonClienteMap() {
  if (_monClienteCache && Date.now() - _monClienteCacheAt < 30000) return _monClienteCache;
  const rows = await col('clientes').find({ monitor_key: { $exists:true, $ne:'' } }).toArray();
  _monClienteCache = new Map(rows.map(c => [c.monitor_key, { id: c._id.toString(), nome: c.nome }]));
  _monClienteCacheAt = Date.now();
  return _monClienteCache;
}
// Enriquece lista de impressoras: substitui cliente_id/cliente_nome pelos dados reais do cadastro
async function enrichImps(imps) {
  const map = await getMonClienteMap();
  return imps.map(i => {
    const cli = i.monitor_key ? map.get(i.monitor_key) : null;
    if (cli) return { ...i, cliente_id: cli.id, cliente_nome: cli.nome };
    return { ...i, cliente_nome: i.cliente_nome || '(cliente não cadastrado)' };
  });
}
// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

// Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â CONCILIAÃâ€¡ÃÆ’O: monitor Ã— cadastro de equipamentos Ã— contratos Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â
const _nSerie = s => String(s||'').toUpperCase().replace(/[\s\-_.]/g,'');
const _nTxt = s => String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const _modeloMon = i => String(i.descricao||i.nome||'').split(';')[0].trim();
function _impResumo(i){
  return { id:String(i._id), cliente_id:i.cliente_id||'', ip:i.ip||'', serial:i.serial||'', modelo:_modeloMon(i), fabricante:i.fabricante||'',
    online:monOnline(i), ultimo_contato:i.ultimo_contato||null, contador:i.paginas_total??null, contador_pb:i.paginas_pb??null, contador_cor:i.paginas_color??null,
    toner:i.toner||null, erros:i.erros||[] };
}
function _eqResumo(e,nomes){
  return { id:String(e._id), nome:e.nome||'', marca:e.marca||'', modelo:e.modelo||'', nserie:e.nserie||'', cliente_id:e.cliente_id||'',
    cliente_nome:(nomes&&nomes[e.cliente_id])||'', status:e.localizacao_status||e.status||'No cliente' };
}
// Liga cada impressora do monitor a um equipamento do cadastro: 1Ã‚Âº vÃ­nculo manual (equipamento_id), 2Ã‚Âº mesmo cliente + mesma série.
function concLigar(eqs, imps){
  const porId = new Map(eqs.map(e=>[String(e._id),e]));
  const porSerie = new Map();
  eqs.forEach(e=>{ const s=_nSerie(e.nserie); if(s && e.cliente_id) porSerie.set(e.cliente_id+'|'+s, e); });
  const usados = new Set(), pares = [], semPar = [];
  imps.forEach(i=>{
    let e=null, via='';
    if(i.equipamento_id && porId.has(String(i.equipamento_id))){ e=porId.get(String(i.equipamento_id)); via='manual'; }
    else { const s=_nSerie(i.serial); if(s){ e=porSerie.get(i.cliente_id+'|'+s)||null; if(e) via='serie'; } }
    if(e && !usados.has(String(e._id))){ usados.add(String(e._id)); pares.push({imp:i,eq:e,via}); } else semPar.push(i);
  });
  return { pares, semPar, usados };
}
function concCalcular({eqs, imps, clientes, contratos}){
  const nomes = {}; clientes.forEach(c=>{ nomes[String(c._id)] = c.nome||''; });
  const st = e => e.localizacao_status||e.status||'No cliente';
  const { pares, semPar, usados } = concLigar(eqs, imps);
  const out = { ligados:[], monitor_sem_cadastro:[], cadastro_sem_monitor:[], conflitos:[], contrato:[] };
  const eqPorSerie = new Map(); eqs.forEach(e=>{ const s=_nSerie(e.nserie); if(s) eqPorSerie.set(s,e); });
  const parecidos = (a,b)=>{ const x=_nTxt(a), y=_nTxt(b); return !!x && !!y && (x.includes(y)||y.includes(x)); };
  pares.forEach(({imp,eq,via})=>{
    const dv=[]; const mm=_modeloMon(imp);
    if(mm && (eq.modelo||eq.nome) && !parecidos(mm, eq.modelo||eq.nome)) dv.push('Modelo diferente: cadastro "'+(eq.modelo||eq.nome)+'" Ã— monitor "'+mm+'"');
    if(String(eq.cliente_id||'')!==String(imp.cliente_id||'')) dv.push('Cliente diferente entre o cadastro e o monitor');
    if(st(eq)!=='No cliente') dv.push('Cadastrado como "'+st(eq)+'", mas está respondendo no monitor do cliente');
    if(!_nSerie(eq.nserie) && imp.serial) dv.push('Cadastro sem nÃ‚Âº de série (o monitor informa '+imp.serial+')');
    out.ligados.push({ imp:_impResumo(imp), eq:_eqResumo(eq,nomes), via, divergencias:dv, cliente_nome:nomes[imp.cliente_id]||'' });
  });
  semPar.forEach(i=>{
    const s=_nSerie(i.serial); const outro = s ? eqPorSerie.get(s) : null;
    if(outro && !usados.has(String(outro._id)) && String(outro.cliente_id)!==String(i.cliente_id)){
      out.conflitos.push({ imp:_impResumo(i), eq:_eqResumo(outro,nomes), cliente_nome:nomes[i.cliente_id]||'', motivo:'Série cadastrada em outro cliente ('+(nomes[outro.cliente_id]||'sem cliente')+')' });
      return;
    }
    const mm=_modeloMon(i);
    const cands = eqs.filter(e=>String(e.cliente_id)===String(i.cliente_id) && !usados.has(String(e._id)) && st(e)!=='Baixado')
      .sort((a,b)=>(parecidos(mm,a.modelo||a.nome)?0:1)-(parecidos(mm,b.modelo||b.nome)?0:1));
    out.monitor_sem_cadastro.push({ imp:_impResumo(i), cliente_nome:nomes[i.cliente_id]||'', sugestoes:cands.slice(0,8).map(e=>_eqResumo(e,nomes)) });
  });
  eqs.filter(e=>e.cliente_id && st(e)==='No cliente' && !usados.has(String(e._id)) && nomes[e.cliente_id]!==undefined).forEach(e=>{
    out.cadastro_sem_monitor.push({ eq:_eqResumo(e,nomes), cliente_nome:nomes[e.cliente_id]||'',
      candidatos: semPar.filter(i=>String(i.cliente_id)===String(e.cliente_id)).map(_impResumo) });
  });
  // contratos ativos Ã— cadastro Ã— monitor
  const porId = new Map(eqs.map(e=>[String(e._id),e]));
  const parPorEq = new Map(pares.map(p=>[String(p.eq._id),p]));
  const ativos = contratos.filter(c=>nomes[c.cliente_id]!==undefined && ['Ativo','Suspenso'].includes(c.status));
  const noContrato = new Set();
  ativos.forEach(c=>{
    (Array.isArray(c.itens)?c.itens:[]).forEach(it=>{
      let e = it.equipamento_id ? porId.get(String(it.equipamento_id)) : null;
      if(!e && it.serie){ const s=_nSerie(it.serie); e = eqs.find(x=>String(x.cliente_id)===String(c.cliente_id) && _nSerie(x.nserie)===s) || null; }
      const base = { contrato_id:String(c._id), cliente_nome:nomes[c.cliente_id]||'', item:[it.marca,it.modelo,it.serie].filter(Boolean).join(' Ã‚Â· ')||'item sem descrição' };
      if(!e){ out.contrato.push({...base, tipo:'sem_cadastro', texto:'Item do contrato não encontrado no cadastro de equipamentos'}); return; }
      noContrato.add(String(e._id));
      if(st(e)!=='No cliente') out.contrato.push({...base, tipo:'situacao', texto:'O contrato ativo prevê o equipamento no cliente, mas o cadastro mostra "'+st(e)+'"'});
      const p = parPorEq.get(String(e._id));
      if(!p) out.contrato.push({...base, tipo:'sem_monitor', texto:'Equipamento do contrato sem monitor ligado'});
      else if(!monOnline(p.imp)) out.contrato.push({...base, tipo:'offline', texto:'Equipamento do contrato sem contato com o monitor'});
    });
  });
  pares.forEach(p=>{
    if(noContrato.has(String(p.eq._id))) return;
    if(!ativos.some(c=>String(c.cliente_id)===String(p.imp.cliente_id))) return;
    out.contrato.push({ contrato_id:'', cliente_nome:nomes[p.imp.cliente_id]||'', item:[p.eq.marca,p.eq.modelo,p.eq.nserie].filter(Boolean).join(' Ã‚Â· '), tipo:'fora_contrato', texto:'Monitorado e ligado ao cliente, mas fora dos contratos ativos' });
  });
  out.resumo = { ligados:out.ligados.length, divergencias:out.ligados.filter(l=>l.divergencias.length).length, monitor_sem_cadastro:out.monitor_sem_cadastro.length,
                 cadastro_sem_monitor:out.cadastro_sem_monitor.length, conflitos:out.conflitos.length, contrato:out.contrato.length };
  return out;
}
// Dados vivos do monitor para cada equipamento do cadastro (ligação por vÃ­nculo manual ou por série)
async function eqMonitorMap(eqs){
  try{
    const cids=[...new Set(eqs.map(e=>e.cliente_id).filter(Boolean))];
    if(!cids.length) return ()=>null;
    const imps=await col('monitor_impressoras').find({cliente_id:{$in:cids},_sim:{$ne:true},oculta:{$ne:true}}).toArray();
    const { pares } = concLigar(eqs, imps);
    const mapa=new Map(pares.map(p=>[String(p.eq._id),p]));
    return e=>{ const p=mapa.get(String(e._id)); if(!p) return null; const r=_impResumo(p.imp); r.via=p.via; return r; };
  }catch(err){ return ()=>null; }
}
app.get('/api/monitor/conciliacao', requireAuth, async (req,res) => {
  try{
    const clientes=await tenantCol('clientes',req).find().toArray();
    const cids=clientes.map(c=>String(c._id));
    const eqs=await tenantCol('equipamentos',req).find().toArray();
    const imps=cids.length?await col('monitor_impressoras').find({cliente_id:{$in:cids},_sim:{$ne:true},oculta:{$ne:true}}).toArray():[];
    const contratos=cids.length?await col('contratos').find({cliente_id:{$in:cids}}).toArray():[];
    res.json(concCalcular({eqs,imps,clientes,contratos}));
  }catch(e){ res.status(500).json({error:e.message}); }
});
app.post('/api/monitor/vincular', requireAuth, async (req,res) => {
  try{
    const { imp_id, equipamento_id, preencher_serie } = req.body||{};
    const imp=await col('monitor_impressoras').findOne({_id:new ObjectId(imp_id)});
    const eq=await tenantCol('equipamentos',req).findOne({_id:new ObjectId(equipamento_id)});
    if(!imp||!eq) return res.status(404).json({error:'Impressora ou equipamento não encontrado.'});
    const cli=await tenantCol('clientes',req).findOne({_id:new ObjectId(imp.cliente_id)});
    if(!cli) return res.status(403).json({error:'O cliente desta impressora não pertence a esta empresa.'});
    if(String(eq.cliente_id)!==String(imp.cliente_id)) return res.status(400).json({error:'O equipamento pertence a outro cliente. Ajuste o cliente no cadastro antes de ligar.'});
    await col('monitor_impressoras').updateMany({equipamento_id:String(eq._id),_id:{$ne:imp._id}},{$unset:{equipamento_id:''}});
    await col('monitor_impressoras').updateOne({_id:imp._id},{$set:{equipamento_id:String(eq._id)}});
    if(preencher_serie && !_nSerie(eq.nserie) && imp.serial) await tenantCol('equipamentos',req).updateOne({_id:eq._id},{$set:{nserie:String(imp.serial)}});
    if(imp.paginas_total) await tenantCol('equipamentos',req).updateOne({_id:eq._id},{$set:{contador:imp.paginas_total,ultimo_contador_em:now()}});
    res.json({ok:true});
  }catch(e){ res.status(500).json({error:e.message}); }
});
app.post('/api/monitor/cadastrar', requireAuth, async (req,res) => {
  try{
    const imp=await col('monitor_impressoras').findOne({_id:new ObjectId((req.body||{}).imp_id)});
    if(!imp) return res.status(404).json({error:'Impressora não encontrada.'});
    const cli=await tenantCol('clientes',req).findOne({_id:new ObjectId(imp.cliente_id)});
    if(!cli) return res.status(403).json({error:'O cliente desta impressora não pertence a esta empresa.'});
    const modelo=_modeloMon(imp)||imp.ip||'Impressora';
    const r=await tenantCol('equipamentos',req).insertOne({cliente_id:imp.cliente_id,nome:modelo,marca:imp.fabricante||'',modelo,nserie:imp.serial||'',contador:imp.paginas_total||0,data_inst:'',contrato_ate:'',localizacao:'',localizacao_status:'No cliente',status:'No cliente',obs:'Cadastrado a partir do monitor',created_at:now()});
    await col('monitor_impressoras').updateOne({_id:imp._id},{$set:{equipamento_id:r.insertedId.toString()}});
    res.json({ok:true,id:r.insertedId.toString()});
  }catch(e){ res.status(500).json({error:e.message}); }
});

app.get('/api/monitor/impressoras', requireAuth, async (req,res) => {
  try {
    // P1 FILTRO ADMIN
    const { cliente_id, ocultas } = req.query;
    const filtro = cliente_id ? { cliente_id } : {};
    if (ocultas !== '1') filtro.oculta = { $ne:true };
    const imps = await col('monitor_impressoras').find(filtro).sort({ ultimo_contato:-1 }).toArray();
    // Ã¢â€â‚¬Ã¢â€â‚¬ Integração: resolve nomes reais do cadastro de clientes Ã¢â€â‚¬Ã¢â€â‚¬
    // P2 ENRIQUECE
    const enriched = await enrichImps(imps);
    // Calcula o percentual de gasto de toner por cor para cada impressora, usando o rendimento_anterior
    // da ultima troca automatica e o rendimento nominal do equipamento vinculado (ou do contrato).
    for (const imp of enriched) {
      try {
        const eq = imp.serial ? await tenantCol('equipamentos', req).findOne({ nserie: imp.serial }) : null;
        const nominalPB = eq ? (eq.rendimento_nominal_pb || 0) : 0;
        const nominalCor = eq ? (eq.rendimento_nominal_cor || 0) : 0;
        const movs = await col('supr_movs').find({ cliente_id: imp.cliente_id, origem: 'agente_auto' }).sort({ created_at: -1 }).limit(8).toArray();
        const ultPB = movs.find(m => m.cor === 'preto');
        const ultCor = movs.find(m => m.cor !== 'preto');
        imp.toner_gasto_pb = (ultPB && ultPB.rendimento_anterior && nominalPB) ? calcTonerGasto(ultPB.rendimento_anterior.paginas, nominalPB) : null;
        imp.toner_gasto_cor = (ultCor && ultCor.rendimento_anterior && nominalCor) ? calcTonerGasto(ultCor.rendimento_anterior.paginas, nominalCor) : null;
      } catch (e) { /* silencioso */ }
    }
    res.json(enriched.map(i => {
      const { mib_amostra, ...resto } = i;
      // online é calculado pelo tempo desde o último contato (o agente parado/PC desligado não envia nada)
      return { ...resto, id:i._id.toString(), online: monOnline(i), tem_diagnostico: !!mib_amostra,
               sem_contato_min: i.ultimo_contato ? Math.round((Date.now()-new Date(i.ultimo_contato).getTime())/60000) : null };
    }));
  } catch(e) { res.status(500).json({ error:e.message }); }
});

// Excluir card: o agente continua enviando, mas o card fica oculto (não é recriado). Dá para restaurar.
app.delete('/api/monitor/impressoras/:id', requireAuth, requireAdmin, async (req,res) => {
  try {
    const u = req.session.user || {};
    const r = await col('monitor_impressoras').updateOne({ _id:new ObjectId(req.params.id) }, { $set:{ oculta:true, oculta_em:now(), oculta_por:u.nome||u.login||'' } });
    if (!r.matchedCount) return res.status(404).json({ error:'Impressora não encontrada.' });
    res.json({ ok:true });
  } catch(e) { res.status(500).json({ error:e.message }); }
});
app.post('/api/monitor/impressoras/:id/restaurar', requireAuth, requireAdmin, async (req,res) => {
  try {
    const r = await col('monitor_impressoras').updateOne({ _id:new ObjectId(req.params.id) }, { $set:{ oculta:false } });
    if (!r.matchedCount) return res.status(404).json({ error:'Impressora não encontrada.' });
    res.json({ ok:true });
  } catch(e) { res.status(500).json({ error:e.message }); }
});
// Amostra SNMP bruta (diagnóstico de contadores P&B/Color) enviada pelo agente na primeira rodada
app.get('/api/monitor/impressoras/:id/mib', requireAuth, requireAdmin, async (req,res) => {
  try {
    const i = await col('monitor_impressoras').findOne({ _id:new ObjectId(req.params.id) });
    if (!i) return res.status(404).type('text/plain').send('Impressora não encontrada.');
    res.type('text/plain; charset=utf-8').send(i.mib_amostra || 'Sem amostra SNMP ainda. O agente 1.0.2 envia a amostra na primeira rodada após ser iniciado.');
  } catch(e) { res.status(500).type('text/plain').send(e.message); }
});

// Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â CONSUMO DIÃRIO DE PÃGINAS POR IMPRESSORA (a partir dos contadores gravados pelo monitor) Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â
// Usa só os contadores reais (nunca estima P&B Ã— cor pelo toner). Dia sem leitura vira média, marcada como estimativa;
// contador que diminui (troca/zeragem) é sinalizado; valor muito acima do normal é marcado como suspeito.
function monConsumoDiario(leituras, tz, hojeIso){
  tz = tz || 'America/Sao_Paulo';
  const diaDe = t => new Date(t).toLocaleDateString('en-CA',{timeZone:tz});
  const num = v => (v===null||v===undefined||v===''||!Number.isFinite(Number(v))) ? null : Number(v);
  const porDia = new Map();
  (leituras||[]).forEach(l=>{
    let pb=num(l.pb), cor=num(l.cor); const tot=num(l.tot);
    if(tot>0 && !pb && !cor){ pb=null; cor=null; }           // impressora sem divisão P&B/cor: só o total vale
    if(tot===null && pb===null && cor===null) return;
    porDia.set(diaDe(l.t),{pb,cor,tot});                        // a última leitura do dia (horário de BrasÃ­lia) é a do dia
  });
  const dias=[...porDia.keys()].sort(), out=[];
  const entre=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/864e5);
  const mais=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*864e5).toISOString().slice(0,10);
  for(let i=1;i<dias.length;i++){
    const A=porDia.get(dias[i-1]), B=porDia.get(dias[i]), gap=entre(dias[i-1],dias[i]);
    const temDiv = A.pb!==null && B.pb!==null && A.cor!==null && B.cor!==null;
    const dpb = temDiv ? B.pb-A.pb : null, dcor = temDiv ? B.cor-A.cor : null;
    const dtot = (A.tot!==null && B.tot!==null) ? B.tot-A.tot : (temDiv ? dpb+dcor : null);
    if((dtot!==null&&dtot<0)||(dpb!==null&&dpb<0)||(dcor!==null&&dcor<0)){ out.push({dia:dias[i],pb:null,cor:null,total:null,base:'invalido',lacuna:0,aviso:'contador diminuiu (troca ou zeragem?)'}); continue; }
    for(let k=1;k<=gap;k++){
      const dia=mais(dias[i-1],k), parcial=(gap===1 && dia===hojeIso);
      out.push({ dia, pb:temDiv?Math.round(dpb/gap):null, cor:temDiv?Math.round(dcor/gap):null, total:dtot===null?null:Math.round(dtot/gap),
        base: gap>1?'media':(parcial?'parcial':'real'), lacuna: gap>1?gap:0,
        aviso: gap>1?('média de '+gap+' dias sem leitura'):(parcial?'dia em andamento':'') });
    }
  }
  const pos=out.map(x=>x.total).filter(v=>v>0).sort((a,b)=>a-b), med=pos.length?pos[Math.floor(pos.length/2)]:0, lim=Math.max(3000,med*8);
  out.forEach(x=>{ if(x.total>lim){ x.suspeito=true; x.aviso=(x.aviso?x.aviso+'; ':'')+'valor muito acima do normal, confira a leitura'; } });
  return { dias:out, tem_divisao:out.some(x=>x.pb!==null) };
}
app.get('/api/monitor/consumo-diario', requireAuth, async (req,res) => { try{
  const { cliente_id, ip, serial } = req.query, dias=Math.min(90,Math.max(2,parseInt(req.query.dias)||30));
  if(!cliente_id || (!ip && !serial)) return res.status(400).json({error:'Informe o cliente e a impressora.'});
  const cli=await tenantCol('clientes',req).findOne({_id:new ObjectId(cliente_id)}); if(!cli) return res.status(404).json({error:'Cliente não encontrado.'});
  if(!_telIdx){ _telIdx=true; try{ await col('monitor_telemetria').createIndex({cliente_id:1,created_at:1}); }catch(e){} }
  const desde=new Date(Date.now()-(dias+2)*864e5).toISOString(), crit=serial?{serial:String(serial)}:{ip:String(ip)};
  const docs=await col('monitor_telemetria').find({cliente_id:String(cliente_id),created_at:{$gte:desde},impressoras:{$elemMatch:crit}},{projection:{created_at:1,impressoras:{$elemMatch:crit}}}).sort({created_at:1}).toArray();
  const lei=docs.map(d=>{ const i=(d.impressoras||[])[0]||{}; return {t:d.created_at,pb:i.paginas_pb,cor:i.paginas_color,tot:i.paginas_total}; });
  const tz='America/Sao_Paulo', hoje=new Date().toLocaleDateString('en-CA',{timeZone:tz}), limite=new Date(Date.now()-dias*864e5).toLocaleDateString('en-CA',{timeZone:tz});
  const r=monConsumoDiario(lei,tz,hoje); r.dias=r.dias.filter(x=>x.dia>=limite);
  res.json({...r, leituras:lei.length, periodo_dias:dias});
}catch(e){ res.status(500).json({error:e.message}); } });

app.get('/api/monitor/historico', requireAuth, async (req,res) => {
  try {
    const { cliente_id, ip, limit=30 } = req.query;
    const filtro = { cliente_id };
    if (ip) filtro['impressoras.ip'] = ip;
    const hist = await col('monitor_telemetria').find(filtro).sort({ created_at:-1 }).limit(parseInt(limit)).toArray();
    res.json(hist.map(h => ({ ...h, id:h._id.toString() })));
  } catch(e) { res.status(500).json({ error:e.message }); }
});

app.get('/api/monitor/dashboard', requireAuth, async (req,res) => {
  try {
    // P1 DASH FILTRO
    const _fd = req.query.cliente_id ? { cliente_id:String(req.query.cliente_id) } : {};
    const todas = await col('monitor_impressoras').find(Object.assign({ oculta:{ $ne:true } }, _fd)).toArray();
    const total = todas.length;
    const online = todas.filter(monOnline).length;
    const tonerCrit = todas.filter(i => i.toner && i.toner.preto !== null && i.toner.preto !== undefined && i.toner.preto < 10).length;
    const comErro = todas.filter(i => Array.isArray(i.erros) && i.erros.length > 0).length;
    // Ã¢â€â‚¬Ã¢â€â‚¬ Integração: conta clientes REAIS cadastrados com pelo menos 1 impressora Ã¢â€â‚¬Ã¢â€â‚¬
    const keysAtivas = [...new Set(todas.map(i => i.monitor_key).filter(Boolean))];
    const clientesReais = await tenantCol('clientes', req).countDocuments({ monitor_key: { $in: keysAtivas } });
    // P2 DASH TONER
    let comAlertaToner = 0;
    for (const i of todas) {
      try {
        if (i.serial) {
          const eq = await tenantCol('equipamentos', req).findOne({ nserie: i.serial });
          if (eq && eq.rendimento_nominal_pb) {
            const mv = await col('supr_movs').findOne({ cliente_id: i.cliente_id, origem: 'agente_auto', cor: 'preto' }, { sort: { created_at: -1 } });
            if (mv && mv.rendimento_anterior) {
              const g = calcTonerGasto(mv.rendimento_anterior.paginas, eq.rendimento_nominal_pb);
              if (g && (g.faixa === 'alto' || g.faixa === 'critico')) comAlertaToner++;
            }
          }
        }
      } catch (e) {}
    }
    res.json({ total, online, offline: total-online, toner_critico:tonerCrit, com_erro:comErro, clientes_monitorados:clientesReais, com_alerta_toner:comAlertaToner });
  } catch(e) { res.status(500).json({ error:e.message }); }
});

// Ã¢â€â‚¬Ã¢â€â‚¬ NOVO: diagnóstico da integração Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
app.get('/api/monitor/status-integracao', requireAuth, async (req,res) => {
  try {
    const imps = await col('monitor_impressoras').find({}, { projection:{ monitor_key:1, cliente_nome:1, ip:1 } }).toArray();
    const keysAgentes = [...new Set(imps.map(i => i.monitor_key).filter(Boolean))];
    const clientesCadastrados = await tenantCol('clientes', req).find({ monitor_key:{ $in:keysAgentes } }).toArray();
    const keysCadastradas = new Set(clientesCadastrados.map(c => c.monitor_key));
    const semCadastro = keysAgentes.filter(k => !keysCadastradas.has(k)).map(k => ({
      monitor_key: k,
      cliente_nome: imps.find(i => i.monitor_key === k)?.cliente_nome || 'Ã¢â‚¬â€',
      impressoras: imps.filter(i => i.monitor_key === k).map(i => i.ip)
    }));
    const totalComChave = await tenantCol('clientes', req).countDocuments({ monitor_key:{ $exists:true, $ne:'' } });
    res.json({
      ok: semCadastro.length === 0,
      clientes_com_chave: totalComChave,
      agentes_integrados: clientesCadastrados.length,
      agentes_sem_cadastro: semCadastro,
      mensagem: semCadastro.length === 0
        ? 'Ã¢Å“… Todos os agentes estão vinculados a clientes cadastrados.'
        : `Ã¢Å¡Â  ${semCadastro.length} agente(s) com chave não encontrada no cadastro.`
    });
  } catch(e) { res.status(500).json({ error:e.message }); }
});


// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ ALERTAS DE MONITOR Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// Controle anti-spam: só envia 1 alerta por impressora a cada 4 horas
const _alertCache = new Map();
function _podeAlertar(key) {
  const last = _alertCache.get(key)||0;
  if (Date.now()-last < 4*60*60*1000) return false;
  _alertCache.set(key, Date.now());
  return true;
}

async function enviarAlertaMonitor(destinatario, nomeCliente, assunto, corpo) {
  if (!destinatario) return;
  const nodemailer = require('nodemailer');
  const smtpUser = process.env.SMTP_USER || 'clairtonalves@yahoo.com.br';
  const smtpPass = process.env.SMTP_PASS;
  if (!smtpPass) return; // silencioso se não configurado
  const transporter = nodemailer.createTransport({
    host:'smtp.mail.yahoo.com', port:587, secure:false,
    auth:{ user:smtpUser, pass:smtpPass },
    tls:{ rejectUnauthorized:false }
  });
  await transporter.sendMail({
    from:`"Orion Monitor" <${smtpUser}>`,
    to: destinatario,
    subject: assunto,
    html:`
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #ddd;border-radius:10px">
        <div style="background:#0d1f3c;padding:12px 20px;border-radius:8px 8px 0 0;margin:-24px -24px 20px">
          <span style="color:#e07818;font-size:18px;font-weight:800;letter-spacing:2px">ORION</span>
          <span style="color:#fff;font-size:18px;font-weight:400;margin-left:6px">Monitor</span>
        </div>
        <p style="color:#333;font-size:14px">Cliente: <b>${nomeCliente}</b></p>
        ${corpo}
        <hr style="border:none;border-top:1px solid #eee;margin:20px 0">
        <p style="color:#aaa;font-size:11px;text-align:center">Orion Soluções Ã¢â‚¬â€ Monitoramento de Impressoras</p>
      </div>`
  });
}
// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ SIMULADOR DE IMPRESSORAS Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// Diagnóstico do isolamento (só master): documentos sem tenant_id e contagem por tenant, em cada coleção
app.get('/api/master/isolamento', requireAuth, requireMaster, async (req,res) => {
  try {
    const nomes=(await db.listCollections().toArray()).map(x=>x.name).filter(n=>!SEM_ISOLAMENTO.has(n)&&!n.startsWith('system.'));
    const out=[];
    for (const n of nomes) {
      const raw=db.collection(n);
      const [total,semTenant]=await Promise.all([raw.countDocuments({}),raw.countDocuments({tenant_id:{$exists:false}})]);
      out.push({colecao:n,total,sem_tenant_id:semTenant});
    }
    res.json({isolamento_ligado:ISOLAR_TENANT,tenant_padrao:TENANT_PADRAO,colecoes:out});
  } catch(e){ res.status(500).json({error:e.message}); }
});
app.post('/api/monitor/simular', requireAuth, requireMaster, async (req,res) => {
  try {
    // Busca clientes reais com equipamentos cadastrados
    const clientesReais = await tenantCol('clientes', req).find({}, {
      projection:{ _id:1, nome:1, monitor_key:1 }
    }).toArray();

    if (!clientesReais.length)
      return res.status(400).json({ error: 'Nenhum cliente cadastrado. Cadastre clientes e equipamentos primeiro.' });

    // Busca todos equipamentos vinculados a clientes
    const equipamentos = await tenantCol('equipamentos', req).find({}, {
      projection:{ _id:1, cliente_id:1, modelo:1, nserie:1, fabricante:1, contador:1 }
    }).toArray();

    // Mapeamento de fabricante Ã¢â€ â€™ dados SNMP simulados realistas
    const FAB_DATA = {
      'HP':      { toner:{ preto:72, ciano:null,  magenta:null,  amarelo:null }, drum_pct:65, cor:false },
      'KYOCERA': { toner:{ preto:48, ciano:null,  magenta:null,  amarelo:null }, drum_pct:38, cor:false },
      'RICOH':   { toner:{ preto:85, ciano:null,  magenta:null,  amarelo:null }, drum_pct:72, cor:false },
      'XEROX':   { toner:{ preto:31, ciano:null,  magenta:null,  amarelo:null }, drum_pct:55, cor:false },
      'CANON':   { toner:{ preto:62, ciano:47,    magenta:53,    amarelo:41  }, drum_pct:71, cor:true  },
      'MINOLTA': { toner:{ preto:45, ciano:31,    magenta:28,    amarelo:55  }, drum_pct:58, cor:true  },
      'BROTHER': { toner:{ preto:88, ciano:null,  magenta:null,  amarelo:null }, drum_pct:80, cor:false },
      'EPSON':   { toner:{ preto:55, ciano:60,    magenta:58,    amarelo:62  }, drum_pct:66, cor:true  },
    };

    const detectFab = (modelo) => {
      const m = (modelo||'').toUpperCase();
      for (const fab of Object.keys(FAB_DATA)) { if (m.includes(fab)) return fab; }
      return 'HP';
    };

    const statusOpts = ['idle','idle','idle','printing','warmup'];
    let inseridos = 0;
    let ipBase = 10;

    for (const cli of clientesReais) {
      const cliId   = cli._id.toString();
      const cliNome = cli.nome;
      const cliKey  = cli.monitor_key || `sim-key-${cliId}`;

      // Equipamentos deste cliente
      const eqsCli = equipamentos.filter(e =>
        e.cliente_id === cliId ||
        e.cliente_id === cli._id?.toString()
      );

      if (!eqsCli.length) continue; // pula clientes sem equipamentos

      for (const eq of eqsCli) {
        const fab     = detectFab(eq.fabricante || eq.modelo);
        const fabData = FAB_DATA[fab] || FAB_DATA['HP'];
        const serial  = eq.nserie || `SIM-${cliId.slice(-4)}-${ipBase}`;
        const modelo  = eq.modelo || `Impressora ${fab}`;
        const pgTotal = eq.contador || Math.floor(Math.random()*200000 + 5000);
        const pgCor   = fabData.cor ? Math.floor(pgTotal * 0.35) : 0;
        const pgPb    = pgTotal - pgCor;
        const ip      = `192.168.${Math.floor(ipBase/254)+1}.${(ipBase%254)+1}`;
        const status  = statusOpts[ipBase % statusOpts.length];
        const erros   = [];
        if (fabData.toner.preto < 10) erros.push('toner-baixo');
        if (fabData.drum_pct < 15)    erros.push('drum-baixo');

        const imp = {
          ip, fabricante:fab, descricao:modelo,
          nome_rede:`${fab}-${serial.slice(-4).toUpperCase()}`,
          serial, status, online: status !== 'offline',
          paginas_total:pgTotal, paginas_pb:pgPb, paginas_color:pgCor,
          toner: fabData.toner, drum_pct:fabData.drum_pct,
          papel_nivel:Math.floor(Math.random()*60)+30,
          erros, _sim:true
        };

        const filtro = { serial, _sim:true };
        await col('monitor_impressoras').updateOne(
          filtro,
          { $set:{ ...imp, cliente_id:cliId, cliente_nome:cliNome, monitor_key:cliKey, ultimo_contato:now() }},
          { upsert:true }
        );

        // Histórico simulado (8 leituras de 15 em 15 min)
        for (let h=0; h<8; h++) {
          const ts = new Date(Date.now() - h*15*60*1000).toISOString();
          await col('monitor_telemetria').insertOne({
            cliente_id:cliId, cliente_nome:cliNome, monitor_key:cliKey,
            timestamp:ts, created_at:ts, _sim:true,
            impressoras:[{ ...imp, paginas_total: Math.max(0, pgTotal - h*15) }]
          });
        }

        inseridos++;
        ipBase++;
      }
    }

    _monClienteCache = null;

    if (inseridos === 0)
      return res.json({ ok:false, msg:'Clientes encontrados mas nenhum possui equipamentos cadastrados. Cadastre equipamentos vinculados aos clientes.' });

    res.json({ ok:true, msg:`${inseridos} impressora(s) simulada(s) a partir dos equipamentos reais cadastrados.` });
  } catch(e) { res.status(500).json({ error:e.message }); }
});

app.delete('/api/monitor/simular', requireAuth, requireMaster, async (req,res) => {
  try {
    await col('monitor_impressoras').deleteMany({ _sim: true });
    await col('monitor_telemetria').deleteMany({ _sim: true });
    // Compatibilidade com registros antigos
    await col('monitor_impressoras').deleteMany({ cliente_id:{ $regex:'^sim-' } });
    await col('monitor_telemetria').deleteMany({ cliente_id:{ $regex:'^sim-' } });
    _monClienteCache = null;
    res.json({ ok:true, msg:'Dados simulados removidos.' });
  } catch(e) { res.status(500).json({ error:e.message }); }
});


// Ã¢â€â‚¬Ã¢â€â‚¬ MIGRAÃâ€¡ÃÆ’O: enriquece registros antigos do histórico sem cliente_id Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
app.post('/api/admin/migrar-historico', requireAuth, requireAdmin, async (req,res) => {
  try {
    const semCliId = await col('historico').find({ cliente_id:{ $exists:false } }).toArray();
    let atualizados = 0;
    for (const h of semCliId) {
      // Tenta achar pela OS
      const osId = h.os_id;
      const num  = h.os_num || h.num;
      let os = null;
      if (osId) { try { os = await tenantCol('ordens', req).findOne({ _id: new ObjectId(osId) }); } catch(_){} }
      if (!os && num) os = await tenantCol('ordens', req).findOne({ num });
      if (!os && h.cliente) {
        const cli = await tenantCol('clientes', req).findOne({ nome: h.cliente });
        if (cli) {
          await col('historico').updateOne({ _id: h._id }, { $set: { cliente_id: cli._id.toString() } });
          atualizados++;
          continue;
        }
      }
      if (os) {
        const upd = {};
        if (!h.cliente_id && os.cliente_id) upd.cliente_id = os.cliente_id;
        if (!h.tecnico_id && os.tecnico_id) upd.tecnico_id = os.tecnico_id;
        if (!h.equip_id  && os.equip_id)   upd.equip_id   = os.equip_id;
        if (!h.num       && os.num)         upd.num        = os.num;
        if (!h.total_os  && (os.total_os||os.total)) upd.total_os = os.total_os||os.total;
        if (Object.keys(upd).length) {
          await col('historico').updateOne({ _id: h._id }, { $set: upd });
          atualizados++;
        }
      }
    }
    res.json({ ok:true, total: semCliId.length, atualizados, msg:`${atualizados} registros enriquecidos de ${semCliId.length} sem cliente_id.` });
  } catch(e) { res.status(500).json({ error:e.message }); }
});

app.get('/monitor', (req,res) => res.sendFile(path.join(__dirname,'public','monitor.html')));
app.get('/accounting', (req,res) => res.sendFile(path.join(__dirname,'public','accounting.html')));
app.get('/monitor/*', (req,res) => res.sendFile(path.join(__dirname,'public','monitor.html')));

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ ANEXOS DE OS (Cloudinary) Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

// Upload de foto/documento para uma OS
app.post('/api/ordens/:id/anexos', requireAuth, upload.single('arquivo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
    const osId = req.params.id;
    const os = await tenantCol('ordens', req).findOne({ _id: new ObjectId(osId) });
    if (!os) return res.status(404).json({ error: 'OS não encontrada' });

    // Comprime imagem se for foto (reduz para max 1200px, qualidade 80)
    const isImage = req.file.mimetype.startsWith('image/');
    const folder  = `orion/os/${os.num || osId}`;

    const uploadResult = await new Promise((resolve, reject) => {
      const opts = {
        folder,
        resource_type: isImage ? 'image' : 'raw',
        public_id: `${Date.now()}_${req.file.originalname.replace(/[^a-zA-Z0-9.]/g,'_')}`,
      };
      if (isImage) {
        opts.transformation = [{ width: 1200, crop: 'limit', quality: 80 }];
      }
      const stream = cloudinary.uploader.upload_stream(opts, (err, result) => {
        if (err) reject(err); else resolve(result);
      });
      streamifier.createReadStream(req.file.buffer).pipe(stream);
    });

    const anexo = {
      url:           uploadResult.secure_url,
      public_id:     uploadResult.public_id,
      nome:          req.file.originalname,
      tipo:          req.file.mimetype,
      tamanho:       req.file.size,
      resource_type: uploadResult.resource_type,
      criado_em:     now(),
      criado_por:    req.session.user?.nome || 'Sistema',
    };

    await tenantCol('ordens', req).updateOne(
      { _id: new ObjectId(osId) },
      { $push: { anexos: anexo } }
    );

    res.json({ ok: true, anexo });
  } catch (e) {
    console.error('Erro upload anexo:', e);
    res.status(500).json({ error: e.message });
  }
});

// Listar anexos de uma OS
app.get('/api/ordens/:id/anexos', requireAuth, async (req, res) => {
  try {
    const os = await tenantCol('ordens', req).findOne({ _id: new ObjectId(req.params.id) }, { projection: { anexos: 1, num: 1 } });
    if (!os) return res.status(404).json({ error: 'OS não encontrada' });
    res.json(os.anexos || []);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Deletar um anexo
app.delete('/api/ordens/:id/anexos/:public_id', requireAuth, async (req, res) => {
  try {
    const publicId = decodeURIComponent(req.params.public_id);
    // Remove do Cloudinary
    try { await cloudinary.uploader.destroy(publicId, { resource_type: 'raw' }); } catch (_) {}
    try { await cloudinary.uploader.destroy(publicId, { resource_type: 'image' }); } catch (_) {}
    // Remove do MongoDB
    await tenantCol('ordens', req).updateOne(
      { _id: new ObjectId(req.params.id) },
      { $pull: { anexos: { public_id: publicId } } }
    );
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Buscar OS por número com anexos
app.get('/api/ordens/buscar/:num', requireAuth, async (req, res) => {
  try {
    const os = await tenantCol('ordens', req).findOne({ num: req.params.num.toUpperCase() });
    if (!os) return res.status(404).json({ error: 'OS não encontrada' });
    res.json({ ...os, id: os._id.toString() });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ ROTAS FINAIS Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// ===== ETAPA 1 FINANCEIRO =====
app.get('/api/dashboard/financeiro/kpis', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try {
    const mes = String(req.query.mes||'').slice(0,7);
    const all = await tenantCol('financeiro', req).find().toArray();
    const ant = new Date(mes+'-01'); ant.setMonth(ant.getMonth()-1);
    const aa  = new Date(mes+'-01'); aa.setFullYear(aa.getFullYear()-1);
    const antM = ant.toISOString().slice(0,7), aaM = aa.toISOString().slice(0,7);
    const soma = (m,t)=>all.filter(l=>(l.data||'').slice(0,7)===m && l.tipo===t).reduce((s,l)=>s+(+l.valor||0),0);
    const rec=soma(mes,'receita'), des=soma(mes,'despesa');
    const cmp = (a,b)=>b>0 ? ((a-b)/b*100).toFixed(1) : null;
    res.json({ mes, receita:rec, despesa:des, resultado:rec-des,
      vsMesAnterior:{ receita:cmp(rec,soma(antM,'receita')), despesa:cmp(des,soma(antM,'despesa')) },
      vsAnoAnterior:{ receita:cmp(rec,soma(aaM,'receita')), despesa:cmp(des,soma(aaM,'despesa')) } });
  } catch(e){ res.status(500).json({ error:e.message }); }
});
app.get('/api/dashboard/financeiro/fluxo', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try {
    const mes = String(req.query.mes||'').slice(0,7);
    const all = await tenantCol('financeiro', req).find().toArray();
    const doMes = all.filter(l=>(l.data||'').slice(0,7)===mes);
    const porCat = (tipo)=>doMes.filter(l=>l.tipo===tipo).reduce((o,l)=>{ const k=l.categoria||'Outros'; o[k]=(o[k]||0)+(+l.valor||0); return o; },{});
    res.json({ mes, receitas:porCat('receita'), despesas:porCat('despesa') });
  } catch(e){ res.status(500).json({ error:e.message }); }
});
app.get('/api/dashboard/financeiro/contas', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try {
    const mes = String(req.query.mes||'').slice(0,7);
    const contas = await tenantCol('financeiro_contas', req).find().toArray();
    const all = await tenantCol('financeiro', req).find().toArray();
    res.json({ mes, contas: contas.map(c=>({ nome:c.nome, tipo:c.tipo, ativa:c.ativa!==false,
      recebido: all.filter(l=>l.tipo==='receita' && l.conta_id===String(c._id) && (l.data||'').slice(0,7)===mes).reduce((s,l)=>s+(+l.valor||0),0),
      pago:     all.filter(l=>l.tipo==='despesa' && l.conta_id===String(c._id) && (l.data||'').slice(0,7)===mes).reduce((s,l)=>s+(+l.valor||0),0)
    }))});
  } catch(e){ res.status(500).json({ error:e.message }); }
});
const _mesBR = v => { const p=String(v||'').split('-'); return p.length>=2 ? (p[1]+'-'+p[0]) : String(v||''); };
app.get('/api/dashboard/financeiro/resumo', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try {
    const mes = String(req.query.mes||'').slice(0,7);
    const all = await tenantCol('financeiro', req).find().toArray();
    const ant = new Date(mes+'-01'); ant.setMonth(ant.getMonth()-1);
    const antM = ant.toISOString().slice(0,7);
    const s = (m,t)=>all.filter(l=>(l.data||'').slice(0,7)===m && l.tipo===t).reduce((x,l)=>x+(+l.valor||0),0);
    const rec=s(mes,'receita'), des=s(mes,'despesa'), recAnt=s(antM,'receita');
    const vr = recAnt>0 ? ((rec-recAnt)/recAnt*100).toFixed(1) : null;
    const cats = all.filter(l=>(l.data||'').slice(0,7)===mes && l.tipo==='despesa').reduce((o,l)=>{ const k=l.categoria||'Outros'; o[k]=(o[k]||0)+(+l.valor||0); return o; },{});
    const maior = Object.entries(cats).sort((a,b)=>b[1]-a[1])[0];
    res.json({ mes, receita:rec, despesa:des, resultado:rec-des, varReceita:vr, maiorCategoria:maior||null,
      frase: rec>0 ? ('Em '+_mesBR(mes)+': receita '+rec.toFixed(2)+', despesa '+des.toFixed(2)+', resultado '+(rec-des).toFixed(2)+(vr!==null?' ('+vr+'% vs mês anterior)':'')).replace(/\./g,',') : 'Sem receita em '+_mesBR(mes) });
  } catch(e){ res.status(500).json({ error:e.message }); }
});
// ===== FIM ETAPA 1 FINANCEIRO =====


// ===== P0 ISOLAMENTO DO MONITORAMENTO =====
const _p0Norm = s => String(s||'').toUpperCase().replace(/[\s\-_.]/g,'');

async function _p0EquipamentosSerie(tenantId) {
  const eqs = await col('equipamentos').find({ tenant_id: tenantId }).toArray();
  const m = new Map();
  for (const e of eqs) { const s = _p0Norm(e.nserie); if (s) m.set(s, String(e._id)); }
  return m;
}

async function _p0Autorizadas(tenantId) {
  const mapa = await _p0EquipamentosSerie(tenantId);
  return { mapa, seriais: new Set(mapa.keys()) };
}

async function _p0RegistrarDetectada(tenantId, clienteId, clienteNome, imp) {
  try {
    const serial = _p0Norm(imp.serial);
    if (!serial) return;
    const chave = serial + '|' + (imp.ip || '');
    await col('monitor_detectadas').updateOne(
      { tenant_id: tenantId, chave },
      { $set: {
          tenant_id: tenantId, chave, cliente_id: clienteId, cliente_nome: clienteNome,
          serial: imp.serial || '', serial_norm: serial, ip: imp.ip || '',
          descricao: String(imp.descricao || imp.nome || '').split(';')[0].trim(),
          fabricante: imp.fabricante || '', ultimo_contato: now(), ultima_leitura: imp,
          status: 'detectada', updated_at: now()
        },
        $setOnInsert: { created_at: now() } },
      { upsert: true }
    );
  } catch (e) {}
}

async function _p0Classificar(tenantId, clienteId, clienteNome, impressoras) {
  const { mapa, seriais } = await _p0Autorizadas(tenantId);
  const autorizadas = [], detectadas = [];
  for (const imp of (impressoras || [])) {
    const s = _p0Norm(imp.serial);
    if (s && seriais.has(s)) { imp._p0_equipamento_id = mapa.get(s); autorizadas.push(imp); }
    else detectadas.push(imp);
  }
  for (const d of detectadas) await _p0RegistrarDetectada(tenantId, clienteId, clienteNome, d);
  // P17 P0 DESLIGADO
  return { autorizadas: impressoras || [], detectadas: [] };
}

app.get('/api/monitor/detectadas', requireAuth, requireAdmin, async (req, res) => {
  try {
    const tid = req.session.user.tenant_id || TENANT_PADRAO;
    const l = await col('monitor_detectadas').find({ tenant_id: tid }).sort({ ultimo_contato: -1 }).toArray();
    res.json(l.map(x => ({ ...x, id: x._id.toString() })));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/monitor/detectadas/:id/autorizar', requireAuth, requireAdmin, async (req, res) => {
  try {
    const tid = req.session.user.tenant_id || TENANT_PADRAO;
    const d = await col('monitor_detectadas').findOne({ _id: new ObjectId(req.params.id), tenant_id: tid });
    if (!d) return res.status(404).json({ error: 'Impressora detectada nao encontrada.' });
    const eq = await col('equipamentos').findOne({ _id: new ObjectId((req.body || {}).equipamento_id), tenant_id: tid });
    if (!eq) return res.status(404).json({ error: 'Equipamento do cadastro nao encontrado.' });
    if (!_p0Norm(eq.nserie) && d.serial) await col('equipamentos').updateOne({ _id: eq._id }, { $set: { nserie: d.serial } });
    await col('monitor_detectadas').deleteOne({ _id: d._id });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/monitor/detectadas/:id/ignorar', requireAuth, requireAdmin, async (req, res) => {
  try {
    const tid = req.session.user.tenant_id || TENANT_PADRAO;
    const d = await col('monitor_detectadas').findOne({ _id: new ObjectId(req.params.id), tenant_id: tid });
    if (!d) return res.status(404).json({ error: 'Impressora detectada nao encontrada.' });
    await col('monitor_detectadas').updateOne({ _id: d._id }, { $set: { status: 'ignorada', ignorada_em: now(), ignorada_por: req.session.user.nome || req.session.user.login || '' } });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ===== FIM P0 ISOLAMENTO DO MONITORAMENTO =====

// ===== P0 MIGRACAO DETECTADAS =====
async function _p0MigrarDetectadas() {
  try {
    const imps = await col('monitor_impressoras').find({ _sim: { $ne: true }, oculta: { $ne: true } }).toArray();
    if (!imps.length) return 0;
    const eqs = await col('equipamentos').find().toArray();
    const porSerie = new Map();
    for (const e of eqs) { const s = _p0Norm(e.nserie); if (s) porSerie.set(s, e); }
    let movidas = 0;
    for (const imp of imps) {
      const s = _p0Norm(imp.serial);
      const vinculada = imp.equipamento_id || (s && porSerie.has(s));
      if (!vinculada) {
        await _p0RegistrarDetectada(imp.tenant_id || TENANT_PADRAO, imp.cliente_id, imp.cliente_nome || '', imp);
        await col('monitor_impressoras').deleteOne({ _id: imp._id });
        movidas++;
      }
    }
    return movidas;
  } catch (e) { console.error('P0 migracao:', e.message); return 0; }
}
// ===== FIM P0 MIGRACAO DETECTADAS =====
// ===== P2 TONER GASTO =====
// Calcula o percentual de gasto de toner por cor comparando o rendimento real do cartucho
// (paginas impressas entre duas trocas) com o rendimento nominal do equipamento (paginas a 5%).
// Faixas: ate 25% normal, 26-50% atencao, 51-75% alto, 76-100% critico.
function calcTonerGasto(rendimentoReal, rendimentoNominal) {
  if (!rendimentoNominal || rendimentoNominal <= 0 || !rendimentoReal || rendimentoReal <= 0) return null;
  const pct = Math.round(((rendimentoNominal - rendimentoReal) / rendimentoNominal) * 100);
  if (pct <= 25) return { pct, faixa: 'normal' };
  if (pct <= 50) return { pct, faixa: 'atencao' };
  if (pct <= 75) return { pct, faixa: 'alto' };
  return { pct, faixa: 'critico' };
}
// ===== FIM P2 TONER GASTO =====
app.use('/mps', mpsRouter);
// ===== ETAPA 2 FINANCEIRO — matriz mensal =====
app.get('/api/dashboard/financeiro/matriz', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try {
    const meses = Math.min(Math.max(parseInt(req.query.meses||'12',10)||12, 1), 24);
    const all = await tenantCol('financeiro', req).find().toArray();
    const hoje = new Date(); const out = [];
    for (let i = meses-1; i >= 0; i--) {
      const d = new Date(hoje.getFullYear(), hoje.getMonth()-i, 1);
      const m = d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
      const rec = all.filter(l=>(l.data||'').slice(0,7)===m && l.tipo==='receita').reduce((s,l)=>s+(+l.valor||0),0);
      const des = all.filter(l=>(l.data||'').slice(0,7)===m && l.tipo==='despesa').reduce((s,l)=>s+(+l.valor||0),0);
      out.push({ mes:m, receita:rec, despesa:des, resultado:rec-des });
    }
    res.json({ meses: out });
  } catch(e){ res.status(500).json({ error:e.message }); }
});
// ===== FIM ETAPA 2 FINANCEIRO =====

// ===== PARQUE DE IMPRESSAO (franquia x consumo) =====
const _parqCache = new Map();
app.get('/api/dashboard/financeiro/parque', requireAuth, requireFinanceiroAcesso, async (req,res) => {
  try {
    const comp = String(req.query.mes||'').slice(0,7);
    const _u=(req.session&&req.session.user)||{}, _chaveP=String(_u.tenant_id||_u.tenantId||'')+'|'+comp, _agP=_parqCache.get(_chaveP);
    if(!req.query.refresh && _agP && Date.now()-_agP.t<5*60*1000) return res.json(_agP.v);
    if(!compFin(comp)) return res.status(400).json({error:'Competencia invalida.'});
    const ant = new Date(comp+'-01'); ant.setMonth(ant.getMonth()-1);
    const compAnt = ant.toISOString().slice(0,7);
    if(!_telIdx){ _telIdx=true; try{ await col('monitor_telemetria').createIndex({cliente_id:1,created_at:1}); }catch(e){} }
    const clientes = await tenantCol('clientes',req).find().toArray();
    const comMonitor = new Set((await col('monitor_impressoras').distinct('cliente_id',{_sim:{$ne:true}})).map(String));
    const cts = await col('contratos').find({status:'Ativo'}).toArray();
    const out = [];
    for(const cli of clientes){
      const cid=String(cli._id); if(!comMonitor.has(cid)) continue;
      const doCli=cts.filter(c=>c.cliente_id===cid), ct=doCli.find(c=>c.tipo!=='Fixo Mensal')||doCli[0]||null;
      const prop = await leituraMonitorFin(req,cid,comp);
      const r = copResumirCliente(prop,ct);
      const propAnt = await leituraMonitorFin(req,cid,compAnt);
      const rAnt = copResumirCliente(propAnt,ct);
      const dPb = r.pg_pb - rAnt.pg_pb, dCor = r.pg_cor - rAnt.pg_cor;
      const varPb = rAnt.pg_pb>0 ? +(dPb/rAnt.pg_pb*100).toFixed(1) : null;
      const varCor = rAnt.pg_cor>0 ? +(dCor/rAnt.pg_cor*100).toFixed(1) : null;
      out.push({ cliente_id:cid, cliente:cli.nome||'—', tem_contrato:!!ct,
        franq_pb:r.franq_pb, franq_cor:r.franq_cor, pg_pb:r.pg_pb, pg_cor:r.pg_cor, pg_total:r.pg_total,
        pct_pb:r.pct_pb, pct_cor:r.pct_cor, exc_pb_qtd:r.exc_pb_qtd, exc_cor_qtd:r.exc_cor_qtd, excedente:r.excedente,
        ant_pg_pb:rAnt.pg_pb, ant_pg_cor:rAnt.pg_cor, var_pb:varPb, var_cor:varCor,
        avisos:r.avisos||[] });
    }
    out.sort((a,b)=>b.pg_total-a.pg_total);
    const tot = { pg_pb:out.reduce((s,x)=>s+x.pg_pb,0), pg_cor:out.reduce((s,x)=>s+x.pg_cor,0),
      franq_pb:out.reduce((s,x)=>s+x.franq_pb,0), franq_cor:out.reduce((s,x)=>s+x.franq_cor,0),
      excedente:round2Fin(out.reduce((s,x)=>s+x.excedente,0)) };
    const _vP={ competencia:comp, anterior:compAnt, clientes:out, totais:tot }; _parqCache.set(_chaveP,{t:Date.now(),v:_vP}); res.json(_vP);
  } catch(e){ res.status(500).json({ error:e.message }); }
});
// ===== FIM PARQUE DE IMPRESSAO =====
app.get('/privacidade', (req,res)=>res.sendFile(require('path').join(__dirname,'public','privacidade.html')));
app.get('/termos',      (req,res)=>res.sendFile(require('path').join(__dirname,'public','termos.html')));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));

connectDB().then(async()=>{
  await _p0MigrarDetectadas();
  // Correção única: OS abertas pelo portal antes do ajuste ficaram sem tenant_id e sumiam da lista do sistema
  try {
    const orfas = await col('ordens').find({ origem:'portal', tenant_id:{ $exists:false } }).toArray();
    for (const o of orfas) {
      let t = TENANT_PADRAO;
      try { const c = await col('clientes').findOne({ _id:new ObjectId(o.cliente_id) }); if (c && c.tenant_id) t = c.tenant_id; } catch(e) {}
      await col('ordens').updateOne({ _id:o._id }, { $set:{ tenant_id:t } });
    }
    if (orfas.length) console.log(`Portal: ${orfas.length} OS sem tenant_id corrigida(s).`);
  } catch(e) { console.error('Ajuste de OS do portal:', e.message); }
  
  
app.listen(PORT,()=>console.log(`Orion Print v4 MongoDB porta ${PORT}`));
}).catch(e=>{console.error('Erro DB:',e);process.exit(1);});
