// Génère les pages légales (public/privacy.html, terms.html, confidentialite.html, cgu.html).
// Usage : node mobile/legal.js — modifiez les textes ici puis relancez.
const fs = require('fs');
const path = require('path');

const ENTITY = {
  name: '[LEGAL ENTITY NAME — e.g. RISE Self-Esteem SARL]',
  address: '[REGISTERED ADDRESS, Monaco]',
  reg: '[RCI / SIRET NUMBER]',
  host: '[HOSTING PROVIDER, COUNTRY]',
  email: 'info@riseselfesteem.com',
  coachEmail: 'coach@riseselfesteem.com',
};

const page = (lang, title, body) => `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title} — RISE Self-Esteem</title><link rel="stylesheet" href="style.css"></head>
<body><header class="topbar"><a class="brand" href="/"><img src="img/logo.webp" alt="RISE" width="54" height="52"></a></header>
<main><article class="article prose">${body}</article></main></body></html>
`;

const privacyEn = `<h1>Privacy Policy</h1>
<p class="muted">Last updated: [DATE]. <strong>Template to complete and have reviewed before publication.</strong></p>
<h2>Who we are</h2><p>${ENTITY.name}, ${ENTITY.address}, ${ENTITY.reg} (“RISE”, “we”). Contact: ${ENTITY.email}.</p>
<h2>Data we collect</h2><ul>
<li><strong>Account</strong>: first name, email address, password (stored hashed, never in clear text), language.</li>
<li><strong>Content you enter</strong>: moods, journal entries, self-esteem test answers and scores, program progress, messages exchanged with Dr. Sam Nassif. This information may reveal aspects of your psychological well-being: it is processed only with your explicit consent, given when creating your account, to provide the service.</li>
<li><strong>Anonymous test</strong>: the free test can be taken without an account. Answers, score and the optional gender, age range and education level are stored anonymously for research and statistics. They cannot identify you.</li>
<li><strong>Subscription</strong>: status and renewal date. Payments are processed by Apple (App Store), Google (Google Play) or Stripe (website); we never receive your card details.</li>
<li><strong>Newsletter and contact form</strong>: your email address and message.</li></ul>
<p>No advertising, no ad tracking, no sale of data.</p>
<h2>Purposes and legal basis</h2><p>Providing the service and managing your subscription (contract); processing well-being data (explicit consent, withdrawable by deleting your account); newsletter (consent, unsubscribe anytime); anonymous research statistics (legitimate interest).</p>
<h2>Processors</h2><ul><li>Hosting: ${ENTITY.host}.</li><li>Mobile subscriptions: RevenueCat, Inc. (USA, standard contractual clauses).</li><li>Payments: Apple, Google, Stripe.</li></ul>
<h2>Retention</h2><p>Your data is kept as long as your account exists and is deleted immediately and permanently when you delete your account (Account › Delete my account, in the app or on the website). Anonymous test results are kept for research purposes.</p>
<h2>Your rights</h2><p>You have the right to access, rectify, erase and port your data, to object, and to withdraw consent. Write to ${ENTITY.email}. You may also lodge a complaint with your data protection authority (in Monaco: APDP; in France: CNIL).</p>
<h2>Security</h2><p>Encrypted connections (HTTPS), hashed passwords (scrypt), access limited to what is strictly necessary.</p>`;

const privacyFr = `<h1>Politique de confidentialité</h1>
<p class="muted">Dernière mise à jour : [DATE]. <strong>Modèle à compléter et à faire relire avant publication.</strong></p>
<h2>Qui sommes-nous</h2><p>${ENTITY.name}, ${ENTITY.address}, ${ENTITY.reg} (« RISE », « nous »). Contact : ${ENTITY.email}.</p>
<h2>Données collectées</h2><ul>
<li><strong>Compte</strong> : prénom, adresse e-mail, mot de passe (stocké haché, jamais en clair), langue.</li>
<li><strong>Contenu que vous saisissez</strong> : humeurs, journal, réponses et scores au test d’estime de soi, progression du programme, messages échangés avec Dr Sam Nassif. Ces informations peuvent révéler des éléments sur votre bien-être psychologique : elles ne sont traitées qu’avec votre consentement explicite, donné à la création du compte, pour vous fournir le service.</li>
<li><strong>Test anonyme</strong> : le test gratuit peut être passé sans compte. Les réponses, le score et, si vous les indiquez, le genre, la tranche d’âge et le niveau d’études sont conservés anonymement à des fins de recherche et de statistiques. Ils ne permettent pas de vous identifier.</li>
<li><strong>Abonnement</strong> : statut et date de renouvellement. Les paiements sont traités par Apple (App Store), Google (Google Play) ou Stripe (site web) ; nous ne recevons jamais vos coordonnées bancaires.</li>
<li><strong>Newsletter et formulaire de contact</strong> : votre adresse e-mail et votre message.</li></ul>
<p>Aucune publicité, aucun traçage publicitaire, aucune revente de données.</p>
<h2>Finalités et bases légales</h2><p>Fournir le service et gérer votre abonnement (contrat) ; données de bien-être (consentement explicite, retiré en supprimant votre compte) ; newsletter (consentement, désinscription à tout moment) ; statistiques anonymes de recherche (intérêt légitime).</p>
<h2>Sous-traitants</h2><ul><li>Hébergement : ${ENTITY.host}.</li><li>Abonnements mobiles : RevenueCat, Inc. (États-Unis, clauses contractuelles types).</li><li>Paiements : Apple, Google, Stripe.</li></ul>
<h2>Durée de conservation</h2><p>Vos données sont conservées tant que votre compte existe, puis supprimées immédiatement et définitivement lorsque vous supprimez votre compte (Compte › Supprimer mon compte, dans l’application ou sur le site). Les résultats anonymes du test sont conservés à des fins de recherche.</p>
<h2>Vos droits</h2><p>Droits d’accès, de rectification, d’effacement, de portabilité, d’opposition et de retrait du consentement : écrivez à ${ENTITY.email}. Vous pouvez saisir l’autorité de protection des données (Monaco : APDP ; France : CNIL).</p>
<h2>Sécurité</h2><p>Connexions chiffrées (HTTPS), mots de passe hachés (scrypt), accès limité au strict nécessaire.</p>`;

const termsEn = `<h1>Terms of Use and Sale</h1>
<p class="muted">Last updated: [DATE]. <strong>Template to complete and have reviewed before publication.</strong></p>
<h2>Publisher</h2><p>${ENTITY.name}, ${ENTITY.address}, ${ENTITY.reg}. Contact: ${ENTITY.email}. Host: ${ENTITY.host}.</p>
<h2>The service</h2><p>RISE (Rapid Improvement Self-Esteem) offers self-help tools created by Dr. Sam Nassif, Ph.D., PCC, to build self-esteem: a self-esteem test, a daily program, audio sessions, a book, a journal and messaging with the coach. <strong>RISE is not a medical device and does not replace a health professional.</strong> If you are in distress, contact your local emergency services.</p>
<h2>Account</h2><p>You must be at least 15 years old (or have parental consent). You are responsible for keeping your password confidential. You may delete your account at any time from the app.</p>
<h2>Premium subscription</h2><ul>
<li>Monthly or yearly plan, at the price shown in the app at the time of purchase (VAT included).</li>
<li>7-day free trial for a first subscription; unless cancelled, the paid subscription starts at the end of the trial.</li>
<li><strong>Automatic renewal</strong>: the subscription renews for the same period unless cancelled at least 24 hours before the end of the current period.</li>
<li><strong>In-app purchase</strong>: payment is charged to your Apple or Google account. Management, cancellation and refunds are handled by Apple or Google (App Store or Google Play account settings).</li>
<li><strong>Website purchase</strong>: payment through Stripe; cancel from Account › Manage my subscription.</li>
<li>Right of withdrawal (14 days, EU consumers): by starting Premium access immediately, you request performance of the service before the end of the withdrawal period [TO ADAPT with a lawyer].</li></ul>
<h2>Messaging with the coach</h2><p>Dr. Nassif answers personally, usually within 48 hours. This messaging is not an emergency service.</p>
<h2>Intellectual property</h2><p>RISE® is a registered trademark. The method, texts, audio sessions and book are protected and may not be reproduced. Your own writing belongs to you.</p>
<h2>Liability</h2><p>The service is provided “as is”. We do our best to keep it available but cannot guarantee uninterrupted access.</p>
<h2>Governing law</h2><p>[Monegasque / French] law. [Consumer mediator details if applicable.]</p>`;

const termsFr = `<h1>Conditions générales d’utilisation et de vente</h1>
<p class="muted">Dernière mise à jour : [DATE]. <strong>Modèle à compléter et à faire relire avant publication.</strong></p>
<h2>Éditeur</h2><p>${ENTITY.name}, ${ENTITY.address}, ${ENTITY.reg}. Contact : ${ENTITY.email}. Hébergeur : ${ENTITY.host}.</p>
<h2>Le service</h2><p>RISE (Rapid Improvement Self-Esteem) propose des outils d’auto-accompagnement créés par Dr Sam Nassif, Ph.D., PCC, pour renforcer l’estime de soi : test, programme quotidien, séances audio, livre, journal et messagerie avec le coach. <strong>RISE n’est pas un dispositif médical et ne remplace pas un professionnel de santé.</strong> En cas de détresse, appelez le 3114 (prévention du suicide, gratuit, 24 h/24) ou le 15.</p>
<h2>Compte</h2><p>Vous devez avoir au moins 15 ans (ou l’accord d’un parent). Vous êtes responsable de la confidentialité de votre mot de passe. Vous pouvez supprimer votre compte à tout moment depuis l’application.</p>
<h2>Abonnement Premium</h2><ul>
<li>Formule mensuelle ou annuelle, au prix affiché dans l’application au moment de l’achat (TTC).</li>
<li>Essai gratuit de 7 jours pour un premier abonnement ; sans résiliation, l’abonnement payant démarre à la fin de l’essai.</li>
<li><strong>Renouvellement automatique</strong> : l’abonnement se renouvelle pour la même durée sauf résiliation au moins 24 heures avant la fin de la période en cours.</li>
<li><strong>Achat dans l’application</strong> : le paiement est débité sur votre compte Apple ou Google. Gestion, résiliation et remboursements relèvent d’Apple ou de Google (réglages App Store ou Google Play).</li>
<li><strong>Achat sur le site web</strong> : paiement par Stripe ; résiliation depuis Compte › Gérer mon abonnement.</li>
<li>Droit de rétractation (14 jours) : en démarrant l’accès Premium immédiatement, vous demandez l’exécution du service avant la fin du délai de rétractation [À ADAPTER avec un juriste].</li></ul>
<h2>Messagerie avec le coach</h2><p>Dr Nassif répond personnellement, en général sous 48 h. Cette messagerie n’est pas un service d’urgence.</p>
<h2>Propriété intellectuelle</h2><p>RISE® est une marque déposée. La méthode, les textes, les séances audio et le livre sont protégés et ne peuvent pas être reproduits. Vos écrits vous appartiennent.</p>
<h2>Responsabilité</h2><p>Le service est fourni « en l’état ». Nous faisons notre possible pour qu’il soit disponible, sans pouvoir le garantir en permanence.</p>
<h2>Droit applicable</h2><p>Droit [monégasque / français]. [Coordonnées du médiateur de la consommation, le cas échéant.]</p>`;

const dir = path.join(__dirname, '..', 'public');
fs.writeFileSync(path.join(dir, 'privacy.html'), page('en', 'Privacy Policy', privacyEn));
fs.writeFileSync(path.join(dir, 'confidentialite.html'), page('fr', 'Politique de confidentialité', privacyFr));
fs.writeFileSync(path.join(dir, 'terms.html'), page('en', 'Terms of Use', termsEn));
fs.writeFileSync(path.join(dir, 'cgu.html'), page('fr', 'Conditions d’utilisation', termsFr));
console.log('Pages légales générées.');
