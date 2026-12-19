// src/routes/fournisseurs.routes.js
const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const structureMiddleware = require('../middlewares/structure.middleware');
const { requireRoles } = require('../middlewares/role.middleware');
const {
  listerFournisseurs,
  obtenirFournisseur,
  creerFournisseur,
  modifierFournisseur,
  supprimerFournisseur,
} = require('../controllers/fournisseurs.controller');

const ROLES_FOURNISSEURS = ['PROPRIO', 'ADMIN', 'GESTIONNAIRE', 'APPROVISIONNEUR'];

router.use(authMiddleware, structureMiddleware);

router.get('/', requireRoles(...ROLES_FOURNISSEURS), listerFournisseurs);
router.get('/:id', requireRoles(...ROLES_FOURNISSEURS), obtenirFournisseur);
router.post('/', requireRoles(...ROLES_FOURNISSEURS), creerFournisseur);
router.put('/:id', requireRoles(...ROLES_FOURNISSEURS), modifierFournisseur);
router.patch('/:id', requireRoles(...ROLES_FOURNISSEURS), modifierFournisseur);
router.delete('/:id', requireRoles(...ROLES_FOURNISSEURS), supprimerFournisseur);

module.exports = router;