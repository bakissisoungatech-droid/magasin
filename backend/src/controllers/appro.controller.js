// src/controllers/appro.controller.js
const db = require('../config/db');
const { createApproSchema } = require('../validators/appro.validator');
const { creerApprovisionnement } = require('../services/appro.service');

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

function exigerUuidValide(val, label = 'Identifiant') {
  const clean = normaliserUuid(val);
  if (!clean || !UUID_REGEX.test(clean)) {
    throw createHttpError(400, `${label} invalide.`);
  }
  return clean;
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

async function produitOuLotADesVentes(structureId, produitId, lotId = null) {
  const lotUuid = lotId ? exigerUuidValide(lotId, 'Identifiant de lot') : null;
  const { rows } = await db.query(
    `SELECT EXISTS (
       SELECT 1
       FROM lignes_vente lv
       JOIN ventes v ON v.id = lv.vente_id
       WHERE v.structure_id = $1::uuid
         AND lv.produit_id = $2::uuid
         AND ($3::uuid IS NULL OR lv.lot_id = $3::uuid)
     ) AS has_sales`,
    [structureId, produitId, lotUuid]
  );
  return Boolean(rows[0] && rows[0].has_sales);
}

async function enregistrerAppro(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const approvisionneurId = exigerUuidValide(
      req.user?.id,
      'Identifiant approvisionneur'
    );
    const parsed = createApproSchema.parse(req.body);

    const data = await creerApprovisionnement({
      structureId,
      approvisionneurId,
      payload: parsed,
    });

    notifierStockMisAJour(req, {
      action: 'appro_created',
      approvisionnement_id: data && data.id ? String(data.id) : null,
    });
    return res.status(201).json(data);
  } catch (error) {
    return next(error);
  }
}

async function listerApprovisionnements(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');

    const { rows } = await db.query(
      `SELECT
         a.id,
         a.structure_id,
         a.approvisionneur_id,
         u.nom AS approvisionneur_nom,
         a.fournisseur_id,
         f.nom AS fournisseur_nom,
         a.reference_bon,
         a.date_enregistrement,
         a.montant_total,
         a.statut,
         a.observation
       FROM approvisionnements a
       JOIN utilisateurs u ON u.id = a.approvisionneur_id
       LEFT JOIN fournisseurs f ON f.id = a.fournisseur_id
       WHERE a.structure_id = $1::uuid
       ORDER BY a.date_enregistrement DESC
       LIMIT 100`,
      [structureId]
    );

    return res.status(200).json(rows);
  } catch (error) {
    return next(error);
  }
}

async function obtenirApprovisionnement(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const id = exigerUuidValide(req.params.id, 'Identifiant d’approvisionnement');

    const { rows } = await db.query(
      `SELECT
         a.id,
         a.structure_id,
         a.approvisionneur_id,
         u.nom AS approvisionneur_nom,
         a.fournisseur_id,
         f.nom AS fournisseur_nom,
         a.reference_bon,
         a.date_enregistrement,
         a.montant_total,
         a.statut,
         a.observation
       FROM approvisionnements a
       JOIN utilisateurs u ON u.id = a.approvisionneur_id
       LEFT JOIN fournisseurs f ON f.id = a.fournisseur_id
       WHERE a.id = $1::uuid AND a.structure_id = $2::uuid`,
      [id, structureId]
    );

    if (rows.length === 0) {
      throw createHttpError(404, 'Approvisionnement introuvable.');
    }

    const lotsRes = await db.query(
      `SELECT
         l.id,
         l.produit_id,
         p.nom AS produit_nom,
         l.ville,
         l.quantite_initiale,
         l.quantite_restante,
         l.prix_vente,
         l.date_peremption
       FROM lots_produits l
       JOIN produits p ON p.id = l.produit_id
       WHERE l.approvisionnement_id = $1::uuid AND l.structure_id = $2::uuid
       ORDER BY l.id ASC`,
      [id, structureId]
    );

    return res.status(200).json({
      ...rows[0],
      lots: lotsRes.rows,
    });
  } catch (error) {
    return next(error);
  }
}

async function modifierApprovisionnement(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const id = exigerUuidValide(req.params.id, 'Identifiant d’approvisionnement');
    const { fournisseur_id, reference_bon, statut, observation } = req.body || {};

    const existingRes = await db.query(
      `SELECT id, fournisseur_id, reference_bon, statut, observation
       FROM approvisionnements
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );

    if (existingRes.rows.length === 0) {
      throw createHttpError(404, 'Approvisionnement introuvable.');
    }

    const courant = existingRes.rows[0];
    const nextFournisseurId =
      fournisseur_id === undefined
        ? courant.fournisseur_id
        : fournisseur_id
          ? exigerUuidValide(fournisseur_id, 'Identifiant fournisseur')
          : null;
    const nextReferenceBon =
      reference_bon === undefined
        ? courant.reference_bon
        : String(reference_bon || '').trim() || null;
    const nextStatut = statut === undefined ? courant.statut : statut;
    const nextObservation =
      observation === undefined
        ? courant.observation
        : String(observation || '').trim() || null;

    const updatedRes = await db.query(
      `UPDATE approvisionnements
       SET fournisseur_id = $1::uuid,
           reference_bon = $2,
           statut = $3,
           observation = $4
       WHERE id = $5::uuid AND structure_id = $6::uuid
       RETURNING id, structure_id, approvisionneur_id, fournisseur_id, reference_bon,
                 date_enregistrement, montant_total, statut, observation`,
      [nextFournisseurId, nextReferenceBon, nextStatut, nextObservation, id, structureId]
    );

    notifierStockMisAJour(req, { action: 'appro_updated', approvisionnement_id: id });
    return res.status(200).json(updatedRes.rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function supprimerApprovisionnement(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const id = exigerUuidValide(req.params.id, 'Identifiant d’approvisionnement');

    const approRes = await db.query(
      `SELECT id FROM approvisionnements WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );

    if (approRes.rows.length === 0) {
      throw createHttpError(404, 'Approvisionnement introuvable.');
    }

    const lotsRes = await db.query(
      `SELECT id, produit_id, quantite_initiale, quantite_restante
       FROM lots_produits
       WHERE approvisionnement_id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );

    for (const lot of lotsRes.rows) {
      const hasSales = await produitOuLotADesVentes(
        structureId,
        lot.produit_id,
        lot.id
      );
      if (hasSales || Number(lot.quantite_restante) < Number(lot.quantite_initiale)) {
        throw createHttpError(
          409,
          'Suppression impossible : des ventes ont déjà commencé sur un lot de cet approvisionnement.'
        );
      }
    }

    await db.query(
      `DELETE FROM lots_produits WHERE approvisionnement_id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );
    await db.query(
      `DELETE FROM approvisionnements WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [id, structureId]
    );

    notifierStockMisAJour(req, { action: 'appro_deleted', approvisionnement_id: id });
    return res.status(200).json({ deleted: true, id });
  } catch (error) {
    return next(error);
  }
}

async function modifierLot(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const idCible = exigerUuidValide(
      req.params.lotId || req.params.id,
      'Identifiant de lot'
    );
    const { quantite, date_peremption, ville } = req.body || {};

    const lotRes = await db.query(
      `SELECT id, produit_id, ville, quantite_initiale, quantite_restante, date_peremption
       FROM lots_produits
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [idCible, structureId]
    );

    if (lotRes.rows.length === 0) {
      throw createHttpError(404, 'Lot introuvable.');
    }

    const lot = lotRes.rows[0];
    const hasSales = await produitOuLotADesVentes(structureId, lot.produit_id);

    if (hasSales || Number(lot.quantite_restante) < Number(lot.quantite_initiale)) {
      throw createHttpError(
        409,
        'Modification impossible : la vente a déjà commencé pour ce produit.'
      );
    }

    const nextQuantite =
      quantite !== undefined && quantite !== null && quantite !== ''
        ? Number(quantite)
        : Number(lot.quantite_initiale);

    if (!(nextQuantite > 0)) {
      throw createHttpError(400, 'La quantité doit être supérieure à 0.');
    }

    const nextVille =
      ville === undefined ? lot.ville : String(ville || '').trim() || lot.ville;
    const nextDatePeremption =
      date_peremption === undefined ? lot.date_peremption : date_peremption || null;

    const updatedRes = await db.query(
      `UPDATE lots_produits
       SET ville = $1,
           quantite_initiale = $2,
           quantite_restante = $2,
           date_peremption = $3
       WHERE id = $4::uuid AND structure_id = $5::uuid
       RETURNING *`,
      [nextVille, nextQuantite, nextDatePeremption, idCible, structureId]
    );

    notifierStockMisAJour(req, { action: 'lot_updated', lot_id: idCible });
    return res.status(200).json(updatedRes.rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function supprimerLot(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const idCible = exigerUuidValide(
      req.params.lotId || req.params.id,
      'Identifiant de lot'
    );

    const lotRes = await db.query(
      `SELECT id, produit_id, quantite_initiale, quantite_restante
       FROM lots_produits
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [idCible, structureId]
    );

    if (lotRes.rows.length === 0) {
      throw createHttpError(404, 'Lot introuvable.');
    }

    const lot = lotRes.rows[0];
    const hasSales = await produitOuLotADesVentes(structureId, lot.produit_id);

    if (hasSales || Number(lot.quantite_restante) < Number(lot.quantite_initiale)) {
      throw createHttpError(
        409,
        'Suppression impossible : la vente a déjà commencé pour ce produit.'
      );
    }

    await db.query(
      `DELETE FROM lots_produits WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [idCible, structureId]
    );

    notifierStockMisAJour(req, { action: 'lot_deleted', lot_id: idCible });
    return res.status(200).json({ deleted: true, id: idCible });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/approvisionnements/expiration-3-mois
 * Alimente le tableau pliable des lots expirant dans les 3 mois.
 */
async function listerExpirationTroisMois(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');

    const { rows } = await db.query(
      `SELECT
         v.*,
         (v.date_peremption::date - CURRENT_DATE) AS jours_restants,
         CASE
           WHEN COALESCE(v.quantite_restante, 0) <= 0 THEN 'PERIME'
           WHEN v.date_peremption IS NOT NULL AND v.date_peremption::date < CURRENT_DATE THEN 'PERIME'
           WHEN v.date_peremption IS NOT NULL AND v.date_peremption::date = CURRENT_DATE THEN 'EXPIRE_AUJOURD_HUI'
           ELSE 'ALERTE_3_MOIS'
         END AS etat_expiration
       FROM vue_lots_expiration_3_mois v
       WHERE v.structure_id = $1::uuid
         AND COALESCE(v.quantite_restante, 0) > 0
       ORDER BY v.date_peremption ASC`,
      [structureId]
    );
    return res.status(200).json(rows);
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  enregistrerAppro,
  listerApprovisionnements,
  obtenirApprovisionnement,
  modifierApprovisionnement,
  supprimerApprovisionnement,
  modifierLot,
  supprimerLot,
  listerExpirationTroisMois,
};