// src/routes/index.js
const express = require('express');
const router = express.Router();

router.get('/health', (req, res) => {
  return res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

router.use('/auth', require('./auth.routes'));
router.use('/structures', require('./structures.routes'));
router.use('/utilisateurs', require('./utilisateurs.routes'));
router.use('/fournisseurs', require('./fournisseurs.routes'));
router.use('/produits', require('./produits.routes'));
router.use('/tarifs', require('./tarifs.routes'));
router.use('/approvisionnements', require('./appro.routes'));
router.use('/ventes', require('./ventes.routes'));
router.use('/rebuts', require('./rebuts.routes'));

router.use((req, res) => {
  return res.status(404).json({
    message: `Route introuvable : ${req.method} ${req.originalUrl}`,
  });
});

module.exports = router;