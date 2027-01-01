# Gestion du cabinet

Logiciel de gestion pour ostéopathe, sans abonnement ni serveur : agenda, dossiers patients, séances avec schéma corporel, factures et avoirs, recettes et dépenses, courriers.

- **Données** : stockées dans le navigateur de l'appareil, chiffrées (AES-256). Rien n'est envoyé sur internet. Ne jamais déposer de sauvegarde ni d'export de patients dans ce dépôt.
- **Navigateur** : Chrome ou Edge, toujours le même. Effacer les données du navigateur efface les dossiers.
- **Sauvegarde** : Réglages → Télécharger une sauvegarde, au moins une fois par semaine, sur un support séparé ; ou sauvegarde automatique dans un dossier choisi (Chrome, Edge).
- **Doctolib** : pas de synchronisation ; import d'un export .ics ou .csv depuis Agenda.
- **Mot de passe perdu** : seul le code de secours permet de rouvrir les dossiers.
- **Deux ordinateurs, à tour de rôle** : la clé USB choisie dans Réglages contient `transfert.cabinet`, repris automatiquement à l'ouverture sur l'autre ordinateur. Installer le second avec « Restaurer une sauvegarde ». Pas d'utilisation simultanée.

Modifier `app.js` ou `app.css`, puis lancer `node gestion/build.mjs` pour régénérer `index.html`.

« Rester connecté » garde la clé de déchiffrement (non exportable) dans le navigateur jusqu'au verrouillage ou à l'expiration. Le mot de passe n'est jamais enregistré. Une session expirée est effacée à l'ouverture suivante.
