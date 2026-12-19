// src/routes/appro.routes.js
const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const structureMiddleware = require('../middlewares/structure.middleware');
const { requireRoles } = require('../middlewares/role.middleware');
const {
  enregistrerAppro,
  listerApprovisionnements,
  obtenirApprovisionnement,
  modifierApprovisionnement,
  supprimerApprovisionnement,
  modifierLot,
  supprimerLot,
  listerExpirationTroisMois,
} = require('../controllers/appro.controller');

const ROLES_APPRO = ['PROPRIO', 'ADMIN', 'GESTIONNAIRE', 'APPROVISIONNEUR'];
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validerParamUuid(paramName = 'id') {
  return (req, res, next) => {
    const val = String(req.params[paramName] || '').trim();
    if (!UUID_REGEX.test(val)) {
      return res.status(400).json({ message: 'Identifiant UUID invalide.' });
    }
    return next();
  };
}

router.use(authMiddleware, structureMiddleware);

// Tableau pliable : lots expirant dans les 3 prochains mois
router.get(
  '/expiration-3-mois',
  requireRoles(...ROLES_APPRO),
  listerExpirationTroisMois
);

// Mutation directe sur un lot (uniquement si aucune vente n'a commencé)
router.put(
  '/lots/:lotId',
  requireRoles(...ROLES_APPRO),
  validerParamUuid('lotId'),
  modifierLot
);

router.delete(
  '/lots/:lotId',
  requireRoles(...ROLES_APPRO),
  validerParamUuid('lotId'),
  supprimerLot
);

// CRUD approvisionnements
router.get(
  '/',
  requireRoles(...ROLES_APPRO),
  listerApprovisionnements
);

router.get(
  '/:id',
  requireRoles(...ROLES_APPRO),
  validerParamUuid('id'),
  obtenirApprovisionnement
);

router.post(
  '/',
  requireRoles(...ROLES_APPRO),
  enregistrerAppro
);

router.put(
  '/:id',
  requireRoles(...ROLES_APPRO),
  validerParamUuid('id'),
  modifierApprovisionnement
);

router.patch(
  '/:id',
  requireRoles(...ROLES_APPRO),
  validerParamUuid('id'),
  modifierApprovisionnement
);

router.delete(
  '/:id',
  requireRoles(...ROLES_APPRO),
  validerParamUuid('id'),
  supprimerApprovisionnement
);

module.exports = router;