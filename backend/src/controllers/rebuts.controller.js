// src/controllers/rebuts.controller.js
const db = require('../config/db');
const { emitRealtimeEvent } = require('../config/socket');
const { createRebutSchema } = require('../validators/rebuts.validator');

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

function estUuidValide(val) {
  const clean = normaliserUuid(val);
  return Boolean(clean && UUID_REGEX.test(clean));
}

function exigerUuidValide(val, label = 'Identifiant') {
  const clean = normaliserUuid(val);
  if (!clean || !UUID_REGEX.test(clean)) {
    throw createHttpError(400, `${label} invalide.`);
  }
  return clean;
}

function extraireCandidatLotId(raw = {}) {
  const candidats = [
    raw.lot_id,
    raw.lotId,
    raw.lot_uuid,
    raw.lotUuid,
    raw.id,
    raw.lot?.id,
  ];
  for (const val of candidats) {
    if (estUuidValide(val)) {
      return normaliserUuid(val);
    }
  }
  return null;
}

async function resoudreLotPourRebut(structureId, raw = {}) {
  const lotId = extraireCandidatLotId(raw);

  if (lotId) {
    const lotRes = await db.query(
      `SELECT id, structure_id, produit_id, ville, quantite_restante, date_peremption, statut
       FROM lots_produits
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [lotId, structureId]
    );
    if (lotRes.rows[0]) {
      return lotRes.rows[0];
    }
  }

  const produitId = [raw.produit_id, raw.produitId, raw.lot?.produit_id].find(estUuidValide);
  const ville = String(raw.ville || raw.lot?.ville || '').trim();
  const datePeremption = raw.date_peremption || raw.lot?.date_peremption || null;

  if (produitId) {
    const params = [structureId, normaliserUuid(produitId)];
    let sql = `
      SELECT id, structure_id, produit_id, ville, quantite_restante, date_peremption, statut
      FROM lots_produits
      WHERE structure_id = $1::uuid
        AND produit_id = $2::uuid
        AND COALESCE(quantite_restante, 0) > 0
    `;

    if (ville) {
      params.push(ville);
      sql += ` AND LOWER(TRIM(ville)) = LOWER(TRIM($${params.length}::text))`;
    }

    if (datePeremption) {
      params.push(String(datePeremption).slice(0, 10));
      sql += ` AND date_peremption::date = $${params.length}::date`;
    }

    sql += ` ORDER BY date_peremption ASC NULLS LAST, date_enregistrement ASC LIMIT 1`;

    const fallbackRes = await db.query(sql, params);
    if (fallbackRes.rows[0]) {
      return fallbackRes.rows[0];
    }
  }

  throw createHttpError(400, 'Identifiant de lot invalide.');
}

async function creerRebut(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const userId = exigerUuidValide(req.user?.id, 'Identifiant utilisateur');

    const raw = req.body || {};
    const lot = await resoudreLotPourRebut(structureId, raw);

    if (createRebutSchema && typeof createRebutSchema.safeParse === 'function') {
      createRebutSchema.safeParse({
        lot_id: lot.id,
        quantite_rebutee: Number(raw.quantite_rebutee ?? raw.quantite ?? lot.quantite_restante ?? 0),
        motif: 'PERIME',
        commentaire: raw.commentaire ?? null,
      });
    }

    const resteActuel = Number(lot.quantite_restante || 0);
    if (resteActuel <= 0) {
      throw createHttpError(409, 'Ce lot est déjà vide ou rebuté.');
    }

    const quantiteDemandee = Number(raw.quantite_rebutee ?? raw.quantite ?? resteActuel);
    const quantiteRebutee =
      Number.isFinite(quantiteDemandee) && quantiteDemandee > 0
        ? Math.min(quantiteDemandee, resteActuel)
        : resteActuel;

    const commentaire =
      raw.commentaire !== undefined && raw.commentaire !== null
        ? String(raw.commentaire).trim() || null
        : 'Mise au rebut / vidage lot expiré ou proche expiration';

    const insertRes = await db.query(
      `INSERT INTO rebuts_lots (
         structure_id,
         produit_id,
         lot_id,
         ville,
         effectue_par_id,
         motif,
         quantite_rebutee,
         date_rebut,
         commentaire
       )
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, 'PERIME', $6::numeric, NOW(), $7)
       RETURNING *`,
      [
        structureId,
        lot.produit_id,
        lot.id,
        lot.ville,
        userId,
        quantiteRebutee,
        commentaire,
      ]
    );

    const lotMajRes = await db.query(
      `UPDATE lots_produits
       SET quantite_restante = 0,
           statut = 'PERIME'
       WHERE id = $1::uuid AND structure_id = $2::uuid
       RETURNING *`,
      [lot.id, structureId]
    );

    const rebutCree = insertRes.rows[0];

    emitRealtimeEvent('stock:mis_a_jour', {
      structureId,
      ville: lot.ville,
      action: 'rebut_cree',
      rebutId: String(rebutCree.id),
      lotId: String(lot.id),
    });

    return res.status(201).json({
      ...rebutCree,
      lot: lotMajRes.rows[0],
    });
  } catch (error) {
    return next(error);
  }
}

async function listerRebuts(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const { ville, produit_id } = req.query || {};

    const params = [structureId];
    const conditions = ['r.structure_id = $1::uuid'];

    if (ville && String(ville).trim()) {
      params.push(String(ville).trim());
      conditions.push(`LOWER(TRIM(r.ville)) = LOWER(TRIM($${params.length}::text))`);
    }

    if (produit_id !== undefined && produit_id !== null && String(produit_id).trim() !== '') {
      const produitUuid = exigerUuidValide(produit_id, 'Identifiant de produit');
      params.push(produitUuid);
      conditions.push(`r.produit_id = $${params.length}::uuid`);
    }

    const { rows } = await db.query(
      `SELECT
         r.id,
         r.structure_id,
         r.produit_id,
         p.nom AS produit_nom,
         r.lot_id,
         r.ville,
         r.effectue_par_id,
         u.nom AS effectue_par_nom,
         r.motif,
         r.quantite_rebutee,
         r.date_rebut,
         r.commentaire
       FROM rebuts_lots r
       JOIN produits p ON p.id = r.produit_id
       JOIN utilisateurs u ON u.id = r.effectue_par_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY r.date_rebut DESC
       LIMIT 200`,
      params
    );

    return res.status(200).json(rows);
  } catch (error) {
    return next(error);
  }
}

async function obtenirRebut(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const rebutId = exigerUuidValide(req.params.id, 'Identifiant de rebut');

    const { rows } = await db.query(
      `SELECT
         r.id,
         r.structure_id,
         r.produit_id,
         p.nom AS produit_nom,
         r.lot_id,
         l.date_peremption,
         l.quantite_restante AS lot_quantite_restante,
         l.statut AS lot_statut,
         r.ville,
         r.effectue_par_id,
         u.nom AS effectue_par_nom,
         r.motif,
         r.quantite_rebutee,
         r.date_rebut,
         r.commentaire
       FROM rebuts_lots r
       JOIN produits p ON p.id = r.produit_id
       LEFT JOIN lots_produits l ON l.id = r.lot_id
       JOIN utilisateurs u ON u.id = r.effectue_par_id
       WHERE r.id = $1::uuid AND r.structure_id = $2::uuid`,
      [rebutId, structureId]
    );

    if (!rows[0]) {
      throw createHttpError(404, 'Rebut introuvable dans cette structure.');
    }

    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  creerRebut,
  listerRebuts,
  obtenirRebut,
};