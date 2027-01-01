# Gestion du cabinet

Logiciel de gestion pour ostéopathe, sans abonnement ni serveur : agenda, dossiers patients, séances avec schéma corporel, factures et avoirs, recettes et dépenses, courriers.

- **Données** : stockées dans le navigateur de l'appareil, chiffrées (AES-256). Rien n'est envoyé sur internet. Ne jamais déposer de sauvegarde ni d'export de patients dans ce dépôt.
- **Navigateur** : Chrome ou Edge, toujours le même. Effacer les données du navigateur efface les dossiers.
- **Sauvegarde** : Réglages → Télécharger une sauvegarde, au moins une fois par semaine, sur un support séparé ; ou sauvegarde automatique dans un dossier choisi (Chrome, Edge). Un dossier par ordinateur.
- **Doctolib** : pas de synchronisation ; import d'un export .ics ou .csv depuis Agenda.
- **Mot de passe perdu** : seul le code de secours permet de rouvrir les dossiers.
- **Plusieurs appareils** : pas de synchronisation ; transférer une sauvegarde remplace tout sur l'autre appareil.

Modifier `app.js` ou `app.css`, puis lancer `node gestion/build.mjs` pour régénérer `index.html`.
