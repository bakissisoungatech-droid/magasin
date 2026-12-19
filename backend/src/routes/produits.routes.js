// src/routes/produits.routes.js
const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const structureMiddleware = require('../middlewares/structure.middleware');
const { requireRoles } = require('../middlewares/role.middleware');
const {
  listerProduits,
  obtenirProduit,
  creerProduit,
  patchVisibiliteProduit,
  modifierProduit,
  supprimerProduit,
} = require('../controllers/produits.controller');

const ROLES_GESTION_PRODUITS = ['PROPRIO', 'ADMIN', 'GESTIONNAIRE', 'APPROVISIONNEUR'];

router.use(authMiddleware, structureMiddleware);

// Tous les rôles authentifiés peuvent lire les produits (filtrés selon le rôle/ville côté SQL)
router.get('/', listerProduits);

router.get('/:id', requireRoles(...ROLES_GESTION_PRODUITS), obtenirProduit);

router.post('/', requireRoles(...ROLES_GESTION_PRODUITS), creerProduit);

// PATCH pour autoriser ou bloquer la vente du produit sans le retirer de la gestion de stock
router.patch(
  '/:id/visibilite',
  requireRoles(...ROLES_GESTION_PRODUITS),
  patchVisibiliteProduit
);

router.patch('/:id', requireRoles(...ROLES_GESTION_PRODUITS), modifierProduit);

router.put('/:id', requireRoles(...ROLES_GESTION_PRODUITS), modifierProduit);

router.delete('/:id', requireRoles(...ROLES_GESTION_PRODUITS), supprimerProduit);

module.exports = router;