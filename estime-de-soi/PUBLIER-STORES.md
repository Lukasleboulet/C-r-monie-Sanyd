# Publier Éclat sur l'App Store et Google Play

L'application mobile est le même code que le site (`public/`), emballé avec **Capacitor** dans un projet Android (`android/`) et un projet iOS (`ios/`). Elle se connecte à **votre serveur** pour les comptes et les données.

## 0. Ce qu'il faut avant de commencer

| Besoin | Pourquoi | Coût |
|---|---|---|
| **Un serveur en ligne à adresse fixe, en HTTPS** (Railway, VPS… voir `LISEZ-MOI.md`) | L'application appelle ce serveur. Une adresse `trycloudflare.com` qui change, ou un PC éteint la nuit, rendrait l'application inutilisable et elle serait refusée. | ~5 €/mois |
| Compte **Google Play Console** | Publier sur Android | 25 $ une fois |
| Compte **Apple Developer Program** | Publier sur iPhone | 99 $/an |
| **Un Mac avec Xcode** | Apple n'accepte que des applications compilées avec Xcode. Sans Mac : service de compilation dans le cloud comme Codemagic (offre gratuite) ou un Mac loué (MacinCloud). | — |
| **Android Studio** (Windows/Mac/Linux) | Compiler l'application Android | gratuit |
| Compte **RevenueCat** (https://www.revenuecat.com) | Gère les achats intégrés Apple et Google et prévient le serveur | gratuit jusqu'à 2 500 $/mois de revenus |

> **Pourquoi pas Stripe dans l'application ?** Apple (règle 3.1.1) et Google imposent leur propre système de paiement pour un abonnement à du contenu numérique. L'application mobile utilise donc les **achats intégrés**. Le site web continue d'utiliser Stripe. Un même compte Éclat est Premium quel que soit l'endroit où il a payé.
> Commission : 15 % chez Apple et Google la première année (programme *Small Business* d'Apple, à demander), puis 15 % sur les abonnements de plus d'un an.

## 1. Pointer l'application vers votre serveur
Dans `public/config.js`, remplacez l'adresse :
```js
apiBase: 'https://votre-domaine.fr',
```
Choisissez aussi un **identifiant d'application** définitif dans `capacitor.config.json` (`appId`, actuellement `fr.eclat.estimedesoi`). Il ne pourra plus changer après la première publication. Pour le changer : modifiez-le, supprimez les dossiers `android/` et `ios/`, puis lancez `npx cap add android` et `npx cap add ios`.

## 2. Créer les abonnements dans les stores

**App Store Connect** (https://appstoreconnect.apple.com) :
1. *Apps › +* : créez l'application avec le même identifiant que `appId`.
2. *Monétisation › Abonnements* : créez un groupe « Éclat Premium » contenant deux abonnements :
   - `eclat_premium_monthly` : 1 mois, 7,99 €, offre de lancement « Essai gratuit 7 jours » ;
   - `eclat_premium_annual` : 1 an, 59,99 €, même essai.
3. *Accords, taxes et services bancaires* : signez l'accord « Applications payantes ». Tant qu'il n'est pas signé, les achats ne fonctionnent pas.

**Google Play Console** (https://play.google.com/console) :
1. Créez l'application. Envoyez une **première version** (étape 5) en test interne : Google ne permet de créer des abonnements qu'ensuite.
2. *Monétiser › Abonnements* : `eclat_premium_monthly` (forfait de base mensuel, 7,99 €) et `eclat_premium_annual` (annuel, 59,99 €), chacun avec une offre « essai gratuit 7 jours ».
3. Créez un *profil de paiement* (Google Payments).

> Gardez le mot `annual` dans l'identifiant annuel : le serveur s'en sert pour reconnaître la formule annuelle.

## 3. Configurer RevenueCat
1. Créez un projet, puis ajoutez une app **App Store** (avec la clé *In-App Purchase* générée dans App Store Connect) et une app **Play Store** (avec le compte de service Google, voir la documentation RevenueCat).
2. *Entitlements* : créez `premium` et attachez-y les 4 produits (2 par store).
3. *Offerings* : l'offering `default` doit contenir deux packages, **Monthly** et **Annual**, liés aux produits.
4. *Integrations › Webhooks* : URL `https://votre-domaine.fr/api/revenuecat/webhook`, *Authorization header* : choisissez une longue valeur secrète, par exemple `Bearer 9f3c…`.
5. Renseignez chez votre hébergeur :
   ```
   REVENUECAT_SECRET_KEY=sk_...          (API keys › Secret API key)
   REVENUECAT_WEBHOOK_AUTH=Bearer 9f3c… (exactement la valeur du point 4)
   REVENUECAT_IOS_KEY=appl_...           (clé publique de l'app iOS)
   REVENUECAT_ANDROID_KEY=goog_...       (clé publique de l'app Android)
   ```
   Redémarrez le serveur. Les clés publiques sont transmises à l'application par le serveur : inutile de recompiler pour les changer.

## 4. Préparer les projets natifs
Sur votre ordinateur, dans le dossier `estime-de-soi` :
```
npm install
npm run cap:sync        # copie public/ dans android/ et ios/
```
Relancez `npm run cap:sync` **après chaque modification** de `public/`.

## 5. Android (Google Play)
1. `npm run android` ouvre le projet dans Android Studio.
2. *Build › Generate Signed App Bundle › Android App Bundle*. Créez une **clé de signature**, conservez le fichier `.jks` et son mot de passe en lieu sûr : vous en aurez besoin pour chaque mise à jour.
3. Envoyez le fichier `.aab` dans Play Console (*Tests › Test interne*), puis en *Production* une fois testé.
4. Pour chaque nouvelle version, augmentez `versionCode` (et `versionName`) dans `android/app/build.gradle`.

## 6. iOS (App Store) — sur un Mac
1. `npm run ios` ouvre le projet dans Xcode.
2. *Signing & Capabilities* : choisissez votre équipe Apple, puis **+ Capability › In-App Purchase**. *Push Notifications* n'est pas nécessaire : les rappels sont des notifications locales.
3. Réglez *Version* et *Build*, puis *Product › Archive › Distribute App › App Store Connect*.
4. Testez les achats avec **TestFlight** et un compte *Sandbox* (App Store Connect › Utilisateurs › Sandbox).

## 7. Fiches des stores (à remplir)
- **Politique de confidentialité** : `https://votre-domaine.fr/confidentialite.html`. **Complétez d'abord les `[…]`** dans `public/confidentialite.html` et `public/cgu.html`.
- **Conditions d'utilisation (EULA)** : `https://votre-domaine.fr/cgu.html`. Apple l'exige pour un abonnement : ajoutez le lien dans la description de l'app.
- **Captures d'écran** : iPhone 6,9" (1320×2868) et 6,5", iPad si l'app est proposée sur iPad. Pour Android, téléphone au minimum.
- **Catégorie** : Santé et forme physique (Apple) / Santé et remise en forme (Google). **Âge** : 12+ / PEGI 12 (thèmes de santé mentale).
- **Apple – Confidentialité de l'app** : données collectées *liées à l'utilisateur* : adresse e-mail, nom, « Santé et forme physique » (humeurs, journal), achats. Aucune utilisée pour le suivi publicitaire.
- **Google – Sécurité des données** : mêmes données ; chiffrées en transit ; l'utilisateur peut demander leur suppression (dans l'app : Compte › Supprimer mon compte, et à l'adresse e-mail de contact).
- **Compte de démonstration pour les examinateurs** : créez un compte (e-mail + mot de passe) et donnez-le dans la section *Informations pour la vérification*, sinon l'app est refusée.

## Points vérifiés pour la validation
- Achat intégré uniquement dans l'app, sans lien ni mention vers le paiement web.
- Bouton **Restaurer mes achats** (page Premium et Compte).
- Mentions obligatoires sur l'abonnement : prix, durée, renouvellement automatique, résiliation, liens CGU et confidentialité.
- **Suppression du compte** directement dans l'app, avec un avertissement si un abonnement App Store / Google Play est encore actif.
- Rappel quotidien par notification locale, donc une fonction native en plus du contenu web (Apple refuse les simples « sites emballés », règle 4.2).
- Mention « ne remplace pas un suivi médical » et numéro d'urgence 3114.
- Pas de permission « alarme exacte » sur Android (réservée par Google aux réveils et agendas).
