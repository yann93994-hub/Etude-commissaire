# Site de l'Étude – chat en direct + rendez-vous

## Ce qui a changé
- Le chat du site ne renvoie plus vers WhatsApp : le visiteur écrit directement sur le site (nom + téléphone au départ).
- Le personnel de l'Étude répond depuis **/admin** (une vraie personne, pas d'IA).
- Bouton « Prendre rendez-vous » : calendrier avec jours disponibles / complets / indisponibles.
  - Arrivée entre 7h00 et 18h30 (réglable), **10 personnes maximum par jour** (demandes en attente + confirmées).
  - Jour complet → la demande est placée automatiquement le jour ouvré suivant, et le visiteur est prévenu.
  - Une seule demande en cours par numéro de téléphone (anti-abus).
- Circuit : le visiteur demande → le personnel voit la demande → il informe le commissaire → après son OK, il clique « Confirmer » et choisit l'heure → le visiteur reçoit « Votre rendez-vous est fixé pour le … à … » dans le chat.
- Dans /admin → « Agenda & jours » : liste des personnes par jour, et bouton « Marquer indisponible » (absence du commissaire, jour férié). Les personnes déjà inscrites ce jour-là sont reportées au jour suivant et prévenues.

## Lancer en local
    ADMIN_PASSWORD=votre_mot_de_passe node server.js
Puis ouvrir http://localhost:3000 (site) et http://localhost:3000/admin (personnel). Node.js 18+ requis, aucune installation de paquets.

## Mise en ligne
Netlify/GitHub Pages ne conviennent plus (il faut un serveur). Utiliser un hébergeur Node : Render, Railway, un VPS…
- Commande de démarrage : `npm start`
- Variables : `ADMIN_PASSWORD` (obligatoire, à changer), `DATA_DIR` (dossier des données), `OPEN_FROM` / `OPEN_TO` (horaires d'arrivée, défaut `07:00` / `18:30`, format HH:MM), `OPEN_DAYS` (jours ouverts, défaut `1,2,3,4,5` = lundi–vendredi), `DAILY_CAPACITY` (défaut 10)
- **Important** : les données (messages, rendez-vous) sont dans `DATA_DIR/db.json`. Il faut un disque persistant (ex. disque Render payant ou VPS), sinon elles sont perdues à chaque redémarrage.
