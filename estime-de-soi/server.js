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
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_DAYS = 30;
const FREE_HISTORY_DAYS = 7;
const PREMIUM_HISTORY_DAYS = 90;

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

// ---------- Base de données (fichier JSON) ----------
let db = { users: {}, sessions: {}, entries: {}, moods: {}, tests: {}, progress: {} };
if (fs.existsSync(DB_FILE)) db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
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

function isPremium(u) {
  return u && ['active', 'trialing'].includes(u.subscription?.status) &&
    (!u.subscription.currentPeriodEnd || u.subscription.currentPeriodEnd * 1000 > Date.now());
}

function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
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
function rateLimited(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60e3);
  list.push(now);
  attempts.set(ip, list);
  return list.length > 20;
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
    headers: {
      Authorization: `Bearer ${STRIPE_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params ? formEncode(params) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error?.message || 'Erreur Stripe');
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
    return k === 'v1' && v.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(v), Buffer.from(expected));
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
function readBody(req, limit = 1e6) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Requête trop volumineuse')); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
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
const needUser = (fn) => async (ctx) => {
  if (!ctx.user) return [401, { error: 'Connexion requise' }];
  return fn(ctx);
};

route('GET', '/api/health', async () => [200, { ok: true }]);

route('GET', '/api/config', async () => [200, {
  demo: DEMO, plans: C.PLANS, revenuecat: { ...RC_PUBLIC_KEYS, entitlement: RC_ENTITLEMENT },
}]);

route('POST', '/api/register', async ({ body, ip }) => {
  if (rateLimited(ip)) return [429, { error: 'Trop de tentatives, réessayez plus tard.' }];
  const email = String(body.email || '').trim().toLowerCase();
  const name = String(body.name || '').trim().slice(0, 40);
  const password = String(body.password || '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return [400, { error: 'Adresse e-mail invalide.' }];
  if (password.length < 8) return [400, { error: 'Le mot de passe doit faire au moins 8 caractères.' }];
  if (Object.values(db.users).some((u) => u.email === email)) return [409, { error: 'Un compte existe déjà avec cet e-mail.' }];
  const id = crypto.randomUUID();
  db.users[id] = { id, email, name: name || email.split('@')[0], ...hashPassword(password), createdAt: Date.now(), subscription: null };
  return login(id);
});

route('POST', '/api/login', async ({ body, ip }) => {
  if (rateLimited(ip)) return [429, { error: 'Trop de tentatives, réessayez plus tard.' }];
  const email = String(body.email || '').trim().toLowerCase();
  const u = Object.values(db.users).find((x) => x.email === email);
  if (!u || !checkPassword(String(body.password || ''), u)) return [401, { error: 'E-mail ou mot de passe incorrect.' }];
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
    tests: premium ? (db.tests[user.id] || []) : (db.tests[user.id] || []).slice(-1),
    historyDays: premium ? PREMIUM_HISTORY_DAYS : FREE_HISTORY_DAYS,
    program: C.PROGRAM.map((text, i) => {
      const locked = !premium && i >= C.FREE_PROGRAM_DAYS;
      return { day: i + 1, text: locked ? null : text, locked, done: done.includes(i + 1) };
    }),
    exercises: C.EXERCISES.map((e) => (e.premium && !premium
      ? { id: e.id, title: e.title, minutes: e.minutes, intro: e.intro, locked: true }
      : { ...e, locked: false })),
  }];
}));

route('POST', '/api/mood', needUser(async ({ user, body }) => {
  const score = Number(body.score);
  if (![1, 2, 3, 4, 5].includes(score)) return [400, { error: 'Humeur invalide.' }];
  const list = (db.moods[user.id] ||= []);
  const d = today();
  const existing = list.find((m) => m.date === d);
  if (existing) existing.score = score; else list.push({ date: d, score });
  save();
  return [200, { ok: true }];
}));

route('POST', '/api/journal', needUser(async ({ user, body }) => {
  const items = (Array.isArray(body.gratitudes) ? body.gratitudes : [])
    .map((s) => String(s).trim().slice(0, 300)).filter(Boolean).slice(0, 3);
  const note = String(body.note || '').trim().slice(0, 2000);
  if (!items.length && !note) return [400, { error: 'Écrivez au moins une ligne.' }];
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
  if (!(day >= 1 && day <= C.PROGRAM.length)) return [400, { error: 'Jour invalide.' }];
  if (!isPremium(user) && day > C.FREE_PROGRAM_DAYS) return [402, { error: 'Réservé au Premium.' }];
  const set = new Set(db.progress[user.id] || []);
  if (body.done) set.add(day); else set.delete(day);
  db.progress[user.id] = [...set].sort((a, b) => a - b);
  save();
  return [200, { ok: true }];
}));

route('GET', '/api/test', async () => [200, { questions: C.ROSENBERG.map((x) => x.q) }]);

route('POST', '/api/test', needUser(async ({ user, body }) => {
  const r = C.rosenbergScore(body.answers);
  if (!r) return [400, { error: 'Répondez à toutes les questions.' }];
  (db.tests[user.id] ||= []).push({ date: today(), ...r });
  save();
  return [200, r];
}));

route('POST', '/api/checkout', needUser(async ({ user, body }) => {
  const plan = body.plan === 'yearly' ? 'yearly' : 'monthly';
  if (isPremium(user)) return [400, { error: 'Vous êtes déjà abonné·e.' }];
  if (DEMO) return [200, { url: `/#/paiement-demo?plan=${plan}` }];
  if (!STRIPE_PRICES[plan]) return [500, { error: 'Tarif Stripe non configuré.' }];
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
    locale: 'fr',
    success_url: `${BASE_URL}/#/compte?paiement=ok`,
    cancel_url: `${BASE_URL}/#/tarifs`,
  });
  return [200, { url: session.url }];
}));

route('POST', '/api/demo/subscribe', needUser(async ({ user, body }) => {
  if (!DEMO) return [404, { error: 'Indisponible.' }];
  const plan = body.plan === 'yearly' ? 'yearly' : 'monthly';
  const trialEnd = Math.floor(Date.now() / 1000) + C.PLANS[plan].trialDays * 86400;
  user.subscription = { id: 'demo', plan, status: 'trialing', currentPeriodEnd: trialEnd, cancelAtPeriodEnd: false };
  save();
  return [200, { user: publicUser(user) }];
}));

route('POST', '/api/demo/cancel', needUser(async ({ user }) => {
  if (!DEMO) return [404, { error: 'Indisponible.' }];
  user.subscription = null;
  save();
  return [200, { user: publicUser(user) }];
}));

route('POST', '/api/billing-portal', needUser(async ({ user }) => {
  if (DEMO || !user.stripeCustomerId) return [400, { error: 'Aucun abonnement Stripe.' }];
  const s = await stripe('POST', 'billing_portal/sessions', { customer: user.stripeCustomerId, return_url: `${BASE_URL}/#/compte` });
  return [200, { url: s.url }];
}));

route('POST', '/api/stripe/webhook', async ({ raw, req }) => {
  if (!verifyStripeSignature(raw, req.headers['stripe-signature'])) return [400, { error: 'Signature invalide' }];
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

// ---------- RevenueCat (App Store / Google Play) ----------
async function syncStore(user) {
  if (!RC_SECRET) throw new Error('REVENUECAT_SECRET_KEY non configurée.');
  const res = await fetch(`${RC_API}/v1/subscribers/${encodeURIComponent(user.id)}`, {
    headers: { Authorization: `Bearer ${RC_SECRET}` },
  });
  if (!res.ok) throw new Error('RevenueCat injoignable');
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
  const ok = RC_WEBHOOK_AUTH && auth.length === RC_WEBHOOK_AUTH.length &&
    crypto.timingSafeEqual(Buffer.from(auth), Buffer.from(RC_WEBHOOK_AUTH));
  if (!ok) return [401, { error: 'Non autorisé' }];
  const ev = body.event || {};
  const ids = [ev.app_user_id, ev.original_app_user_id, ...(ev.aliases || [])];
  const user = ids.map((id) => db.users[id]).find(Boolean);
  if (user) await syncStore(user);
  return [200, { received: true }];
});

route('POST', '/api/account/delete', needUser(async ({ user, body }) => {
  if (!checkPassword(String(body.password || ''), user)) return [401, { error: 'Mot de passe incorrect.' }];
  if (!DEMO && user.subscription?.source !== 'store' && user.subscription?.id && ['active', 'trialing', 'past_due'].includes(user.subscription.status)) {
    await stripe('DELETE', `subscriptions/${user.subscription.id}`);
  }
  for (const k of ['entries', 'moods', 'tests', 'progress']) delete db[k][user.id];
  for (const [t, s] of Object.entries(db.sessions)) if (s.userId === user.id) delete db.sessions[t];
  delete db.users[user.id];
  save();
  return [200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) }];
}));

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
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res);
  const handler = routes[`${req.method} ${url.pathname}`];
  if (!handler) return send(res, 404, { error: 'Introuvable' });
  try {
    const raw = req.method === 'POST' ? await readBody(req) : '';
    let body = {};
    if (raw && url.pathname !== '/api/stripe/webhook') {
      try { body = JSON.parse(raw); } catch { return send(res, 400, { error: 'JSON invalide' }); }
    }
    const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress;
    const [status, data, headers] = await handler({ req, url, raw, body, ip, user: sessionUser(req) });
    send(res, status, data, headers);
  } catch (err) {
    console.error(err);
    send(res, 500, { error: err.message || 'Erreur serveur' });
  }
});

server.listen(PORT, () => {
  console.log(`Estime de soi — ${BASE_URL}`);
  console.log(DEMO ? 'Mode démo : paiements simulés (définir STRIPE_SECRET_KEY pour activer Stripe).' : 'Stripe activé.');
});
