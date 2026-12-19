// src/controllers/auth.controller.js
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { loginStructureSchema, loginUserSchema } = require('../validators/auth.validator');

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function normaliserUuid(val) {
  if (val === undefined || val === null) return null;
  const clean = String(val).trim();
  return clean.length > 0 ? clean : null;
}

function normaliserRole(role) {
  return String(role || '').trim().toUpperCase();
}

function verifierStructureActive(structure) {
  if (!structure) {
    throw createHttpError(404, 'Structure introuvable.');
  }
  const statutClean = String(structure.statut || '').trim().toUpperCase();
  if (statutClean !== 'ACTIF') {
    throw createHttpError(403, `Structure ${statutClean.toLowerCase()}.`);
  }
  if (structure.date_expiration) {
    const today = new Date().toISOString().slice(0, 10);
    const exp = new Date(structure.date_expiration).toISOString().slice(0, 10);
    if (exp < today) {
      throw createHttpError(403, 'La date d’expiration de la structure est dépassée.');
    }
  }
}

/**
 * POST /api/auth/structure
 * Authentifie la structure (persistée ensuite dans localStorage côté React).
 */
async function loginStructure(req, res, next) {
  try {
    const parsed = loginStructureSchema.parse(req.body);

    const { rows } = await db.query(
      `SELECT id, nom, adresse, telephone, mdp, logo, date_expiration, pays, ville, statut
       FROM structures
       WHERE LOWER(TRIM(nom)) = LOWER(TRIM($1))`,
      [parsed.nom]
    );

    const structure = rows[0];
    if (!structure) {
      throw createHttpError(401, 'Structure introuvable ou identifiants invalides.');
    }

    const mdpValide = await bcrypt.compare(parsed.mdp, structure.mdp);
    if (!mdpValide) {
      throw createHttpError(401, 'Mot de passe de structure incorrect.');
    }

    verifierStructureActive(structure);

    return res.status(200).json({
      message: 'Structure connectée.',
      structure: {
        id: structure.id,
        nom: structure.nom,
        adresse: structure.adresse,
        telephone: structure.telephone,
        logo: structure.logo,
        date_expiration: structure.date_expiration,
        pays: structure.pays,
        ville: structure.ville,
        statut: structure.statut,
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/auth/utilisateur
 * Authentifie l'utilisateur (stocké dans sessionStorage côté React + JWT).
 */
async function loginUtilisateur(req, res, next) {
  try {
    if (!process.env.JWT_SECRET) {
      throw createHttpError(500, 'Configuration JWT_SECRET manquante sur le serveur.');
    }

    const parsed = loginUserSchema.parse(req.body);
    const rawStructureId = req.headers['x-structure-id'] || parsed.structure_id || null;
    const structureContextId = normaliserUuid(rawStructureId);

    const { rows } = await db.query(
      `SELECT id, structure_id, nom, mot_de_passe, role, ville, actif
       FROM utilisateurs
       WHERE LOWER(TRIM(nom)) = LOWER(TRIM($1))
         AND actif = TRUE`,
      [parsed.nom]
    );

    if (rows.length === 0) {
      throw createHttpError(401, 'Utilisateur introuvable ou inactif.');
    }

    const utilisateur =
      (structureContextId !== null &&
        rows.find(
          (u) => normaliserUuid(u.structure_id) === structureContextId
        )) ||
      rows.find((u) => normaliserRole(u.role) === 'PROPRIO') ||
      rows[0];

    const mdpValide = await bcrypt.compare(parsed.mot_de_passe, utilisateur.mot_de_passe);
    if (!mdpValide) {
      throw createHttpError(401, 'Mot de passe utilisateur incorrect.');
    }

    const roleClean = normaliserRole(utilisateur.role);
    const userStructureId = normaliserUuid(utilisateur.structure_id);

    if (
      roleClean !== 'PROPRIO' &&
      structureContextId !== null &&
      userStructureId !== structureContextId
    ) {
      throw createHttpError(
        403,
        'Cet utilisateur n’appartient pas à la structure sélectionnée sur ce poste.'
      );
    }

    if (roleClean !== 'PROPRIO' && userStructureId) {
      const structRes = await db.query(
        `SELECT id, statut, date_expiration FROM structures WHERE id = $1`,
        [userStructureId]
      );
      verifierStructureActive(structRes.rows[0]);
    }

    const payloadJwt = {
      id: utilisateur.id,
      structure_id: userStructureId,
      nom: utilisateur.nom,
      role: roleClean,
      ville: utilisateur.ville,
    };

    const token = jwt.sign(payloadJwt, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '12h',
    });

    return res.status(200).json({
      message: 'Connexion utilisateur réussie.',
      token,
      utilisateur: {
        id: utilisateur.id,
        structure_id: userStructureId,
        nom: utilisateur.nom,
        role: roleClean,
        ville: utilisateur.ville,
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/auth/logout
 * Clôture proprement la session côté API (le client vide sessionStorage).
 */
async function logoutUtilisateur(req, res, next) {
  try {
    return res.status(200).json({
      message: 'Déconnexion réussie.',
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  loginStructure,
  loginUtilisateur,
  logoutUtilisateur,
};