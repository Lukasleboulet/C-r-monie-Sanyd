# RISE Self-Esteem — site web, applications iOS / Android et espace coach

Nouvelle version de RISE (Rapid Improvement Self-Esteem, Dr Sam Nassif). Un seul code fait tourner trois choses :
- le **site web** ;
- les **applications iPhone et Android** ;
- l'**espace coach**, où Dr Nassif répond aux messages et ajoute ses contenus.

## Ce qui change par rapport à riseselfesteem.com
| Avant | Maintenant |
|---|---|
| Site en anglais uniquement | **Anglais et français** (bouton EN/FR, langue détectée automatiquement) |
| Test sur une page séparée, 40 questions sur un seul long écran | Test **une question à la fois**, barre de progression, reprise là où on s'était arrêté, résultat illustré avec explications |
| Le résultat du test est perdu | Le résultat est **rattaché au compte** à l'inscription, l'évolution du score est suivie dans « Progrès » |
| Blog en panne (« Failed to load blog posts ») | **Blog géré depuis l'espace coach**, sans développeur |
| Audios, livre et chat seulement dans l'ancienne app | **Séances audio** (lecture écran verrouillé), **livre** chapitre par chapitre et **messagerie avec Dr Nassif**, ajoutés et gérés par le coach lui-même |
| — | **Programme de 30 jours** : une action RISE de 3 à 8 minutes par jour, avec humeur du jour et journal |
| — | **Statistiques anonymes du test** (par âge, genre, niveau d'études) exportables en CSV pour la recherche |
| Fenêtre « Subscribe » qui s'ouvre d'elle-même | Inscription à la newsletter discrète en bas de page, liste exportable |
| Formulaire de contact | Messages visibles et suivis dans l'espace coach |
| Politique de confidentialité très courte | Politique et CGU complètes (RGPD, abonnements, données de santé), en anglais et en français, **à compléter** |

## Formules
- **Découverte (gratuite)** : le test, l'humeur, le journal, les 3 premiers jours du programme, les audios et chapitres marqués « gratuits ».
- **Premium** : 7,99 €/mois ou 59,99 €/an, avec 7 jours d'essai. Débloque tout le programme, tous les audios, tout le livre et la messagerie avec Dr Nassif.
- Le coach peut **offrir le Premium** à un client pendant un nombre de jours choisi (Espace coach › Membres).

Les prix affichés se modifient dans `content.js`. **Les prix sont à confirmer avec le client** : je n'ai pas eu accès aux tarifs de l'application actuelle.

## L'espace coach
Le compte dont l'e-mail figure dans `ADMIN_EMAILS` voit un onglet **Coach** :
- **Messages** : conversations avec les membres Premium, avec leur dernier score et leur avancement dans le programme.
- **Membres** : liste des comptes, Premium offert, export de la newsletter.
- **Blog, Audio, Livre** : ajouter et modifier les articles, les séances (envoi direct du fichier mp3/m4a) et les chapitres. Chaque élément a une langue (EN/FR) ; un élément peut être publié ou en brouillon, gratuit ou Premium.
- **Statistiques du test** et **Contact**.

## Lancer en local
```
cd rise
node server.js
```
Puis ouvrez http://localhost:3000. Le premier compte créé devient coach si `ADMIN_EMAILS` est vide. Les paiements sont simulés tant que Stripe n'est pas configuré.

## Mettre en ligne
L'application mobile a besoin d'un **serveur en ligne en permanence, à adresse fixe et en HTTPS**, par exemple `https://app.riseselfesteem.com`.

**Railway (le plus simple)** :
1. Nouveau projet à partir de ce dépôt GitHub. Le `Dockerfile` est détecté.
2. Ajoutez un **volume** monté sur `/data`. Il contient les comptes, les messages et les fichiers audio : sans lui, tout est perdu à chaque mise à jour.
3. Renseignez les variables de `.env.example` (`BASE_URL`, `DATA_DIR=/data`, `ADMIN_EMAILS`, Stripe, RevenueCat).
4. Branchez le sous-domaine `app.riseselfesteem.com` (*Custom Domain*) chez le gestionnaire DNS du domaine.

**Serveur VPS** :
```
docker build -t rise . && docker run -d --restart unless-stopped -p 3000:3000 --env-file .env -e DATA_DIR=/data -v rise-data:/data rise
```
Placez ensuite un proxy HTTPS devant (Caddy : `app.riseselfesteem.com { reverse_proxy localhost:3000 }`).

**Sauvegardes** : copiez régulièrement le dossier `/data` (base `db.json` et dossier `media/`).

## Paiements sur le site (Stripe)
1. Dans Stripe, créez le produit « RISE Premium » avec deux prix récurrents (mensuel et annuel).
2. Ajoutez un webhook vers `https://VOTRE-ADRESSE/api/stripe/webhook` avec les événements `checkout.session.completed` et `customer.subscription.*`.
3. Activez le *Portail client* dans Stripe.
4. Renseignez les 4 variables `STRIPE_…`.

Dans les applications, le paiement passe obligatoirement par Apple et Google : voir **[PUBLIER-STORES.md](PUBLIER-STORES.md)**.

## À fournir ou valider par le client
- **Le test** : la clé de cotation (questions inversées) et les seuils faible / moyenne / élevée ont été reconstitués à partir du questionnaire public. **Dr Nassif doit les valider** dans `content.js` (`TEST`, `TEST_BANDS`). La traduction française des 40 questions est aussi à valider.
- **Les contenus** : fichiers audio, texte du livre, articles. Ils s'ajoutent depuis l'espace coach.
- **Le logo en haute définition** : remplacez `assets/icon-only.png` et `assets/icon-foreground.png` par une version 1024 × 1024, puis lancez `npx @capacitor/assets generate`.
- **Les pages légales** : remplissez les `[…]` dans `mobile/legal.js`, puis lancez `npm run legal`.
- **Les prix** dans `content.js`, et le texte de la FAQ.

## Fichiers
| Fichier | Rôle |
|---|---|
| `server.js` | Serveur et API : comptes, test, contenus, messagerie, espace coach, Stripe, RevenueCat, fichiers audio protégés par liens signés |
| `content.js` | Test (40 questions et cotation), programme de 30 jours, affirmations, FAQ, formules |
| `public/` | Le site et l'application (`app.js`), traductions (`i18n.js`), styles, images, polices |
| `public/config.js` | Adresse du serveur utilisée par les applications mobiles, liens vers les stores |
| `android/`, `ios/`, `capacitor.config.json` | Projets des applications (identifiant `com.riseselfesteem`) |
| `mobile/native-entry.js` | Plugins natifs (achats, rappels, navigateur), empaquetés dans `public/native.js` par `npm run build:native` |
| `mobile/legal.js` | Génère les pages légales EN/FR |
| `Dockerfile`, `.env.example` | Hébergement |
