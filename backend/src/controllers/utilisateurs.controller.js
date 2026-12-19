// src/controllers/utilisateurs.controller.js
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { emitRealtimeEvent } = require('../config/socket');

const ROLES_VALIDES = ['PROPRIO', 'ADMIN', 'GESTIONNAIRE', 'APPROVISIONNEUR', 'VENDEUR'];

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

function notifierUtilisateur(structureId, action, utilisateurId) {
  if (typeof emitRealtimeEvent === 'function' && structureId) {
    emitRealtimeEvent('utilisateur:mis_a_jour', {
      structureId: String(structureId),
      action,
      utilisateurId: utilisateurId ? String(utilisateurId) : null,
      ts: Date.now(),
    });
  }
}

async function listerUtilisateurs(req, res, next) {
  try {
    const structureId = normaliserUuid(req.structureId);
    if (!structureId) {
      return res.status(200).json([]);
    }

    const inclureInactifs =
      String(req.query.inclure_inactifs || '').toLowerCase() === 'true' ||
      req.query.inclure_inactifs === '1';

    const params = [structureId];
    let sql = `SELECT id, structure_id, nom, role, ville, actif, cree_le
               FROM utilisateurs
               WHERE structure_id = $1::uuid`;

    if (!inclureInactifs) {
      sql += ` AND actif = TRUE`;
    }

    sql += ` ORDER BY cree_le DESC`;

    const { rows } = await db.query(sql, params);
    return res.status(200).json(rows);
  } catch (error) {
    return next(error);
  }
}

async function obtenirUtilisateur(req, res, next) {
  try {
    const id = normaliserUuid(req.params.id);
    const structureId = normaliserUuid(req.structureId);

    if (!id || !structureId) {
      throw createHttpError(400, 'Identifiants utilisateur et structure requis.');
    }

    const { rows } = await db.query(
      `SELECT id, structure_id, nom, role, ville, actif, cree_le
       FROM utilisateurs
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );

    if (!rows[0]) {
      throw createHttpError(404, 'Utilisateur introuvable dans cette structure.');
    }

    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function creerUtilisateur(req, res, next) {
  try {
    const { nom, mot_de_passe, role, ville = null, structure_id } = req.body || {};
    const roleClean = normaliserRole(role);
    const acteurRole = normaliserRole(req.user?.role);

    if (!nom || !String(nom).trim() || !mot_de_passe || !roleClean) {
      throw createHttpError(400, 'Nom, mot de passe et rôle sont requis.');
    }

    if (!ROLES_VALIDES.includes(roleClean)) {
      throw createHttpError(400, 'Rôle utilisateur invalide.');
    }

    if (roleClean === 'PROPRIO' && acteurRole !== 'PROPRIO') {
      throw createHttpError(403, 'Seul un PROPRIO peut créer un compte PROPRIO.');
    }

    const nomClean = String(nom).trim();
    const villeClean = ville && String(ville).trim() ? String(ville).trim() : null;
    const targetStructureId =
      roleClean === 'PROPRIO' && acteurRole === 'PROPRIO'
        ? normaliserUuid(structure_id) || normaliserUuid(req.structureId) || null
        : normaliserUuid(req.structureId);

    if (!targetStructureId) {
      throw createHttpError(400, 'Identifiant de structure requis.');
    }

    const doublon = await db.query(
      `SELECT id
       FROM utilisateurs
       WHERE structure_id = $1::uuid AND LOWER(TRIM(nom)) = LOWER(TRIM($2))
       LIMIT 1`,
      [targetStructureId, nomClean]
    );

    if (doublon.rows.length > 0) {
      throw createHttpError(409, 'Un utilisateur avec ce nom existe déjà dans cette structure.');
    }

    const hash = await bcrypt.hash(String(mot_de_passe), 10);

    const { rows } = await db.query(
      `INSERT INTO utilisateurs (structure_id, nom, mot_de_passe, role, ville, actif)
       VALUES ($1::uuid, $2, $3, $4, $5, TRUE)
       RETURNING id, structure_id, nom, role, ville, actif, cree_le`,
      [targetStructureId, nomClean, hash, roleClean, villeClean]
    );

    notifierUtilisateur(targetStructureId, 'created', rows[0].id);
    return res.status(201).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function modifierUtilisateur(req, res, next) {
  try {
    const id = normaliserUuid(req.params.id);
    const structureId = normaliserUuid(req.structureId);
    const acteurRole = normaliserRole(req.user?.role);

    if (!id || !structureId) {
      throw createHttpError(400, 'Identifiants utilisateur et structure requis.');
    }

    const { nom, mot_de_passe, role, ville, actif } = req.body || {};

    const existingRes = await db.query(
      `SELECT id, structure_id, nom, role, ville, actif
       FROM utilisateurs
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );

    if (!existingRes.rows[0]) {
      throw createHttpError(404, 'Utilisateur introuvable dans cette structure.');
    }

    const courant = existingRes.rows[0];
    const courantRole = normaliserRole(courant.role);

    if (courantRole === 'PROPRIO' && acteurRole !== 'PROPRIO') {
      throw createHttpError(403, 'Seul un PROPRIO peut modifier un compte PROPRIO.');
    }

    const nextRole = role === undefined ? courantRole : normaliserRole(role);
    if (!ROLES_VALIDES.includes(nextRole)) {
      throw createHttpError(400, 'Rôle utilisateur invalide.');
    }
    if (nextRole === 'PROPRIO' && acteurRole !== 'PROPRIO') {
      throw createHttpError(403, 'Seul un PROPRIO peut attribuer le rôle PROPRIO.');
    }

    const nextNom = nom === undefined ? courant.nom : String(nom || '').trim();
    if (!nextNom) {
      throw createHttpError(400, 'Le nom de l’utilisateur ne peut pas être vide.');
    }

    const doublon = await db.query(
      `SELECT id
       FROM utilisateurs
       WHERE structure_id = $1::uuid
         AND LOWER(TRIM(nom)) = LOWER(TRIM($2))
         AND id <> $3::uuid
       LIMIT 1`,
      [structureId, nextNom, id]
    );

    if (doublon.rows.length > 0) {
      throw createHttpError(409, 'Un autre utilisateur porte déjà ce nom dans cette structure.');
    }

    const nextVille =
      ville === undefined
        ? courant.ville
        : ville && String(ville).trim()
          ? String(ville).trim()
          : null;
    const nextActif = typeof actif === 'boolean' ? actif : courant.actif;
    const nextHash = mot_de_passe ? await bcrypt.hash(String(mot_de_passe), 10) : null;

    const { rows } = await db.query(
      `UPDATE utilisateurs
       SET nom = $1,
           mot_de_passe = COALESCE($2, mot_de_passe),
           role = $3,
           ville = $4,
           actif = $5
       WHERE id = $6::uuid AND structure_id = $7::uuid
       RETURNING id, structure_id, nom, role, ville, actif, cree_le`,
      [nextNom, nextHash, nextRole, nextVille, nextActif, id, structureId]
    );

    notifierUtilisateur(structureId, 'updated', rows[0].id);
    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function supprimerUtilisateur(req, res, next) {
  try {
    const id = normaliserUuid(req.params.id);
    const structureId = normaliserUuid(req.structureId);
    const acteurId = normaliserUuid(req.user?.id);
    const acteurRole = normaliserRole(req.user?.role);

    if (!id || !structureId) {
      throw createHttpError(400, 'Identifiants utilisateur et structure requis.');
    }

    if (acteurId && acteurId === id) {
      throw createHttpError(400, 'Vous ne pouvez pas supprimer votre propre compte.');
    }

    const existingRes = await db.query(
      `SELECT id, role, actif
       FROM utilisateurs
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );

    if (!existingRes.rows[0]) {
      throw createHttpError(404, 'Utilisateur introuvable dans cette structure.');
    }

    if (normaliserRole(existingRes.rows[0].role) === 'PROPRIO' && acteurRole !== 'PROPRIO') {
      throw createHttpError(403, 'Seul un PROPRIO peut supprimer un compte PROPRIO.');
    }

    const refRes = await db.query(
      `SELECT
         EXISTS (SELECT 1 FROM ventes WHERE vendeur_id = $1::uuid AND structure_id = $2::uuid) AS has_ventes,
         EXISTS (SELECT 1 FROM approvisionnements WHERE approvisionneur_id = $1::uuid AND structure_id = $2::uuid) AS has_appros,
         EXISTS (SELECT 1 FROM rebuts_lots WHERE effectue_par_id = $1::uuid AND structure_id = $2::uuid) AS has_rebuts`,
      [id, structureId]
    );

    const refs = refRes.rows[0] || {};
    if (refs.has_ventes || refs.has_appros || refs.has_rebuts) {
      await db.query(
        `UPDATE utilisateurs
         SET actif = FALSE
         WHERE id = $1::uuid AND structure_id = $2::uuid`,
        [id, structureId]
      );
      notifierUtilisateur(structureId, 'archived', id);
      return res.status(200).json({
        deleted: false,
        archived: true,
        id,
        message: 'Utilisateur désactivé car il est lié à des opérations enregistrées.',
      });
    }

    await db.query(
      `DELETE FROM utilisateurs WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );

    notifierUtilisateur(structureId, 'deleted', id);
    return res.status(200).json({
      deleted: true,
      archived: false,
      id,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listerUtilisateurs,
  obtenirUtilisateur,
  creerUtilisateur,
  modifierUtilisateur,
  supprimerUtilisateur,
};