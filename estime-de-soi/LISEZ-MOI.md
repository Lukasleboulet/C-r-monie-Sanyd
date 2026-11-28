# Éclat — application d'estime de soi avec abonnement

Une application web pour renforcer son estime de soi au quotidien, avec une formule gratuite et un abonnement Premium payé par carte via **Stripe**.

| Formule | Prix | Contenu |
|---|---|---|
| Découverte | 0 € | Check-in d'humeur, journal de gratitude (7 derniers jours visibles), affirmation du jour, 3 exercices, jours 1 à 3 du programme, test de Rosenberg |
| Premium mensuel | 7,99 €/mois | Programme 30 jours complet, 12 exercices, historique illimité du journal, humeur sur 90 jours, historique des tests |
| Premium annuel | 59,99 €/an | Tout le Premium (soit 5 €/mois, −37 %) |

Les deux formules Premium commencent par **7 jours d'essai gratuit**. Les prix affichés se modifient dans `content.js` (`PLANS`). Le montant réellement facturé, lui, est celui configuré dans Stripe.

- **Serveur sans dépendance** : Node.js 18 ou plus. `npm install` ne sert que pour compiler les applications mobiles.
- **Mode démo** : tant que `STRIPE_SECRET_KEY` est vide, les paiements sont simulés pour tout tester.
- Les données (comptes, journaux) sont enregistrées dans `data/db.json` (ou dans `DATA_DIR`). **Ce dossier doit être conservé entre deux redémarrages**, d'où le besoin d'un disque persistant chez l'hébergeur.

## Application mobile (App Store et Google Play)
Le dossier contient aussi les projets **iOS** (`ios/`) et **Android** (`android/`), créés avec Capacitor. Dans l'application, l'abonnement passe par les achats intégrés d'Apple et de Google (via RevenueCat), comme les stores l'exigent. Sur le site web, il passe par Stripe.
👉 Toutes les étapes de publication sont dans **[PUBLIER-STORES.md](PUBLIER-STORES.md)**.

## Tester en local
```
cd estime-de-soi
node server.js
```
Ouvrez http://localhost:3000.

---

## Héberger l'application

⚠️ **InfinityFree et les hébergements « PHP seulement » ne conviennent pas** : ils n'exécutent pas Node.js, et leur protection anti-robot bloque les notifications de paiement de Stripe. Choisissez une des options ci-dessous.

### Option A — Railway (le plus simple, environ 5 $/mois)
1. Créez un compte sur https://railway.app, puis **New Project › Deploy from GitHub repo** et choisissez ce dépôt.
2. Dans **Settings** du service, réglez **Root Directory** sur `estime-de-soi`. Railway détecte le `Dockerfile`.
3. **Volume** : clic droit sur le service › *Attach volume* › point de montage `/data`. Sans cela, les comptes sont perdus à chaque redéploiement.
4. **Settings › Networking › Generate Domain** : vous obtenez une adresse du type `https://eclat-production.up.railway.app`.
5. **Variables** : `BASE_URL` = cette adresse (sans `/` final), `DATA_DIR` = `/data`, puis les variables Stripe (voir plus bas).
6. Pour utiliser votre propre nom de domaine : *Custom Domain*, puis mettez `BASE_URL` à jour.

### Option B — Render
Comme Railway : **New › Web Service** depuis GitHub, *Root Directory* `estime-de-soi`, *Runtime* Docker. Ajoutez un **Disk** monté sur `/data`. Les disques ne sont disponibles qu'à partir de l'offre *Starter* : avec l'offre gratuite, les données sont effacées à chaque mise en veille.

### Option C — Un serveur VPS (OVH, Hetzner, Scaleway… dès 4 €/mois)
```
git clone https://github.com/Lukasleboulet/c-r-monie-sanyd.git
cd c-r-monie-sanyd/estime-de-soi
cp .env.example .env      # puis éditez .env (BASE_URL, Stripe…)
docker build -t eclat .
docker run -d --name eclat --restart unless-stopped -p 3000:3000 \
  --env-file .env -e DATA_DIR=/data -v eclat-data:/data eclat
```
Placez ensuite un reverse proxy HTTPS devant, par exemple **Caddy** avec un fichier `Caddyfile` contenant `mon-domaine.fr { reverse_proxy localhost:3000 }`. Le certificat est automatique.
Pour éviter Docker : installez Node.js 18 ou plus, puis `node server.js` avec **pm2** (`pm2 start server.js --name eclat`).

### Option D — Votre PC Windows avec Cloudflare Tunnel (gratuit)
Le même principe que le site SAMP : double-cliquez `DEMARRER.bat`, qui lance le serveur et ouvre un tunnel `https://xxxx.trycloudflare.com`. Le PC doit rester allumé, et l'adresse change à chaque lancement : mettez-la à jour dans `BASE_URL` (fichier `.env`) et dans le webhook Stripe. Cette option convient pour une démo, pas pour encaisser de vrais clients.

---

## Activer les vrais paiements (Stripe)
1. Créez un compte sur https://dashboard.stripe.com. Commencez en **mode Test** pour vérifier que tout fonctionne.
2. **Catalogue de produits › Ajouter un produit** « Éclat Premium » avec **deux prix récurrents** : 7,99 € par mois et 59,99 € par an. Copiez leurs identifiants `price_…`.
3. **Développeurs › Clés API** : copiez la clé secrète `sk_test_…` (puis `sk_live_…` en production).
4. **Développeurs › Webhooks › Ajouter un endpoint** :
   - URL : `https://VOTRE-ADRESSE/api/stripe/webhook`
   - Événements : `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
   - Copiez le **secret de signature** `whsec_…`.
5. **Paramètres › Portail client** : activez-le, avec l'annulation et le changement de formule. C'est ce portail qui s'ouvre quand l'utilisateur clique sur « Gérer / résilier mon abonnement ».
6. Renseignez chez votre hébergeur (ou dans `.env`) :
   ```
   STRIPE_SECRET_KEY=sk_test_...
   STRIPE_WEBHOOK_SECRET=whsec_...
   STRIPE_PRICE_MONTHLY=price_...
   STRIPE_PRICE_YEARLY=price_...
   ```
7. Redémarrez, puis testez un abonnement avec la carte `4242 4242 4242 4242` (date future, n'importe quel CVC).

Ne mettez **jamais** ces clés sur GitHub : `.env` est déjà exclu par `.gitignore`.

## Avant d'ouvrir au public
- Ajoutez des **mentions légales**, des **CGV** (droit de rétractation de 14 jours pour un abonnement en ligne) et une **politique de confidentialité**. Les journaux d'humeur peuvent être considérés comme des données de santé au sens du RGPD.
- Sauvegardez régulièrement `db.json` (le volume `/data`).
- Pensez à déclarer votre activité (micro-entreprise par exemple) pour encaisser des revenus.

## Fichiers
| Fichier | Rôle |
|---|---|
| `server.js` | Serveur HTTP, API, comptes, sessions, Stripe (Checkout, portail client, webhooks signés) |
| `content.js` | Formules et prix, affirmations, exercices, programme 30 jours, test de Rosenberg |
| `public/` | Interface (page d'accueil, tarifs, espace membre, compte) |
| `Dockerfile` | Image pour Railway, Render ou un VPS |
| `capacitor.config.json`, `android/`, `ios/` | Projets des applications mobiles |
| `mobile/native-entry.js` → `public/native.js` | Plugins natifs (achats, rappels, navigateur), empaquetés par `npm run build:native` |
| `public/config.js` | Adresse du serveur utilisée par l'application mobile |
| `public/cgu.html`, `public/confidentialite.html` | Modèles de CGU et de politique de confidentialité **à compléter** |
| `assets/` | Icône et écran de démarrage (sources) |
| `DEMARRER.bat` | Lancement sur Windows avec Cloudflare Tunnel |
