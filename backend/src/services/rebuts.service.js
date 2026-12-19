// src/services/rebuts.service.js
const { withTransaction } = require('../config/db');
const { emitRealtimeEvent } = require('../config/socket');

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Décrémente un lot et enregistre le rebut avec motif 'PERIME' (conforme au schéma)
 * et l'auteur issu de la session authentifiée (effectue_par_id).
 */
async function effectuerRebutLot({ structureId, userId, payload }) {
  if (!structureId) {
    throw createHttpError(400, 'Identifiant de structure requis.');
  }
  if (!userId) {
    throw createHttpError(401, 'Session utilisateur absente pour le rebut.');
  }
  if (!payload || typeof payload !== 'object') {
    throw createHttpError(400, 'Les données du rebut sont manquantes.');
  }

  const { lot_id, quantite_rebutee, motif = 'PERIME', commentaire = null } = payload;

  if (!lot_id) {
    throw createHttpError(400, 'L’identifiant du lot est requis.');
  }

  const qteNum = Number(quantite_rebutee);
  if (Number.isNaN(qteNum) || qteNum <= 0) {
    throw createHttpError(400, 'La quantité à mettre au rebut doit être supérieure à 0.');
  }

  const motifClean = motif ? String(motif).trim().toUpperCase() : 'PERIME';
  if (motifClean !== 'PERIME') {
    throw createHttpError(400, 'Motif de rebut invalide : seul le motif PERIME est autorisé.');
  }

  const commentaireClean =
    commentaire !== undefined && commentaire !== null && String(commentaire).trim() !== ''
      ? String(commentaire).trim()
      : null;

  const result = await withTransaction(async (client) => {
    const { rows: lotRows } = await client.query(
      `SELECT id, produit_id, ville, date_peremption, quantite_restante, statut
       FROM lots_produits
       WHERE id = $1
         AND structure_id = $2
       FOR UPDATE`,
      [lot_id, structureId]
    );

    const lot = lotRows[0];
    if (!lot) {
      throw createHttpError(404, 'Lot introuvable pour cette structure.');
    }

    const stockRestant = Number(lot.quantite_restante || 0);
    if (stockRestant < qteNum) {
      throw createHttpError(
        400,
        `Quantité à mettre au rebut (${qteNum}) supérieure au stock restant du lot (${stockRestant}).`
      );
    }

    const nouvelleQuantite = Number((stockRestant - qteNum).toFixed(3));

    const { rows: updatedLotRows } = await client.query(
      `UPDATE lots_produits
       SET quantite_restante = $1,
           statut = CASE
             WHEN $1 <= 0 THEN 'PERIME'
             ELSE statut
           END
       WHERE id = $2
         AND structure_id = $3
       RETURNING *`,
      [nouvelleQuantite, lot.id, structureId]
    );

    const lotMisAJour = updatedLotRows[0];

    const { rows: rebutRows } = await client.query(
      `INSERT INTO rebuts_lots (
         structure_id,
         produit_id,
         lot_id,
         ville,
         effectue_par_id,
         motif,
         quantite_rebutee,
         commentaire
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        structureId,
        lot.produit_id,
        lot.id,
        lot.ville,
        userId,
        motifClean,
        qteNum,
        commentaireClean,
      ]
    );

    return {
      rebut: rebutRows[0],
      lot: lotMisAJour,
    };
  });

  emitRealtimeEvent('rebut:effectue', {
    structureId,
    ville: result.lot.ville,
    lotId: result.lot.id,
    produitId: result.lot.produit_id,
    effectueParId: userId,
  });

  emitRealtimeEvent('stock:mis_a_jour', {
    structureId,
    ville: result.lot.ville,
    produitId: result.lot.produit_id,
    lotId: result.lot.id,
    source: 'REBUT',
  });

  return result;
}

module.exports = {
  effectuerRebutLot,
};