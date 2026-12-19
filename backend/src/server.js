// src/server.js
const http = require('http');
require('dotenv').config();
const app = require('./app');
const db = require('./config/db');
const { initSocket } = require('./config/socket');

const PORT = process.env.PORT || 5000;
const httpServer = http.createServer(app);

// Initialisation de Socket.IO sur le serveur HTTP
initSocket(httpServer);

async function startServer() {
  try {
    await db.query('SELECT 1');
    console.log('Connexion PostgreSQL établie avec succès.');

    httpServer.listen(PORT, () => {
      console.log(`Serveur démarré sur http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Impossible de démarrer le serveur (erreur PostgreSQL) :', error);
    process.exit(1);
  }
}

startServer();