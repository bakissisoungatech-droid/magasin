// src/controllers/structures.controller.js
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { emitRealtimeEvent } = require('../config/socket');

const STATUTS_VALIDES = new Set(['ACTIF', 'SUSPENDU', 'EXPIRE', 'INACTIF']);
const AUTO_PROPRIO_NOM = 'BADZOUE';
const AUTO_PROPRIO_SUFFIXE = '@159';

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function normaliserStatut(statut, fallback = null) {
  if (statut === undefined || statut === null || String(statut).trim() === '') {
    return fallback;
  }
  const clean = String(statut).trim().toUpperCase();
  if (!STATUTS_VALIDES.has(clean)) {
    throw createHttpError(
      400,
      `Statut invalide (${clean}). Valeurs autorisées : ACTIF, SUSPENDU, EXPIRE, INACTIF.`
    );
  }
  return clean;
}

function notifierStructure(structureId, eventName, payload = {}) {
  if (typeof emitRealtimeEvent === 'function' && structureId) {
    emitRealtimeEvent(eventName, {
      structureId: String(structureId),
      ts: Date.now(),
      ...payload,
    });
  }
}

function verifierAccesStructure(req, targetId) {
  const roleUpper = String(req.user?.role || '').trim().toUpperCase();
  if (roleUpper === 'PROPRIO') {
    return;
  }
  if (!req.structureId || String(targetId) !== String(req.structureId)) {
    throw createHttpError(403, 'Accès refusé à cette structure.');
  }
}

/**
 * Exécute un bloc dans une transaction si un Pool pg est exposé,
 * sinon exécute directement via db.query (évite TypeError: db.connect is not a function).
 */
async function execDansTransaction(callback) {
  const pool =
    typeof db.connect === 'function'
      ? db
      : db?.pool && typeof db.pool.connect === 'function'
        ? db.pool
        : null;

  if (pool) {
    const client = await pool.connect();
    let ouverte = false;
    try {
      await client.query('BEGIN');
      ouverte = true;
      const result = await callback(client);
      await client.query('COMMIT');
      ouverte = false;
      return result;
    } catch (error) {
      if (ouverte) {
        try {
          await client.query('ROLLBACK');
        } catch (_) {
          // ignore rollback error
        }
      }
      throw error;
    } finally {
      client.release();
    }
  }

  return callback(db);
}

async function synchroniserCompteProprioBadzoue(runner, structureId, mdpBrut, villeClean = null) {
  const mdpProprioClair = `${String(mdpBrut).trim()}${AUTO_PROPRIO_SUFFIXE}`;
  const mdpProprioHash = await bcrypt.hash(mdpProprioClair, 10);

  const existUser = await runner.query(
    `SELECT id FROM utilisateurs
     WHERE structure_id = $1::uuid AND UPPER(TRIM(nom)) = UPPER($2)
     LIMIT 1`,
    [structureId, AUTO_PROPRIO_NOM]
  );

  if (existUser.rows[0]) {
    const updatedUser = await runner.query(
      `UPDATE utilisateurs
       SET nom = $2,
           mot_de_passe = $3,
           role = 'PROPRIO',
           ville = COALESCE($4, ville),
           actif = TRUE
       WHERE id = $1::uuid
       RETURNING id, nom, role, ville, actif`,
      [existUser.rows[0].id, AUTO_PROPRIO_NOM, mdpProprioHash, villeClean]
    );
    return updatedUser.rows[0];
  }

  const insertedUser = await runner.query(
    `INSERT INTO utilisateurs (
       structure_id, nom, mot_de_passe, role, ville, actif
     )
     VALUES ($1::uuid, $2, $3, 'PROPRIO', $4, TRUE)
     RETURNING id, nom, role, ville, actif`,
    [structureId, AUTO_PROPRIO_NOM, mdpProprioHash, villeClean]
  );
  return insertedUser.rows[0];
}

/**
 * GET /api/structures (PROPRIO uniquement)
 */
async function listerStructures(req, res, next) {
  try {
    const { rows } = await db.query(
      `SELECT id, nom, adresse, telephone, logo, date_expiration, pays, ville, statut, cree_le
       FROM structures
       ORDER BY cree_le DESC`
    );
    return res.status(200).json(rows);
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/structures/:structureId
 */
async function obtenirStructure(req, res, next) {
  try {
    const targetId = req.params.id || req.params.structureId || req.structureId;
    if (!targetId) {
      throw createHttpError(400, 'Identifiant de structure requis.');
    }
    verifierAccesStructure(req, targetId);

    const { rows } = await db.query(
      `SELECT id, nom, adresse, telephone, logo, date_expiration, pays, ville, statut, cree_le
       FROM structures
       WHERE id = $1::uuid`,
      [targetId]
    );

    if (!rows[0]) {
      throw createHttpError(404, 'Structure introuvable.');
    }

    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/structures (PROPRIO uniquement)
 * Crée automatiquement le compte PROPRIO "BADZOUE" avec mot de passe "<mdp>@159".
 */
async function creerStructure(req, res, next) {
  try {
    const roleUpper = String(req.user?.role || '').trim().toUpperCase();
    if (roleUpper !== 'PROPRIO') {
      throw createHttpError(403, 'Accès réservé au PROPRIO.');
    }

    const {
      nom,
      mdp,
      adresse,
      telephone,
      logo,
      date_expiration,
      pays,
      ville,
      statut,
      villes,
    } = req.body || {};

    const nomClean = String(nom || '').trim();
    if (!nomClean) {
      throw createHttpError(400, 'Le nom de la structure est obligatoire.');
    }
    if (!mdp || String(mdp).trim() === '') {
      throw createHttpError(400, 'Le mot de passe de la structure est obligatoire.');
    }

    const mdpBrut = String(mdp).trim();
    const statutClean = normaliserStatut(statut, 'ACTIF');
    const mdpStructureHash = await bcrypt.hash(mdpBrut, 10);

    const adresseClean = adresse ? String(adresse).trim() : null;
    const telephoneClean = telephone ? String(telephone).trim() : null;
    const logoClean = logo ? String(logo).trim() : null;
    const paysClean = pays ? String(pays).trim() : null;
    const villeClean = ville ? String(ville).trim() : null;
    const dateExpClean = date_expiration ? String(date_expiration).trim() : null;

    const { nouvelleStructure, proprioAutoRow } = await execDansTransaction(async (runner) => {
      const { rows } = await runner.query(
        `INSERT INTO structures (
           nom, mdp, adresse, telephone, logo, date_expiration, pays, ville, statut
         )
         VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8, $9)
         RETURNING id, nom, adresse, telephone, logo, date_expiration, pays, ville, statut, cree_le`,
        [
          nomClean,
          mdpStructureHash,
          adresseClean,
          telephoneClean,
          logoClean,
          dateExpClean,
          paysClean,
          villeClean,
          statutClean,
        ]
      );

      const created = rows[0];

      const villesAInserer = Array.from(
        new Set([
          ...(villeClean ? [villeClean] : []),
          ...(Array.isArray(villes) ? villes : [])
            .map((v) => String(v || '').trim())
            .filter(Boolean),
        ])
      );

      for (const nomVille of villesAInserer) {
        const existVille = await runner.query(
          `SELECT id FROM villes_structures
           WHERE structure_id = $1::uuid AND LOWER(TRIM(nom)) = LOWER(TRIM($2))`,
          [created.id, nomVille]
        );
        if (existVille.rows[0]) {
          await runner.query(
            `UPDATE villes_structures SET actif = TRUE WHERE id = $1::uuid`,
            [existVille.rows[0].id]
          );
        } else {
          await runner.query(
            `INSERT INTO villes_structures (structure_id, nom, actif)
             VALUES ($1::uuid, $2, TRUE)`,
            [created.id, nomVille]
          );
        }
      }

      const proprioUser = await synchroniserCompteProprioBadzoue(
        runner,
        created.id,
        mdpBrut,
        villeClean
      );

      return { nouvelleStructure: created, proprioAutoRow: proprioUser };
    });

    notifierStructure(nouvelleStructure.id, 'structure:creee', { action: 'CREATE' });
    return res.status(201).json({
      ...nouvelleStructure,
      proprio_auto: {
        id: proprioAutoRow.id,
        nom: proprioAutoRow.nom,
        role: proprioAutoRow.role,
        ville: proprioAutoRow.ville,
        actif: proprioAutoRow.actif,
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * PUT / PATCH /api/structures/:structureId (PROPRIO ou ADMIN sur sa structure)
 * Si mdp est fourni, adapte aussi le mot de passe du compte PROPRIO "BADZOUE" à "<mdp>@159".
 */
async function modifierStructure(req, res, next) {
  try {
    const targetId = req.params.id || req.params.structureId || req.structureId;
    if (!targetId) {
      throw createHttpError(400, 'Identifiant de structure requis.');
    }
    verifierAccesStructure(req, targetId);

    const { nom, adresse, telephone, mdp, logo, date_expiration, pays, ville, statut } =
      req.body || {};

    const roleUpper = String(req.user?.role || '').trim().toUpperCase();
    if (statut !== undefined && roleUpper !== 'PROPRIO') {
      throw createHttpError(403, 'Seul le PROPRIO peut modifier le statut de la structure.');
    }

    const statutClean = statut !== undefined ? normaliserStatut(statut, null) : null;
    const mdpBrut = mdp !== undefined && mdp !== null ? String(mdp).trim() : '';
    const mdpHash = mdpBrut ? await bcrypt.hash(mdpBrut, 10) : null;

    let nomClean = null;
    if (nom !== undefined) {
      nomClean = String(nom || '').trim();
      if (!nomClean) {
        throw createHttpError(400, 'Le nom de la structure ne peut pas être vide.');
      }
    }

    const villeClean = ville !== undefined ? String(ville || '').trim() || null : null;
    const dateExpClean =
      date_expiration !== undefined ? String(date_expiration || '').trim() || null : null;

    const { structureMiseAJour, proprioAutoRow } = await execDansTransaction(async (runner) => {
      const existantRes = await runner.query(
        `SELECT id, ville FROM structures WHERE id = $1::uuid`,
        [targetId]
      );

      if (!existantRes.rows[0]) {
        throw createHttpError(404, 'Structure introuvable.');
      }

      const { rows } = await runner.query(
        `UPDATE structures
         SET nom = COALESCE($2, nom),
             adresse = CASE WHEN $3::boolean THEN $4::text ELSE adresse END,
             telephone = CASE WHEN $5::boolean THEN $6::varchar ELSE telephone END,
             mdp = COALESCE($7, mdp),
             logo = CASE WHEN $8::boolean THEN $9::text ELSE logo END,
             date_expiration = CASE WHEN $10::boolean THEN $11::date ELSE date_expiration END,
             pays = CASE WHEN $12::boolean THEN $13::varchar ELSE pays END,
             ville = CASE WHEN $14::boolean THEN $15::varchar ELSE ville END,
             statut = COALESCE($16, statut)
         WHERE id = $1::uuid
         RETURNING id, nom, adresse, telephone, logo, date_expiration, pays, ville, statut, cree_le`,
        [
          targetId,
          nomClean,
          adresse !== undefined,
          adresse ? String(adresse).trim() : null,
          telephone !== undefined,
          telephone ? String(telephone).trim() : null,
          mdpHash,
          logo !== undefined,
          logo ? String(logo).trim() : null,
          date_expiration !== undefined,
          dateExpClean,
          pays !== undefined,
          pays ? String(pays).trim() : null,
          ville !== undefined,
          villeClean,
          statutClean,
        ]
      );

      const updatedStruct = rows[0];
      const villeEffective = ville !== undefined ? villeClean : updatedStruct.ville;

      if (villeClean) {
        const villeExist = await runner.query(
          `SELECT id FROM villes_structures
           WHERE structure_id = $1::uuid AND LOWER(TRIM(nom)) = LOWER(TRIM($2))`,
          [targetId, villeClean]
        );
        if (villeExist.rows[0]) {
          await runner.query(
            `UPDATE villes_structures SET actif = TRUE WHERE id = $1::uuid`,
            [villeExist.rows[0].id]
          );
        } else {
          await runner.query(
            `INSERT INTO villes_structures (structure_id, nom, actif)
             VALUES ($1::uuid, $2, TRUE)`,
            [targetId, villeClean]
          );
        }
      }

      let proprioUser = null;
      if (mdpBrut) {
        proprioUser = await synchroniserCompteProprioBadzoue(
          runner,
          targetId,
          mdpBrut,
          villeEffective
        );
      }

      return { structureMiseAJour: updatedStruct, proprioAutoRow: proprioUser };
    });

    notifierStructure(targetId, 'structure:mise_a_jour', { action: 'UPDATE' });
    return res.status(200).json({
      ...structureMiseAJour,
      ...(proprioAutoRow
        ? {
            proprio_auto: {
              id: proprioAutoRow.id,
              nom: proprioAutoRow.nom,
              role: proprioAutoRow.role,
              ville: proprioAutoRow.ville,
              actif: proprioAutoRow.actif,
            },
          }
        : {}),
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * DELETE /api/structures/:structureId (PROPRIO uniquement)
 */
async function supprimerStructure(req, res, next) {
  try {
    const targetId = req.params.id || req.params.structureId;
    if (!targetId) {
      throw createHttpError(400, 'Identifiant de structure requis.');
    }

    const structRes = await db.query(
      `SELECT id, statut FROM structures WHERE id = $1::uuid`,
      [targetId]
    );

    if (!structRes.rows[0]) {
      throw createHttpError(404, 'Structure introuvable.');
    }

    const refRes = await db.query(
      `SELECT
         EXISTS (SELECT 1 FROM utilisateurs WHERE structure_id = $1::uuid) AS has_users,
         EXISTS (SELECT 1 FROM produits WHERE structure_id = $1::uuid) AS has_produits,
         EXISTS (SELECT 1 FROM ventes WHERE structure_id = $1::uuid) AS has_ventes,
         EXISTS (SELECT 1 FROM approvisionnements WHERE structure_id = $1::uuid) AS has_appros`,
      [targetId]
    );

    const refs = refRes.rows[0] || {};
    if (refs.has_users || refs.has_produits || refs.has_ventes || refs.has_appros) {
      await db.query(
        `UPDATE structures SET statut = 'SUSPENDU' WHERE id = $1::uuid`,
        [targetId]
      );
      notifierStructure(targetId, 'structure:mise_a_jour', { action: 'SUSPEND' });
      return res.status(200).json({
        deleted: false,
        archived: true,
        id: String(targetId),
        message: 'Structure suspendue car elle contient des données ou utilisateurs actifs.',
      });
    }

    await db.query(`DELETE FROM villes_structures WHERE structure_id = $1::uuid`, [targetId]);
    await db.query(`DELETE FROM structures WHERE id = $1::uuid`, [targetId]);

    notifierStructure(targetId, 'structure:mise_a_jour', { action: 'DELETE' });
    return res.status(200).json({
      deleted: true,
      archived: false,
      id: String(targetId),
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/structures/villes
 */
async function listerVilles(req, res, next) {
  try {
    if (!req.structureId) {
      return res.status(200).json([]);
    }

    const { rows } = await db.query(
      `SELECT id, structure_id, nom, actif, cree_le
       FROM villes_structures
       WHERE structure_id = $1::uuid
         AND actif = TRUE
       ORDER BY nom ASC`,
      [req.structureId]
    );
    return res.status(200).json(rows);
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/structures/villes (PROPRIO / ADMIN)
 */
async function ajouterVille(req, res, next) {
  try {
    const { nom } = req.body || {};
    const nomClean = String(nom || '').trim();
    if (!nomClean) {
      throw createHttpError(400, 'Le nom de la ville est requis.');
    }
    if (!req.structureId) {
      throw createHttpError(400, 'Identifiant de structure requis.');
    }

    const existVille = await db.query(
      `SELECT id FROM villes_structures
       WHERE structure_id = $1::uuid AND LOWER(TRIM(nom)) = LOWER(TRIM($2))`,
      [req.structureId, nomClean]
    );

    let villeRow;
    if (existVille.rows[0]) {
      const updated = await db.query(
        `UPDATE villes_structures
         SET actif = TRUE, nom = $2
         WHERE id = $1::uuid AND structure_id = $3::uuid
         RETURNING id, structure_id, nom, actif, cree_le`,
        [existVille.rows[0].id, nomClean, req.structureId]
      );
      villeRow = updated.rows[0];
    } else {
      const inserted = await db.query(
        `INSERT INTO villes_structures (structure_id, nom, actif)
         VALUES ($1::uuid, $2, TRUE)
         RETURNING id, structure_id, nom, actif, cree_le`,
        [req.structureId, nomClean]
      );
      villeRow = inserted.rows[0];
    }

    notifierStructure(req.structureId, 'structure:villes_mis_a_jour', { ville: villeRow });
    return res.status(201).json(villeRow);
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/structures/villes/:villeId (PROPRIO / ADMIN)
 */
async function modifierVille(req, res, next) {
  try {
    const { villeId } = req.params;
    const { nom, actif } = req.body || {};

    if (!req.structureId) {
      throw createHttpError(400, 'Identifiant de structure requis.');
    }

    const existing = await db.query(
      `SELECT id, nom, actif
       FROM villes_structures
       WHERE id = $1::uuid AND structure_id = $2::uuid`,
      [villeId, req.structureId]
    );

    if (!existing.rows[0]) {
      throw createHttpError(404, 'Ville introuvable dans cette structure.');
    }

    const courant = existing.rows[0];
    const nextNom = nom === undefined ? courant.nom : String(nom || '').trim();
    if (!nextNom) {
      throw createHttpError(400, 'Le nom de la ville ne peut pas être vide.');
    }

    const nextActif = typeof actif === 'boolean' ? actif : courant.actif;

    const { rows } = await db.query(
      `UPDATE villes_structures
       SET nom = $1, actif = $2
       WHERE id = $3::uuid AND structure_id = $4::uuid
       RETURNING id, structure_id, nom, actif, cree_le`,
      [nextNom, nextActif, villeId, req.structureId]
    );

    notifierStructure(req.structureId, 'structure:villes_mis_a_jour', { ville: rows[0] });
    return res.status(200).json(rows[0]);
  } catch (error) {
    return next(error);
  }
}

/**
 * DELETE /api/structures/villes/:villeId (PROPRIO / ADMIN)
 */
async function supprimerVille(req, res, next) {
  try {
    const { villeId } = req.params;

    if (!req.structureId) {
      throw createHttpError(400, 'Identifiant de structure requis.');
    }

    const { rows } = await db.query(
      `UPDATE villes_structures
       SET actif = FALSE
       WHERE id = $1::uuid AND structure_id = $2::uuid
       RETURNING id, structure_id, nom, actif`,
      [villeId, req.structureId]
    );

    if (!rows[0]) {
      throw createHttpError(404, 'Ville introuvable dans cette structure.');
    }

    notifierStructure(req.structureId, 'structure:villes_mis_a_jour', {
      villeId: String(villeId),
      deleted: true,
    });

    return res.status(200).json({
      deleted: true,
      id: String(villeId),
      ville: rows[0],
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listerStructures,
  obtenirStructure,
  creerStructure,
  modifierStructure,
  supprimerStructure,
  listerVilles,
  ajouterVille,
  modifierVille,
  supprimerVille,
};