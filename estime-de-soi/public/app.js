'use strict';

const state = { user: null, config: null, dash: null };
const P = window.EclatNative || {};
const NATIVE = !!window.EclatNative;
const PLATFORM = NATIVE ? P.platform : 'web';
const API_BASE = NATIVE ? (window.ECLAT_CONFIG?.apiBase || '').replace(/\/$/, '') : '';
const STORE_NAME = PLATFORM === 'ios' ? 'l’App Store' : 'Google Play';
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
const $view = document.getElementById('view');
const $nav = document.getElementById('nav');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MOODS = ['😞', '😕', '😐', '🙂', '😄'];
const PLAN_NAMES = { monthly: 'Premium mensuel', yearly: 'Premium annuel' };
const STATUS = { active: 'actif', trialing: 'essai gratuit', past_due: 'paiement en retard', canceled: 'résilié', unpaid: 'impayé', incomplete: 'incomplet' };

async function api(path, body) {
  const headers = {};
  const token = store.get('token');
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(API_BASE + path, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
  } catch { throw new Error('Connexion au serveur impossible. Vérifiez votre réseau.'); }
  const data = await res.json().catch(() => ({}));
  if (data.token !== undefined) store.set('token', data.token);
  if (!res.ok) throw new Error(data.error || 'Erreur');
  return data;
}

// Liens externes : navigateur intégré sur mobile
function openLink(url) {
  const full = url.startsWith('/') ? (API_BASE || location.origin) + url : url;
  if (NATIVE && P.Browser) P.Browser.open({ url: full });
  else window.open(full, '_blank', 'noopener');
}
document.addEventListener('click', (ev) => {
  const a = ev.target.closest('a[data-ext]');
  if (a) { ev.preventDefault(); openLink(a.getAttribute('href')); }
});
const LEGAL = '<a href="/cgu.html" data-ext>Conditions d’utilisation</a> · <a href="/confidentialite.html" data-ext>Confidentialité</a>';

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

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2600);
}

function route() {
  const [p, q] = location.hash.slice(1).split('?');
  return { path: p || '/', params: new URLSearchParams(q || '') };
}
const go = (hash) => { location.hash = hash; };
const fmtDate = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

function setUser(user) {
  state.user = user;
  if (!user) store.set('token', null);
  if (NATIVE) (user ? iap.login() : iap.logout()).catch(() => {});
}

function renderNav() {
  $nav.innerHTML = state.user
    ? `<a href="#/app">Mon espace</a><a href="#/tarifs">${NATIVE ? 'Premium' : 'Tarifs'}</a><a href="#/compte">Compte</a>`
    : `<a href="#/tarifs">Tarifs</a><a href="#/connexion">Connexion</a><a class="btn small" href="#/inscription">Commencer</a>`;
}

// ---------- Pages publiques ----------
function pageHome() {
  $view.innerHTML = `
    <section class="hero">
      <h1>Apprenez à vous voir<br>avec bienveillance</h1>
      <p>Éclat vous accompagne chaque jour pour renforcer votre estime de soi : quelques minutes de journal, des exercices issus de la psychologie positive et des TCC, et un programme de 30 jours.</p>
      <div class="cta">
        <a class="btn" href="#/${state.user ? 'app' : 'inscription'}">Commencer gratuitement</a>
        <a class="btn ghost" href="#/tarifs">Voir les tarifs</a>
      </div>
    </section>
    <section class="grid">
      ${[
        ['🌤️', 'Check-in quotidien', 'Notez votre humeur en un geste et observez son évolution.'],
        ['📓', 'Journal de gratitude', 'Trois choses positives par jour pour rééduquer votre regard.'],
        ['🧭', 'Exercices guidés', 'Pensées automatiques, limites, autocompassion, valeurs…'],
        ['📅', 'Programme 30 jours', 'Un petit défi concret chaque jour pour progresser pas à pas.'],
        ['📊', 'Test de Rosenberg', 'Mesurez votre estime de soi avec une échelle reconnue.'],
        ['🔒', 'Privé', 'Vos écrits restent à vous. Supprimez votre compte quand vous voulez.'],
      ].map(([i, t, d]) => `<div class="card feature"><div class="icon">${i}</div><h3>${t}</h3><p class="muted">${d}</p></div>`).join('')}
    </section>`;
}

async function pagePricingNative() {
  $view.innerHTML = '<p class="muted" style="text-align:center">Chargement des offres…</p>';
  const premium = state.user?.premium;
  let pkgs = [];
  try { pkgs = await iap.packages(); } catch (e) { toast(e.message); }
  const plans = state.config.plans;
  const card = (pkg) => {
    const id = pkg.packageType === 'ANNUAL' ? 'yearly' : 'monthly';
    const p = plans[id];
    const trial = pkg.product.introPrice?.price === 0 || !!pkg.product.defaultOption?.freePhase;
    return `<div class="card plan ${p.featured ? 'featured' : ''}">
      ${p.featured ? '<span class="badge">Le plus avantageux</span>' : ''}
      <h3>${esc(p.name)}</h3>
      <div class="price">${esc(pkg.product.priceString)} <span class="small muted">${id === 'yearly' ? 'par an' : 'par mois'}</span></div>
      <ul>${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      ${premium ? '' : `<button class="btn" data-pkg="${esc(pkg.identifier)}">${trial ? 'Essayer gratuitement' : 'S’abonner'}</button>`}
    </div>`;
  };
  $view.innerHTML = `
    <section class="hero"><h1>Éclat Premium</h1><p>Le programme complet, tous les exercices et votre historique illimité.</p></section>
    ${premium ? '<p class="card" style="text-align:center">Vous êtes déjà Premium ✨ <a href="#/compte">Gérer mon abonnement</a></p><br>' : ''}
    <section class="grid pricing">${pkgs.length ? pkgs.map(card).join('') : '<p class="card muted">Les offres ne sont pas disponibles pour le moment.</p>'}</section>
    <div style="text-align:center;margin-top:20px" class="stack">
      <button class="linkbtn" id="restore">Restaurer mes achats</button>
      <p class="small muted">L’abonnement est facturé sur votre compte ${STORE_NAME} à la confirmation de l’achat (ou à la fin de l’essai gratuit). Il se renouvelle automatiquement sauf résiliation au moins 24 h avant la fin de la période en cours. Vous pouvez le gérer et le résilier dans les réglages de votre compte ${STORE_NAME}.</p>
      <p class="small">${LEGAL}</p>
    </div>`;
  $view.querySelectorAll('[data-pkg]').forEach((b) => b.onclick = async () => {
    if (!state.user) return go('#/inscription?plan=1');
    b.disabled = true;
    try {
      await iap.plugin.purchasePackage({ aPackage: pkgs.find((x) => x.identifier === b.dataset.pkg) });
      await iap.sync();
      toast('Bienvenue dans Éclat Premium ✨');
      go('#/app');
    } catch (e) {
      if (!e?.userCancelled && String(e?.code) !== '1') toast(e?.message || 'Achat impossible');
      b.disabled = false;
    }
  });
  document.getElementById('restore').onclick = async () => {
    if (!state.user) return go('#/connexion');
    try {
      await iap.init();
      await iap.plugin.restorePurchases();
      await iap.sync();
      toast(state.user.premium ? 'Achats restaurés ✨' : 'Aucun abonnement trouvé pour ce compte.');
      render();
    } catch (e) { toast(e.message); }
  };
}

function pagePricing() {
  if (NATIVE) return pagePricingNative();
  const plans = state.config.plans;
  const premium = state.user?.premium;
  $view.innerHTML = `
    <section class="hero"><h1>Tarifs simples</h1><p>Commencez gratuitement. Passez au Premium quand vous voulez, avec 7 jours d'essai offerts, sans engagement.</p></section>
    ${state.config.demo ? '<p class="card small"><strong>Mode démo :</strong> aucun paiement réel n’est effectué. Configurez Stripe pour encaisser les abonnements.</p><br>' : ''}
    <section class="grid pricing">
      ${['free', 'monthly', 'yearly'].map((id) => {
        const p = plans[id];
        let action;
        if (id === 'free') action = `<a class="btn ghost" href="#/${state.user ? 'app' : 'inscription'}">${state.user ? 'Mon espace' : 'Créer un compte'}</a>`;
        else if (premium) action = `<a class="btn ghost" href="#/compte">${state.user.subscription?.plan === id ? 'Votre formule' : 'Gérer mon abonnement'}</a>`;
        else action = `<button class="btn" data-plan="${id}">Essayer 7 jours gratuits</button>`;
        return `<div class="card plan ${p.featured ? 'featured' : ''}">
          ${p.featured ? '<span class="badge">Le plus avantageux</span>' : ''}
          <h3>${esc(p.name)}</h3>
          <div class="price">${esc(p.price)} <span class="small muted">${esc(p.period)}</span></div>
          <p class="small muted">${esc(p.note || (p.trialDays ? `${p.trialDays} jours d’essai, puis facturation automatique` : 'Sans carte bancaire'))}</p>
          <ul>${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
          ${action}
        </div>`;
      }).join('')}
    </section>
    <p class="small muted" style="text-align:center;margin-top:24px">Prix TTC. Résiliable à tout moment depuis votre compte ; l’accès Premium reste actif jusqu’à la fin de la période payée.<br>${LEGAL}</p>`;
  $view.querySelectorAll('[data-plan]').forEach((b) => b.onclick = () => checkout(b.dataset.plan, b));
}

async function checkout(plan, btn) {
  if (!state.user) return go(`#/inscription?plan=${plan}`);
  btn.disabled = true;
  try {
    const { url } = await api('/api/checkout', { plan });
    location.href = url;
  } catch (e) { toast(e.message); btn.disabled = false; }
}

function pageDemoPayment(params) {
  const plan = params.get('plan') === 'yearly' ? 'yearly' : 'monthly';
  const p = state.config.plans[plan];
  $view.innerHTML = `<div class="card auth stack">
    <h2>Paiement simulé</h2>
    <p>Formule : <strong>${esc(p.name)}</strong> — ${esc(p.price)} ${esc(p.period)}</p>
    <p class="muted small">Mode démo : en production, cette étape est remplacée par la page de paiement sécurisée Stripe (carte, Apple Pay, Google Pay…).</p>
    <button class="btn" id="pay">Démarrer l’essai gratuit</button>
    <a href="#/tarifs" class="small">Annuler</a>
  </div>`;
  document.getElementById('pay').onclick = async () => {
    try {
      setUser((await api('/api/demo/subscribe', { plan })).user);
      toast('Bienvenue dans Éclat Premium ✨');
      go('#/app');
    } catch (e) { toast(e.message); }
  };
}

function pageAuth(mode, params) {
  const signup = mode === 'inscription';
  $view.innerHTML = `<form class="card auth" id="f">
    <h2>${signup ? 'Créer mon compte' : 'Connexion'}</h2>
    ${signup ? '<label for="name">Prénom</label><input id="name" autocomplete="given-name" maxlength="40">' : ''}
    <label for="email">E-mail</label><input id="email" type="email" autocomplete="email" required>
    <label for="password">Mot de passe</label><input id="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="8" required>
    ${signup ? `<p class="small muted">En créant un compte, vous acceptez les ${LEGAL.replace(' · ', ' et la politique de ').replace('Confidentialité', 'confidentialité')}.</p>` : ''}
    <p class="error" id="err"></p>
    <button class="btn" style="width:100%">${signup ? 'Créer mon compte gratuit' : 'Se connecter'}</button>
    <p class="small muted" style="text-align:center">${signup ? 'Déjà inscrit·e ? <a href="#/connexion">Connexion</a>' : 'Pas encore de compte ? <a href="#/inscription">Inscription</a>'}</p>
  </form>`;
  document.getElementById('f').onsubmit = async (ev) => {
    ev.preventDefault();
    const v = (id) => document.getElementById(id)?.value;
    try {
      const { user } = await api(signup ? '/api/register' : '/api/login', { name: v('name'), email: v('email'), password: v('password') });
      setUser(user);
      const plan = params.get('plan');
      if (plan && !user.premium) { go('#/tarifs'); toast('Choisissez votre formule pour démarrer l’essai.'); }
      else go('#/app');
    } catch (e) { document.getElementById('err').textContent = e.message; }
  };
}

// ---------- Espace membre ----------
const TABS = [['jour', 'Aujourd’hui'], ['journal', 'Journal'], ['exercices', 'Exercices'], ['programme', 'Programme 30 j'], ['test', 'Test'], ['progres', 'Progrès']];

async function pageApp(params) {
  if (!state.user) return go('#/connexion');
  const tab = params.get('t') || 'jour';
  try { state.dash = await api('/api/dashboard'); } catch (e) { return toast(e.message); }
  const d = state.dash;
  const body = { jour: tabToday, journal: tabJournal, exercices: tabExercises, programme: tabProgram, test: tabTest, progres: tabProgress }[tab] || tabToday;
  $view.innerHTML = `
    <h2>Bonjour ${esc(state.user.name)} ${state.user.premium ? '<span class="lock">Premium</span>' : ''}</h2>
    <nav class="tabs">${TABS.map(([id, label]) => `<a href="#/app?t=${id}" class="${id === tab ? 'active' : ''}">${label}</a>`).join('')}</nav>
    <div id="tab"></div>`;
  await body(document.getElementById('tab'), d);
}

const upsell = (text) => `<div class="card upsell stack"><p>${text}</p><a class="btn" href="#/tarifs">Découvrir Premium — 7 jours offerts</a></div>`;
const refresh = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

function tabToday(el, d) {
  const todayMood = d.moods.find((m) => m.date === new Date().toISOString().slice(0, 10));
  const nextDay = d.program.find((p) => !p.done);
  el.innerHTML = `<div class="stack">
    <div class="card affirmation">« ${esc(d.affirmation)} »</div>
    <div class="card"><h3>Comment vous sentez-vous aujourd’hui ?</h3>
      <div class="moods">${MOODS.map((m, i) => `<button data-s="${i + 1}" class="${todayMood?.score === i + 1 ? 'on' : ''}" aria-label="Humeur ${i + 1} sur 5">${m}</button>`).join('')}</div></div>
    ${journalForm()}
    ${nextDay ? `<div class="card"><h3>Défi du jour ${nextDay.day}</h3>${nextDay.locked
      ? `<p class="muted">Débloquez la suite du programme avec Premium.</p><a class="btn small" href="#/tarifs">Voir les tarifs</a>`
      : `<p>${esc(nextDay.text)}</p><button class="btn small" id="doneDay">C’est fait ✓</button>`}</div>` : ''}
  </div>`;
  el.querySelectorAll('.moods button').forEach((b) => b.onclick = async () => {
    await api('/api/mood', { score: Number(b.dataset.s) });
    toast('Humeur enregistrée');
    refresh();
  });
  bindJournalForm(el);
  const btn = el.querySelector('#doneDay');
  if (btn) btn.onclick = async () => { await api('/api/program', { day: nextDay.day, done: true }); toast('Bravo ! 🎉'); refresh(); };
}

function journalForm() {
  return `<form class="card" id="jf"><h3>Trois choses positives d’aujourd’hui</h3>
    ${[1, 2, 3].map((i) => `<input class="g" placeholder="${i}. …" maxlength="300" style="margin-bottom:8px">`).join('')}
    <label for="note">Une note pour vous (facultatif)</label><textarea id="note" maxlength="2000"></textarea>
    <p class="error" id="jerr"></p><button class="btn">Enregistrer</button></form>`;
}
function bindJournalForm(el) {
  el.querySelector('#jf').onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      await api('/api/journal', { gratitudes: [...el.querySelectorAll('.g')].map((i) => i.value), note: el.querySelector('#note').value });
      toast('Entrée ajoutée au journal');
      refresh();
    } catch (e) { el.querySelector('#jerr').textContent = e.message; }
  };
}

function tabJournal(el, d) {
  el.innerHTML = `<div class="stack">${journalForm()}
    <div class="card"><h3>Mes entrées</h3>
      ${d.entries.length ? d.entries.map((e) => `<div class="entry">
        <div class="small muted">${fmtDate(e.at)} · <button class="linkbtn" data-del="${e.id}">supprimer</button></div>
        ${e.gratitudes.length ? `<ul>${e.gratitudes.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>` : ''}
        ${e.note ? `<p>${esc(e.note)}</p>` : ''}</div>`).join('') : '<p class="muted">Aucune entrée pour l’instant.</p>'}
    </div>
    ${d.hiddenEntries ? upsell(`${d.hiddenEntries} entrée(s) plus ancienne(s) sont conservées. Passez au Premium pour retrouver tout votre historique.`) : ''}
  </div>`;
  bindJournalForm(el);
  el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    if (b.dataset.confirm) { await api('/api/journal/delete', { id: b.dataset.del }); refresh(); }
    else { b.dataset.confirm = '1'; b.textContent = 'confirmer la suppression'; }
  });
}

function tabExercises(el, d) {
  el.innerHTML = `<div class="grid">${d.exercises.map((x) => `
    <div class="card exercise ${x.locked ? 'locked' : ''}">
      <h3>${esc(x.title)}</h3>
      <p class="small muted">${x.minutes} min · ${esc(x.intro)}</p>
      ${x.locked ? '<span class="lock">🔒 Premium</span>' : `<details><summary>Commencer</summary><ol>${x.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></details>`}
    </div>`).join('')}</div>
    ${state.user.premium ? '' : '<br>' + upsell('Débloquez les 12 exercices guidés avec Premium.')}`;
}

function tabProgram(el, d) {
  const done = d.program.filter((p) => p.done).length;
  el.innerHTML = `<div class="card"><h3>Programme 30 jours — ${done}/30</h3>
    <ul class="program">${d.program.map((p) => `<li class="${p.done ? 'done' : ''}">
      <span class="day">Jour ${p.day}</span>
      ${p.locked ? '<span class="muted">🔒 Réservé au Premium</span>' : `<span style="flex:1">${esc(p.text)}</span><input type="checkbox" data-day="${p.day}" ${p.done ? 'checked' : ''} aria-label="Jour ${p.day} fait">`}
    </li>`).join('')}</ul></div>
    ${state.user.premium ? '' : '<br>' + upsell('Suivez le programme complet de 30 jours avec Premium.')}`;
  el.querySelectorAll('[data-day]').forEach((c) => c.onchange = async () => {
    await api('/api/program', { day: Number(c.dataset.day), done: c.checked });
    refresh();
  });
}

async function tabTest(el) {
  const { questions } = await api('/api/test');
  const opts = ['Tout à fait en désaccord', 'Plutôt en désaccord', 'Plutôt en accord', 'Tout à fait en accord'];
  el.innerHTML = `<form class="card" id="tf">
    <h3>Échelle d’estime de soi de Rosenberg</h3>
    <p class="small muted">10 affirmations, environ 2 minutes. Ce test n’est pas un diagnostic.</p>
    ${questions.map((q, i) => `<div class="question"><div>${i + 1}. ${esc(q)}</div><div class="scale">
      ${opts.map((o, j) => `<label><input type="radio" name="q${i}" value="${j + 1}" required> ${o}</label>`).join('')}
    </div></div>`).join('')}
    <p class="error" id="terr"></p><button class="btn">Voir mon résultat</button></form><div id="res"></div>`;
  el.querySelector('#tf').onsubmit = async (ev) => {
    ev.preventDefault();
    const answers = questions.map((_, i) => Number(el.querySelector(`input[name=q${i}]:checked`)?.value));
    try {
      const r = await api('/api/test', { answers });
      el.innerHTML = `<div class="card stack" style="text-align:center">
        <div class="score">${r.total}<span class="small muted"> / 40</span></div>
        <p>Estime de soi <strong>${esc(r.level)}</strong>.</p>
        <p class="muted small">Entre 10 et 40. Plus le score est élevé, plus l’estime de soi est forte. Refaites le test dans quelques semaines pour mesurer vos progrès.${r.total < 25 ? ' Si vous vous sentez durablement mal, parler à un professionnel peut vraiment aider.' : ''}</p>
        <a class="btn" href="#/app?t=progres">Voir mes progrès</a></div>`;
    } catch (e) { el.querySelector('#terr').textContent = e.message; }
  };
}

function tabProgress(el, d) {
  const days = [];
  for (let i = d.historyDays - 1; i >= 0; i--) days.push(new Date(Date.now() - i * 864e5).toISOString().slice(0, 10));
  const byDate = Object.fromEntries(d.moods.map((m) => [m.date, m.score]));
  const avg = d.moods.length ? (d.moods.reduce((s, m) => s + m.score, 0) / d.moods.length).toFixed(1) : '—';
  el.innerHTML = `<div class="stack">
    <div class="card"><h3>Humeur — ${d.historyDays} derniers jours</h3>
      <p class="small muted">Moyenne : ${avg} / 5 · ${d.moods.length} check-in(s)</p>
      <div class="chart">${days.map((day) => byDate[day]
        ? `<div class="bar" style="height:${byDate[day] * 20}%" title="${fmtDate(day)} : ${MOODS[byDate[day] - 1]}"></div>`
        : `<div class="bar empty" title="${fmtDate(day)}"></div>`).join('')}</div></div>
    <div class="card"><h3>Résultats au test</h3>
      ${d.tests.length ? `<ul>${d.tests.map((t) => `<li>${fmtDate(t.date)} : <strong>${t.total}/40</strong> (${esc(t.level)})</li>`).join('')}</ul>` : '<p class="muted">Pas encore de test. <a href="#/app?t=test">Le passer</a></p>'}</div>
    ${state.user.premium ? '' : upsell('Suivez votre humeur sur 90 jours et l’historique complet de vos tests avec Premium.')}
  </div>`;
}

// ---------- Compte ----------
function subscriptionActions(u, s) {
  const fromStore = s?.source === 'store';
  if (!u.premium || !s) {
    return `<p>Formule <strong>Découverte</strong> (gratuite).</p><a class="btn" href="#/tarifs">Passer au Premium</a>
      ${u.hasBilling && !NATIVE && !state.config.demo ? '<button class="btn ghost" id="portal">Mes factures</button>' : ''}
      ${NATIVE ? '<button class="linkbtn" id="restore">Restaurer mes achats</button>' : ''}`;
  }
  if (fromStore && NATIVE) return '<button class="btn ghost" id="manageStore">Gérer / résilier mon abonnement</button>';
  if (fromStore) return `<p class="small muted">Abonnement souscrit dans l’application mobile : gérez-le depuis ${s.store === 'APP_STORE' ? 'les réglages de votre iPhone (App Store)' : 'l’application Google Play'}.</p>`;
  if (NATIVE) return '<p class="small muted">Cet abonnement se gère depuis votre espace sur le site web.</p>';
  return state.config.demo ? '<button class="btn ghost" id="cancelDemo">Résilier (démo)</button>' : '<button class="btn ghost" id="portal">Gérer / résilier mon abonnement</button>';
}

function pageAccount(params) {
  if (!state.user) return go('#/connexion');
  const u = state.user;
  const s = u.subscription;
  const storeActive = s?.source === 'store' && u.premium && !s.cancelAtPeriodEnd;
  if (params.get('paiement') === 'ok') toast('Merci ! Votre abonnement est en cours d’activation.');
  $view.innerHTML = `<div class="stack" style="max-width:640px;margin:0 auto">
    <div class="card"><h3>Mon compte</h3><p>${esc(u.name)}<br><span class="muted">${esc(u.email)}</span></p>
      <button class="btn ghost small" id="logout">Se déconnecter</button></div>
    <div class="card stack"><h3>Abonnement</h3>
      ${u.premium && s ? `<p><strong>${PLAN_NAMES[s.plan] || 'Premium'}</strong> — ${STATUS[s.status] || s.status}</p>
        ${s.currentPeriodEnd ? `<p class="muted small">${s.cancelAtPeriodEnd ? 'Se termine le' : s.status === 'trialing' ? 'Fin de l’essai le' : 'Prochain renouvellement le'} ${fmtDate(s.currentPeriodEnd * 1000)}</p>` : ''}` : ''}
      ${subscriptionActions(u, s)}
    </div>
    ${NATIVE ? `<form class="card" id="rem"><h3>Rappel quotidien</h3>
      <p class="small muted">Une notification chaque jour pour votre moment Éclat.</p>
      <label for="remTime">Heure</label><input id="remTime" type="time" value="${esc(store.get('reminder') || '20:00')}" style="max-width:160px">
      <p></p><button class="btn small">${store.get('reminder') ? 'Mettre à jour' : 'Activer'}</button>
      ${store.get('reminder') ? '<button type="button" class="btn ghost small" id="remOff">Désactiver</button>' : ''}</form>` : ''}
    <p class="small muted" style="text-align:center">${LEGAL}</p>
    <form class="card" id="del"><h3>Supprimer mon compte</h3>
      <p class="small muted">Supprime définitivement votre journal, vos humeurs et résultats${s?.source === 'store' ? '' : ', et résilie votre abonnement'}.</p>
      ${storeActive ? `<p class="small error">Votre abonnement ${s.store === 'APP_STORE' ? 'App Store' : 'Google Play'} n’est pas résilié automatiquement : résiliez-le d’abord, sinon il continuera d’être facturé.</p>` : ''}
      <label for="pw">Mot de passe</label><input id="pw" type="password" required autocomplete="current-password">
      <p class="error" id="derr"></p><button class="btn ghost">Supprimer définitivement</button></form>
  </div>`;
  document.getElementById('logout').onclick = async () => { await api('/api/logout', {}).catch(() => {}); setUser(null); go('#/'); };
  const manage = document.getElementById('manageStore');
  if (manage) manage.onclick = async () => {
    let url = null;
    try { await iap.init(); url = (await iap.plugin.getCustomerInfo()).customerInfo?.managementURL; } catch {}
    openLink(url || (PLATFORM === 'ios' ? 'https://apps.apple.com/account/subscriptions' : 'https://play.google.com/store/account/subscriptions'));
  };
  const restore = document.getElementById('restore');
  if (restore) restore.onclick = async () => {
    try { await iap.init(); await iap.plugin.restorePurchases(); await iap.sync(); toast(state.user.premium ? 'Achats restaurés ✨' : 'Aucun abonnement trouvé.'); render(); }
    catch (e) { toast(e.message); }
  };
  const rem = document.getElementById('rem');
  if (rem) rem.onsubmit = async (ev) => {
    ev.preventDefault();
    const time = document.getElementById('remTime').value || '20:00';
    if (await reminders.enable(time)) { toast(`Rappel programmé à ${time}`); render(); }
    else toast('Autorisez les notifications dans les réglages du téléphone.');
  };
  const remOff = document.getElementById('remOff');
  if (remOff) remOff.onclick = async () => { await reminders.disable(); toast('Rappel désactivé'); render(); };
  const portal = document.getElementById('portal');
  if (portal) portal.onclick = async () => { try { location.href = (await api('/api/billing-portal', {})).url; } catch (e) { toast(e.message); } };
  const cancel = document.getElementById('cancelDemo');
  if (cancel) cancel.onclick = async () => { setUser((await api('/api/demo/cancel', {})).user); toast('Abonnement résilié'); render(); };
  document.getElementById('del').onsubmit = async (ev) => {
    ev.preventDefault();
    try { await api('/api/account/delete', { password: document.getElementById('pw').value }); setUser(null); await reminders.disable(); go('#/'); toast('Compte supprimé'); }
    catch (e) { document.getElementById('derr').textContent = e.message; }
  };
}

// ---------- Rappels (notifications locales) ----------
const reminders = {
  get plugin() { return P.LocalNotifications; },
  async enable(time) {
    if (!this.plugin) return false;
    const perm = await this.plugin.requestPermissions();
    if (perm.display !== 'granted') return false;
    const [hour, minute] = time.split(':').map(Number);
    await this.plugin.cancel({ notifications: [{ id: 1 }] }).catch(() => {});
    await this.plugin.schedule({ notifications: [{
      id: 1, title: 'Votre moment Éclat ✨', body: 'Deux minutes pour noter trois belles choses de votre journée.',
      schedule: { on: { hour, minute } },
    }] });
    store.set('reminder', time);
    return true;
  },
  async disable() {
    store.set('reminder', null);
    if (this.plugin) await this.plugin.cancel({ notifications: [{ id: 1 }] }).catch(() => {});
  },
};

// ---------- Routeur ----------
async function render() {
  const { path, params } = route();
  if (path === '/compte' && params.get('paiement') === 'ok') {
    try { setUser((await api('/api/me')).user); } catch {}
  }
  renderNav();
  window.scrollTo(0, 0);
  const pages = {
    '/': pageHome, '/tarifs': pagePricing, '/connexion': (p) => pageAuth('connexion', p),
    '/inscription': (p) => pageAuth('inscription', p), '/app': pageApp, '/compte': pageAccount,
    '/paiement-demo': pageDemoPayment,
  };
  (pages[path] || pageHome)(params);
}

window.addEventListener('hashchange', render);
(async () => {
  try {
    const [cfg, me] = await Promise.all([api('/api/config'), api('/api/me')]);
    state.config = cfg;
    state.user = me.user;
    if (!me.user) store.set('token', null);
  } catch {
    $view.innerHTML = '<div class="card stack" style="text-align:center"><p>Serveur injoignable. Vérifiez votre connexion Internet.</p><button class="btn" onclick="location.reload()">Réessayer</button></div>';
    return;
  }
  if (NATIVE) {
    iap.init().then(() => state.user && iap.sync()).catch(() => {});
    P.App?.addListener('resume', () => { if (state.user) iap.sync().catch(() => {}); });
  }
  render();
})();
