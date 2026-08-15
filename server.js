const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const session = require('express-session');
const multer = require('multer');
const axios = require('axios');
require('dotenv').config();

// V6.5 local credential loader: allows GitHub secret to live outside .env.
const LOCAL_CONFIG = path.join(__dirname, 'config', 'local.json');
try {
  if (fs.existsSync(LOCAL_CONFIG)) {
    const local = JSON.parse(fs.readFileSync(LOCAL_CONFIG, 'utf8'));
    for (const [key, value] of Object.entries(local)) {
      if (value !== undefined && value !== null && String(value) !== '') process.env[key] = String(value);
    }
  }
} catch (e) {
  console.warn('⚠️ Gagal membaca config/local.json:', e.message);
}

const app = express();
const PORT = Number(process.env.PORT || 3000);
const PUBLIC_URL = String(process.env.PUBLIC_URL || process.env.APP_URL || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');
const IS_PRODUCTION = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const PLUGINS = path.join(PUBLIC, 'plugins');
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
fs.mkdirSync(PUBLIC, { recursive: true });
fs.mkdirSync(PLUGINS, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify({ users: [], apiKeys: [], visitors: [] }, null, 2));

function readDB() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { return { users: [], apiKeys: [], visitors: [] }; }
}
function writeDB(db) {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
function uid(prefix) { return prefix + '_' + crypto.randomBytes(10).toString('hex'); }
function hash(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function randomKey() { return 'panca_live_' + crypto.randomBytes(24).toString('base64url'); }
function publicUser(user) {
  if (!user) return null;
  return { id: user.id, githubId: user.githubId, name: user.name, login: user.login, email: user.email, avatar: user.avatar, provider: 'github', createdAt: user.createdAt, lastActive: user.lastActive, activeUntil: user.activeUntil || null };
}

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.set('trust proxy', 1);
app.use(session({
  secret: process.env.SESSION_SECRET || 'panca-v6.5-local-change-this-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: IS_PRODUCTION, maxAge: 1000 * 60 * 60 * 24 * 7 }
}));

function touchUser(req) {
  if (!req.session.userId) return;
  const db = readDB();
  const user = db.users.find(x => x.id === req.session.userId);
  if (user) { user.lastActive = new Date().toISOString(); writeDB(db); }
}

function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ authenticated: false, error: 'Login GitHub diperlukan.' });
  touchUser(req);
  next();
}

// ---------------- GitHub OAuth ----------------
app.get('/auth/github', (req, res) => {
  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId || !process.env.GITHUB_CLIENT_SECRET || process.env.GITHUB_CLIENT_SECRET.includes('PASTE_')) {
    return res.status(503).send('GitHub OAuth belum siap. Isi GITHUB_CLIENT_SECRET di file .env.');
  }
  const state = crypto.randomBytes(24).toString('hex');
  req.session.oauthState = state;
  const redirectUri = process.env.GITHUB_CALLBACK_URL || `${PUBLIC_URL}/auth/github/callback`;
  const params = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, scope: 'read:user user:email', state });

  // IMPORTANT: persist the session before redirecting to GitHub.
  // Without this, express-session can redirect before oauthState is stored,
  // causing 'OAuth state tidak valid' on the callback.
  req.session.save(err => {
    if (err) {
      console.error('OAuth session save error:', err);
      return res.status(500).send('Gagal menyimpan sesi OAuth. Silakan coba lagi.');
    }
    res.redirect('https://github.com/login/oauth/authorize?' + params.toString());
  });
});

app.get('/auth/github/callback', async (req, res) => {
  try {
    if (!req.query.code || !req.query.state || !req.session || req.query.state !== req.session.oauthState) {
      console.warn('OAuth state mismatch:', { hasSession: !!req.session, hasState: !!req.session?.oauthState, hasQueryState: !!req.query.state });
      return res.status(400).send('OAuth state tidak valid. Silakan mulai login GitHub dari halaman V6.5 lagi.');
    }
    delete req.session.oauthState;
    await new Promise((resolve, reject) => req.session.save(err => err ? reject(err) : resolve()));
    const tokenResp = await axios.post('https://github.com/login/oauth/access_token', {
      client_id: process.env.GITHUB_CLIENT_ID,
      client_secret: process.env.GITHUB_CLIENT_SECRET,
      code: req.query.code,
      redirect_uri: process.env.GITHUB_CALLBACK_URL || `${PUBLIC_URL}/auth/github/callback`
    }, { headers: { Accept: 'application/json' }, timeout: 20000 });
    if (!tokenResp.data.access_token) throw new Error(tokenResp.data.error_description || 'Token GitHub tidak diterima.');
    const token = tokenResp.data.access_token;
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'Panca-Codingg-V7.0' };
    const [profileResp, emailResp] = await Promise.all([
      axios.get('https://api.github.com/user', { headers, timeout: 20000 }),
      axios.get('https://api.github.com/user/emails', { headers, timeout: 20000 })
    ]);
    const p = profileResp.data;
    const emails = Array.isArray(emailResp.data) ? emailResp.data : [];
    const primary = emails.find(e => e.primary && e.verified) || emails.find(e => e.verified) || emails[0];
    const now = new Date().toISOString();
    const db = readDB();
    let user = db.users.find(x => String(x.githubId) === String(p.id));
    if (!user) {
      user = { id: uid('usr'), githubId: p.id, login: p.login, name: p.name || p.login || 'GitHub User', email: primary?.email || p.email || '', avatar: p.avatar_url || '', provider: 'github', createdAt: now, lastActive: now, activeUntil: null, stats: { logins: 0, apiKeysCreated: 0 } };
      db.users.push(user);
    } else {
      user.login = p.login; user.name = p.name || p.login || user.name; user.email = primary?.email || p.email || user.email; user.avatar = p.avatar_url || user.avatar; user.lastActive = now;
    }
    user.stats = user.stats || { logins: 0, apiKeysCreated: 0 };
    user.stats.logins++;
    writeDB(db);
    req.session.userId = user.id;
    req.session.user = publicUser(user);
    req.session.save(() => res.redirect('/#home'));
  } catch (e) {
    console.error('GitHub OAuth:', e.response?.data || e.message);
    res.status(500).send('Login GitHub gagal: ' + (e.response?.data?.error_description || e.message));
  }
});

app.get('/api/health', (req, res) => res.json({ ok: true, version: '8.5.0', environment: IS_PRODUCTION ? 'production' : 'development', url: PUBLIC_URL, time: new Date().toISOString() }));

app.get('/api/auth/me', (req, res) => {
  const db = readDB();
  const user = req.session.userId ? db.users.find(x => x.id === req.session.userId) : null;
  if (user) user.lastActive = new Date().toISOString();
  if (user) writeDB(db);
  res.json({ authenticated: !!user, user: publicUser(user) });
});
app.get('/api/me', (req, res) => res.json({ user: req.session.userId ? publicUser(readDB().users.find(x => x.id === req.session.userId)) : null }));
app.post('/api/auth/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get('/auth/:provider', (req, res, next) => req.params.provider === 'github' ? res.redirect('/auth/github') : next());

// ---------------- Dashboard / stats ----------------
app.get('/api/dashboard/stats', requireAuth, (req, res) => {
  const db = readDB();
  const user = db.users.find(x => x.id === req.session.userId);
  const logins = user?.stats?.logins || 0;
  const apiKeysCreated = user?.stats?.apiKeysCreated || 0;
  const lastActive = user?.lastActive || null;
  res.json({ statistics: logins + apiKeysCreated, logins, apiKeysCreated, lastActive });
});

// ---------------- API key manager ----------------
app.get('/api/apikey', requireAuth, (req, res) => {
  const db = readDB();
  const keys = db.apiKeys.filter(x => x.userId === req.session.userId && !x.revokedAt);
  const latest = keys[keys.length - 1];
  res.json({ apiKey: latest?.plainOnCreate || null, hasKey: !!latest, keyPrefix: latest?.keyPrefix || null });
  if (latest?.plainOnCreate) { delete latest.plainOnCreate; writeDB(db); }
});
app.post('/api/apikey', requireAuth, (req, res) => {
  const db = readDB();
  const existing = db.apiKeys.find(x => x.userId === req.session.userId && !x.revokedAt);
  if (existing) return res.status(409).json({ error: 'API key sudah ada. Gunakan Rotate.' });
  const key = randomKey();
  db.apiKeys.push({ id: uid('key'), userId: req.session.userId, keyHash: hash(key), keyPrefix: key.slice(0, 15), createdAt: new Date().toISOString(), lastUsed: null, expiresAt: null, revokedAt: null });
  const user = db.users.find(x => x.id === req.session.userId); user.stats = user.stats || {}; user.stats.apiKeysCreated = (user.stats.apiKeysCreated || 0) + 1;
  writeDB(db);
  res.json({ apiKey: key });
});
app.post('/api/apikey/rotate', requireAuth, (req, res) => {
  const db = readDB();
  const now = new Date().toISOString();
  db.apiKeys.filter(x => x.userId === req.session.userId && !x.revokedAt).forEach(x => x.revokedAt = now);
  const key = randomKey();
  db.apiKeys.push({ id: uid('key'), userId: req.session.userId, keyHash: hash(key), keyPrefix: key.slice(0, 15), createdAt: now, lastUsed: null, expiresAt: null, revokedAt: null });
  writeDB(db);
  res.json({ apiKey: key });
});

// ---------------- Realtime visitor ----------------
app.use((req, _res, next) => {
  if (req.path.startsWith('/api/visitors')) return next();
  const db = readDB();
  const visitorId = req.sessionID;
  const now = new Date().toISOString();
  let v = db.visitors.find(x => x.id === visitorId);
  if (!v) db.visitors.push(v = { id: visitorId, userId: req.session.userId || null, firstSeen: now, lastSeen: now });
  else { v.lastSeen = now; v.userId = req.session.userId || v.userId || null; }
  const cutoff = Date.now() - 60000;
  db.visitors = db.visitors.filter(x => Date.parse(x.lastSeen) >= cutoff);
  writeDB(db);
  next();
});
app.get('/api/visitors/realtime', (_req, res) => {
  const db = readDB();
  const cutoff = Date.now() - 60000;
  const active = db.visitors.filter(x => Date.parse(x.lastSeen) >= cutoff);
  res.json({ visitors: active.length, windowSeconds: 60 });
});

// ---------------- Plugin storage ----------------
const upload = multer({ storage: multer.diskStorage({ destination: (_req, _file, cb) => cb(null, PLUGINS), filename: (_req, file, cb) => cb(null, Date.now() + '-' + path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_')) }), limits: { fileSize: 512 * 1024 } });
function admin(req, res, next) { if (req.session.pluginAdmin) return next(); res.status(401).json({ error: 'Plugin Storage membutuhkan PIN admin.' }); }
app.post('/api/plugin/login', (req, res) => { const pin = String(req.body?.pin || ''); if (pin === String(process.env.PLUGIN_ADMIN_PIN || '123456')) { req.session.pluginAdmin = true; return res.json({ ok: true }); } res.status(403).json({ error: 'PIN salah' }); });
app.post('/api/plugins/upload', admin, upload.single('plugin'), (req, res) => { if (!req.file) return res.status(400).json({ error: 'File kosong' }); if (!/\.js$/i.test(req.file.originalname)) { fs.unlinkSync(req.file.path); return res.status(400).json({ error: 'Hanya plugin .js yang diizinkan' }); } res.json({ ok: true, file: req.file.filename }); });
app.get('/api/plugins', (_req, res) => { try { res.json(fs.readdirSync(PLUGINS).filter(x => x.endsWith('.js')).map(x => ({ name: x, url: '/plugins/' + encodeURIComponent(x) }))); } catch (e) { res.status(500).json({ error: e.message }); } });
app.delete('/api/plugins/:name', admin, (req, res) => { const name = path.basename(req.params.name); const filePath = path.join(PLUGINS, name); if (!filePath.startsWith(PLUGINS) || !fs.existsSync(filePath)) return res.status(404).json({ error: 'Tidak ditemukan' }); fs.unlinkSync(filePath); res.json({ ok: true }); });

// Spotify optional
try { const spotifyAuth = require('./server/spotify-auth'); app.use(spotifyAuth); console.log('✅ Spotify Auth loaded'); } catch (e) { console.log('ℹ️ Spotify Auth tidak dimuat:', e.message); }
try { const fakeChatApi = require('./fake-backend/fake-chat-api'); app.use(fakeChatApi); console.log('✅ Fake Chat API loaded'); } catch (e) { console.log('ℹ️ Fake Chat API tidak dimuat:', e.message); }

async function proxy(url, res) { try { const r = await fetch(url); const t = await r.text(); res.status(r.status).type(r.headers.get('content-type') || 'application/json').send(t); } catch (e) { res.status(502).json({ error: e.message }); } }
app.get('/api/quran/surat', (_q, r) => proxy('https://equran.id/api/v2/surat', r));
app.get('/api/quran/surat/:id', (q, r) => proxy('https://equran.id/api/v2/surat/' + encodeURIComponent(q.params.id), r));
app.get('/api/quran/tafsir/:id', (q, r) => proxy('https://equran.id/api/v2/tafsir/' + encodeURIComponent(q.params.id), r));
const DRAMA_API = 'https://api.saipulanuar.eu.org/api/drama'; const DRAMA_ENDPOINTS = new Set(['trending','search','foryou','detail','episode']);
app.get('/api/drama-proxy/:endpoint', async (req, res) => { const endpoint=req.params.endpoint; if(!DRAMA_ENDPOINTS.has(endpoint)) return res.status(404).json({status:false,error:'Drama endpoint tidak tersedia'}); try { const r=await axios.get(DRAMA_API+'/'+endpoint,{params:req.query,timeout:30000,headers:{'User-Agent':'PANCAA-Codingg-V6'},validateStatus:()=>true}); if(typeof r.data==='object') return res.status(r.status).json(r.data); res.status(r.status).send(r.data); } catch(e) { res.status(502).json({status:false,error:'API Drama tidak dapat dihubungi',detail:e.code||e.message}); } });
app.use(express.static(PUBLIC));
app.get('*', (_req,res)=>res.sendFile(path.join(PUBLIC,'index.html')));
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 PANCAA CODINGG V9.0 PREMIUM`);
    console.log(`📡 Listening: 0.0.0.0:${PORT}`);
    console.log(`🌐 Public URL: ${PUBLIC_URL}`);
    console.log(`🔐 GitHub OAuth: ${process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET ? 'configured' : 'missing'}`);
    console.log(`🎵 Spotify OAuth: ${process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET ? 'configured' : 'missing'}`);
  });
}

module.exports = app;
