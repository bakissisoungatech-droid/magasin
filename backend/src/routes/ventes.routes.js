// src/routes/ventes.routes.js
const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const structureMiddleware = require('../middlewares/structure.middleware');
const { requireRoles } = require('../middlewares/role.middleware');
const {
  enregistrerVente,
  listerVentes,
  obtenirVente,
  modifierVente,
  annulerVente,
} = require('../controllers/ventes.controller');

const ROLES_VENTES = ['PROPRIO', 'ADMIN', 'GESTIONNAIRE', 'VENDEUR'];

router.use(authMiddleware, structureMiddleware);

router.get('/', requireRoles(...ROLES_VENTES), listerVentes);
router.get('/:id', requireRoles(...ROLES_VENTES), obtenirVente);
router.post('/', requireRoles(...ROLES_VENTES), enregistrerVente);
router.put('/:id', requireRoles(...ROLES_VENTES), modifierVente);
router.patch('/:id', requireRoles(...ROLES_VENTES), modifierVente);
router.delete('/:id', requireRoles(...ROLES_VENTES), annulerVente);

module.exports = router;