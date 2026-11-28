'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./content');

loadEnv(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT) || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const STRIPE_KEY = process.env.STRIPE_SECRET_KEY || '';
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';
const STRIPE_PRICES = {
  monthly: process.env.STRIPE_PRICE_MONTHLY || '',
  yearly: process.env.STRIPE_PRICE_YEARLY || '',
};
const DEMO = !STRIPE_KEY;
// Achats intégrés App Store / Google Play via RevenueCat
const RC_SECRET = process.env.REVENUECAT_SECRET_KEY || '';
const RC_WEBHOOK_AUTH = process.env.REVENUECAT_WEBHOOK_AUTH || '';
const RC_PUBLIC_KEYS = { ios: process.env.REVENUECAT_IOS_KEY || '', android: process.env.REVENUECAT_ANDROID_KEY || '' };
const RC_ENTITLEMENT = process.env.REVENUECAT_ENTITLEMENT || 'premium';
const RC_API = process.env.REVENUECAT_API_URL || 'https://api.revenuecat.com';
// Origines autorisées à appeler l'API (application mobile Capacitor)
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'capacitor://localhost,https://localhost,http://localhost')
  .split(',').map((o) => o.trim()).filter(Boolean);
// Comptes administrateurs (coach) : e-mails séparés par des virgules
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
const CONTACT_EMAIL = process.env.CONTACT_EMAIL || 'info@riseselfesteem.com';
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_DAYS = 30;
const FREE_HISTORY_DAYS = 7;
const PREMIUM_HISTORY_DAYS = 90;
const MAX_UPLOAD = 300 * 1024 * 1024;

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

// ---------- Base de données (fichier JSON) ----------
let db = {
  users: {}, sessions: {}, entries: {}, moods: {}, tests: {}, progress: {},
  posts: [], audios: [], chapters: [], messages: [], contacts: [], newsletter: [], testResults: [],
  secret: null,
};
if (fs.existsSync(DB_FILE)) db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
if (!db.secret) db.secret = crypto.randomBytes(32).toString('hex');
let saveTimer = null;
function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 100);
}
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { if (saveTimer) flush(); process.exit(0); });
}

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const lang = (v) => (v === 'fr' ? 'fr' : 'en');

function isPremium(u) {
  if (!u) return false;
  if (isAdmin(u)) return true;
  return ['active', 'trialing'].includes(u.subscription?.status) &&
    (!u.subscription.currentPeriodEnd || u.subscription.currentPeriodEnd * 1000 > Date.now());
}
function isAdmin(u) {
  return !!u && (ADMIN_EMAILS.includes(u.email) || u.role === 'admin');
}

function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    admin: isAdmin(u),
    premium: isPremium(u),
    subscription: u.subscription ? {
      source: u.subscription.source || 'stripe',
      store: u.subscription.store || null,
      plan: u.subscription.plan,
      status: u.subscription.status,
      currentPeriodEnd: u.subscription.currentPeriodEnd,
      cancelAtPeriodEnd: !!u.subscription.cancelAtPeriodEnd,
    } : null,
    hasBilling: !!u.stripeCustomerId,
    unread: db.messages.filter((m) => m.userId === u.id && m.from === 'coach' && !m.read).length,
  };
}

// ---------- Mots de passe & sessions ----------
function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pw, salt, 64).toString('hex') };
}
function checkPassword(pw, u) {
  const h = crypto.scryptSync(pw, u.salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex'));
}
function parseCookies(req) {
  const out = {};
  for (const p of (req.headers.cookie || '').split(';')) {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  }
  return out;
}
function sessionToken(req) {
  const auth = req.headers.authorization || '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : parseCookies(req).sid;
}
function sessionUser(req) {
  const t = sessionToken(req);
  const s = t && db.sessions[t];
  if (!s) return null;
  if (s.exp < Date.now()) { delete db.sessions[t]; save(); return null; }
  return db.users[s.userId] || null;
}
function sessionCookie(token, maxAge) {
  const secure = BASE_URL.startsWith('https') ? '; Secure' : '';
  return `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

const attempts = new Map();
function rateLimited(key, max = 20) {
  const now = Date.now();
  const list = (attempts.get(key) || []).filter((t) => now - t < 15 * 60e3);
  list.push(now);
  attempts.set(key, list);
  return list.length > max;
}

// ---------- Médias (audio, images) : liens signés ----------
function signMedia(file, ttl = 6 * 3600) {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const sig = crypto.createHmac('sha256', db.secret).update(`${file}.${exp}`).digest('hex').slice(0, 32);
  return `/media/${encodeURIComponent(file)}?exp=${exp}&sig=${sig}`;
}
function checkMediaSig(file, exp, sig) {
  if (!sig || Number(exp) < Date.now() / 1000) return false;
  const good = crypto.createHmac('sha256', db.secret).update(`${file}.${exp}`).digest('hex').slice(0, 32);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}
const MEDIA_TYPES = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
function serveMedia(req, res, url) {
  const file = path.basename(decodeURIComponent(url.pathname.slice('/media/'.length)));
  const full = path.join(MEDIA_DIR, file);
  const isImage = /^image\//.test(MEDIA_TYPES[path.extname(file).toLowerCase()] || '');
  // Les images (couvertures, articles) sont publiques ; les audios exigent un lien signé.
  if ((!isImage && !checkMediaSig(file, url.searchParams.get('exp'), url.searchParams.get('sig'))) || !fs.existsSync(full)) {
    res.writeHead(404); return res.end();
  }
  const size = fs.statSync(full).size;
  const type = MEDIA_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': isImage ? 'public, max-age=86400' : 'private, max-age=3600' };
  if (range) {
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    if (start >= size || start < 0) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    end = Math.min(end, size - 1);
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    return fs.createReadStream(full, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': size });
  fs.createReadStream(full).pipe(res);
}
function mediaUrl(file) {
  if (!file) return null;
  if (/^https?:\/\//.test(file)) return file;
  return /\.(jpe?g|png|webp)$/i.test(file) ? `/media/${encodeURIComponent(file)}` : signMedia(file);
}

// ---------- Stripe (API REST, sans SDK) ----------
function formEncode(obj, prefix = '') {
  const parts = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') parts.push(formEncode(v, key));
    else parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(v)}`);
  }
  return parts.filter(Boolean).join('&');
}
async function stripe(method, endpoint, params) {
  const res = await fetch(`https://api.stripe.com/v1/${endpoint}`, {
    method,
    headers: { Authorization: `Bearer ${STRIPE_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params ? formEncode(params) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error?.message || 'Stripe error');
  return json;
}
function verifyStripeSignature(raw, header) {
  if (!STRIPE_WEBHOOK_SECRET || !header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const expected = crypto.createHmac('sha256', STRIPE_WEBHOOK_SECRET).update(`${t}.${raw}`).digest('hex');
  return header.split(',').some((p) => {
    const [k, v] = p.split('=');
    return k === 'v1' && v.length === expected.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(expected));
  });
}
function planFromPrice(priceId) {
  return Object.keys(STRIPE_PRICES).find((k) => STRIPE_PRICES[k] === priceId) || 'monthly';
}
function applySubscription(sub) {
  const u = Object.values(db.users).find((x) => x.stripeCustomerId === sub.customer);
  if (!u) return;
  const item = sub.items?.data?.[0];
  u.subscription = {
    source: 'stripe',
    id: sub.id,
    plan: planFromPrice(item?.price?.id),
    status: sub.status,
    currentPeriodEnd: item?.current_period_end || sub.current_period_end || null,
    cancelAtPeriodEnd: !!sub.cancel_at_period_end,
  };
  save();
}

// ---------- HTTP ----------
function send(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(data));
}
function readBody(req, limit = 2e6) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Request too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
function serveStatic(req, res) {
  let p = decodeURIComponent(new URL(req.url, BASE_URL).pathname);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, p));
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    return fs.createReadStream(path.join(PUBLIC_DIR, 'index.html')).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

const routes = {};
const route = (method, p, fn) => { routes[`${method} ${p}`] = fn; };
const needUser = (fn) => async (ctx) => (ctx.user ? fn(ctx) : [401, { error: 'login_required' }]);
const needAdmin = (fn) => async (ctx) => (isAdmin(ctx.user) ? fn(ctx) : [403, { error: 'forbidden' }]);

route('GET', '/api/health', async () => [200, { ok: true }]);

route('GET', '/api/config', async () => [200, {
  demo: DEMO, plans: C.PLANS, faq: C.FAQ, contactEmail: CONTACT_EMAIL,
  revenuecat: { ...RC_PUBLIC_KEYS, entitlement: RC_ENTITLEMENT },
}]);

// ----- Comptes -----
route('POST', '/api/register', async ({ body, ip }) => {
  if (rateLimited(`auth:${ip}`)) return [429, { error: 'too_many_attempts' }];
  const email = str(body.email, 200).toLowerCase();
  const name = str(body.name, 40);
  const password = String(body.password || '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return [400, { error: 'invalid_email' }];
  if (password.length < 8) return [400, { error: 'password_too_short' }];
  if (Object.values(db.users).some((u) => u.email === email)) return [409, { error: 'email_taken' }];
  const id = crypto.randomUUID();
  db.users[id] = { id, email, name: name || email.split('@')[0], ...hashPassword(password), lang: lang(body.lang), createdAt: Date.now(), subscription: null };
  // Le premier compte créé devient administrateur si ADMIN_EMAILS n'est pas défini.
  if (!ADMIN_EMAILS.length && Object.keys(db.users).length === 1) db.users[id].role = 'admin';
  // Rattache au compte les tests passés anonymement avant l'inscription.
  if (Array.isArray(body.pendingTests)) {
    for (const tid of body.pendingTests.slice(0, 5)) {
      const r = db.testResults.find((x) => x.id === tid && !x.claimed);
      if (r) { r.claimed = true; (db.tests[id] ||= []).push({ date: r.date, raw: r.raw, percent: r.percent, level: r.level }); }
    }
  }
  return login(id);
});

route('POST', '/api/login', async ({ body, ip }) => {
  if (rateLimited(`auth:${ip}`)) return [429, { error: 'too_many_attempts' }];
  const email = str(body.email, 200).toLowerCase();
  const u = Object.values(db.users).find((x) => x.email === email);
  if (!u || !checkPassword(String(body.password || ''), u)) return [401, { error: 'bad_credentials' }];
  return login(u.id);
});

function login(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions[token] = { userId, exp: Date.now() + SESSION_DAYS * 864e5 };
  save();
  return [200, { user: publicUser(db.users[userId]), token }, { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) }];
}

route('POST', '/api/logout', async ({ req }) => {
  delete db.sessions[sessionToken(req)];
  save();
  return [200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) }];
});

route('GET', '/api/me', async ({ user }) => [200, { user: user ? publicUser(user) : null }]);

route('POST', '/api/me', needUser(async ({ user, body }) => {
  if (body.name !== undefined) user.name = str(body.name, 40) || user.name;
  if (body.lang !== undefined) user.lang = lang(body.lang);
  save();
  return [200, { user: publicUser(user) }];
}));

// ----- Espace membre -----
route('GET', '/api/dashboard', needUser(async ({ user }) => {
  const premium = isPremium(user);
  const since = daysAgo(premium ? PREMIUM_HISTORY_DAYS : FREE_HISTORY_DAYS);
  const dayIndex = Math.floor(Date.now() / 864e5);
  const done = db.progress[user.id] || [];
  return [200, {
    affirmation: C.AFFIRMATIONS[dayIndex % C.AFFIRMATIONS.length],
    moods: (db.moods[user.id] || []).filter((m) => m.date >= since),
    entries: (db.entries[user.id] || []).filter((e) => premium || e.date >= since).slice(-100).reverse(),
    hiddenEntries: premium ? 0 : (db.entries[user.id] || []).filter((e) => e.date < since).length,
    tests: db.tests[user.id] || [],
    historyDays: premium ? PREMIUM_HISTORY_DAYS : FREE_HISTORY_DAYS,
    program: C.PROGRAM.map((text, i) => {
      const locked = !premium && i >= C.FREE_PROGRAM_DAYS;
      return { day: i + 1, text: locked ? null : text, locked, done: done.includes(i + 1) };
    }),
  }];
}));

route('POST', '/api/mood', needUser(async ({ user, body }) => {
  const score = Number(body.score);
  if (![1, 2, 3, 4, 5].includes(score)) return [400, { error: 'invalid' }];
  const list = (db.moods[user.id] ||= []);
  const d = today();
  const existing = list.find((m) => m.date === d);
  if (existing) existing.score = score; else list.push({ date: d, score });
  save();
  return [200, { ok: true }];
}));

route('POST', '/api/journal', needUser(async ({ user, body }) => {
  const items = (Array.isArray(body.gratitudes) ? body.gratitudes : []).map((s) => str(s, 300)).filter(Boolean).slice(0, 3);
  const note = str(body.note, 2000);
  if (!items.length && !note) return [400, { error: 'empty' }];
  (db.entries[user.id] ||= []).push({ id: crypto.randomUUID(), date: today(), at: Date.now(), gratitudes: items, note });
  save();
  return [200, { ok: true }];
}));

route('POST', '/api/journal/delete', needUser(async ({ user, body }) => {
  db.entries[user.id] = (db.entries[user.id] || []).filter((e) => e.id !== body.id);
  save();
  return [200, { ok: true }];
}));

route('POST', '/api/program', needUser(async ({ user, body }) => {
  const day = Number(body.day);
  if (!(day >= 1 && day <= C.PROGRAM.length)) return [400, { error: 'invalid' }];
  if (!isPremium(user) && day > C.FREE_PROGRAM_DAYS) return [402, { error: 'premium_required' }];
  const set = new Set(db.progress[user.id] || []);
  if (body.done) set.add(day); else set.delete(day);
  db.progress[user.id] = [...set].sort((a, b) => a - b);
  save();
  return [200, { ok: true }];
}));

// ----- Test RISE (public, anonyme) -----
route('GET', '/api/test', async () => [200, { questions: C.TEST.map((q) => ({ en: q.en, fr: q.fr })), likert: C.LIKERT, demographics: C.DEMOGRAPHICS }]);

route('POST', '/api/test', async ({ user, body, ip }) => {
  if (rateLimited(`test:${ip}`, 30)) return [429, { error: 'too_many_attempts' }];
  const r = C.scoreTest(body.answers);
  if (!r) return [400, { error: 'answer_all' }];
  const d = body.demographics || {};
  const pick = (k) => (C.DEMOGRAPHICS[k].includes(d[k]) ? d[k] : null);
  const id = crypto.randomUUID();
  // Résultat anonyme conservé pour les statistiques de recherche (aucun lien avec le compte).
  db.testResults.push({ id, date: today(), ...r, gender: pick('gender'), age: pick('age'), education: pick('education'), lang: lang(body.lang), claimed: !!user });
  if (user) (db.tests[user.id] ||= []).push({ date: today(), ...r });
  save();
  const band = C.TEST_BANDS.find((b) => b.key === r.level);
  return [200, { ...r, id, label: { en: band.en, fr: band.fr }, text: band.text }];
});

// ----- Contenu : blog, audios, livre -----
const postSummary = (p) => ({ slug: p.slug, title: p.title, excerpt: p.excerpt, lang: p.lang, image: mediaUrl(p.image), date: p.date });

route('GET', '/api/posts', async ({ url }) => {
  const l = url.searchParams.get('lang');
  const list = db.posts.filter((p) => p.published && (!l || p.lang === l)).sort((a, b) => b.date.localeCompare(a.date));
  return [200, { posts: list.map(postSummary) }];
});
route('GET', '/api/post', async ({ url, user }) => {
  const p = db.posts.find((x) => x.slug === url.searchParams.get('slug') && (x.published || isAdmin(user)));
  return p ? [200, { post: { ...postSummary(p), body: p.body } }] : [404, { error: 'not_found' }];
});

route('GET', '/api/audios', async ({ user }) => {
  const premium = isPremium(user);
  return [200, { audios: db.audios.filter((a) => a.published).sort((a, b) => a.order - b.order).map((a) => {
    const locked = !a.free && !premium;
    return { id: a.id, title: a.title, description: a.description, minutes: a.minutes, lang: a.lang, free: !!a.free, locked,
      url: locked || !user ? null : mediaUrl(a.file) };
  }) }];
});

route('GET', '/api/chapters', async ({ user }) => {
  const premium = isPremium(user);
  return [200, { chapters: db.chapters.filter((c) => c.published).sort((a, b) => a.order - b.order).map((c) => ({
    id: c.id, title: c.title, lang: c.lang, free: !!c.free, locked: !c.free && !premium,
  })) }];
});
route('GET', '/api/chapter', async ({ url, user }) => {
  const c = db.chapters.find((x) => x.id === url.searchParams.get('id') && x.published);
  if (!c) return [404, { error: 'not_found' }];
  if (!c.free && !isPremium(user)) return [402, { error: 'premium_required' }];
  return [200, { chapter: { id: c.id, title: c.title, body: c.body, lang: c.lang } }];
});

// ----- Messagerie avec le coach -----
route('GET', '/api/messages', needUser(async ({ user }) => {
  const list = db.messages.filter((m) => m.userId === user.id);
  let changed = false;
  for (const m of list) if (m.from === 'coach' && !m.read) { m.read = true; changed = true; }
  if (changed) save();
  return [200, { messages: list.map(({ id, from, text, at }) => ({ id, from, text, at })), canWrite: isPremium(user) }];
}));
route('POST', '/api/messages', needUser(async ({ user, body }) => {
  if (!isPremium(user)) return [402, { error: 'premium_required' }];
  if (rateLimited(`msg:${user.id}`, 30)) return [429, { error: 'too_many_attempts' }];
  const text = str(body.text, 3000);
  if (!text) return [400, { error: 'empty' }];
  db.messages.push({ id: crypto.randomUUID(), userId: user.id, from: 'user', text, at: Date.now(), read: false });
  save();
  return [200, { ok: true }];
}));

// ----- Contact & newsletter (publics) -----
route('POST', '/api/contact', async ({ body, ip, user }) => {
  if (rateLimited(`contact:${ip}`, 5)) return [429, { error: 'too_many_attempts' }];
  const email = str(body.email, 200).toLowerCase();
  const message = str(body.message, 1000);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return [400, { error: 'invalid_email' }];
  if (message.length < 10) return [400, { error: 'message_too_short' }];
  db.contacts.push({ id: crypto.randomUUID(), name: str(body.name, 80), email, message, at: Date.now(), userId: user?.id || null, done: false });
  save();
  return [200, { ok: true }];
});
route('POST', '/api/newsletter', async ({ body, ip }) => {
  if (rateLimited(`news:${ip}`, 5)) return [429, { error: 'too_many_attempts' }];
  const email = str(body.email, 200).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return [400, { error: 'invalid_email' }];
  if (!db.newsletter.some((n) => n.email === email)) db.newsletter.push({ email, lang: lang(body.lang), at: Date.now() });
  save();
  return [200, { ok: true }];
});

// ----- Abonnements : Stripe (web) -----
route('POST', '/api/checkout', needUser(async ({ user, body }) => {
  const plan = body.plan === 'yearly' ? 'yearly' : 'monthly';
  if (isPremium(user)) return [400, { error: 'already_premium' }];
  if (DEMO) return [200, { url: `/#/demo-payment?plan=${plan}` }];
  if (!STRIPE_PRICES[plan]) return [500, { error: 'Stripe price not configured' }];
  if (!user.stripeCustomerId) {
    const customer = await stripe('POST', 'customers', { email: user.email, name: user.name, metadata: { userId: user.id } });
    user.stripeCustomerId = customer.id;
    save();
  }
  const session = await stripe('POST', 'checkout/sessions', {
    mode: 'subscription',
    customer: user.stripeCustomerId,
    client_reference_id: user.id,
    line_items: { 0: { price: STRIPE_PRICES[plan], quantity: 1 } },
    subscription_data: { trial_period_days: C.PLANS[plan].trialDays },
    allow_promotion_codes: 'true',
    locale: user.lang === 'fr' ? 'fr' : 'en',
    success_url: `${BASE_URL}/#/account?payment=ok`,
    cancel_url: `${BASE_URL}/#/pricing`,
  });
  return [200, { url: session.url }];
}));

route('POST', '/api/demo/subscribe', needUser(async ({ user, body }) => {
  if (!DEMO) return [404, { error: 'not_found' }];
  const plan = body.plan === 'yearly' ? 'yearly' : 'monthly';
  const trialEnd = Math.floor(Date.now() / 1000) + C.PLANS[plan].trialDays * 86400;
  user.subscription = { source: 'stripe', id: 'demo', plan, status: 'trialing', currentPeriodEnd: trialEnd, cancelAtPeriodEnd: false };
  save();
  return [200, { user: publicUser(user) }];
}));
route('POST', '/api/demo/cancel', needUser(async ({ user }) => {
  if (!DEMO) return [404, { error: 'not_found' }];
  user.subscription = null;
  save();
  return [200, { user: publicUser(user) }];
}));

route('POST', '/api/billing-portal', needUser(async ({ user }) => {
  if (DEMO || !user.stripeCustomerId) return [400, { error: 'no_subscription' }];
  const s = await stripe('POST', 'billing_portal/sessions', { customer: user.stripeCustomerId, return_url: `${BASE_URL}/#/account` });
  return [200, { url: s.url }];
}));

route('POST', '/api/stripe/webhook', async ({ raw, req }) => {
  if (!verifyStripeSignature(raw, req.headers['stripe-signature'])) return [400, { error: 'bad_signature' }];
  const event = JSON.parse(raw);
  const obj = event.data.object;
  if (event.type === 'checkout.session.completed' && obj.subscription) {
    const u = db.users[obj.client_reference_id];
    if (u && !u.stripeCustomerId) u.stripeCustomerId = obj.customer;
    applySubscription(await stripe('GET', `subscriptions/${obj.subscription}`));
  } else if (event.type.startsWith('customer.subscription.')) {
    applySubscription(obj);
  }
  return [200, { received: true }];
});

// ----- Abonnements : App Store / Google Play (RevenueCat) -----
async function syncStore(user) {
  if (!RC_SECRET) throw new Error('REVENUECAT_SECRET_KEY not configured');
  const res = await fetch(`${RC_API}/v1/subscribers/${encodeURIComponent(user.id)}`, { headers: { Authorization: `Bearer ${RC_SECRET}` } });
  if (!res.ok) throw new Error('RevenueCat unreachable');
  const sub = (await res.json()).subscriber || {};
  const ent = sub.entitlements?.[RC_ENTITLEMENT];
  if (!ent) {
    if (user.subscription?.source === 'store') user.subscription = null;
  } else {
    const exp = ent.expires_date ? Math.floor(Date.parse(ent.expires_date) / 1000) : null;
    const info = sub.subscriptions?.[ent.product_identifier] || {};
    const active = !exp || exp * 1000 > Date.now();
    if (active || user.subscription?.source === 'store' || !user.subscription) {
      user.subscription = {
        source: 'store',
        store: info.store || null,
        id: ent.product_identifier,
        plan: /year|annu|12m|_an\b/i.test(ent.product_identifier) ? 'yearly' : 'monthly',
        status: !active ? 'expired' : info.billing_issues_detected_at ? 'past_due' : info.period_type === 'trial' ? 'trialing' : 'active',
        currentPeriodEnd: exp,
        cancelAtPeriodEnd: !!info.unsubscribe_detected_at,
      };
    }
  }
  save();
}

route('POST', '/api/store/sync', needUser(async ({ user }) => {
  await syncStore(user);
  return [200, { user: publicUser(user) }];
}));

route('POST', '/api/revenuecat/webhook', async ({ req, body }) => {
  const auth = req.headers.authorization || '';
  const ok = RC_WEBHOOK_AUTH && auth.length === RC_WEBHOOK_AUTH.length && crypto.timingSafeEqual(Buffer.from(auth), Buffer.from(RC_WEBHOOK_AUTH));
  if (!ok) return [401, { error: 'unauthorized' }];
  const ev = body.event || {};
  const ids = [ev.app_user_id, ev.original_app_user_id, ...(ev.aliases || [])];
  const user = ids.map((id) => db.users[id]).find(Boolean);
  if (user) await syncStore(user);
  return [200, { received: true }];
});

route('POST', '/api/account/delete', needUser(async ({ user, body }) => {
  if (!checkPassword(String(body.password || ''), user)) return [401, { error: 'bad_password' }];
  if (!DEMO && user.subscription?.source === 'stripe' && user.subscription?.id && ['active', 'trialing', 'past_due'].includes(user.subscription.status)) {
    await stripe('DELETE', `subscriptions/${user.subscription.id}`);
  }
  for (const k of ['entries', 'moods', 'tests', 'progress']) delete db[k][user.id];
  db.messages = db.messages.filter((m) => m.userId !== user.id);
  for (const [t, s] of Object.entries(db.sessions)) if (s.userId === user.id) delete db.sessions[t];
  delete db.users[user.id];
  save();
  return [200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) }];
}));

// ---------- Administration (coach) ----------
const slugify = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || crypto.randomUUID().slice(0, 8);

route('GET', '/api/admin/overview', needAdmin(async () => {
  const users = Object.values(db.users);
  const threads = {};
  for (const m of db.messages) {
    const t = (threads[m.userId] ||= { userId: m.userId, last: 0, unread: 0, preview: '' });
    if (m.at > t.last) { t.last = m.at; t.preview = m.text.slice(0, 120); }
    if (m.from === 'user' && !m.read) t.unread++;
  }
  return [200, {
    stats: {
      users: users.length,
      premium: users.filter(isPremium).length,
      tests: db.testResults.length,
      newsletter: db.newsletter.length,
      contactsOpen: db.contacts.filter((c) => !c.done).length,
      unreadMessages: Object.values(threads).reduce((s, t) => s + t.unread, 0),
    },
    threads: Object.values(threads).sort((a, b) => b.last - a.last).map((t) => ({ ...t, name: db.users[t.userId]?.name, email: db.users[t.userId]?.email })),
  }];
}));

route('GET', '/api/admin/thread', needAdmin(async ({ url }) => {
  const userId = url.searchParams.get('user');
  const u = db.users[userId];
  if (!u) return [404, { error: 'not_found' }];
  const list = db.messages.filter((m) => m.userId === userId);
  for (const m of list) if (m.from === 'user') m.read = true;
  save();
  const lastTest = (db.tests[userId] || []).slice(-1)[0] || null;
  return [200, { user: { id: u.id, name: u.name, email: u.email, premium: isPremium(u), lastTest, programDone: (db.progress[userId] || []).length }, messages: list }];
}));
route('POST', '/api/admin/reply', needAdmin(async ({ body }) => {
  const text = str(body.text, 5000);
  if (!db.users[body.userId] || !text) return [400, { error: 'invalid' }];
  db.messages.push({ id: crypto.randomUUID(), userId: body.userId, from: 'coach', text, at: Date.now(), read: false });
  save();
  return [200, { ok: true }];
}));

// Collections éditables : articles, séances audio, chapitres du livre
const COLLECTIONS = {
  posts: { fields: { title: 200, excerpt: 400, body: 100000, image: 300, lang: 2 }, bools: ['published'] },
  audios: { fields: { title: 200, description: 1000, file: 300, lang: 2 }, numbers: ['minutes', 'order'], bools: ['published', 'free'] },
  chapters: { fields: { title: 200, body: 200000, lang: 2 }, numbers: ['order'], bools: ['published', 'free'] },
};
route('GET', '/api/admin/content', needAdmin(async ({ url }) => {
  const kind = url.searchParams.get('kind');
  if (!COLLECTIONS[kind]) return [400, { error: 'invalid' }];
  return [200, { items: db[kind].map((x) => ({ ...x, mediaUrl: kind === 'audios' ? mediaUrl(x.file) : kind === 'posts' ? mediaUrl(x.image) : undefined })) }];
}));
route('POST', '/api/admin/content', needAdmin(async ({ body }) => {
  const spec = COLLECTIONS[body.kind];
  if (!spec) return [400, { error: 'invalid' }];
  const list = db[body.kind];
  let item = list.find((x) => x.id === body.id);
  if (body.delete) {
    db[body.kind] = list.filter((x) => x.id !== body.id);
    save();
    return [200, { ok: true }];
  }
  if (!item) { item = { id: crypto.randomUUID(), createdAt: Date.now() }; list.push(item); }
  const d = body.data || {};
  for (const [k, max] of Object.entries(spec.fields)) if (d[k] !== undefined) item[k] = k === 'lang' ? lang(d[k]) : str(d[k], max);
  for (const k of spec.numbers || []) if (d[k] !== undefined) item[k] = Number(d[k]) || 0;
  for (const k of spec.bools || []) if (d[k] !== undefined) item[k] = !!d[k];
  if (body.kind === 'posts') {
    if (!item.slug || d.title) {
      let base = slugify(item.title || 'post'), slug = base, n = 2;
      while (db.posts.some((p) => p.slug === slug && p.id !== item.id)) slug = `${base}-${n++}`;
      item.slug = slug;
    }
    item.date ||= today();
  }
  save();
  return [200, { item }];
}));

route('GET', '/api/admin/contacts', needAdmin(async () => [200, { contacts: [...db.contacts].reverse() }]));
route('POST', '/api/admin/contacts', needAdmin(async ({ body }) => {
  const c = db.contacts.find((x) => x.id === body.id);
  if (c) c.done = !!body.done;
  save();
  return [200, { ok: true }];
}));

route('GET', '/api/admin/users', needAdmin(async () => [200, { users: Object.values(db.users).sort((a, b) => b.createdAt - a.createdAt).map((u) => ({
  id: u.id, name: u.name, email: u.email, createdAt: u.createdAt, premium: isPremium(u), admin: isAdmin(u),
  source: u.subscription?.source || null, status: u.subscription?.status || null,
})) }]));
route('POST', '/api/admin/grant', needAdmin(async ({ body }) => {
  const u = db.users[body.userId];
  if (!u) return [404, { error: 'not_found' }];
  if (u.subscription && u.subscription.source !== 'manual' && isPremium(u)) return [400, { error: 'has_paid_subscription' }];
  const days = Number(body.days);
  u.subscription = days > 0
    ? { source: 'manual', plan: 'gift', status: 'active', currentPeriodEnd: Math.floor(Date.now() / 1000) + days * 86400, cancelAtPeriodEnd: true }
    : null;
  save();
  return [200, { ok: true }];
}));

function testStats() {
  const r = db.testResults;
  const group = (key) => {
    const out = {};
    for (const x of r) {
      const k = x[key] || 'unknown';
      const g = (out[k] ||= { n: 0, sum: 0 });
      g.n++; g.sum += x.percent;
    }
    return Object.fromEntries(Object.entries(out).map(([k, g]) => [k, { n: g.n, avg: Math.round(g.sum / g.n) }]));
  };
  return {
    total: r.length,
    average: r.length ? Math.round(r.reduce((s, x) => s + x.percent, 0) / r.length) : null,
    byLevel: group('level'), byGender: group('gender'), byAge: group('age'), byEducation: group('education'),
    last30: r.filter((x) => x.date >= daysAgo(30)).length,
  };
}
route('GET', '/api/admin/tests', needAdmin(async () => [200, testStats()]));

function csv(rows, cols) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return '﻿' + [cols.join(';'), ...rows.map((r) => cols.map((c) => q(r[c])).join(';'))].join('\r\n');
}
route('GET', '/api/admin/export', needAdmin(async ({ url }) => {
  const kind = url.searchParams.get('kind');
  const data = kind === 'newsletter'
    ? csv(db.newsletter.map((n) => ({ ...n, at: new Date(n.at).toISOString() })), ['email', 'lang', 'at'])
    : kind === 'tests'
      ? csv(db.testResults, ['date', 'raw', 'percent', 'level', 'gender', 'age', 'education', 'lang'])
      : null;
  if (!data) return [400, { error: 'invalid' }];
  return [200, { filename: `rise-${kind}-${today()}.csv`, csv: data }];
}));

// Envoi d'un fichier (audio ou image) : corps brut, nom dans ?name=
async function handleUpload(req, res, url, user) {
  if (!isAdmin(user)) return send(res, 403, { error: 'forbidden' });
  const ext = path.extname(url.searchParams.get('name') || '').toLowerCase();
  if (!MEDIA_TYPES[ext]) return send(res, 400, { error: 'unsupported_file' });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const file = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const full = path.join(MEDIA_DIR, file);
  const out = fs.createWriteStream(full);
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_UPLOAD) { req.destroy(); out.destroy(); fs.rm(full, () => {}); }
  });
  req.pipe(out);
  out.on('finish', () => {
    if (size > MAX_UPLOAD) return;
    send(res, 200, { file, url: mediaUrl(file) });
  });
  out.on('error', () => send(res, 500, { error: 'upload_failed' }));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, BASE_URL);
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (url.pathname.startsWith('/media/')) return serveMedia(req, res, url);
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res);
  if (req.method === 'POST' && url.pathname === '/api/admin/upload') return handleUpload(req, res, url, sessionUser(req));
  const handler = routes[`${req.method} ${url.pathname}`];
  if (!handler) return send(res, 404, { error: 'not_found' });
  try {
    const raw = req.method === 'POST' ? await readBody(req, url.pathname.startsWith('/api/admin/') ? 5e6 : 2e6) : '';
    let body = {};
    if (raw && url.pathname !== '/api/stripe/webhook') {
      try { body = JSON.parse(raw); } catch { return send(res, 400, { error: 'invalid_json' }); }
    }
    const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress;
    const [status, data, headers] = await handler({ req, url, raw, body, ip, user: sessionUser(req) });
    send(res, status, data, headers);
  } catch (err) {
    console.error(err);
    send(res, 500, { error: err.message || 'server_error' });
  }
});

server.listen(PORT, () => {
  console.log(`RISE Self-Esteem — ${BASE_URL}`);
  console.log(DEMO ? 'Demo mode: simulated payments (set STRIPE_SECRET_KEY to enable Stripe).' : 'Stripe enabled.');
});
