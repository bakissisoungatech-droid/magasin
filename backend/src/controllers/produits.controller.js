// src/controllers/produits.controller.js
const db = require('../config/db');
const { emitRealtimeEvent } = require('../config/socket');
const {
  createProduitSchema,
  updateProduitSchema,
  patchVisibiliteSchema,
} = require('../validators/produits.validator');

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

function verifierSessionEtStructure(req, res) {
  if (!req.user || !req.user.id) {
    res.status(401).json({
      message: 'Session utilisateur absente. Veuillez vous reconnecter.',
    });
    return false;
  }

  const structureId = normaliserUuid(req.structureId);
  if (!structureId) {
    res.status(400).json({
      message: 'Aucune structure active sélectionnée.',
    });
    return false;
  }

  return true;
}

async function listerProduits(req, res, next) {
  try {
    if (!verifierSessionEtStructure(req, res)) return;

    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const roleUpper = String(req.user.role || '').trim().toUpperCase();

    if (roleUpper === 'VENDEUR') {
      const villeUser = String(req.user.ville || '').trim();
      const { rows } = await db.query(
        `SELECT produit_id AS id, structure_id, ville, designation AS nom, prix_vente, quantite_vendable
         FROM vue_stock_vendeur_ville
         WHERE structure_id = $1::uuid
           AND ($2::text = '' OR LOWER(TRIM(ville)) = LOWER(TRIM($2::text)))
         ORDER BY designation ASC`,
        [structureId, villeUser]
      );
      return res.status(200).json(rows);
    }

    const { rows } = await db.query(
      `SELECT
         p.id,
         p.structure_id,
         p.nom,
         COALESCE(p.seuil_alerte, 0)::numeric AS seuil_alerte,
         COALESCE(p.visible_aux_utilisateurs, true) AS visible_aux_utilisateurs,
         COALESCE(p.actif, true) AS actif,
         p.cree_le,
         COALESCE(stock_agg.stock_total, 0)::numeric AS stock_total,
         (
           COALESCE(p.seuil_alerte, 0) > 0
           AND COALESCE(stock_agg.stock_total, 0) <= COALESCE(p.seuil_alerte, 0)
         ) AS est_stock_bas,
         COALESCE(ventes_agg.a_des_ventes, false) AS a_des_ventes,
         COALESCE(lots_agg.lots, '[]'::json) AS lots,
         COALESCE(tarifs_agg.tarifs_par_ville, '[]'::json) AS tarifs_par_ville
       FROM produits p
       LEFT JOIN LATERAL (
         SELECT COALESCE(SUM(l.quantite_restante), 0) AS stock_total
         FROM lots_produits l
         WHERE l.produit_id = p.id
           AND l.structure_id = p.structure_id
           AND COALESCE(l.quantite_restante, 0) > 0
       ) stock_agg ON true
       LEFT JOIN LATERAL (
         SELECT EXISTS (
           SELECT 1
           FROM lignes_vente lv
           JOIN ventes v ON v.id = lv.vente_id
           WHERE lv.produit_id = p.id
             AND v.structure_id = p.structure_id
         ) AS a_des_ventes
       ) ventes_agg ON true
       LEFT JOIN LATERAL (
         SELECT json_agg(
           json_build_object(
             'id', l.id,
             'produit_id', l.produit_id,
             'ville', l.ville,
             'fournisseur_id', l.fournisseur_id,
             'prix_achat', l.prix_achat,
             'quantite_initiale', l.quantite_initiale,
             'quantite_restante', l.quantite_restante,
             'date_fabrication', l.date_fabrication,
             'date_peremption', l.date_peremption,
             'statut', l.statut,
             'a_des_ventes', (
               COALESCE(ventes_agg.a_des_ventes, false)
               OR COALESCE(l.quantite_restante, 0) < COALESCE(l.quantite_initiale, 0)
             )
           )
           ORDER BY l.date_peremption ASC NULLS LAST, l.id DESC
         ) AS lots
         FROM lots_produits l
         WHERE l.produit_id = p.id
           AND l.structure_id = p.structure_id
           AND COALESCE(l.quantite_restante, 0) > 0
       ) lots_agg ON true
       LEFT JOIN LATERAL (
         SELECT json_agg(
           json_build_object('ville', t.ville, 'prix_vente', t.prix_vente)
           ORDER BY t.ville
         ) AS tarifs_par_ville
         FROM tarifs_produits_ville t
         WHERE t.produit_id = p.id
           AND t.structure_id = p.structure_id
       ) tarifs_agg ON true
       WHERE p.structure_id = $1::uuid
         AND COALESCE(p.actif, true) = TRUE
       ORDER BY p.nom ASC`,
      [structureId]
    );

    return res.status(200).json(rows);
  } catch (error) {
    return next(error);
  }
}

async function obtenirProduit(req, res, next) {
  try {
    if (!verifierSessionEtStructure(req, res)) return;

    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const produitId = exigerUuidValide(req.params.id, 'Identifiant de produit');

    const { rows } = await db.query(
      `SELECT
         p.id,
         p.structure_id,
         p.nom,
         COALESCE(p.seuil_alerte, 0)::numeric AS seuil_alerte,
         COALESCE(p.visible_aux_utilisateurs, true) AS visible_aux_utilisateurs,
         COALESCE(p.actif, true) AS actif,
         p.cree_le
       FROM produits p
       WHERE p.id = $1::uuid
         AND p.structure_id = $2::uuid`,
      [produitId, structureId]
    );

    if (!rows[0]) {
      throw createHttpError(404, 'Produit introuvable dans cette structure.');
    }

    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function creerProduit(req, res, next) {
  try {
    if (!verifierSessionEtStructure(req, res)) return;

    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const parsed = createProduitSchema.parse(req.body);
    const nomClean = String(parsed.nom || '').trim();

    if (!nomClean) {
      throw createHttpError(400, 'Le nom du produit est requis.');
    }

    const existant = await db.query(
      `SELECT id
       FROM produits
       WHERE structure_id = $1::uuid AND LOWER(TRIM(nom)) = LOWER(TRIM($2))
       LIMIT 1`,
      [structureId, nomClean]
    );

    let rows;
    if (existant.rows.length > 0) {
      const updated = await db.query(
        `UPDATE produits
         SET nom = $1,
             seuil_alerte = $2,
             visible_aux_utilisateurs = $3,
             actif = TRUE
         WHERE id = $4::uuid AND structure_id = $5::uuid
         RETURNING *`,
        [
          nomClean,
          parsed.seuil_alerte ?? 0,
          parsed.visible_aux_utilisateurs ?? true,
          existant.rows[0].id,
          structureId,
        ]
      );
      rows = updated.rows;
    } else {
      const inserted = await db.query(
        `INSERT INTO produits (
           structure_id, nom, seuil_alerte, visible_aux_utilisateurs, actif
         )
         VALUES ($1::uuid, $2, $3, $4, $5)
         RETURNING *`,
        [
          structureId,
          nomClean,
          parsed.seuil_alerte ?? 0,
          parsed.visible_aux_utilisateurs ?? true,
          parsed.actif ?? true,
        ]
      );
      rows = inserted.rows;
    }

    emitRealtimeEvent('produit:mis_a_jour', {
      structureId,
      produitId: rows[0].id,
      userId: req.user.id,
    });

    return res.status(201).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function patchVisibiliteProduit(req, res, next) {
  try {
    if (!verifierSessionEtStructure(req, res)) return;

    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const produitId = exigerUuidValide(req.params.id, 'Identifiant de produit');
    const parsed = patchVisibiliteSchema.parse(req.body);

    const { rows } = await db.query(
      `UPDATE produits
       SET visible_aux_utilisateurs = $1
       WHERE id = $2::uuid
         AND structure_id = $3::uuid
       RETURNING id, structure_id, nom, visible_aux_utilisateurs`,
      [parsed.visible_aux_utilisateurs, produitId, structureId]
    );

    if (!rows[0]) {
      throw createHttpError(404, 'Produit introuvable dans cette structure.');
    }

    emitRealtimeEvent('produit:visibilite', {
      structureId,
      produitId: rows[0].id,
      visible_aux_utilisateurs: rows[0].visible_aux_utilisateurs,
      userId: req.user.id,
    });

    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function modifierProduit(req, res, next) {
  try {
    if (!verifierSessionEtStructure(req, res)) return;

    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const produitId = exigerUuidValide(req.params.id, 'Identifiant de produit');
    const parsed = updateProduitSchema.parse(req.body);

    const existingRes = await db.query(
      `SELECT id, nom, seuil_alerte, visible_aux_utilisateurs, actif
       FROM produits
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [produitId, structureId]
    );

    if (!existingRes.rows[0]) {
      throw createHttpError(404, 'Produit introuvable.');
    }

    const courant = existingRes.rows[0];
    let nextNom = courant.nom;
    if (parsed.nom !== undefined) {
      nextNom = String(parsed.nom || '').trim();
      if (!nextNom) {
        throw createHttpError(400, 'Le nom du produit ne peut pas être vide.');
      }

      const doublon = await db.query(
        `SELECT id
         FROM produits
         WHERE structure_id = $1::uuid
           AND LOWER(TRIM(nom)) = LOWER(TRIM($2))
           AND id <> $3::uuid
         LIMIT 1`,
        [structureId, nextNom, produitId]
      );

      if (doublon.rows.length > 0) {
        throw createHttpError(409, 'Un autre produit porte déjà ce nom dans cette structure.');
      }
    }

    const { rows } = await db.query(
      `UPDATE produits
       SET nom = $1,
           seuil_alerte = COALESCE($2, seuil_alerte),
           visible_aux_utilisateurs = COALESCE($3, visible_aux_utilisateurs),
           actif = COALESCE($4, actif)
       WHERE id = $5::uuid
         AND structure_id = $6::uuid
       RETURNING *`,
      [
        nextNom,
        parsed.seuil_alerte ?? null,
        parsed.visible_aux_utilisateurs ?? null,
        parsed.actif ?? null,
        produitId,
        structureId,
      ]
    );

    emitRealtimeEvent('produit:mis_a_jour', {
      structureId,
      produitId: rows[0].id,
      userId: req.user.id,
    });

    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

async function supprimerProduit(req, res, next) {
  try {
    if (!verifierSessionEtStructure(req, res)) return;

    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const produitId = exigerUuidValide(req.params.id, 'Identifiant de produit');

    const prodRes = await db.query(
      `SELECT id, nom, actif
       FROM produits
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [produitId, structureId]
    );

    if (!prodRes.rows[0]) {
      throw createHttpError(404, 'Produit introuvable.');
    }

    const ventesCheck = await db.query(
      `SELECT 1
       FROM lignes_vente lv
       JOIN ventes v ON v.id = lv.vente_id
       WHERE lv.produit_id = $1::uuid AND v.structure_id = $2::uuid
       LIMIT 1`,
      [produitId, structureId]
    );

    const lotsCheck = await db.query(
      `SELECT 1
       FROM lots_produits
       WHERE produit_id = $1::uuid AND structure_id = $2::uuid
       LIMIT 1`,
      [produitId, structureId]
    );

    if (ventesCheck.rows.length > 0 || lotsCheck.rows.length > 0) {
      await db.query(
        `UPDATE produits
         SET actif = FALSE, visible_aux_utilisateurs = FALSE
         WHERE id = $1::uuid AND structure_id = $2::uuid`,
        [produitId, structureId]
      );

      emitRealtimeEvent('produit:mis_a_jour', {
        structureId,
        produitId,
        userId: req.user.id,
      });

      return res.status(200).json({
        deleted: false,
        archived: true,
        id: produitId,
        message: 'Produit archivé car il possède des lots ou un historique de ventes.',
      });
    }

    await db.query(
      `DELETE FROM tarifs_produits_ville WHERE produit_id = $1::uuid AND structure_id = $2::uuid`,
      [produitId, structureId]
    );
    await db.query(
      `DELETE FROM produits WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [produitId, structureId]
    );

    emitRealtimeEvent('produit:mis_a_jour', {
      structureId,
      produitId,
      userId: req.user.id,
    });

    return res.status(200).json({
      deleted: true,
      archived: false,
      id: produitId,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listerProduits,
  obtenirProduit,
  creerProduit,
  patchVisibiliteProduit,
  modifierProduit,
  supprimerProduit,
};