// src/routes/structures.routes.js
const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const structureMiddleware = require('../middlewares/structure.middleware');
const { requireRoles } = require('../middlewares/role.middleware');
const {
  listerStructures,
  obtenirStructure,
  creerStructure,
  modifierStructure,
  supprimerStructure,
  listerVilles,
  ajouterVille,
  modifierVille,
  supprimerVille,
} = require('../controllers/structures.controller');

router.use(authMiddleware);

// PROPRIO : gestion multi-structures
router.get('/', requireRoles('PROPRIO'), listerStructures);
router.post('/', requireRoles('PROPRIO'), creerStructure);

// Villes de la structure active (avant /:structureId)
router.get('/villes', structureMiddleware, listerVilles);
router.post(
  '/villes',
  structureMiddleware,
  requireRoles('PROPRIO', 'ADMIN', 'GESTIONNAIRE'),
  ajouterVille
);
router.patch(
  '/villes/:villeId',
  structureMiddleware,
  requireRoles('PROPRIO', 'ADMIN', 'GESTIONNAIRE'),
  modifierVille
);
router.put(
  '/villes/:villeId',
  structureMiddleware,
  requireRoles('PROPRIO', 'ADMIN', 'GESTIONNAIRE'),
  modifierVille
);
router.delete(
  '/villes/:villeId',
  structureMiddleware,
  requireRoles('PROPRIO', 'ADMIN', 'GESTIONNAIRE'),
  supprimerVille
);

// Lecture, modification et suppression d'une structure
router.get(
  '/:structureId',
  structureMiddleware,
  requireRoles('PROPRIO', 'ADMIN', 'GESTIONNAIRE'),
  obtenirStructure
);
router.patch(
  '/:structureId',
  structureMiddleware,
  requireRoles('PROPRIO', 'ADMIN'),
  modifierStructure
);
router.put(
  '/:structureId',
  structureMiddleware,
  requireRoles('PROPRIO', 'ADMIN'),
  modifierStructure
);
router.delete(
  '/:structureId',
  structureMiddleware,
  requireRoles('PROPRIO'),
  supprimerStructure
);

module.exports = router;