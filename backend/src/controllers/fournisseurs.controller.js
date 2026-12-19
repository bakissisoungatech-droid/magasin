// src/controllers/fournisseurs.controller.js
const db = require('../config/db');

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

function nettoyerTexteOptionnel(val) {
  if (val === undefined || val === null) return null;
  const trimmed = String(val).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function notifierStockMisAJour(req, payload = {}) {
  const io = req.app && typeof req.app.get === 'function' ? req.app.get('io') : null;
  const structureId = normaliserUuid(req.structureId);
  if (io && structureId) {
    io.to(`structure:${structureId}`).emit('stock:updated', {
      structure_id: structureId,
      ts: Date.now(),
      ...payload,
    });
  }
}

async function listerFournisseurs(req, res, next) {
  try {
    const structureId = normaliserUuid(req.structureId);
    if (!structureId) {
      return res.status(200).json([]);
    }

    const inclureInactifs =
      String(req.query.inclure_inactifs || '').toLowerCase() === 'true' ||
      req.query.inclure_inactifs === '1';

    const { rows } = await db.query(
      `SELECT id, structure_id, nom, telephone, adresse, actif, cree_le
       FROM fournisseurs
       WHERE structure_id = $1::uuid
         AND ($2::boolean = TRUE OR actif = TRUE)
       ORDER BY actif DESC, nom ASC`,
      [structureId, inclureInactifs]
    );

    return res.status(200).json(rows);
  } catch (error) {
    return next(error);
  }
}

async function obtenirFournisseur(req, res, next) {
  try {
    const id = normaliserUuid(req.params.id);
    const structureId = normaliserUuid(req.structureId);

    if (!id || !structureId) {
      throw createHttpError(400, 'Identifiants fournisseur et structure requis.');
    }

    const { rows } = await db.query(
      `SELECT id, structure_id, nom, telephone, adresse, actif, cree_le
       FROM fournisseurs
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );

    if (rows.length === 0) {
      throw createHttpError(404, 'Fournisseur introuvable.');
    }

    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function creerFournisseur(req, res, next) {
  try {
    const structureId = normaliserUuid(req.structureId);
    if (!structureId) {
      throw createHttpError(400, 'Identifiant de structure requis.');
    }

    const nomClean = String(req.body?.nom || '').trim();
    if (!nomClean) {
      throw createHttpError(400, 'Le nom du fournisseur est requis.');
    }

    const telephoneClean = nettoyerTexteOptionnel(req.body?.telephone);
    const adresseClean = nettoyerTexteOptionnel(req.body?.adresse);

    const doublon = await db.query(
      `SELECT id, actif
       FROM fournisseurs
       WHERE structure_id = $1::uuid AND LOWER(TRIM(nom)) = LOWER(TRIM($2))
       LIMIT 1`,
      [structureId, nomClean]
    );

    if (doublon.rows.length > 0) {
      throw createHttpError(
        409,
        doublon.rows[0].actif
          ? 'Un fournisseur avec ce nom existe déjà dans cette structure.'
          : 'Un fournisseur archivé porte déjà ce nom ; réactivez-le ou modifiez-le.'
      );
    }

    const { rows } = await db.query(
      `INSERT INTO fournisseurs (structure_id, nom, telephone, adresse, actif)
       VALUES ($1::uuid, $2, $3, $4, TRUE)
       RETURNING id, structure_id, nom, telephone, adresse, actif, cree_le`,
      [structureId, nomClean, telephoneClean, adresseClean]
    );

    notifierStockMisAJour(req, { action: 'fournisseur_created', fournisseur_id: rows[0].id });
    return res.status(201).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function modifierFournisseur(req, res, next) {
  try {
    const id = normaliserUuid(req.params.id);
    const structureId = normaliserUuid(req.structureId);

    if (!id || !structureId) {
      throw createHttpError(400, 'Identifiants fournisseur et structure requis.');
    }

    const { nom, telephone, adresse, actif } = req.body || {};

    const existingRes = await db.query(
      `SELECT id, nom, telephone, adresse, actif
       FROM fournisseurs
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );

    if (existingRes.rows.length === 0) {
      throw createHttpError(404, 'Fournisseur introuvable.');
    }

    const courant = existingRes.rows[0];
    const nextNom = nom === undefined ? courant.nom : String(nom || '').trim();

    if (!nextNom) {
      throw createHttpError(400, 'Le nom du fournisseur ne peut pas être vide.');
    }

    const doublon = await db.query(
      `SELECT id
       FROM fournisseurs
       WHERE structure_id = $1::uuid
         AND LOWER(TRIM(nom)) = LOWER(TRIM($2))
         AND id <> $3::uuid
       LIMIT 1`,
      [structureId, nextNom, id]
    );

    if (doublon.rows.length > 0) {
      throw createHttpError(409, 'Un autre fournisseur porte déjà ce nom dans cette structure.');
    }

    const nextTelephone =
      telephone === undefined ? courant.telephone : nettoyerTexteOptionnel(telephone);
    const nextAdresse =
      adresse === undefined ? courant.adresse : nettoyerTexteOptionnel(adresse);
    const nextActif = typeof actif === 'boolean' ? actif : courant.actif;

    const { rows } = await db.query(
      `UPDATE fournisseurs
       SET nom = $1,
           telephone = $2,
           adresse = $3,
           actif = $4
       WHERE id = $5::uuid AND structure_id = $6::uuid
       RETURNING id, structure_id, nom, telephone, adresse, actif, cree_le`,
      [nextNom, nextTelephone, nextAdresse, nextActif, id, structureId]
    );

    notifierStockMisAJour(req, { action: 'fournisseur_updated', fournisseur_id: rows[0].id });
    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function supprimerFournisseur(req, res, next) {
  try {
    const id = normaliserUuid(req.params.id);
    const structureId = normaliserUuid(req.structureId);

    if (!id || !structureId) {
      throw createHttpError(400, 'Identifiants fournisseur et structure requis.');
    }

    const existingRes = await db.query(
      `SELECT id, nom, actif
       FROM fournisseurs
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );

    if (existingRes.rows.length === 0) {
      throw createHttpError(404, 'Fournisseur introuvable.');
    }

    const approRef = await db.query(
      `SELECT 1
       FROM approvisionnements
       WHERE fournisseur_id = $1::uuid AND structure_id = $2::uuid
       LIMIT 1`,
      [id, structureId]
    );

    if (approRef.rows.length > 0) {
      await db.query(
        `UPDATE fournisseurs
         SET actif = FALSE
         WHERE id = $1::uuid AND structure_id = $2::uuid`,
        [id, structureId]
      );
      notifierStockMisAJour(req, {
        action: 'fournisseur_archived',
        fournisseur_id: id,
      });
      return res.status(200).json({
        deleted: false,
        archived: true,
        id,
        message:
          'Fournisseur désactivé car il est déjà lié à des approvisionnements existants.',
      });
    }

    await db.query(
      `DELETE FROM fournisseurs WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );

    notifierStockMisAJour(req, { action: 'fournisseur_deleted', fournisseur_id: id });
    return res.status(200).json({ deleted: true, archived: false, id });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listerFournisseurs,
  obtenirFournisseur,
  creerFournisseur,
  modifierFournisseur,
  supprimerFournisseur,
};