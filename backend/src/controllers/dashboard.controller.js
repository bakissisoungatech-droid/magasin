const db = require('../config/db');

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function exigerUuidValide(val, label = 'Identifiant') {
  const clean = val === undefined || val === null ? '' : String(val).trim();
  if (!UUID_REGEX.test(clean)) {
    throw createHttpError(400, `${label} invalide.`);
  }
  return clean;
}

async function obtenirDashboard(req, res, next) {
  try {
    const structureId = exigerUuidValide(req.structureId, 'Identifiant de structure');
    const role = String(req.user?.role || '').trim().toUpperCase();
    const villeFiltre =
      role === 'VENDEUR'
        ? String(req.user?.ville || '').trim()
        : String(req.query?.ville || '').trim();

    const paramsVentes = [structureId];
    const condVentes = [
      'v.structure_id = $1::uuid',
      "v.statut = 'VALIDEE'",
    ];
    if (villeFiltre) {
      paramsVentes.push(villeFiltre);
      condVentes.push(`LOWER(TRIM(v.ville)) = LOWER(TRIM($${paramsVentes.length}::text))`);
    }

    const paramsLots = [structureId];
    const condLots = ['l.structure_id = $1::uuid'];
    if (villeFiltre) {
      paramsLots.push(villeFiltre);
      condLots.push(`LOWER(TRIM(l.ville)) = LOWER(TRIM($${paramsLots.length}::text))`);
    }

    const paramsRebuts = [structureId];
    const condRebuts = ['r.structure_id = $1::uuid'];
    if (villeFiltre) {
      paramsRebuts.push(villeFiltre);
      condRebuts.push(`LOWER(TRIM(r.ville)) = LOWER(TRIM($${paramsRebuts.length}::text))`);
    }

    const [
      kpisRes,
      serieVentesRes,
      ventesParVilleRes,
      paiementsRes,
      topProduitsRes,
      expirationRes,
      alertesStockRes,
    ] = await Promise.all([
      // KPIs principaux
      db.query(
        `
        WITH v_stats AS (
          SELECT
            COALESCE(SUM(v.montant_net), 0)::numeric AS ca_net,
            COALESCE(SUM(v.montant_brut), 0)::numeric AS ca_brut,
            COALESCE(SUM(v.remise), 0)::numeric AS total_remises,
            COUNT(*)::int AS nb_ventes,
            COALESCE(SUM(v.montant_net) FILTER (WHERE v.date_vente::date = CURRENT_DATE), 0)::numeric AS ca_aujourdhui
          FROM ventes v
          WHERE ${condVentes.join(' AND ')}
        ),
        l_stats AS (
          SELECT
            COALESCE(SUM(l.quantite_restante) FILTER (
              WHERE l.statut = 'ACTIF'
                AND (l.date_peremption IS NULL OR l.date_peremption >= CURRENT_DATE)
            ), 0)::numeric AS stock_vendable,
            COALESCE(SUM(l.quantite_restante * l.prix_achat) FILTER (
              WHERE l.statut = 'ACTIF'
                AND (l.date_peremption IS NULL OR l.date_peremption >= CURRENT_DATE)
            ), 0)::numeric AS valeur_stock_achat,
            COUNT(*) FILTER (
              WHERE l.quantite_restante > 0
                AND l.date_peremption IS NOT NULL
                AND l.date_peremption >= CURRENT_DATE
                AND l.date_peremption <= (CURRENT_DATE + INTERVAL '3 months')::DATE
            )::int AS lots_exp_3_mois
          FROM lots_produits l
          WHERE ${condLots.join(' AND ')}
        ),
        r_stats AS (
          SELECT COALESCE(SUM(r.quantite_rebutee), 0)::numeric AS quantite_rebutee
          FROM rebuts_lots r
          WHERE ${condRebuts.join(' AND ')}
        )
        SELECT
          v_stats.ca_net,
          v_stats.ca_brut,
          v_stats.total_remises,
          v_stats.nb_ventes,
          v_stats.ca_aujourdhui,
          l_stats.stock_vendable,
          l_stats.valeur_stock_achat,
          l_stats.lots_exp_3_mois,
          r_stats.quantite_rebutee
        FROM v_stats, l_stats, r_stats
        `,
        paramsVentes
      ),

      // Série quotidienne des 14 derniers jours
      db.query(
        `
        SELECT
          TO_CHAR(d::date, 'DD/MM') AS label,
          COALESCE(SUM(v.montant_net), 0)::numeric AS ca_net,
          COUNT(v.id)::int AS nb_ventes
        FROM generate_series(CURRENT_DATE - INTERVAL '13 days', CURRENT_DATE, INTERVAL '1 day') AS d
        LEFT JOIN ventes v
          ON v.date_vente::date = d::date
         AND v.structure_id = $1::uuid
         AND v.statut = 'VALIDEE'
         ${villeFiltre ? 'AND LOWER(TRIM(v.ville)) = LOWER(TRIM($2::text))' : ''}
        GROUP BY d::date
        ORDER BY d::date ASC
        `,
        villeFiltre ? [structureId, villeFiltre] : [structureId]
      ),

      // CA par ville
      db.query(
        `
        SELECT
          v.ville,
          COALESCE(SUM(v.montant_net), 0)::numeric AS ca_net,
          COUNT(*)::int AS nb_ventes
        FROM ventes v
        WHERE ${condVentes.join(' AND ')}
        GROUP BY v.ville
        ORDER BY ca_net DESC
        `,
        paramsVentes
      ),

      // Répartition par mode de paiement
      db.query(
        `
        SELECT
          v.mode_paiement,
          COALESCE(SUM(v.montant_net), 0)::numeric AS total,
          COUNT(*)::int AS nb_ventes
        FROM ventes v
        WHERE ${condVentes.join(' AND ')}
        GROUP BY v.mode_paiement
        ORDER BY total DESC
        `,
        paramsVentes
      ),

      // Top 6 produits vendus (quantité & CA)
      db.query(
        `
        SELECT
          p.id AS produit_id,
          p.nom,
          COALESCE(SUM(lv.quantite), 0)::numeric AS quantite_vendue,
          COALESCE(SUM(lv.sous_total), 0)::numeric AS ca_ligne
        FROM lignes_vente lv
        JOIN ventes v ON v.id = lv.vente_id
        JOIN produits p ON p.id = lv.produit_id
        WHERE ${condVentes.join(' AND ')}
        GROUP BY p.id, p.nom
        ORDER BY ca_ligne DESC
        LIMIT 6
        `,
        paramsVentes
      ),

      // Lots expirant dans les 3 prochains mois (vue métier)
      db.query(
        `
        SELECT
          lot_id,
          ville,
          produit_id,
          designation,
          date_peremption,
          jours_restants,
          quantite_restante,
          prix_achat,
          statut
        FROM vue_lots_expiration_3_mois
        WHERE structure_id = $1::uuid
        ${villeFiltre ? 'AND LOWER(TRIM(ville)) = LOWER(TRIM($2::text))' : ''}
        ORDER BY date_peremption ASC
        LIMIT 25
        `,
        villeFiltre ? [structureId, villeFiltre] : [structureId]
      ),

      // Alertes stock sous seuil (vue stock vendable)
      db.query(
        `
        SELECT
          s.produit_id,
          s.designation,
          s.ville,
          s.quantite_vendable,
          p.seuil_alerte
        FROM vue_stock_vendeur_ville s
        JOIN produits p ON p.id = s.produit_id
        WHERE s.structure_id = $1::uuid
          ${villeFiltre ? 'AND LOWER(TRIM(s.ville)) = LOWER(TRIM($2::text))' : ''}
          AND s.quantite_vendable <= p.seuil_alerte
        ORDER BY s.quantite_vendable ASC
        LIMIT 15
        `,
        villeFiltre ? [structureId, villeFiltre] : [structureId]
      ),
    ]);

    return res.status(200).json({
      ville: villeFiltre || null,
      kpis: kpisRes.rows[0] || {},
      serie_ventes_14j: serieVentesRes.rows || [],
      ventes_par_ville: ventesParVilleRes.rows || [],
      paiements: paiementsRes.rows || [],
      top_produits: topProduitsRes.rows || [],
      lots_expiration_3_mois: expirationRes.rows || [],
      alertes_stock: alertesStockRes.rows || [],
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = { obtenirDashboard };