// src/routes/tarifs.routes.js
const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const structureMiddleware = require('../middlewares/structure.middleware');
const { requireRoles } = require('../middlewares/role.middleware');
const {
  listerTarifs,
  obtenirTarif,
  upsertTarifsMultiVilles,
  modifierTarif,
  supprimerTarif,
} = require('../controllers/tarifs.controller');

const ROLES_TARIFS = ['PROPRIO', 'ADMIN', 'GESTIONNAIRE', 'APPROVISIONNEUR'];

router.use(
  authMiddleware,
  structureMiddleware,
  requireRoles(...ROLES_TARIFS)
);

router.get('/', listerTarifs);
router.get('/:id', obtenirTarif);

router.put('/multi-villes', upsertTarifsMultiVilles);
router.post('/multi-villes', upsertTarifsMultiVilles);

router.put('/:id', modifierTarif);
router.patch('/:id', modifierTarif);
router.delete('/:id', supprimerTarif);

module.exports = router;