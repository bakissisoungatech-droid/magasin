const db = require('../config/db');
const { emitRealtimeEvent } = require('../config/socket');
const { createVenteSchema } = require('../validators/ventes.validator');
const { creerVente } = require('../services/ventes.service');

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

function verifierAccesVilleVente(req, venteVille) {
  const roleUpper = String(req.user?.role || '').trim().toUpperCase();
  if (req.user && roleUpper === 'VENDEUR') {
    const userVille = String(req.user.ville || '').trim().toLowerCase();
    const targetVille = String(venteVille || '').trim().toLowerCase();
    if (!userVille || userVille !== targetVille) {
      throw createHttpError(403, 'Accès refusé : cette vente appartient à une autre ville.');
    }
  }
}

async function enregistrerVente(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const parsed = createVenteSchema.parse(req.body);
    const vente = await creerVente({
      structureId,
      user: req.user,
      payload: parsed,
    });

    emitRealtimeEvent('stock:mis_a_jour', {
      structureId,
      ville: vente && vente.ville,
      action: 'vente_enregistree',
      venteId: vente && vente.id ? String(vente.id) : null,
    });

    return res.status(201).json(vente);
  } catch (error) {
    return next(error);
  }
}

async function listerVentes(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const params = [structureId];
    let sql = `
      SELECT
        v.id,
        v.structure_id,
        v.vendeur_id,
        u.nom AS vendeur_nom,
        v.ville,
        v.numero_ticket,
        v.date_vente,
        v.montant_brut,
        v.remise,
        v.montant_net,
        v.mode_paiement,
        v.statut
      FROM ventes v
      JOIN utilisateurs u ON u.id = v.vendeur_id
      WHERE v.structure_id = $1::uuid
    `;

    const roleUpper = String(req.user?.role || '').trim().toUpperCase();
    if (req.user && roleUpper === 'VENDEUR' && req.user.ville) {
      params.push(String(req.user.ville).trim());
      sql += ` AND LOWER(TRIM(v.ville)) = LOWER(TRIM($${params.length}::text))`;
    } else if (req.query?.ville && String(req.query.ville).trim()) {
      params.push(String(req.query.ville).trim());
      sql += ` AND LOWER(TRIM(v.ville)) = LOWER(TRIM($${params.length}::text))`;
    }

    sql += ` ORDER BY v.date_vente DESC LIMIT 100`;

    const { rows } = await db.query(sql, params);
    return res.status(200).json(rows);
  } catch (error) {
    return next(error);
  }
}

async function obtenirVente(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const venteId = exigerUuidValide(req.params.id, 'Identifiant de vente');

    const { rows } = await db.query(
      `SELECT
         v.id,
         v.structure_id,
         v.vendeur_id,
         u.nom AS vendeur_nom,
         v.ville,
         v.numero_ticket,
         v.date_vente,
         v.montant_brut,
         v.remise,
         v.montant_net,
         v.mode_paiement,
         v.statut
       FROM ventes v
       JOIN utilisateurs u ON u.id = v.vendeur_id
       WHERE v.id = $1::uuid AND v.structure_id = $2::uuid`,
      [venteId, structureId]
    );

    if (!rows[0]) {
      throw createHttpError(404, 'Vente introuvable dans cette structure.');
    }

    verifierAccesVilleVente(req, rows[0].ville);

    const lignesRes = await db.query(
      `SELECT
         lv.id,
         lv.vente_id,
         lv.produit_id,
         p.nom AS produit_nom,
         lv.lot_id,
         lv.quantite,
         CASE
           WHEN COALESCE(lv.quantite, 0) > 0 THEN lv.sous_total / lv.quantite
           ELSE 0
         END AS prix_unitaire,
         lv.sous_total
       FROM lignes_vente lv
       JOIN produits p ON p.id = lv.produit_id
       WHERE lv.vente_id = $1::uuid
       ORDER BY lv.id ASC`,
      [venteId]
    );

    return res.status(200).json({
      ...rows[0],
      lignes: lignesRes.rows,
    });
  } catch (error) {
    return next(error);
  }
}

async function modifierVente(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const venteId = exigerUuidValide(req.params.id, 'Identifiant de vente');
    const { mode_paiement, remise } = req.body || {};

    const existingRes = await db.query(
      `SELECT id, ville, montant_brut, remise, montant_net, mode_paiement, statut
       FROM ventes
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [venteId, structureId]
    );

    if (!existingRes.rows[0]) {
      throw createHttpError(404, 'Vente introuvable dans cette structure.');
    }

    const vente = existingRes.rows[0];
    verifierAccesVilleVente(req, vente.ville);

    if (String(vente.statut || '').toUpperCase() === 'ANNULEE') {
      throw createHttpError(409, 'Impossible de modifier une vente annulée.');
    }

    const nextModePaiement =
      mode_paiement === undefined
        ? vente.mode_paiement
        : String(mode_paiement || '').trim() || vente.mode_paiement;

    const nextRemise =
      remise === undefined ? Number(vente.remise || 0) : Number(remise);

    if (Number.isNaN(nextRemise) || nextRemise < 0) {
      throw createHttpError(400, 'La remise doit être un montant positif ou nul.');
    }

    const montantBrut = Number(vente.montant_brut || 0);
    if (nextRemise > montantBrut) {
      throw createHttpError(400, 'La remise ne peut pas dépasser le montant brut.');
    }

    const nextMontantNet = Math.max(0, montantBrut - nextRemise);

    const { rows } = await db.query(
      `UPDATE ventes
       SET mode_paiement = $1,
           remise = $2,
           montant_net = $3
       WHERE id = $4::uuid AND structure_id = $5::uuid
       RETURNING id, structure_id, vendeur_id, ville, numero_ticket, date_vente,
                 montant_brut, remise, montant_net, mode_paiement, statut`,
      [nextModePaiement, nextRemise, nextMontantNet, venteId, structureId]
    );

    emitRealtimeEvent('stock:mis_a_jour', {
      structureId,
      ville: rows[0].ville,
      action: 'vente_modifiee',
      venteId: String(rows[0].id),
    });

    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function annulerVente(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const venteId = exigerUuidValide(req.params.id, 'Identifiant de vente');

    const venteRes = await db.query(
      `SELECT id, ville, statut
       FROM ventes
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [venteId, structureId]
    );

    if (!venteRes.rows[0]) {
      throw createHttpError(404, 'Vente introuvable dans cette structure.');
    }

    const vente = venteRes.rows[0];
    verifierAccesVilleVente(req, vente.ville);

    if (String(vente.statut || '').toUpperCase() === 'ANNULEE') {
      throw createHttpError(409, 'Cette vente est déjà annulée.');
    }

    const lignesRes = await db.query(
      `SELECT id, lot_id, quantite
       FROM lignes_vente
       WHERE vente_id = $1::uuid`,
      [venteId]
    );

    for (const ligne of lignesRes.rows) {
      if (ligne.lot_id) {
        const lotId = exigerUuidValide(ligne.lot_id, 'Identifiant de lot');
        await db.query(
          `UPDATE lots_produits
           SET quantite_restante = COALESCE(quantite_restante, 0) + $1::numeric
           WHERE id = $2::uuid AND structure_id = $3::uuid`,
          [Number(ligne.quantite || 0), lotId, structureId]
        );
      }
    }

    const { rows } = await db.query(
      `UPDATE ventes
       SET statut = 'ANNULEE'
       WHERE id = $1::uuid AND structure_id = $2::uuid
       RETURNING id, structure_id, vendeur_id, ville, numero_ticket, date_vente,
                 montant_brut, remise, montant_net, mode_paiement, statut`,
      [venteId, structureId]
    );

    emitRealtimeEvent('stock:mis_a_jour', {
      structureId,
      ville: vente.ville,
      action: 'vente_annulee',
      venteId,
    });

    return res.status(200).json({
      cancelled: true,
      vente: rows[0],
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  enregistrerVente,
  listerVentes,
  obtenirVente,
  modifierVente,
  annulerVente,
};