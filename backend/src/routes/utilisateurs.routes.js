// src/routes/utilisateurs.routes.js
const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const structureMiddleware = require('../middlewares/structure.middleware');
const { requireRoles } = require('../middlewares/role.middleware');
const {
  listerUtilisateurs,
  obtenirUtilisateur,
  creerUtilisateur,
  modifierUtilisateur,
  supprimerUtilisateur,
} = require('../controllers/utilisateurs.controller');

router.use(authMiddleware, structureMiddleware, requireRoles('PROPRIO', 'ADMIN'));

router.get('/', listerUtilisateurs);
router.get('/:id', obtenirUtilisateur);
router.post('/', creerUtilisateur);
router.put('/:id', modifierUtilisateur);
router.patch('/:id', modifierUtilisateur);
router.delete('/:id', supprimerUtilisateur);

module.exports = router;