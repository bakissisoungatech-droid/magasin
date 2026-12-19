// src/routes/rebuts.routes.js
const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const structureMiddleware = require('../middlewares/structure.middleware');
const { requireRoles } = require('../middlewares/role.middleware');
const {
  creerRebut,
  listerRebuts,
  obtenirRebut,
} = require('../controllers/rebuts.controller');

const ROLES_REBUTS = ['PROPRIO', 'ADMIN', 'GESTIONNAIRE', 'APPROVISIONNEUR'];

router.use(
  authMiddleware,
  structureMiddleware,
  requireRoles(...ROLES_REBUTS)
);

router.get('/', listerRebuts);
router.get('/:id', obtenirRebut);
router.post('/', creerRebut);


module.exports = router;