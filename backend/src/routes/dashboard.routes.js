const express = require('express');
const router = express.Router();
const { obtenirDashboard } = require('../controllers/dashboard.controller');

router.get('/', obtenirDashboard);

module.exports = router;