// src/services/ventes.service.js
const { withTransaction } = require('../config/db');
const { emitRealtimeEvent } = require('../config/socket');

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function genererNumeroTicket() {
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `TKT-${stamp}-${rand}`;
}

/**
 * Enregistre une vente dans la ville du vendeur (ou ville ciblée pour ADMIN/PROPRIO)
 * en consommant automatiquement les lots non périmés (FEFO) via la fonction PostgreSQL.
 */
async function creerVente({ structureId, user, payload }) {
  if (!structureId) {
    throw createHttpError(400, 'Identifiant de structure requis.');
  }
  if (!user || !user.id) {
    throw createHttpError(401, 'Session utilisateur absente pour effectuer la vente.');
  }
  if (!payload || typeof payload !== 'object') {
    throw createHttpError(400, 'Les données de la vente sont manquantes.');
  }

  if (!Array.isArray(payload.lignes) || payload.lignes.length === 0) {
    throw createHttpError(400, 'La vente doit contenir au moins une ligne de produit.');
  }

  for (const ligne of payload.lignes) {
    const qte = Number(ligne?.quantite);
    if (!ligne?.produit_id || Number.isNaN(qte) || qte <= 0) {
      throw createHttpError(
        400,
        'Chaque ligne de vente doit contenir un produit valide et une quantité supérieure à 0.'
      );
    }
  }

  const remiseNum = Number(payload.remise ?? 0);
  if (Number.isNaN(remiseNum) || remiseNum < 0) {
    throw createHttpError(400, 'La remise doit être un montant positif ou nul.');
  }

  const modePaiement = payload.mode_paiement
    ? String(payload.mode_paiement).trim().toUpperCase()
    : 'ESPECES';

  const roleUpper = String(user?.role || '').trim().toUpperCase();

  const villeCible =
    roleUpper === 'VENDEUR'
      ? user.ville
      : payload.ville || user.ville;

  if (!villeCible || !String(villeCible).trim()) {
    throw createHttpError(
      400,
      'Aucune ville n’est associée à votre session pour effectuer cette vente.'
    );
  }

  const numeroTicket = payload.numero_ticket
    ? String(payload.numero_ticket).trim()
    : genererNumeroTicket();

  const lignesNormalisees = payload.lignes.map((ligne) => ({
    produit_id: ligne.produit_id,
    quantite: Number(ligne.quantite),
  }));

  const venteRecord = await withTransaction(async (client) => {
    const { rows: villeRows } = await client.query(
      `SELECT nom
       FROM villes_structures
       WHERE structure_id = $1
         AND LOWER(TRIM(nom)) = LOWER(TRIM($2))
         AND actif = TRUE`,
      [structureId, String(villeCible).trim()]
    );

    if (!villeRows[0]) {
      throw createHttpError(
        400,
        `La ville "${villeCible}" n'est pas active pour cette structure.`
      );
    }

    const villeCanonique = villeRows[0].nom;

    const { rows: fnRows } = await client.query(
      `SELECT enregistrer_vente_fefo(
         $1::UUID,
         $2::UUID,
         $3::VARCHAR,
         $4::VARCHAR,
         $5::VARCHAR,
         $6::NUMERIC,
         $7::JSONB
       ) AS vente_id`,
      [
        structureId,
        user.id,
        villeCanonique,
        numeroTicket,
        modePaiement,
        remiseNum,
        JSON.stringify(lignesNormalisees),
      ]
    );

    const venteId = fnRows[0]?.vente_id;
    if (!venteId) {
      throw createHttpError(
        500,
        'La fonction d’enregistrement de vente n’a retourné aucun identifiant.'
      );
    }

    const { rows: venteRows } = await client.query(
      `SELECT *
       FROM ventes
       WHERE id = $1`,
      [venteId]
    );

    if (!venteRows[0]) {
      throw createHttpError(404, 'Vente introuvable après enregistrement.');
    }

    return venteRows[0];
  });

  emitRealtimeEvent('vente:creee', {
    structureId,
    ville: venteRecord.ville,
    venteId: venteRecord.id,
    vendeurId: user.id,
    montantNet: venteRecord.montant_net,
  });

  emitRealtimeEvent('stock:mis_a_jour', {
    structureId,
    ville: venteRecord.ville,
    source: 'VENTE',
  });

  return venteRecord;
}

module.exports = {
  creerVente,
};