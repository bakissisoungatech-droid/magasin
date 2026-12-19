// src/middlewares/structure.middleware.js
const db = require('../config/db');

function normaliserStructureId(val) {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return Number.isNaN(num) ? String(val).trim() : num;
}

async function structureMiddleware(req, res, next) {
  try {
    const structureId = normaliserStructureId(req.structureId);

    if (structureId === null) {
      return res.status(400).json({
        message: 'Aucune structure active sélectionnée dans le navigateur.',
      });
    }

    const { rows } = await db.query(
      `SELECT id, nom, statut, date_expiration, ville, pays
       FROM structures
       WHERE id = $1`,
      [structureId]
    );

    const structure = rows[0];
    if (!structure) {
      return res.status(404).json({
        message: 'Structure introuvable.',
      });
    }

    req.structureId = structure.id;

    // Le PROPRIO conserve l'accès même si la structure est expirée ou suspendue
    if (req.user?.role !== 'PROPRIO') {
      const statutClean = String(structure.statut || 'INACTIF').trim().toUpperCase();

      if (statutClean !== 'ACTIF') {
        return res.status(403).json({
          message: `Structure ${statutClean.toLowerCase()}. Contactez l’administrateur ou le propriétaire.`,
        });
      }

      if (structure.date_expiration) {
        const today = new Date().toISOString().slice(0, 10);
        const expiration = new Date(structure.date_expiration)
          .toISOString()
          .slice(0, 10);

        if (expiration < today) {
          return res.status(403).json({
            message: 'L’abonnement de cette structure a expiré.',
          });
        }
      }
    }

    req.structure = structure;
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = structureMiddleware;