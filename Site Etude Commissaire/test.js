require('dotenv').config();
const { Client } = require('pg');

const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false } // pour ce test
});

client.connect()
  .then(() => console.log('Connexion OK'))
  .catch(e => console.log('Erreur :', e.message))
  .finally(() => client.end());