// src/routes/auth.routes.js
const express = require('express');
const router = express.Router();
const {
  loginStructure,
  loginUtilisateur,
  logoutUtilisateur,
} = require('../controllers/auth.controller');

router.post('/structure', loginStructure);
router.post('/utilisateur', loginUtilisateur);
router.post('/logout', logoutUtilisateur);

module.exports = router;