// src/middlewares/auth.middleware.js
const jwt = require('jsonwebtoken');
const db = require('../config/db');

function normaliserId(val) {
  if (val === undefined || val === null) return null;
  const str = String(val).trim();
  return str.length > 0 ? str : null;
}

async function authMiddleware(req, res, next) {
  try {
    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        message: 'Configuration JWT_SECRET manquante sur le serveur.',
      });
    }

    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const token = match ? match[1].trim() : null;

    if (!token) {
      return res.status(401).json({
        message: 'Session utilisateur absente. Veuillez vous reconnecter.',
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const { rows } = await db.query(
      `SELECT id, structure_id, nom, role, ville, actif
       FROM utilisateurs
       WHERE id = $1`,
      [decoded.id]
    );

    const utilisateur = rows[0];
    if (!utilisateur || !utilisateur.actif) {
      return res.status(401).json({
        message: 'Compte utilisateur introuvable ou désactivé.',
      });
    }

    const roleNormalise = String(utilisateur.role || '').trim().toUpperCase();

    req.user = {
      id: normaliserId(utilisateur.id),
      structure_id: normaliserId(utilisateur.structure_id),
      nom: utilisateur.nom,
      role: roleNormalise,
      ville: utilisateur.ville,
    };

    const rawContextStructureId =
      req.headers['x-structure-id'] ||
      req.body?.structure_id ||
      req.params?.structureId ||
      null;
    const contextStructureId = normaliserId(rawContextStructureId);

    if (req.user.role === 'PROPRIO') {
      req.structureId = contextStructureId ?? req.user.structure_id ?? null;
    } else {
      if (
        contextStructureId !== null &&
        req.user.structure_id !== null &&
        contextStructureId !== req.user.structure_id
      ) {
        return res.status(403).json({
          message: 'Accès refusé : la structure active ne correspond pas à votre compte.',
        });
      }

      req.structureId = req.user.structure_id;

      if (req.structureId !== null) {
        const structRes = await db.query(
          `SELECT id, statut, date_expiration
           FROM structures
           WHERE id = $1`,
          [req.structureId]
        );
        const structure = structRes.rows[0];
        const statutNormalise = String(structure?.statut || '').trim().toUpperCase();

        if (!structure || statutNormalise !== 'ACTIF') {
          return res.status(403).json({
            message: 'Structure inactive ou suspendue.',
          });
        }

        if (structure.date_expiration) {
          const today = new Date().toISOString().slice(0, 10);
          const exp = new Date(structure.date_expiration).toISOString().slice(0, 10);
          if (exp < today) {
            return res.status(403).json({
              message: 'La date d’expiration de la structure est dépassée.',
            });
          }
        }
      }
    }

    return next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        message: 'Session expirée. Veuillez vous reconnecter.',
      });
    }
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        message: 'Jeton de session invalide.',
      });
    }
    return next(error);
  }
}

module.exports = authMiddleware;