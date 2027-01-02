# Version 2 : nouveau style + assistant IA
- Lancer : ADMIN_PASSWORD=... GROQ_API_KEY=... node server.js (Node 18+, aucun paquet à installer)
- Sans GROQ_API_KEY, le chat reste 100 % humain.
- Réglages facultatifs : GROQ_MODEL (défaut openai/gpt-oss-120b), AI_DAILY_MAX (défaut 200)
- La clé se met dans les variables d'environnement de Render, jamais sur GitHub.
- Les données sont dans data/db.json (perdues à chaque redémarrage sur Render gratuit).
