// src/services/appro.service.js
const { withTransaction } = require('../config/db');
const { emitRealtimeEvent } = require('../config/socket');

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Enregistre un approvisionnement en une seule transaction :
 * - Réutilise le produit existant (par id ou nom normalisé) ou le crée sans doublon
 * - Vérifie que chaque ville cible est active dans villes_structures
 * - Crée un lot par ville dans lots_produits + ligne dans lignes_approvisionnement
 * - Met à jour tarifs_produits_ville si prix_vente est renseigné sur la répartition
 */
async function creerApprovisionnement({ structureId, approvisionneurId, payload }) {
  if (!structureId) {
    throw createHttpError(400, 'Identifiant de structure requis.');
  }
  if (!approvisionneurId) {
    throw createHttpError(401, 'Session utilisateur absente pour l’approvisionnement.');
  }
  if (!payload || typeof payload !== 'object') {
    throw createHttpError(400, 'Les données d’approvisionnement sont manquantes.');
  }

  const {
    produit_id,
    nom_produit,
    seuil_alerte = 0,
    fournisseur_id = null,
    reference_bon = null,
    observation = null,
    date_fabrication = null,
    date_peremption = null,
    prix_achat = 0,
    repartitions,
  } = payload;

  if (!Array.isArray(repartitions) || repartitions.length === 0) {
    throw createHttpError(400, 'Au moins une répartition par ville est requise.');
  }

  const prixAchatNum = Number(prix_achat ?? 0);
  if (Number.isNaN(prixAchatNum) || prixAchatNum < 0) {
    throw createHttpError(400, 'Le prix d’achat doit être un nombre positif ou nul.');
  }

  if (date_fabrication && date_peremption) {
    const fabDate = new Date(date_fabrication);
    const expDate = new Date(date_peremption);
    if (!Number.isNaN(fabDate.getTime()) && !Number.isNaN(expDate.getTime()) && expDate < fabDate) {
      throw createHttpError(
        400,
        'La date de péremption ne peut pas être antérieure à la date de fabrication.'
      );
    }
  }

  const repartitionsParVille = new Map();
  for (const item of repartitions) {
    const villeClean = String(item.ville || '').trim();
    if (!villeClean) {
      throw createHttpError(400, 'Le nom de la ville est requis dans chaque répartition.');
    }

    const qteNum = Number(item.quantite);
    if (Number.isNaN(qteNum) || qteNum <= 0) {
      throw createHttpError(
        400,
        `La quantité pour la ville "${villeClean}" doit être supérieure à 0.`
      );
    }

    const prixVenteNum =
      item.prix_vente !== undefined && item.prix_vente !== null && item.prix_vente !== ''
        ? Number(item.prix_vente)
        : undefined;

    if (prixVenteNum !== undefined && (Number.isNaN(prixVenteNum) || prixVenteNum < 0)) {
      throw createHttpError(
        400,
        `Le prix de vente pour "${villeClean}" doit être positif ou nul.`
      );
    }

    const key = villeClean.toLowerCase();
    const existing = repartitionsParVille.get(key);

    if (existing) {
      existing.quantite = Number((existing.quantite + qteNum).toFixed(3));
      if (prixVenteNum !== undefined) {
        existing.prix_vente = prixVenteNum;
      }
    } else {
      repartitionsParVille.set(key, {
        ville: villeClean,
        quantite: Number(qteNum.toFixed(3)),
        prix_vente: prixVenteNum,
      });
    }
  }

  const lignesUniques = Array.from(repartitionsParVille.values());

  const result = await withTransaction(async (client) => {
    for (const ligne of lignesUniques) {
      const { rows: villeRows } = await client.query(
        `SELECT nom
         FROM villes_structures
         WHERE structure_id = $1
           AND LOWER(TRIM(nom)) = LOWER(TRIM($2))
           AND actif = TRUE`,
        [structureId, ligne.ville]
      );

      if (!villeRows[0]) {
        throw createHttpError(
          400,
          `La ville "${ligne.ville}" n'est pas configurée ou est inactive pour cette structure.`
        );
      }
      ligne.ville = villeRows[0].nom;
    }

    if (fournisseur_id) {
      const { rows: fourRows } = await client.query(
        `SELECT id
         FROM fournisseurs
         WHERE id = $1
           AND structure_id = $2
           AND actif = TRUE`,
        [fournisseur_id, structureId]
      );

      if (!fourRows[0]) {
        throw createHttpError(400, 'Fournisseur introuvable ou inactif pour cette structure.');
      }
    }

    let produit;
    const seuilNum = Number(seuil_alerte ?? 0);
    if (Number.isNaN(seuilNum) || seuilNum < 0) {
      throw createHttpError(400, 'Le seuil d’alerte doit être positif ou nul.');
    }

    if (produit_id) {
      const { rows } = await client.query(
        `SELECT id, nom, visible_aux_utilisateurs, actif
         FROM produits
         WHERE id = $1
           AND structure_id = $2`,
        [produit_id, structureId]
      );

      if (!rows[0] || !rows[0].actif) {
        throw createHttpError(404, 'Produit introuvable ou inactif.');
      }
      produit = rows[0];
    } else {
      const nomClean = String(nom_produit || '').trim();
      if (!nomClean) {
        throw createHttpError(400, 'Le nom du produit est requis.');
      }

      const existantProd = await client.query(
        `SELECT id, nom, seuil_alerte, visible_aux_utilisateurs, actif
         FROM produits
         WHERE structure_id = $1
           AND LOWER(TRIM(nom)) = LOWER($2)
         LIMIT 1`,
        [structureId, nomClean]
      );

      if (existantProd.rows[0]) {
        const courant = existantProd.rows[0];
        const nextSeuil = Math.max(Number(courant.seuil_alerte || 0), seuilNum);
        const { rows } = await client.query(
          `UPDATE produits
           SET seuil_alerte = $1,
               actif = TRUE
           WHERE id = $2
             AND structure_id = $3
           RETURNING id, nom, visible_aux_utilisateurs, actif`,
          [nextSeuil, courant.id, structureId]
        );
        produit = rows[0];
      } else {
        const { rows } = await client.query(
          `INSERT INTO produits (
             structure_id,
             nom,
             seuil_alerte,
             visible_aux_utilisateurs,
             actif
           )
           VALUES ($1, $2, $3, TRUE, TRUE)
           RETURNING id, nom, visible_aux_utilisateurs, actif`,
          [structureId, nomClean, seuilNum]
        );
        produit = rows[0];
      }
    }

    const montantTotal = Number(
      lignesUniques
        .reduce((acc, ligne) => acc + ligne.quantite * prixAchatNum, 0)
        .toFixed(2)
    );

    const { rows: approRows } = await client.query(
      `INSERT INTO approvisionnements (
         structure_id,
         approvisionneur_id,
         fournisseur_id,
         reference_bon,
         montant_total,
         statut,
         observation
       )
       VALUES ($1, $2, $3, $4, $5, 'VALIDE', $6)
       RETURNING *`,
      [
        structureId,
        approvisionneurId,
        fournisseur_id || null,
        reference_bon ? String(reference_bon).trim() : null,
        montantTotal,
        observation ? String(observation).trim() : null,
      ]
    );

    const approvisionnement = approRows[0];
    const lotsCrees = [];

    for (const ligne of lignesUniques) {
      const { rows: lotRows } = await client.query(
        `INSERT INTO lots_produits (
           structure_id,
           produit_id,
           ville,
           fournisseur_id,
           date_fabrication,
           date_peremption,
           prix_achat,
           quantite_initiale,
           quantite_restante,
           statut
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, 'ACTIF')
         RETURNING *`,
        [
          structureId,
          produit.id,
          ligne.ville,
          fournisseur_id || null,
          date_fabrication || null,
          date_peremption || null,
          prixAchatNum,
          ligne.quantite,
        ]
      );

      const lot = lotRows[0];
      lotsCrees.push(lot);

      const sousTotal = Number((ligne.quantite * prixAchatNum).toFixed(2));

      await client.query(
        `INSERT INTO lignes_approvisionnement (
           approvisionnement_id,
           produit_id,
           lot_id,
           ville,
           quantite,
           prix_achat,
           sous_total
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          approvisionnement.id,
          produit.id,
          lot.id,
          ligne.ville,
          ligne.quantite,
          prixAchatNum,
          sousTotal,
        ]
      );

      if (ligne.prix_vente !== undefined) {
        const existantTarif = await client.query(
          `SELECT id
           FROM tarifs_produits_ville
           WHERE structure_id = $1
             AND produit_id = $2
             AND LOWER(TRIM(ville)) = LOWER(TRIM($3))
           LIMIT 1`,
          [structureId, produit.id, ligne.ville]
        );

        if (existantTarif.rows[0]) {
          await client.query(
            `UPDATE tarifs_produits_ville
             SET ville = $1,
                 prix_vente = $2,
                 mis_a_jour_par_id = $3,
                 mis_a_jour_le = NOW()
             WHERE id = $4 AND structure_id = $5`,
            [
              ligne.ville,
              ligne.prix_vente,
              approvisionneurId,
              existantTarif.rows[0].id,
              structureId,
            ]
          );
        } else {
          await client.query(
            `INSERT INTO tarifs_produits_ville (
               structure_id,
               produit_id,
               ville,
               prix_vente,
               mis_a_jour_par_id,
               mis_a_jour_le
             )
             VALUES ($1, $2, $3, $4, $5, NOW())`,
            [structureId, produit.id, ligne.ville, ligne.prix_vente, approvisionneurId]
          );
        }
      }
    }

    return {
      approvisionnement,
      produit,
      lots: lotsCrees,
    };
  });

  for (const lot of result.lots) {
    emitRealtimeEvent('stock:mis_a_jour', {
      structureId,
      ville: lot.ville,
      produitId: result.produit.id,
      lotId: lot.id,
      source: 'APPROVISIONNEMENT',
    });
  }

  emitRealtimeEvent('appro:cree', {
    structureId,
    approvisionnementId: result.approvisionnement.id,
    produitId: result.produit.id,
    villes: result.lots.map((l) => l.ville),
  });

  return result;
}

module.exports = {
  creerApprovisionnement,
};