'use strict';

// ---------- Plateforme, stockage, langue ----------
const P = window.EclatNative || {};
const NATIVE = !!window.EclatNative;
const PLATFORM = NATIVE ? P.platform : 'web';
const API_BASE = NATIVE ? (window.ECLAT_CONFIG?.apiBase || '').replace(/\/$/, '') : '';
const STORE_LINKS = window.ECLAT_CONFIG?.storeLinks || {};
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
  json: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
};
const state = { user: null, config: null, dash: null, lang: store.get('lang') || ((navigator.language || 'en').startsWith('fr') ? 'fr' : 'en') };

function t(key, vars = {}) {
  let s = window.I18N[state.lang]?.[key] ?? window.I18N.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}
const L = (obj) => (obj && typeof obj === 'object' ? obj[state.lang] ?? obj.en : obj);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STORE_NAME = PLATFORM === 'ios' ? 'App Store' : 'Google Play';
const MOODS = ['😞', '😕', '😐', '🙂', '😄'];
const $view = document.getElementById('view');
const $nav = document.getElementById('nav');
const fmtDate = (d) => new Date(d).toLocaleDateString(state.lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const fmtTime = (d) => new Date(d).toLocaleString(state.lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// Texte enrichi minimal (articles, livre) : paragraphes, ## titres, **gras**, *italique*, listes
function md(text) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
  return String(text || '').split(/\n\s*\n/).map((block) => {
    const b = block.trim();
    if (!b) return '';
    if (b.startsWith('### ')) return `<h3>${inline(b.slice(4))}</h3>`;
    if (b.startsWith('## ')) return `<h2>${inline(b.slice(3))}</h2>`;
    if (b.split('\n').every((l) => /^\s*[-•]\s+/.test(l))) return `<ul>${b.split('\n').map((l) => `<li>${inline(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>`;
    if (b.startsWith('> ')) return `<blockquote>${inline(b.replace(/^>\s?/gm, ''))}</blockquote>`;
    return `<p>${inline(b).replace(/\n/g, '<br>')}</p>`;
  }).join('');
}

// ---------- API ----------
async function api(path, body) {
  const headers = {};
  const token = store.get('token');
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(API_BASE + path, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
  } catch { throw new Error(t('err_network')); }
  const data = await res.json().catch(() => ({}));
  if (data.token !== undefined) store.set('token', data.token);
  if (!res.ok) {
    const key = `err_${data.error}`;
    throw new Error(window.I18N.en[key] ? t(key) : data.error || t('err_generic'));
  }
  return data;
}
const media = (url) => (url && url.startsWith('/') ? API_BASE + url : url);

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 2800);
}

function openLink(url) {
  const full = url.startsWith('/') ? (API_BASE || location.origin) + url : url;
  if (NATIVE && P.Browser) P.Browser.open({ url: full });
  else window.open(full, '_blank', 'noopener');
}
document.addEventListener('click', (ev) => {
  const a = ev.target.closest('a[data-ext]');
  if (a) { ev.preventDefault(); openLink(a.getAttribute('href')); }
});
const legalLinks = () => `<a href="/${state.lang === 'fr' ? 'cgu' : 'terms'}.html" data-ext>${t('terms')}</a> · <a href="/${state.lang === 'fr' ? 'confidentialite' : 'privacy'}.html" data-ext>${t('privacy')}</a>`;

function route() {
  const [p, q] = location.hash.slice(1).split('?');
  return { path: p || '/', params: new URLSearchParams(q || '') };
}
const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
const rerender = () => render();

// ---------- Achats intégrés (RevenueCat) ----------
const iap = {
  ready: false,
  get plugin() { return P.Purchases; },
  async init() {
    if (!NATIVE || !this.plugin || this.ready) return;
    const apiKey = state.config.revenuecat?.[PLATFORM];
    if (!apiKey) return;
    await this.plugin.configure({ apiKey, appUserID: state.user?.id || null });
    this.ready = true;
  },
  async login() {
    if (!this.ready) return this.init();
    if (state.user) await this.plugin.logIn({ appUserID: state.user.id });
  },
  async logout() { if (this.ready) await this.plugin.logOut().catch(() => {}); },
  async packages() {
    await this.init();
    if (!this.ready) return [];
    const { current } = await this.plugin.getOfferings();
    return current?.availablePackages || [];
  },
  async sync() { state.user = (await api('/api/store/sync', {})).user; },
};

// ---------- Rappels (notifications locales) ----------
const reminders = {
  get plugin() { return P.LocalNotifications; },
  async enable(time) {
    if (!this.plugin) return false;
    const perm = await this.plugin.requestPermissions();
    if (perm.display !== 'granted') return false;
    const [hour, minute] = time.split(':').map(Number);
    await this.plugin.cancel({ notifications: [{ id: 1 }] }).catch(() => {});
    await this.plugin.schedule({ notifications: [{ id: 1, title: t('notif_title'), body: t('notif_body'), schedule: { on: { hour, minute } } }] });
    store.set('reminder', time);
    return true;
  },
  async disable() {
    store.set('reminder', null);
    if (this.plugin) await this.plugin.cancel({ notifications: [{ id: 1 }] }).catch(() => {});
  },
};

function setUser(user) {
  state.user = user;
  if (!user) store.set('token', null);
  if (user?.lang && !store.get('lang')) setLang(user.lang, false);
  if (NATIVE) (user ? iap.login() : iap.logout()).catch(() => {});
}
function setLang(l, persist = true) {
  state.lang = l === 'fr' ? 'fr' : 'en';
  document.documentElement.lang = state.lang;
  store.set('lang', state.lang);
  if (persist && state.user) api('/api/me', { lang: state.lang }).catch(() => {});
}

// ---------- Mise en page ----------
function renderChrome() {
  const u = state.user;
  const links = u
    ? [['#/app', t('nav_space') + (u.unread ? ` <span class="dot">${u.unread}</span>` : '')], ['#/pricing', NATIVE ? t('nav_premium') : t('nav_pricing')], ['#/account', t('nav_account')], ...(u.admin ? [['#/admin', t('nav_admin')]] : [])]
    : [['#/test', t('nav_test')], ['#/blog', t('nav_blog'), 'hide-sm'], ['#/pricing', NATIVE ? t('nav_premium') : t('nav_pricing'), 'hide-sm'], ['#/login', t('nav_login')]];
  $nav.innerHTML = links.map(([h, l, c]) => `<a href="${h}"${c ? ` class="${c}"` : ''}>${l}</a>`).join('') +
    `<button class="lang" id="langBtn" aria-label="${t('language')}">${state.lang === 'fr' ? 'EN' : 'FR'}</button>`;
  document.getElementById('langBtn').onclick = () => { setLang(state.lang === 'fr' ? 'en' : 'fr'); render(); };
  document.getElementById('footer').innerHTML = `
    <div class="footer-inner">
      <div><img src="img/logo-light.webp" alt="RISE — Rapid Improvement Self-Esteem" width="90" height="87" loading="lazy"></div>
      <nav class="footer-links"><a href="#/">${t('nav_home')}</a><a href="#/pricing">${NATIVE ? t('nav_premium') : t('nav_pricing')}</a><a href="#/test">${t('nav_test')}</a><a href="#/blog">${t('nav_blog')}</a><a href="#/contact">${t('nav_contact')}</a>${legalLinks().replace(' · ', '')}</nav>
      <div class="small">${t('contact_urgent')} <a href="mailto:${esc(state.config?.contactEmail)}">${esc(state.config?.contactEmail)}</a>
        ${NATIVE ? '' : `<div class="socials"><a href="https://www.facebook.com/share/16tUXVNLJc/" data-ext aria-label="Facebook">Facebook</a> · <a href="https://www.instagram.com/riseselfesteem" data-ext aria-label="Instagram">Instagram</a> · <a href="https://youtube.com/@rapidimprovementself-estee4980" data-ext aria-label="YouTube">YouTube</a></div>`}</div>
    </div>
    <p class="small disclaimer">${t('footer_disclaimer')}</p>
    <p class="small">© ${new Date().getFullYear()} RISE Self-Esteem. ${t('footer_rights')}</p>`;
}

const upsell = (text) => `<div class="card upsell"><p>${text}</p><a class="btn" href="#/pricing">${NATIVE ? t('nav_premium') : t('try_free')}</a></div>`;
const storeBadges = () => NATIVE ? '' : `<div class="badges">
  <a href="${esc(STORE_LINKS.ios || 'https://apps.apple.com/app/id6752311308')}" data-ext class="badge-store"><span></span><div><small>Download on the</small>App Store</div></a>
  <a href="${esc(STORE_LINKS.android || 'https://play.google.com/store/apps/details?id=com.riseselfesteem')}" data-ext class="badge-store"><span>▶</span><div><small>GET IT ON</small>Google Play</div></a></div>`;

// ---------- Accueil ----------
async function pageHome() {
  document.body.classList.add('home');
  $view.innerHTML = `
  <section class="hero">
    <div class="hero-inner">
      <div>
        <h1>${t('hero_title')}</h1>
        <p class="lead">${t('hero_sub')}</p>
        <div class="cta">
          <a class="btn accent" href="#/test">${t('hero_cta_test')}</a>
          ${NATIVE ? `<a class="btn ghost light" href="#/${state.user ? 'app' : 'signup'}">${t('hero_cta_start')}</a>` : `<a class="btn ghost light" href="#download">${t('hero_cta_app')}</a>`}
        </div>
      </div>
      <a class="card gauge" href="#/test">
        <h3>${t('gauge_title')}</h3>
        ${[['gauge_high', 90, 'high'], ['gauge_avg', 45, 'avg'], ['gauge_low', 20, 'low']].map(([k, v, c]) => `
          <div class="gauge-row"><span>${t(k)}</span><span class="small muted">${v}%</span></div>
          <div class="bar-track"><div class="bar-fill ${c}" style="width:${v}%"></div></div>`).join('')}
        <p class="small muted">${t('gauge_meta')}</p>
        <span class="btn small">${t('hero_cta_test')} →</span>
      </a>
    </div>
  </section>

  <section class="section">
    <h2 class="center">${t('how_title')}</h2>
    <div class="steps">
      ${[1, 2, 3].map((n) => `<div class="step"><span class="num">${n}</span><h3>${t(`how_${n}_t`)}</h3><p class="muted">${t(`how_${n}_d`)}</p></div>`).join('')}
    </div>
  </section>

  <section class="section band">
    <div class="split">
      <img src="img/dumbbell.webp" alt="" width="260" height="293" loading="lazy">
      <div><h2>${t('method_title')}</h2><p>${t('method_text')}</p><p><strong>${t('everyone_title')}.</strong> ${t('everyone_text')}</p></div>
    </div>
  </section>

  <section class="section">
    <h2 class="center">${t('inside_title')}</h2>
    <div class="grid">
      ${[['🎯', 'f_action'], ['🎧', 'f_audio'], ['📖', 'f_book'], ['💬', 'f_chat'], ['📓', 'f_journal'], ['📈', 'f_progress']]
        .map(([i, k]) => `<div class="card feature"><div class="icon">${i}</div><h3>${t(k)}</h3><p class="muted">${t(k + '_d')}</p></div>`).join('')}
    </div>
  </section>

  <section class="section band dark coach-section">
    <div class="split">
      <img class="coach-photo" src="img/coach.webp" alt="Dr. Sam Nassif" width="281" height="216" loading="lazy">
      <div>
        <p class="eyebrow">${t('coach_sub')}</p>
        <h2>${t('coach_title')} — Sam Nassif, Ph.D., PCC</h2>
        <p>${t('coach_bio')}</p>
        <p><em>${t('coach_values')}</em></p>
        <div class="creds">${['cred-leader', 'cred-pcc', 'cred-eqi', 'cred-mbti'].map((c) => `<img src="img/${c}.webp" alt="" loading="lazy">`).join('')}</div>
      </div>
    </div>
  </section>

  ${NATIVE ? '' : `<section class="section" id="download">
    <div class="split">
      <div><h2>${t('download_title')}</h2><p class="muted">${t('download_text')}</p>${storeBadges()}</div>
      <img src="img/phone.webp" alt="" width="350" height="306" loading="lazy" class="phone-img">
    </div>
  </section>`}

  <section class="section" id="latest-posts"></section>

  <section class="section">
    <h2 class="center">${t('faq_title')}</h2>
    <div class="faq">${(state.config.faq || []).map((f) => `<details class="card"><summary>${esc(L(f.q))}</summary><p>${esc(L(f.a))}</p></details>`).join('')}</div>
  </section>

  <section class="section band">
    <form class="newsletter" id="news">
      <div><h2>${t('news_title')}</h2><p>${t('news_text')}</p></div>
      <div class="row"><input type="email" required placeholder="${t('news_placeholder')}" id="newsEmail" aria-label="${t('news_placeholder')}"><button class="btn accent">${t('news_btn')}</button></div>
    </form>
  </section>`;
  document.getElementById('news').onsubmit = async (ev) => {
    ev.preventDefault();
    try { await api('/api/newsletter', { email: document.getElementById('newsEmail').value, lang: state.lang }); toast(t('news_ok')); ev.target.reset(); }
    catch (e) { toast(e.message); }
  };
  if (location.hash === '#download') document.getElementById('download')?.scrollIntoView();
  try {
    const { posts } = await api(`/api/posts?lang=${state.lang}`);
    if (posts.length) document.getElementById('latest-posts').innerHTML = `<h2 class="center">${t('nav_blog')}</h2><div class="grid">${posts.slice(0, 3).map(postCard).join('')}</div>`;
  } catch {}
}

// ---------- Blog ----------
const postCard = (p) => `<a class="card post-card" href="#/post?slug=${encodeURIComponent(p.slug)}">
  ${p.image ? `<img src="${esc(media(p.image))}" alt="" loading="lazy">` : ''}
  <div><p class="small muted">${fmtDate(p.date)}</p><h3>${esc(p.title)}</h3><p class="muted">${esc(p.excerpt || '')}</p><span class="link">${t('read_more')} →</span></div></a>`;

async function pageBlog() {
  $view.innerHTML = `<section class="page-head"><h1>${t('blog_title')}</h1><p class="lead muted">${t('blog_sub')}</p></section><div id="posts" class="grid"></div>`;
  try {
    let { posts } = await api(`/api/posts?lang=${state.lang}`);
    if (!posts.length) posts = (await api('/api/posts')).posts;
    document.getElementById('posts').innerHTML = posts.length ? posts.map(postCard).join('') : `<p class="card muted">${t('blog_empty')}</p>`;
  } catch (e) { toast(e.message); }
}
async function pagePost(params) {
  try {
    const { post } = await api(`/api/post?slug=${encodeURIComponent(params.get('slug'))}`);
    $view.innerHTML = `<article class="article"><a href="#/blog" class="small">← ${t('back')}</a>
      <p class="small muted">${fmtDate(post.date)}</p><h1>${esc(post.title)}</h1>
      ${post.image ? `<img class="cover" src="${esc(media(post.image))}" alt="">` : ''}
      <div class="prose">${md(post.body)}</div></article>`;
  } catch { go('#/blog'); }
}

// ---------- Contact ----------
function pageContact() {
  const u = state.user;
  $view.innerHTML = `<form class="card narrow" id="cf"><h1>${t('contact_title')}</h1><p class="muted">${t('contact_sub')}</p>
    <label for="cn">${t('contact_name')}</label><input id="cn" maxlength="80" value="${esc(u?.name || '')}">
    <label for="ce">${t('contact_email')}</label><input id="ce" type="email" required value="${esc(u?.email || '')}">
    <label for="cm">${t('contact_msg')}</label><textarea id="cm" minlength="10" maxlength="1000" required></textarea>
    <p class="error" id="cerr"></p><button class="btn">${t('contact_send')}</button>
    <p class="small muted">${t('contact_urgent')} <a href="mailto:${esc(state.config.contactEmail)}">${esc(state.config.contactEmail)}</a></p></form>`;
  document.getElementById('cf').onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      const g = (id) => document.getElementById(id).value;
      await api('/api/contact', { name: g('cn'), email: g('ce'), message: g('cm') });
      $view.innerHTML = `<div class="card narrow center"><h2>✓</h2><p>${t('contact_ok')}</p><a class="btn" href="#/">${t('nav_home')}</a></div>`;
    } catch (e) { document.getElementById('cerr').textContent = e.message; }
  };
}

// ---------- Test RISE ----------
async function pageTest() {
  let data;
  try { data = await api('/api/test'); } catch (e) { return toast(e.message); }
  const total = data.questions.length;
  const answers = store.json('testDraft', []);
  let i = 0;
  $view.innerHTML = `<section class="card narrow test-intro"><h1>${t('test_title')}</h1><p>${t('test_intro')}</p>
    <ul class="likert-legend">${data.likert[state.lang].map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    <button class="btn accent" id="startTest">${t('test_start')}</button></section>`;
  document.getElementById('startTest').onclick = () => { i = Math.min(answers.filter(Boolean).length, total - 1); question(); };

  function question() {
    if (i >= total) return extra();
    const q = data.questions[i];
    $view.innerHTML = `<section class="card narrow test-q">
      <div class="progress-head"><span class="small muted">${t('test_progress', { n: i + 1, t: total })}</span><span class="small muted">${Math.round((i / total) * 100)}%</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:${(i / total) * 100}%"></div></div>
      <h2 class="statement">${esc(q[state.lang])}</h2>
      <div class="choices">${data.likert[state.lang].map((l, j) => `<button class="choice ${answers[i] === j + 1 ? 'on' : ''}" data-v="${j + 1}">${esc(l)}</button>`).join('')}</div>
      ${i > 0 ? `<button class="linkbtn" id="prev">← ${t('test_prev')}</button>` : ''}
    </section>`;
    $view.querySelectorAll('.choice').forEach((b) => b.onclick = () => {
      answers[i] = Number(b.dataset.v);
      store.set('testDraft', JSON.stringify(answers));
      i++;
      question();
    });
    const prev = document.getElementById('prev');
    if (prev) prev.onclick = () => { i--; question(); };
  }

  function extra() {
    const opt = (k, list, labels) => `<label for="d_${k}">${t(k)}</label><select id="d_${k}"><option value="">${t('select')}</option>${list.map((v) => `<option value="${v}">${esc(labels ? t(labels + v) : v)}</option>`).join('')}</select>`;
    $view.innerHTML = `<form class="card narrow" id="ex"><h2>${t('test_extra')}</h2><p class="muted small">${t('test_extra_text')}</p>
      ${opt('gender', data.demographics.gender, 'g_')}${opt('age', data.demographics.age)}${opt('education', data.demographics.education, 'e_')}
      <p class="error" id="terr"></p>
      <div class="row-between"><button type="button" class="linkbtn" id="back">← ${t('test_prev')}</button><button class="btn accent">${t('test_score_btn')}</button></div></form>`;
    document.getElementById('back').onclick = () => { i = total - 1; question(); };
    document.getElementById('ex').onsubmit = async (ev) => {
      ev.preventDefault();
      const v = (k) => document.getElementById('d_' + k).value || null;
      try {
        const r = await api('/api/test', { answers, lang: state.lang, demographics: { gender: v('gender'), age: v('age'), education: v('education') } });
        store.set('testDraft', null);
        if (!state.user) store.set('pendingTests', JSON.stringify([...store.json('pendingTests', []), r.id].slice(-5)));
        result(r);
      } catch (e) { document.getElementById('terr').textContent = e.message; }
    };
  }

  function result(r) {
    $view.innerHTML = `<section class="card narrow center result">
      <p class="eyebrow">${t('test_your_score')}</p>
      <div class="score-ring" style="--p:${r.percent}"><span>${r.percent}<small>%</small></span></div>
      <h2>${esc(L(r.label))}</h2>
      <p>${esc(L(r.text))}</p>
      ${state.user
        ? `<p class="small muted">${t('test_saved')}</p><a class="btn accent" href="#/app?t=program">${t('test_next_step')}</a>`
        : `<p class="small">${t('test_save')}</p><a class="btn accent" href="#/signup">${t('signup_btn')}</a>`}
      <p><button class="linkbtn" id="retake">${t('test_retake')}</button></p>
    </section>`;
    document.getElementById('retake').onclick = () => { answers.length = 0; i = 0; question(); };
  }
}

// ---------- Tarifs ----------
async function pagePricingNative() {
  $view.innerHTML = `<p class="muted center">${t('iap_loading')}</p>`;
  const premium = state.user?.premium;
  let pkgs = [];
  try { pkgs = await iap.packages(); } catch (e) { toast(e.message); }
  const plans = state.config.plans;
  const card = (pkg) => {
    const id = pkg.packageType === 'ANNUAL' ? 'yearly' : 'monthly';
    const p = plans[id];
    const trial = pkg.product.introPrice?.price === 0 || !!pkg.product.defaultOption?.freePhase;
    return `<div class="card plan ${p.featured ? 'featured' : ''}">
      ${p.featured ? `<span class="badge">${t('best_value')}</span>` : ''}
      <h3>${esc(L(p.name))}</h3>
      <div class="price">${esc(pkg.product.priceString)} <span class="small muted">${id === 'yearly' ? t('per_year') : t('per_month')}</span></div>
      <ul>${L(p.features).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      ${premium ? '' : `<button class="btn accent" data-pkg="${esc(pkg.identifier)}">${trial ? t('try_free_short') : t('subscribe')}</button>`}
    </div>`;
  };
  $view.innerHTML = `
    <section class="page-head"><h1>${t('iap_title')}</h1><p class="lead muted">${t('iap_sub')}</p></section>
    ${premium ? `<p class="card center">${t('already_premium')} <a href="#/account">${t('manage_sub')}</a></p>` : ''}
    <section class="grid pricing">${pkgs.length ? pkgs.map(card).join('') : `<p class="card muted">${t('iap_none')}</p>`}</section>
    <div class="center stack">
      <button class="linkbtn" id="restore">${t('restore')}</button>
      <p class="small muted">${t('iap_legal', { store: STORE_NAME })}</p>
      <p class="small">${legalLinks()}</p>
    </div>`;
  $view.querySelectorAll('[data-pkg]').forEach((b) => b.onclick = async () => {
    if (!state.user) return go('#/signup?plan=1');
    b.disabled = true;
    try {
      await iap.plugin.purchasePackage({ aPackage: pkgs.find((x) => x.identifier === b.dataset.pkg) });
      await iap.sync();
      toast(t('welcome_premium'));
      go('#/app');
    } catch (e) {
      if (!e?.userCancelled && String(e?.code) !== '1') toast(e?.message || t('err_generic'));
      b.disabled = false;
    }
  });
  document.getElementById('restore').onclick = restorePurchases;
}
async function restorePurchases() {
  if (!state.user) return go('#/login');
  try {
    await iap.init();
    await iap.plugin.restorePurchases();
    await iap.sync();
    toast(state.user.premium ? t('restored') : t('nothing_restored'));
    render();
  } catch (e) { toast(e.message); }
}

function pagePricing() {
  if (NATIVE) return pagePricingNative();
  const plans = state.config.plans;
  const premium = state.user?.premium;
  $view.innerHTML = `
    <section class="page-head"><h1>${t('pricing_title')}</h1><p class="lead muted">${t('pricing_sub')}</p></section>
    ${state.config.demo ? `<p class="card small notice">${t('demo_notice')}</p>` : ''}
    <section class="grid pricing">
      ${['free', 'monthly', 'yearly'].map((id) => {
        const p = plans[id];
        let action;
        if (id === 'free') action = `<a class="btn ghost" href="#/${state.user ? 'app' : 'signup'}">${state.user ? t('my_space') : t('create_account')}</a>`;
        else if (premium) action = `<a class="btn ghost" href="#/account">${state.user.subscription?.plan === id ? t('your_plan') : t('manage_sub')}</a>`;
        else action = `<button class="btn accent" data-plan="${id}">${t('try_free')}</button>`;
        return `<div class="card plan ${p.featured ? 'featured' : ''}">
          ${p.featured ? `<span class="badge">${t('best_value')}</span>` : ''}
          <h3>${esc(L(p.name))}</h3>
          <div class="price">${esc(L(p.price))} <span class="small muted">${esc(L(p.period))}</span></div>
          <p class="small muted">${esc(L(p.note) || (p.trialDays ? t('trial_then', { d: p.trialDays }) : t('no_card')))}</p>
          <ul>${L(p.features).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
          ${action}
        </div>`;
      }).join('')}
    </section>
    <p class="small muted center">${t('pricing_foot')}<br>${legalLinks()}</p>`;
  $view.querySelectorAll('[data-plan]').forEach((b) => b.onclick = async () => {
    if (!state.user) return go(`#/signup?plan=${b.dataset.plan}`);
    b.disabled = true;
    try { location.href = (await api('/api/checkout', { plan: b.dataset.plan })).url; }
    catch (e) { toast(e.message); b.disabled = false; }
  });
}

function pageDemoPayment(params) {
  const plan = params.get('plan') === 'yearly' ? 'yearly' : 'monthly';
  const p = state.config.plans[plan];
  $view.innerHTML = `<div class="card narrow stack"><h2>${t('demo_pay_title')}</h2>
    <p><strong>${esc(L(p.name))}</strong> — ${esc(L(p.price))} ${esc(L(p.period))}</p>
    <p class="muted small">${t('demo_pay_text')}</p>
    <button class="btn accent" id="pay">${t('demo_pay_btn')}</button><a href="#/pricing" class="small">${t('cancel')}</a></div>`;
  document.getElementById('pay').onclick = async () => {
    try { setUser((await api('/api/demo/subscribe', { plan })).user); toast(t('welcome_premium')); go('#/app'); }
    catch (e) { toast(e.message); }
  };
}

// ---------- Connexion / inscription ----------
function pageAuth(signup, params) {
  $view.innerHTML = `<form class="card narrow" id="f">
    <h1>${signup ? t('signup_title') : t('login_title')}</h1>
    ${signup ? `<label for="name">${t('first_name')}</label><input id="name" autocomplete="given-name" maxlength="40">` : ''}
    <label for="email">${t('contact_email')}</label><input id="email" type="email" autocomplete="email" required>
    <label for="password">${t('password')}</label><input id="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="8" required>
    ${signup ? `<p class="small muted">${t('signup_legal', { terms: `<a href="/${state.lang === 'fr' ? 'cgu' : 'terms'}.html" data-ext>${t('terms')}</a>`, privacy: `<a href="/${state.lang === 'fr' ? 'confidentialite' : 'privacy'}.html" data-ext>${t('privacy')}</a>` })}</p>` : ''}
    <p class="error" id="err"></p>
    <button class="btn accent full">${signup ? t('signup_btn') : t('login_btn')}</button>
    <p class="small muted center">${signup ? `${t('have_account')} <a href="#/login">${t('nav_login')}</a>` : `${t('no_account')} <a href="#/signup">${t('signup_link')}</a>`}</p>
  </form>`;
  document.getElementById('f').onsubmit = async (ev) => {
    ev.preventDefault();
    const v = (id) => document.getElementById(id)?.value;
    try {
      const { user } = await api(signup ? '/api/register' : '/api/login', {
        name: v('name'), email: v('email'), password: v('password'), lang: state.lang, pendingTests: signup ? store.json('pendingTests', []) : undefined,
      });
      if (signup) store.set('pendingTests', null);
      setUser(user);
      if (params.get('plan') && !user.premium) { go('#/pricing'); toast(t('choose_plan')); } else go('#/app');
    } catch (e) { document.getElementById('err').textContent = e.message; }
  };
}

// ---------- Espace membre ----------
const TABS = [['today', 'tab_today'], ['program', 'tab_program'], ['audio', 'tab_audio'], ['book', 'tab_book'], ['coach', 'tab_coach'], ['journal', 'tab_journal'], ['progress', 'tab_progress']];

async function pageApp(params) {
  if (!state.user) return go('#/login');
  const tab = params.get('t') || 'today';
  $view.innerHTML = `
    <div class="app-head"><h1>${esc(t('hello', { name: state.user.name }))} ${state.user.premium ? '<span class="pill">Premium</span>' : ''}</h1></div>
    <nav class="tabs">${TABS.map(([id, k]) => `<a href="#/app?t=${id}" class="${id === tab ? 'active' : ''}">${t(k)}${id === 'coach' && state.user.unread ? ` <span class="dot">${state.user.unread}</span>` : ''}</a>`).join('')}</nav>
    <div id="tab"><p class="muted">…</p></div>`;
  const el = document.getElementById('tab');
  const fn = { today: tabToday, program: tabProgram, audio: tabAudio, book: tabBook, coach: tabCoach, journal: tabJournal, progress: tabProgress }[tab] || tabToday;
  try {
    if (['today', 'program', 'journal', 'progress'].includes(tab)) state.dash = await api('/api/dashboard');
    await fn(el, state.dash);
  } catch (e) { toast(e.message); }
  document.querySelector('.tabs a.active')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}

function journalForm() {
  return `<form class="card" id="jf"><h3>${t('journal_title')}</h3>
    ${[1, 2, 3].map((i) => `<input class="g" placeholder="${i}. …" maxlength="300">`).join('')}
    <label for="note">${t('journal_note')}</label><textarea id="note" maxlength="2000"></textarea>
    <p class="error" id="jerr"></p><button class="btn">${t('save')}</button></form>`;
}
function bindJournalForm(el) {
  el.querySelector('#jf').onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      await api('/api/journal', { gratitudes: [...el.querySelectorAll('.g')].map((i) => i.value), note: el.querySelector('#note').value });
      toast(t('journal_saved'));
      rerender();
    } catch (e) { el.querySelector('#jerr').textContent = e.message; }
  };
}

function tabToday(el, d) {
  const todayMood = d.moods.find((m) => m.date === new Date().toISOString().slice(0, 10));
  const next = d.program.find((p) => !p.done);
  const lastTest = d.tests.slice(-1)[0];
  el.innerHTML = `<div class="stack">
    <div class="card affirmation">« ${esc(L(d.affirmation))} »</div>
    ${next ? `<div class="card action-card"><p class="eyebrow">${t('action_of_day', { n: next.day })}</p>${next.locked
      ? `<p class="muted">${t('unlock_program')}</p><a class="btn small" href="#/pricing">${t('see_pricing')}</a>`
      : `<h2>${esc(L(next.text))}</h2><button class="btn accent" id="doneDay">${t('done_btn')}</button>`}</div>` : ''}
    <div class="card"><h3>${t('mood_q')}</h3>
      <div class="moods">${MOODS.map((m, i) => `<button data-s="${i + 1}" class="${todayMood?.score === i + 1 ? 'on' : ''}" aria-label="${i + 1}/5">${m}</button>`).join('')}</div></div>
    ${lastTest ? '' : `<a class="card cta-card" href="#/test"><strong>${t('gauge_title')}</strong><span>${t('hero_cta_test')} →</span></a>`}
    ${journalForm()}
  </div>`;
  el.querySelectorAll('.moods button').forEach((b) => b.onclick = async () => {
    await api('/api/mood', { score: Number(b.dataset.s) });
    toast(t('mood_saved'));
    rerender();
  });
  bindJournalForm(el);
  const btn = el.querySelector('#doneDay');
  if (btn) btn.onclick = async () => { await api('/api/program', { day: next.day, done: true }); toast(t('bravo')); rerender(); };
}

function tabProgram(el, d) {
  const done = d.program.filter((p) => p.done).length;
  el.innerHTML = `<div class="card"><h3>${t('program_title', { d: done })}</h3>
    <div class="bar-track"><div class="bar-fill" style="width:${(done / 30) * 100}%"></div></div>
    <ul class="program">${d.program.map((p) => `<li class="${p.done ? 'done' : ''}">
      <span class="day">${t('day', { n: p.day })}</span>
      ${p.locked ? `<span class="muted">${t('locked_premium')}</span>` : `<span class="grow">${esc(L(p.text))}</span><input type="checkbox" data-day="${p.day}" ${p.done ? 'checked' : ''} aria-label="${t('day', { n: p.day })}">`}
    </li>`).join('')}</ul></div>
    ${state.user.premium ? '' : upsell(t('program_upsell'))}`;
  el.querySelectorAll('[data-day]').forEach((c) => c.onchange = async () => { await api('/api/program', { day: Number(c.dataset.day), done: c.checked }); rerender(); });
}

const byLang = (list) => { const l = list.filter((x) => !x.lang || x.lang === state.lang); return l.length ? l : list; };

async function tabAudio(el) {
  const audios = byLang((await api('/api/audios')).audios);
  el.innerHTML = `<div class="stack">
    <div class="card player" id="player" hidden><p class="eyebrow">${t('now_playing')}</p><h3 id="ptitle"></h3><audio id="audio" controls preload="metadata"></audio></div>
    ${audios.length ? `<div class="list">${audios.map((a) => `
      <button class="card audio-item ${a.locked ? 'locked' : ''}" data-id="${a.id}" ${a.locked ? 'disabled' : ''}>
        <span class="play">${a.locked ? '🔒' : '▶'}</span>
        <span class="grow"><strong>${esc(a.title)}</strong><span class="small muted">${a.minutes ? t('minutes', { n: a.minutes }) : ''}${a.free ? ` · ${t('free_badge')}` : ''}</span>${a.description ? `<span class="small muted">${esc(a.description)}</span>` : ''}</span>
      </button>`).join('')}</div>` : `<p class="card muted">${t('audio_empty')}</p>`}
    ${state.user.premium || !audios.some((a) => a.locked) ? '' : upsell(t('audio_upsell'))}
  </div>`;
  const audio = el.querySelector('#audio');
  el.querySelectorAll('.audio-item:not(.locked)').forEach((b) => b.onclick = () => {
    const a = audios.find((x) => x.id === b.dataset.id);
    el.querySelector('#player').hidden = false;
    el.querySelector('#ptitle').textContent = a.title;
    audio.src = media(a.url);
    audio.play().catch(() => {});
    el.querySelectorAll('.audio-item').forEach((x) => x.classList.toggle('playing', x === b));
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: a.title, artist: 'RISE Self-Esteem · Dr. Sam Nassif' });
  });
}

async function tabBook(el) {
  const chapters = byLang((await api('/api/chapters')).chapters);
  el.innerHTML = `<div class="card"><h3>${t('book_title')}</h3>
    ${chapters.length ? `<ol class="toc">${chapters.map((c, i) => `<li>${c.locked
      ? `<span class="muted">${t('chapter', { n: i + 1 })} · ${esc(c.title)} 🔒</span>`
      : `<a href="#/read?id=${c.id}">${t('chapter', { n: i + 1 })} · ${esc(c.title)}</a>`}</li>`).join('')}</ol>` : `<p class="muted">${t('book_empty')}</p>`}
  </div>${state.user.premium || !chapters.some((c) => c.locked) ? '' : upsell(t('book_upsell'))}`;
}

async function pageRead(params) {
  if (!state.user) return go('#/login');
  try {
    const [{ chapter }, { chapters }] = await Promise.all([api(`/api/chapter?id=${encodeURIComponent(params.get('id'))}`), api('/api/chapters')]);
    const list = byLang(chapters);
    const idx = list.findIndex((c) => c.id === chapter.id);
    const next = list[idx + 1];
    $view.innerHTML = `<article class="article reader"><a href="#/app?t=book" class="small">← ${t('toc')}</a>
      <p class="eyebrow">${t('chapter', { n: idx + 1 })}</p><h1>${esc(chapter.title)}</h1>
      <div class="prose">${md(chapter.body)}</div>
      ${next ? (next.locked ? upsell(t('book_upsell')) : `<a class="btn" href="#/read?id=${next.id}">${t('next_chapter')} →</a>`) : ''}</article>`;
    store.set('lastChapter', chapter.id);
  } catch (e) { toast(e.message); go('#/app?t=book'); }
}

async function tabCoach(el) {
  const { messages, canWrite } = await api('/api/messages');
  if (state.user.unread) { state.user.unread = 0; renderChrome(); document.querySelector('.tabs a.active .dot')?.remove(); }
  el.innerHTML = `<div class="card chat">
    <div class="chat-head"><img src="img/coach.webp" alt="" width="56" height="56"><div><h3>${t('coach_chat_title')}</h3><p class="small muted">${t('coach_chat_intro')}</p></div></div>
    <div class="messages" id="msgs">${messages.length ? messages.map((m) => `<div class="msg ${m.from}"><div class="bubble">${esc(m.text).replace(/\n/g, '<br>')}</div><span class="small muted">${m.from === 'coach' ? t('coach_name') : t('you')} · ${fmtTime(m.at)}</span></div>`).join('') : `<p class="muted center">${t('coach_chat_empty')}</p>`}</div>
    ${canWrite ? `<form id="mf" class="composer"><textarea id="mt" maxlength="3000" placeholder="${t('coach_chat_ph')}" required></textarea><button class="btn accent">${t('send')}</button></form>
      <p class="small muted">${t('coach_chat_warning')}</p>` : upsell(t('coach_chat_upsell'))}
  </div>`;
  const box = el.querySelector('#msgs');
  box.scrollTop = box.scrollHeight;
  const f = el.querySelector('#mf');
  if (f) f.onsubmit = async (ev) => {
    ev.preventDefault();
    try { await api('/api/messages', { text: el.querySelector('#mt').value }); rerender(); } catch (e) { toast(e.message); }
  };
}

function tabJournal(el, d) {
  el.innerHTML = `<div class="stack">${journalForm()}
    <div class="card"><h3>${t('journal_entries')}</h3>
      ${d.entries.length ? d.entries.map((e) => `<div class="entry">
        <div class="small muted">${fmtDate(e.at)} · <button class="linkbtn" data-del="${e.id}">${t('delete')}</button></div>
        ${e.gratitudes.length ? `<ul>${e.gratitudes.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>` : ''}
        ${e.note ? `<p>${esc(e.note)}</p>` : ''}</div>`).join('') : `<p class="muted">${t('journal_empty')}</p>`}
    </div>
    ${d.hiddenEntries ? upsell(t('journal_hidden', { n: d.hiddenEntries })) : ''}
  </div>`;
  bindJournalForm(el);
  el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    if (b.dataset.confirm) { await api('/api/journal/delete', { id: b.dataset.del }); rerender(); }
    else { b.dataset.confirm = '1'; b.textContent = t('confirm_delete'); }
  });
}

function tabProgress(el, d) {
  const days = [];
  for (let i = d.historyDays - 1; i >= 0; i--) days.push(new Date(Date.now() - i * 864e5).toISOString().slice(0, 10));
  const byDate = Object.fromEntries(d.moods.map((m) => [m.date, m.score]));
  const avg = d.moods.length ? (d.moods.reduce((s, m) => s + m.score, 0) / d.moods.length).toFixed(1) : '—';
  const tests = d.tests;
  el.innerHTML = `<div class="stack">
    <div class="card"><h3>${t('progress_tests')}</h3>
      ${tests.length ? `<div class="chart tests">${tests.slice(-12).map((x) => `<div class="col"><div class="bar ${x.level}" style="height:${Math.max(x.percent, 4)}%"><span>${x.percent}</span></div><span class="small muted">${new Date(x.date).toLocaleDateString(state.lang, { day: 'numeric', month: 'short' })}</span></div>`).join('')}</div>
        <p class="small muted">${t('level_' + tests[tests.length - 1].level)} · ${tests[tests.length - 1].percent}%</p>` : `<p class="muted">${t('progress_no_test')}</p>`}
      <a class="btn small" href="#/test">${tests.length ? t('test_retake') : t('take_test')}</a></div>
    <div class="card"><h3>${t('progress_mood', { d: d.historyDays })}</h3>
      <p class="small muted">${t('average')} : ${avg} / 5 · ${t('checkins', { n: d.moods.length })}</p>
      <div class="chart mood">${days.map((day) => byDate[day]
        ? `<div class="bar" style="height:${byDate[day] * 20}%" title="${fmtDate(day)} : ${MOODS[byDate[day] - 1]}"></div>`
        : '<div class="bar empty"></div>').join('')}</div></div>
    ${state.user.premium ? '' : upsell(t('progress_upsell'))}
  </div>`;
}

// ---------- Compte ----------
function subscriptionBlock(u) {
  const s = u.subscription;
  if (!u.premium || !s) {
    return `<p>${t('plan_free')}</p><a class="btn accent" href="#/pricing">${t('go_premium')}</a>
      ${u.hasBilling && !NATIVE && !state.config.demo ? `<button class="btn ghost" id="portal">${t('invoices')}</button>` : ''}
      ${NATIVE ? `<button class="linkbtn" id="restore">${t('restore')}</button>` : ''}`;
  }
  const planName = t(`plan_${s.plan}`) || 'Premium';
  const end = s.currentPeriodEnd ? fmtDate(s.currentPeriodEnd * 1000) : null;
  let info = `<p><strong>${planName}</strong> — ${t('st_' + s.status)}</p>`;
  if (end) info += `<p class="muted small">${t(s.cancelAtPeriodEnd ? 'ends_on' : s.status === 'trialing' ? 'trial_ends' : 'renews_on', { d: end })}</p>`;
  if (s.source === 'manual') return info;
  if (s.source === 'store' && NATIVE) return info + `<button class="btn ghost" id="manageStore">${t('manage_sub')}</button>`;
  if (s.source === 'store') return info + `<p class="small muted">${t('sub_from_store', { where: t(s.store === 'APP_STORE' ? 'where_apple' : 'where_google') })}</p>`;
  if (NATIVE) return info + `<p class="small muted">${t('sub_from_web')}</p>`;
  return info + (state.config.demo ? `<button class="btn ghost" id="cancelDemo">${t('cancel_demo')}</button>` : `<button class="btn ghost" id="portal">${t('manage_sub')}</button>`);
}

function pageAccount(params) {
  if (!state.user) return go('#/login');
  const u = state.user;
  const s = u.subscription;
  const storeActive = s?.source === 'store' && u.premium && !s.cancelAtPeriodEnd;
  if (params.get('payment') === 'ok') toast(t('payment_ok'));
  $view.innerHTML = `<div class="stack narrow-wide">
    <div class="card"><h2>${t('account_title')}</h2><p>${esc(u.name)}<br><span class="muted">${esc(u.email)}</span></p>
      <div class="row"><label for="langSel" class="inline">${t('language')}</label><select id="langSel" style="max-width:160px"><option value="en">English</option><option value="fr" ${state.lang === 'fr' ? 'selected' : ''}>Français</option></select></div>
      <button class="btn ghost small" id="logout">${t('logout')}</button></div>
    <div class="card stack"><h3>${t('subscription')}</h3>${subscriptionBlock(u)}</div>
    ${NATIVE ? `<form class="card" id="rem"><h3>${t('reminder_title')}</h3><p class="small muted">${t('reminder_text')}</p>
      <label for="remTime">${t('time')}</label><input id="remTime" type="time" value="${esc(store.get('reminder') || '20:00')}" style="max-width:160px">
      <div class="row"><button class="btn small">${store.get('reminder') ? t('update') : t('enable')}</button>
      ${store.get('reminder') ? `<button type="button" class="btn ghost small" id="remOff">${t('disable')}</button>` : ''}</div></form>` : ''}
    <p class="small muted center">${legalLinks()} · <a href="#/contact">${t('nav_contact')}</a></p>
    <form class="card" id="del"><h3>${t('delete_title')}</h3>
      <p class="small muted">${t('delete_text')}${s?.source === 'store' ? '' : t('delete_text_sub')}.</p>
      ${storeActive ? `<p class="small error">${t('delete_store_warning', { store: s.store === 'APP_STORE' ? 'App Store' : 'Google Play' })}</p>` : ''}
      <label for="pw">${t('password')}</label><input id="pw" type="password" required autocomplete="current-password">
      <p class="error" id="derr"></p><button class="btn ghost danger">${t('delete_btn')}</button></form>
  </div>`;
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  document.getElementById('langSel').onchange = (ev) => { setLang(ev.target.value); render(); };
  on('logout', async () => { await api('/api/logout', {}).catch(() => {}); setUser(null); go('#/'); });
  on('portal', async () => { try { location.href = (await api('/api/billing-portal', {})).url; } catch (e) { toast(e.message); } });
  on('cancelDemo', async () => { setUser((await api('/api/demo/cancel', {})).user); toast(t('sub_cancelled')); render(); });
  on('restore', restorePurchases);
  on('manageStore', async () => {
    let url = null;
    try { await iap.init(); url = (await iap.plugin.getCustomerInfo()).customerInfo?.managementURL; } catch {}
    openLink(url || (PLATFORM === 'ios' ? 'https://apps.apple.com/account/subscriptions' : 'https://play.google.com/store/account/subscriptions'));
  });
  const rem = document.getElementById('rem');
  if (rem) rem.onsubmit = async (ev) => {
    ev.preventDefault();
    const time = document.getElementById('remTime').value || '20:00';
    if (await reminders.enable(time)) { toast(t('reminder_on', { t: time })); render(); } else toast(t('reminder_perm'));
  };
  on('remOff', async () => { await reminders.disable(); toast(t('reminder_off')); render(); });
  document.getElementById('del').onsubmit = async (ev) => {
    ev.preventDefault();
    try { await api('/api/account/delete', { password: document.getElementById('pw').value }); setUser(null); await reminders.disable(); go('#/'); toast(t('account_deleted')); }
    catch (e) { document.getElementById('derr').textContent = e.message; }
  };
}

// ---------- Espace coach (administration) ----------
const ATABS = [['messages', 'a_messages'], ['users', 'a_users'], ['blog', 'a_blog'], ['audio', 'a_audio'], ['book', 'a_book'], ['tests', 'a_tests'], ['contacts', 'a_contacts']];

async function pageAdmin(params) {
  if (!state.user?.admin) return go('#/');
  const tab = params.get('t') || 'messages';
  let ov;
  try { ov = await api('/api/admin/overview'); } catch (e) { return toast(e.message); }
  const s = ov.stats;
  $view.innerHTML = `<div class="app-head"><h1>${t('admin_title')}</h1>
    <div class="kpis"><span><strong>${s.users}</strong> ${t('a_stats_users')}</span><span><strong>${s.premium}</strong> ${t('a_stats_premium')}</span><span><strong>${s.tests}</strong> ${t('a_stats_tests')}</span><span><strong>${s.newsletter}</strong> ${t('a_stats_news')}</span></div></div>
    <nav class="tabs">${ATABS.map(([id, k]) => {
      const badge = id === 'messages' ? s.unreadMessages : id === 'contacts' ? s.contactsOpen : 0;
      return `<a href="#/admin?t=${id}" class="${id === tab ? 'active' : ''}">${t(k)}${badge ? ` <span class="dot">${badge}</span>` : ''}</a>`;
    }).join('')}</nav><div id="atab"></div>`;
  const el = document.getElementById('atab');
  const fn = { messages: adminMessages, users: adminUsers, blog: (e) => adminList(e, 'posts'), audio: (e) => adminList(e, 'audios'), book: (e) => adminList(e, 'chapters'), tests: adminTests, contacts: adminContacts }[tab];
  try { await fn(el, ov, params); } catch (e) { toast(e.message); }
}

async function adminMessages(el, ov, params) {
  const sel = params.get('u');
  el.innerHTML = `<div class="admin-split"><div class="card thread-list">${ov.threads.length ? ov.threads.map((th) => `
    <a href="#/admin?t=messages&u=${th.userId}" class="thread ${th.userId === sel ? 'active' : ''}">
      <strong>${esc(th.name || '?')}</strong> ${th.unread ? `<span class="dot">${th.unread}</span>` : ''}<br>
      <span class="small muted">${esc(th.preview)}</span><br><span class="small muted">${fmtTime(th.last)}</span></a>`).join('') : `<p class="muted">${t('a_no_threads')}</p>`}</div>
    <div id="thread"></div></div>`;
  if (!sel) return;
  const { user, messages } = await api(`/api/admin/thread?user=${encodeURIComponent(sel)}`);
  const th = el.querySelector('#thread');
  th.innerHTML = `<div class="card chat"><div class="chat-head"><div><h3>${esc(user.name)}</h3>
      <p class="small muted">${esc(user.email)} · ${user.premium ? 'Premium' : 'Free'}${user.lastTest ? ` · ${t('a_last_test')} : ${user.lastTest.percent}%` : ''} · ${t('a_program_done')} : ${user.programDone}/30</p></div></div>
    <div class="messages" id="msgs">${messages.map((m) => `<div class="msg ${m.from === 'coach' ? 'user' : 'coach'}"><div class="bubble">${esc(m.text).replace(/\n/g, '<br>')}</div><span class="small muted">${m.from === 'coach' ? t('coach_name') : esc(user.name)} · ${fmtTime(m.at)}</span></div>`).join('')}</div>
    <form id="rf" class="composer"><textarea id="rt" placeholder="${t('a_reply_ph')}" required maxlength="5000"></textarea><button class="btn accent">${t('a_reply')}</button></form></div>`;
  const box = th.querySelector('#msgs');
  box.scrollTop = box.scrollHeight;
  th.querySelector('#rf').onsubmit = async (ev) => {
    ev.preventDefault();
    try { await api('/api/admin/reply', { userId: sel, text: th.querySelector('#rt').value }); rerender(); } catch (e) { toast(e.message); }
  };
}

async function adminUsers(el) {
  const { users } = await api('/api/admin/users');
  el.innerHTML = `<div class="card table-wrap"><table><thead><tr><th>${t('first_name')}</th><th>${t('contact_email')}</th><th>${t('subscription')}</th><th></th></tr></thead><tbody>
    ${users.map((u) => `<tr><td>${esc(u.name)}${u.admin ? ' <span class="pill">coach</span>' : ''}<br><span class="small muted">${fmtDate(u.createdAt)}</span></td><td>${esc(u.email)}</td>
      <td>${u.premium ? `Premium${u.source ? ` (${esc(u.source)})` : ''}` : 'Free'}</td>
      <td>${u.admin ? '' : u.source === 'manual' ? `<button class="btn ghost small" data-revoke="${u.id}">${t('a_revoke')}</button>`
        : u.premium ? '' : `<div class="row"><input type="number" min="1" max="3650" value="30" class="days" aria-label="${t('a_grant_days')}" data-for="${u.id}"><button class="btn small" data-grant="${u.id}">${t('a_grant')}</button></div>`}</td></tr>`).join('')}
    </tbody></table></div>
    <p><button class="btn ghost small" id="expNews">${t('a_newsletter')} · ${t('a_export')}</button></p>`;
  el.querySelectorAll('[data-grant]').forEach((b) => b.onclick = async () => {
    const days = el.querySelector(`.days[data-for="${b.dataset.grant}"]`).value;
    try { await api('/api/admin/grant', { userId: b.dataset.grant, days: Number(days) }); toast(t('a_granted')); rerender(); } catch (e) { toast(e.message); }
  });
  el.querySelectorAll('[data-revoke]').forEach((b) => b.onclick = async () => { await api('/api/admin/grant', { userId: b.dataset.revoke, days: 0 }); toast(t('a_revoked')); rerender(); });
  el.querySelector('#expNews').onclick = () => exportCsv('newsletter');
}

async function exportCsv(kind) {
  try {
    const { filename, csv } = await api(`/api/admin/export?kind=${kind}`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { toast(e.message); }
}

async function adminTests(el) {
  const s = await api('/api/admin/tests');
  const table = (title, obj, labeler = (k) => k) => `<div class="card"><h3>${title}</h3><table><tbody>${Object.entries(obj).sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `<tr><td>${esc(k === 'unknown' ? t('a_unknown') : labeler(k))}</td><td>${v.n}</td><td>${t('a_avg')} ${v.avg}%</td></tr>`).join('') || `<tr><td class="muted">${t('a_none')}</td></tr>`}</tbody></table></div>`;
  el.innerHTML = `<div class="stack">
    <div class="card"><div class="kpis"><span><strong>${s.total}</strong> ${t('a_stats_tests')}</span><span><strong>${s.average ?? '—'}%</strong> ${t('average')}</span><span><strong>${s.last30}</strong> ${t('a_last30')}</span></div>
      <p class="small muted">${t('a_bands_note')}</p><button class="btn ghost small" id="exp">${t('a_export')}</button></div>
    <div class="grid">${table(t('a_by_level'), s.byLevel, (k) => t('level_' + k))}${table(t('a_by_gender'), s.byGender, (k) => t('g_' + k))}${table(t('a_by_age'), s.byAge)}${table(t('a_by_education'), s.byEducation, (k) => t('e_' + k))}</div></div>`;
  el.querySelector('#exp').onclick = () => exportCsv('tests');
}

async function adminContacts(el) {
  const { contacts } = await api('/api/admin/contacts');
  el.innerHTML = contacts.length ? `<div class="stack">${contacts.map((c) => `<div class="card ${c.done ? 'muted-card' : ''}">
    <p class="small muted">${fmtTime(c.at)} · <a href="mailto:${esc(c.email)}">${esc(c.email)}</a>${c.name ? ` · ${esc(c.name)}` : ''}</p>
    <p>${esc(c.message).replace(/\n/g, '<br>')}</p>
    <label class="inline"><input type="checkbox" data-c="${c.id}" ${c.done ? 'checked' : ''}> ${t('a_done')}</label></div>`).join('')}</div>` : `<p class="card muted">${t('a_none')}</p>`;
  el.querySelectorAll('[data-c]').forEach((c) => c.onchange = async () => { await api('/api/admin/contacts', { id: c.dataset.c, done: c.checked }); rerender(); });
}

const KIND_TAB = { posts: 'blog', audios: 'audio', chapters: 'book' };
async function adminList(el, kind) {
  const { items } = await api(`/api/admin/content?kind=${kind}`);
  const sorted = kind === 'posts' ? [...items].sort((a, b) => (b.date || '').localeCompare(a.date || '')) : [...items].sort((a, b) => (a.order || 0) - (b.order || 0));
  el.innerHTML = `<p><a class="btn accent small" href="#/admin-edit?kind=${kind}">+ ${t('a_new')}</a></p>
    <div class="card">${sorted.length ? `<ul class="admin-items">${sorted.map((x) => `<li><a href="#/admin-edit?kind=${kind}&id=${x.id}">${esc(x.title || '—')}</a>
      <span class="small muted">${(x.lang || 'en').toUpperCase()}${x.order !== undefined && kind !== 'posts' ? ` · #${x.order}` : ''}${x.free ? ` · ${t('free_badge')}` : ''}${x.published ? '' : ` · ${t('a_draft')}`}</span></li>`).join('')}</ul>` : `<p class="muted">${t('a_none')}</p>`}</div>`;
}

async function pageAdminEdit(params) {
  if (!state.user?.admin) return go('#/');
  const kind = params.get('kind');
  const id = params.get('id');
  const { items } = await api(`/api/admin/content?kind=${kind}`);
  const x = items.find((i) => i.id === id) || { lang: state.lang, published: false, free: false, order: items.length + 1 };
  const field = (k, label, type = 'text', extra = '') => `<label for="f_${k}">${label}</label><input id="f_${k}" type="${type}" value="${esc(x[k] ?? '')}" ${extra}>`;
  const check = (k, label) => `<label class="inline"><input type="checkbox" id="f_${k}" ${x[k] ? 'checked' : ''}> ${label}</label>`;
  $view.innerHTML = `<form class="card editor" id="ed">
    <a href="#/admin?t=${KIND_TAB[kind]}" class="small">← ${t('back')}</a>
    <h2>${id ? t('a_edit') : t('a_new')}</h2>
    ${field('title', t('a_title'), 'text', 'required maxlength="200"')}
    <label for="f_lang">${t('a_lang')}</label><select id="f_lang"><option value="en">English</option><option value="fr" ${x.lang === 'fr' ? 'selected' : ''}>Français</option></select>
    ${kind === 'posts' ? `${field('excerpt', t('a_excerpt'), 'text', 'maxlength="400"')}
      <label>${t('a_image')}</label>${x.mediaUrl ? `<img src="${esc(media(x.mediaUrl))}" alt="" class="thumb">` : ''}<input type="file" id="up" accept="image/*"><input type="hidden" id="f_image" value="${esc(x.image || '')}">` : ''}
    ${kind === 'audios' ? `<label for="f_description">${t('a_description')}</label><textarea id="f_description" maxlength="1000">${esc(x.description || '')}</textarea>
      ${field('minutes', t('a_minutes'), 'number', 'min="0" max="300"')}
      <label>${t('a_file')}</label>${x.mediaUrl ? `<audio controls src="${esc(media(x.mediaUrl))}"></audio>` : ''}<input type="file" id="up" accept="audio/*">
      ${field('file', t('a_or_url'), 'text', 'maxlength="300"')}` : ''}
    ${kind !== 'posts' ? field('order', t('a_order'), 'number') : ''}
    ${kind !== 'audios' ? `<label for="f_body">${t('a_body')}</label><p class="small muted">${t('a_body_help')}</p><textarea id="f_body" class="big">${esc(x.body || '')}</textarea>` : ''}
    ${check('published', t('a_published'))} ${kind !== 'posts' ? check('free', t('a_free')) : ''}
    <p class="error" id="eerr"></p>
    <div class="row-between"><button class="btn accent">${t('save')}</button>${id ? `<button type="button" class="btn ghost danger" id="delItem">${t('delete')}</button>` : ''}</div>
  </form>`;
  const up = document.getElementById('up');
  if (up) up.onchange = async () => {
    const file = up.files[0];
    if (!file) return;
    toast(t('a_upload'));
    try {
      const res = await fetch(`${API_BASE}/api/admin/upload?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { Authorization: `Bearer ${store.get('token')}` }, body: file });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      document.getElementById(kind === 'posts' ? 'f_image' : 'f_file').value = data.file;
      toast(t('a_uploaded'));
    } catch (e) { toast(e.message || t('err_generic')); }
  };
  const val = (k) => { const e = document.getElementById('f_' + k); return e ? (e.type === 'checkbox' ? e.checked : e.value) : undefined; };
  document.getElementById('ed').onsubmit = async (ev) => {
    ev.preventDefault();
    const data = {};
    for (const k of ['title', 'lang', 'excerpt', 'image', 'description', 'minutes', 'file', 'order', 'body', 'published', 'free']) { const v = val(k); if (v !== undefined) data[k] = v; }
    try {
      const { item } = await api('/api/admin/content', { kind, id, data });
      toast(t('a_saved'));
      if (!id) go(`#/admin-edit?kind=${kind}&id=${item.id}`);
    } catch (e) { document.getElementById('eerr').textContent = e.message; }
  };
  const del = document.getElementById('delItem');
  if (del) del.onclick = async () => {
    if (!del.dataset.confirm) { del.dataset.confirm = '1'; del.textContent = t('a_delete_confirm'); return; }
    await api('/api/admin/content', { kind, id, delete: true });
    toast(t('a_deleted'));
    go(`#/admin?t=${KIND_TAB[kind]}`);
  };
}

// ---------- Routeur ----------
async function render() {
  const { path, params } = route();
  if (path === '/account' && params.get('payment') === 'ok') {
    try { setUser((await api('/api/me')).user); } catch {}
  }
  document.body.classList.remove('home');
  renderChrome();
  if (path !== 'download') window.scrollTo(0, 0);
  const pages = {
    '/': pageHome, download: pageHome, '/test': pageTest, '/blog': pageBlog, '/post': pagePost, '/contact': pageContact,
    '/pricing': pagePricing, '/login': (p) => pageAuth(false, p), '/signup': (p) => pageAuth(true, p),
    '/app': pageApp, '/read': pageRead, '/account': pageAccount, '/demo-payment': pageDemoPayment,
    '/admin': pageAdmin, '/admin-edit': pageAdminEdit,
  };
  (pages[path] || pageHome)(params);
}

window.addEventListener('hashchange', render);
(async () => {
  setLang(state.lang, false);
  try {
    const [cfg, me] = await Promise.all([api('/api/config'), api('/api/me')]);
    state.config = cfg;
    state.user = me.user;
    if (!me.user) store.set('token', null);
  } catch {
    $view.innerHTML = `<div class="card narrow center stack"><p>${t('server_down')}</p><button class="btn" onclick="location.reload()">${t('retry')}</button></div>`;
    return;
  }
  if (NATIVE) {
    iap.init().then(() => state.user && iap.sync()).catch(() => {});
    P.App?.addListener('resume', async () => {
      if (!state.user) return;
      try { state.user = (await api('/api/me')).user; renderChrome(); await iap.sync(); } catch {}
    });
  }
  render();
})();
