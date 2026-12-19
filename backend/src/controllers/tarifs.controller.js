// src/controllers/tarifs.controller.js
const db = require('../config/db');
const { withTransaction } = require('../config/db');
const { emitRealtimeEvent } = require('../config/socket');
const { upsertTarifsMultiVillesSchema } = require('../validators/tarifs.validator');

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

async function verifierProduitStructure(clientOrDb, produitId, structureId) {
  const { rows } = await clientOrDb.query(
    `SELECT id, nom
     FROM produits
     WHERE id = $1::uuid AND structure_id = $2::uuid`,
    [produitId, structureId]
  );
  if (!rows[0]) {
    throw createHttpError(404, 'Produit introuvable dans cette structure.');
  }
  return rows[0];
}

async function listerTarifs(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const { produit_id, ville } = req.query || {};

    const params = [structureId];
    const conditions = ['t.structure_id = $1::uuid'];

    if (produit_id !== undefined && produit_id !== null && String(produit_id).trim() !== '') {
      const produitUuid = exigerUuidValide(produit_id, 'Identifiant de produit');
      params.push(produitUuid);
      conditions.push(`t.produit_id = $${params.length}::uuid`);
    }

    if (ville && String(ville).trim()) {
      params.push(String(ville).trim());
      conditions.push(`LOWER(TRIM(t.ville)) = LOWER(TRIM($${params.length}::text))`);
    }

    const { rows } = await db.query(
      `SELECT
         t.id,
         t.structure_id,
         t.produit_id,
         p.nom AS produit_nom,
         t.ville,
         t.prix_vente,
         t.mis_a_jour_par_id,
         u.nom AS mis_a_jour_par_nom,
         t.mis_a_jour_le
       FROM tarifs_produits_ville t
       JOIN produits p ON p.id = t.produit_id AND p.structure_id = t.structure_id
       LEFT JOIN utilisateurs u ON u.id = t.mis_a_jour_par_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY p.nom ASC, t.ville ASC`,
      params
    );

    return res.status(200).json(rows);
  } catch (error) {
    return next(error);
  }
}

async function obtenirTarif(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const tarifId = exigerUuidValide(req.params.id, 'Identifiant de tarif');

    const { rows } = await db.query(
      `SELECT
         t.id,
         t.structure_id,
         t.produit_id,
         p.nom AS produit_nom,
         t.ville,
         t.prix_vente,
         t.mis_a_jour_par_id,
         t.mis_a_jour_le
       FROM tarifs_produits_ville t
       JOIN produits p ON p.id = t.produit_id AND p.structure_id = t.structure_id
       WHERE t.id = $1::uuid AND t.structure_id = $2::uuid`,
      [tarifId, structureId]
    );

    if (!rows[0]) {
      throw createHttpError(404, 'Tarif introuvable dans cette structure.');
    }

    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function upsertTarifsMultiVilles(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const userId = normaliserUuid(req.user?.id);
    const parsed = upsertTarifsMultiVillesSchema.parse(req.body);
    const produitId = exigerUuidValide(parsed.produit_id, 'Identifiant de produit');

    const saved = await withTransaction(async (client) => {
      await verifierProduitStructure(client, produitId, structureId);

      const results = [];
      for (const item of parsed.tarifs || []) {
        const villeClean = String(item.ville || '').trim();
        if (!villeClean) {
          throw createHttpError(400, 'Le nom de la ville est requis pour chaque tarif.');
        }

        const prixNum = Number(item.prix_vente);
        if (Number.isNaN(prixNum) || prixNum < 0) {
          throw createHttpError(400, 'Le prix de vente doit être un nombre positif ou nul.');
        }

        const existant = await client.query(
          `SELECT id
           FROM tarifs_produits_ville
           WHERE structure_id = $1::uuid
             AND produit_id = $2::uuid
             AND LOWER(TRIM(ville)) = LOWER(TRIM($3::text))
           LIMIT 1`,
          [structureId, produitId, villeClean]
        );

        let rowRes;
        if (existant.rows[0]) {
          rowRes = await client.query(
            `UPDATE tarifs_produits_ville
             SET ville = $1,
                 prix_vente = $2,
                 mis_a_jour_par_id = $3::uuid,
                 mis_a_jour_le = NOW()
             WHERE id = $4::uuid AND structure_id = $5::uuid
             RETURNING *`,
            [villeClean, prixNum, userId, existant.rows[0].id, structureId]
          );
        } else {
          rowRes = await client.query(
            `INSERT INTO tarifs_produits_ville (
               structure_id, produit_id, ville, prix_vente, mis_a_jour_par_id, mis_a_jour_le
             )
             VALUES ($1::uuid, $2::uuid, $3, $4, $5::uuid, NOW())
             RETURNING *`,
            [structureId, produitId, villeClean, prixNum, userId]
          );
        }

        results.push(rowRes.rows[0]);
      }
      return results;
    });

    for (const tarif of saved) {
      emitRealtimeEvent('tarif:mis_a_jour', {
        structureId,
        ville: tarif.ville,
        produitId: String(tarif.produit_id),
        prix_vente: tarif.prix_vente,
      });
    }

    return res.status(200).json(saved);
  } catch (error) {
    return next(error);
  }
}

async function modifierTarif(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const tarifId = exigerUuidValide(req.params.id, 'Identifiant de tarif');
    const userId = normaliserUuid(req.user?.id);
    const { prix_vente, ville } = req.body || {};

    const existingRes = await db.query(
      `SELECT id, produit_id, ville, prix_vente
       FROM tarifs_produits_ville
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [tarifId, structureId]
    );

    if (!existingRes.rows[0]) {
      throw createHttpError(404, 'Tarif introuvable dans cette structure.');
    }

    const courant = existingRes.rows[0];
    const nextVille = ville === undefined ? courant.ville : String(ville || '').trim();
    if (!nextVille) {
      throw createHttpError(400, 'La ville ne peut pas être vide.');
    }

    const doublon = await db.query(
      `SELECT id
       FROM tarifs_produits_ville
       WHERE structure_id = $1::uuid
         AND produit_id = $2::uuid
         AND LOWER(TRIM(ville)) = LOWER(TRIM($3::text))
         AND id <> $4::uuid
       LIMIT 1`,
      [structureId, courant.produit_id, nextVille, tarifId]
    );

    if (doublon.rows.length > 0) {
      throw createHttpError(409, 'Un tarif existe déjà pour ce produit dans cette ville.');
    }

    const nextPrix = prix_vente === undefined ? Number(courant.prix_vente) : Number(prix_vente);
    if (Number.isNaN(nextPrix) || nextPrix < 0) {
      throw createHttpError(400, 'Le prix de vente doit être un nombre positif ou nul.');
    }

    const { rows } = await db.query(
      `UPDATE tarifs_produits_ville
       SET ville = $1,
           prix_vente = $2,
           mis_a_jour_par_id = $3::uuid,
           mis_a_jour_le = NOW()
       WHERE id = $4::uuid AND structure_id = $5::uuid
       RETURNING *`,
      [nextVille, nextPrix, userId, tarifId, structureId]
    );

    emitRealtimeEvent('tarif:mis_a_jour', {
      structureId,
      ville: rows[0].ville,
      produitId: String(rows[0].produit_id),
      prix_vente: rows[0].prix_vente,
    });

    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function supprimerTarif(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const tarifId = exigerUuidValide(req.params.id, 'Identifiant de tarif');

    const { rows } = await db.query(
      `DELETE FROM tarifs_produits_ville
       WHERE id = $1::uuid AND structure_id = $2::uuid
       RETURNING id, produit_id, ville`,
      [tarifId, structureId]
    );

    if (!rows[0]) {
      throw createHttpError(404, 'Tarif introuvable dans cette structure.');
    }

    emitRealtimeEvent('tarif:mis_a_jour', {
      structureId,
      ville: rows[0].ville,
      produitId: String(rows[0].produit_id),
      deleted: true,
    });

    return res.status(200).json({
      deleted: true,
      id: tarifId,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listerTarifs,
  obtenirTarif,
  upsertTarifsMultiVilles,
  modifierTarif,
  supprimerTarif,
};