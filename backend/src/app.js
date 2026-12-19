// src/app.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const routes = require('./routes');
const errorMiddleware = require('./middlewares/error.middleware');

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true,
  })
);
app.use(express.json({ limit: '2mb' }));

// Route de vérification rapide de l'API
app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'stock-vente-api' });
});

app.use('/api', routes);

// Route non trouvée (404)
app.use((req, res) => {
  res.status(404).json({ message: 'Route introuvable.' });
});

// Gestion centralisée des erreurs
app.use(errorMiddleware);

app.use((err, req, res, next) => {
  console.error('[API ERROR]', {
    method: req.method,
    url: req.originalUrl,
    code: err.code,
    message: err.message,
    stack: err.stack,
  });
  const status = err.statusCode || err.status || 500;
  return res.status(status).json({
    message: err.message || 'Erreur interne du serveur.',
    code: err.code || undefined,
  });
});

app.use((err, req, res, next) => {
  console.error('[PUT /api/structures ERROR]', {
    code: err.code,
    message: err.message,
    detail: err.detail,
    stack: err.stack,
  });
  const status = err.statusCode || err.status || 500;
  return res.status(status).json({
    message: err.message || 'Erreur interne du serveur.',
    code: err.code || undefined,
  });
});

module.exports = app;