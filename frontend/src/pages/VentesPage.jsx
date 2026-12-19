import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { apiRequest } from '../services/api';
import { useSession } from '../context/SessionContext';
import '../css/VentesPage.css';

const TODAY_ISO = () => new Date().toISOString().slice(0, 10);

function estLotExpire(lot) {
  if (String(lot?.statut || '').trim().toUpperCase() === 'PERIME') return true;
  if (!lot?.date_peremption) return false;
  return String(lot.date_peremption).slice(0, 10) < TODAY_ISO();
}

function getStockVendablePourVille(produit, ville) {
  if (!produit) return 0;

  if (Array.isArray(produit.lots) && produit.lots.length > 0) {
    const villeLower = String(ville || '').trim().toLowerCase();
    const lotsFiltres = produit.lots.filter((l) => {
      const matchVille =
        !villeLower || !l.ville || String(l.ville).trim().toLowerCase() === villeLower;
      return matchVille && Number(l.quantite_restante ?? 0) > 0 && !estLotExpire(l);
    });
    return lotsFiltres.reduce((sum, l) => sum + Number(l.quantite_restante || 0), 0);
  }

  if (produit.quantite_vendable !== undefined && produit.quantite_vendable !== null) {
    return Number(produit.quantite_vendable);
  }

  if (produit.stock_total !== undefined && produit.stock_total !== null) {
    return Number(produit.stock_total);
  }

  return 0;
}

function estProduitVendable(p, ville) {
  if (!p) return false;
  if (p.actif === false || p.visible_aux_utilisateurs === false) return false;
  if (p.est_perime === true || p.perime === true || p.expire === true) return false;

  if (p.date_peremption && String(p.date_peremption).slice(0, 10) < TODAY_ISO()) {
    return false;
  }

  if (Array.isArray(p.lots) && p.lots.length > 0) {
    const stockVille = getStockVendablePourVille(p, ville);
    return stockVille > 0;
  }

  if (p.quantite_vendable !== undefined && p.quantite_vendable !== null) {
    if (Number(p.quantite_vendable) <= 0) return false;
  }

  return true;
}

function getPrixUnitaireProduit(p, tarifsByProduitId = {}) {
  const tarifVille = p?.id !== undefined ? tarifsByProduitId[String(p.id)] : undefined;
  const val =
    tarifVille !== undefined && tarifVille !== null
      ? tarifVille
      : p?.prix_vente ?? p?.prix_unitaire ?? p?.prix ?? 0;
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function formatMontant(val) {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function getInitialesStructure(nom) {
  const parts = String(nom || 'ET')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (parts[0]?.[0] || 'E') + (parts[1]?.[0] || parts[0]?.[1] || 'T');
}

function normaliserLogoStructure(rawLogo) {
  if (!rawLogo || typeof rawLogo !== 'string') return null;
  const val = rawLogo.trim();
  if (!val) return null;

  if (
    val.startsWith('data:image/') ||
    val.startsWith('http://') ||
    val.startsWith('https://') ||
    val.startsWith('blob:')
  ) {
    return val;
  }

  const base64Clean = val.replace(/\s+/g, '');
  if (/^[A-Za-z0-9+/=]{120,}$/.test(base64Clean)) {
    const mime = base64Clean.startsWith('/9j/')
      ? 'image/jpeg'
      : base64Clean.startsWith('iVBOR')
        ? 'image/png'
        : base64Clean.startsWith('R0lGOD')
          ? 'image/gif'
          : base64Clean.startsWith('UklGR')
            ? 'image/webp'
            : 'image/png';
    return `data:${mime};base64,${base64Clean}`;
  }

  return val.startsWith('/') ? val : `/${val}`;
}

export default function VentesPage() {
  const { structure, user, villes, realtimeTick } = useSession();

  const [produits, setProduits] = useState([]);
  const [tarifsVille, setTarifsVille] = useState([]);
  const [ventes, setVentes] = useState([]);
  const [recherche, setRecherche] = useState('');
  const [produitId, setProduitId] = useState('');
  const [quantite, setQuantite] = useState('1');
  const [panier, setPanier] = useState([]);
  const [remise, setRemise] = useState('0');
  const [modePaiement, setModePaiement] = useState('ESPECES');
  const [villeSelectionnee, setVilleSelectionnee] = useState(user?.ville || '');

  const [confirmationVente, setConfirmationVente] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [alert, setAlert] = useState(null);

  const [recuActif, setRecuActif] = useState(null);
  const [loadingRecuId, setLoadingRecuId] = useState(null);
  const [logoRecuResolved, setLogoRecuResolved] = useState(null);
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    if (user?.ville) {
      setVilleSelectionnee(user.ville);
    } else if (villes.length > 0 && !villeSelectionnee) {
      setVilleSelectionnee(villes[0].nom);
    }
  }, [user?.ville, villes, villeSelectionnee]);

  const villeActive = user?.role === 'VENDEUR' ? user?.ville || '' : villeSelectionnee;

  const chargerVentesEtStock = useCallback(async () => {
    if (!structure?.id) return;
    try {
      const villeQuery =
        user?.role !== 'VENDEUR' && villeActive
          ? `?ville=${encodeURIComponent(villeActive)}`
          : '';
      const tarifsQuery = villeActive
        ? `?ville=${encodeURIComponent(villeActive)}`
        : '';

      const [prodRows, ventesRows, tarifsRows] = await Promise.all([
        apiRequest('/produits').catch(() => []),
        apiRequest(`/ventes${villeQuery}`).catch(() => []),
        apiRequest(`/tarifs${tarifsQuery}`).catch(() => []),
      ]);

      setProduits(Array.isArray(prodRows) ? prodRows : []);
      setVentes(Array.isArray(ventesRows) ? ventesRows : []);
      setTarifsVille(Array.isArray(tarifsRows) ? tarifsRows : []);
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    }
  }, [structure?.id, user?.role, villeActive]);

  useEffect(() => {
    chargerVentesEtStock();
  }, [chargerVentesEtStock, realtimeTick]);

  const tarifsByProduitId = useMemo(() => {
    const map = {};
    const villeLower = String(villeActive || '').trim().toLowerCase();
    for (const t of tarifsVille) {
      if (!t || t.produit_id === undefined || t.produit_id === null) continue;
      const matchVille =
        !villeLower || !t.ville || String(t.ville).trim().toLowerCase() === villeLower;
      if (matchVille) {
        map[String(t.produit_id)] = t.prix_vente;
      }
    }
    return map;
  }, [tarifsVille, villeActive]);

  const produitsVendables = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return produits
      .filter((p) => estProduitVendable(p, villeActive))
      .filter((p) => (!q ? true : String(p.nom || '').toLowerCase().includes(q)));
  }, [produits, villeActive, recherche]);

  const produitCourant = useMemo(
    () => produitsVendables.find((p) => String(p.id) === String(produitId)),
    [produitsVendables, produitId]
  );

  const stockDisponible = useMemo(() => {
    if (!produitCourant) return null;
    if (Array.isArray(produitCourant.lots) && produitCourant.lots.length > 0) {
      return getStockVendablePourVille(produitCourant, villeActive);
    }
    if (
      produitCourant.quantite_vendable !== undefined &&
      produitCourant.quantite_vendable !== null
    ) {
      return Number(produitCourant.quantite_vendable);
    }
    return null;
  }, [produitCourant, villeActive]);

  const prixCourant = useMemo(
    () => (produitCourant ? getPrixUnitaireProduit(produitCourant, tarifsByProduitId) : 0),
    [produitCourant, tarifsByProduitId]
  );

  function ajouterAuPanier() {
    if (!produitCourant) return;
    const qteNum = Number(quantite);
    if (!Number.isFinite(qteNum) || qteNum <= 0) {
      setAlert({ type: 'warning', text: 'Saisissez une quantité supérieure à 0.' });
      return;
    }
    if (stockDisponible !== null && qteNum > stockDisponible) {
      setAlert({
        type: 'warning',
        text: `Stock vendable insuffisant (${stockDisponible} max).`,
      });
      return;
    }

    setAlert(null);
    setPanier((prev) => {
      const idx = prev.findIndex((item) => String(item.produit_id) === String(produitCourant.id));
      if (idx >= 0) {
        const next = [...prev];
        const cumul = Number(next[idx].quantite) + qteNum;
        next[idx] = {
          ...next[idx],
          prix_unitaire: prixCourant,
          quantite: stockDisponible !== null ? Math.min(cumul, stockDisponible) : cumul,
        };
        return next;
      }
      return [
        ...prev,
        {
          produit_id: produitCourant.id,
          nom: produitCourant.nom,
          prix_unitaire: prixCourant,
          quantite: qteNum,
        },
      ];
    });
    setQuantite('1');
  }

  function retirerDuPanier(id) {
    setPanier((prev) => prev.filter((item) => String(item.produit_id) !== String(id)));
  }

  const montantBrutEstime = useMemo(
    () =>
      panier.reduce(
        (acc, item) => acc + Number(item.prix_unitaire || 0) * Number(item.quantite || 0),
        0
      ),
    [panier]
  );

  const remiseNum = Math.max(0, Number(remise || 0));
  const montantNetEstime = Math.max(0, montantBrutEstime - remiseNum);

  function demanderConfirmationVente(e) {
    e.preventDefault();
    setAlert(null);

    const lignesDetail =
      panier.length > 0
        ? panier.map((item) => ({
            produit_id: item.produit_id,
            nom: item.nom,
            quantite: Number(item.quantite),
            prix_unitaire: Number(item.prix_unitaire || 0),
          }))
        : produitCourant
          ? [
              {
                produit_id: produitCourant.id,
                nom: produitCourant.nom,
                quantite: Number(quantite),
                prix_unitaire: prixCourant,
              },
            ]
          : [];

    if (lignesDetail.length === 0) {
      setAlert({ type: 'warning', text: 'Ajoutez au moins un produit avant d’encaisser.' });
      return;
    }

    const qteInvalide = lignesDetail.some(
      (l) => !Number.isFinite(l.quantite) || l.quantite <= 0
    );
    if (qteInvalide) {
      setAlert({ type: 'warning', text: 'Chaque ligne doit avoir une quantité supérieure à 0.' });
      return;
    }

    const brut = lignesDetail.reduce(
      (sum, l) => sum + Number(l.prix_unitaire || 0) * Number(l.quantite || 0),
      0
    );
    const net = Math.max(0, brut - remiseNum);

    setConfirmationVente({
      ville: villeActive,
      mode_paiement: modePaiement,
      remise: remiseNum,
      brut,
      net,
      lignes: lignesDetail,
    });
  }

  async function confirmerEtEncaisser() {
    if (!confirmationVente) return;
    setSubmitting(true);
    setAlert(null);

    try {
      const venteCree = await apiRequest('/ventes', {
        method: 'POST',
        body: JSON.stringify({
          ...(user?.role !== 'VENDEUR' && confirmationVente.ville
            ? { ville: confirmationVente.ville }
            : {}),
          mode_paiement: confirmationVente.mode_paiement,
          remise: confirmationVente.remise,
          lignes: confirmationVente.lignes.map((l) => ({
            produit_id: l.produit_id,
            quantite: l.quantite,
          })),
        }),
      });

      setConfirmationVente(null);
      setPanier([]);
      setProduitId('');
      setQuantite('1');
      setRemise('0');
      setAlert({
        type: 'success',
        text: `Vente ${venteCree?.numero_ticket || ''} enregistrée et verrouillée (FEFO).`,
      });
      await chargerVentesEtStock();

      if (venteCree?.id) {
        await ouvrirRecu(venteCree.id);
      }
    } catch (err) {
      setConfirmationVente(null);
      setAlert({ type: 'danger', text: err.message });
    } finally {
      setSubmitting(false);
    }
  }

  async function ouvrirRecu(venteId) {
    setLoadingRecuId(venteId);
    setLogoError(false);
    setLogoRecuResolved(null);
    try {
      const detail = await apiRequest(`/ventes/${venteId}`);
      let logoCandidat =
        detail?.structure_logo ||
        detail?.logo ||
        structure?.logo ||
        structure?.logo_url ||
        null;

      if (!logoCandidat && structure?.id) {
        const structRows = await apiRequest('/structures').catch(() => []);
        const courante = Array.isArray(structRows)
          ? structRows.find((s) => String(s.id) === String(structure.id))
          : null;
        logoCandidat = courante?.logo || null;
      }

      setLogoRecuResolved(normaliserLogoStructure(logoCandidat));
      setRecuActif(detail);
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    } finally {
      setLoadingRecuId(null);
    }
  }

  function imprimerRecu() {
    window.print();
  }

  const logoStructure =
    logoRecuResolved ||
    normaliserLogoStructure(
      recuActif?.structure_logo ||
        recuActif?.logo ||
        structure?.logo ||
        structure?.logo_url ||
        structure?.avatar_url
    );

  const nomStructureRecu = recuActif?.structure_nom || structure?.nom || 'Établissement';

  return (
    <div className="ventes-page">
      <div className="ventes-header no-print">
        <div>
          <h1 className="ventes-title">Point de vente (FEFO)</h1>
          <p className="ventes-subtitle">
            Structure : <strong>{structure?.nom || '—'}</strong> · Ville :{' '}
            <strong>{villeActive || '—'}</strong> · Ventes verrouillées après validation
          </p>
        </div>
        <span className="ventes-pill">
          {produitsVendables.length} produit(s) vendable(s)
        </span>
      </div>

      {alert && (
        <div
          className={`alert alert-${alert.type} alert-dismissible fade show no-print`}
          role="alert"
        >
          {alert.text}
          <button type="button" className="btn-close" onClick={() => setAlert(null)} />
        </div>
      )}

      {confirmationVente && (
        <div className="vp-confirm-banner no-print" role="alertdialog" aria-live="assertive">
          <div className="d-flex justify-content-between align-items-start gap-2">
            <div>
              <div className="fw-bold">Confirmer l’enregistrement de cette vente ?</div>
              <div className="small text-muted">
                Une fois validée, la vente ne pourra ni être modifiée ni être supprimée.
              </div>
            </div>
            <button
              type="button"
              className="btn-close"
              disabled={submitting}
              onClick={() => setConfirmationVente(null)}
            />
          </div>

          <div className="vp-confirm-card">
            <div className="mb-1">
              <strong>Ville :</strong> {confirmationVente.ville || '—'} ·{' '}
              <strong>Paiement :</strong> {confirmationVente.mode_paiement} ·{' '}
              <strong>Remise :</strong> {formatMontant(confirmationVente.remise)}
            </div>
            <ul className="mb-1 ps-3">
              {confirmationVente.lignes.map((l, idx) => (
                <li key={`${l.produit_id}-${idx}`}>
                  {l.nom} — Qté : <strong>{l.quantite}</strong> (PU :{' '}
                  {formatMontant(l.prix_unitaire)})
                </li>
              ))}
            </ul>
            <div>
              <strong>Brut estimé :</strong> {formatMontant(confirmationVente.brut)} ·{' '}
              <strong>Net estimé :</strong> {formatMontant(confirmationVente.net)}
            </div>
          </div>

          <div className="d-flex justify-content-end gap-2">
            <button
              type="button"
              className="vp-btn vp-btn-ghost"
              disabled={submitting}
              onClick={() => setConfirmationVente(null)}
            >
              Annuler
            </button>
            <button
              type="button"
              className="vp-btn vp-btn-primary"
              disabled={submitting}
              onClick={confirmerEtEncaisser}
            >
              {submitting ? 'Validation...' : 'Confirmer et encaisser'}
            </button>
          </div>
        </div>
      )}

      {/* ZONE PRINCIPALE : SAISIE + PANIER CÔTE À CÔTE */}
      <div className="ventes-grid no-print">
        <section className="vp-card">
          <div className="vp-card-header">
            <h2 className="vp-card-title">Nouvelle vente</h2>
            <input
              type="search"
              className="vp-search"
              placeholder="Filtrer un produit vendable..."
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
            />
          </div>

          <div className="vp-card-body">
            <form onSubmit={demanderConfirmationVente} noValidate>
              <div className="vp-form-grid">
                {user?.role !== 'VENDEUR' && (
                  <div className="vp-col-4">
                    <label className="vp-label" htmlFor="vp-ville">Ville</label>
                    <select
                      id="vp-ville"
                      className="vp-select"
                      value={villeSelectionnee}
                      disabled={panier.length > 0}
                      title={panier.length > 0 ? 'Videz le panier pour changer de ville' : undefined}
                      onChange={(e) => {
                        setVilleSelectionnee(e.target.value);
                        setProduitId('');
                        setPanier([]);
                      }}
                    >
                      {villes.map((v) => (
                        <option key={v.id} value={v.nom}>
                          {v.nom}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className={user?.role !== 'VENDEUR' ? 'vp-col-8' : 'vp-col-12'}>
                  <label className="vp-label" htmlFor="vp-produit">Produit (hors périmés)</label>
                  <select
                    id="vp-produit"
                    className="vp-select"
                    value={produitId}
                    onChange={(e) => {
                      setProduitId(e.target.value);
                      setQuantite('1');
                    }}
                  >
                    <option value="">-- Choisir un produit --</option>
                    {produitsVendables.map((p) => {
                      const qte =
                        Array.isArray(p.lots) && p.lots.length > 0
                          ? getStockVendablePourVille(p, villeActive)
                          : p.quantite_vendable;
                      const prix = getPrixUnitaireProduit(p, tarifsByProduitId);
                      return (
                        <option key={p.id} value={p.id}>
                          {p.nom}
                          {qte !== undefined && qte !== null ? ` (Stock: ${qte})` : ''}
                          {prix > 0 ? ` — ${formatMontant(prix)}` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="vp-col-4">
                  <label className="vp-label" htmlFor="vp-qte">Quantité</label>
                  <input
                    id="vp-qte"
                    type="number"
                    step="1"
                    min="1"
                    max={stockDisponible !== null ? stockDisponible : undefined}
                    className="vp-input"
                    value={quantite}
                    onChange={(e) => setQuantite(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        ajouterAuPanier();
                      }
                    }}
                  />
                </div>

                <div className="vp-col-8">
                  <label className="vp-label d-none d-md-block">&nbsp;</label>
                  <button
                    type="button"
                    className="vp-btn vp-btn-outline w-100"
                    disabled={
                      !produitId ||
                      (stockDisponible !== null &&
                        (stockDisponible <= 0 || Number(quantite) > stockDisponible))
                    }
                    onClick={ajouterAuPanier}
                  >
                    + Ajouter au panier
                  </button>
                </div>
              </div>

              <div className="vp-meta-strip">
                <span>
                  Stock ville : <strong>{stockDisponible ?? '—'}</strong>
                </span>
                <span>
                  PU tarifé : <strong>{produitCourant ? formatMontant(prixCourant) : '—'}</strong>
                </span>
                <span>
                  Ligne :{' '}
                  <strong>
                    {produitCourant ? formatMontant(prixCourant * Math.max(0, Number(quantite) || 0)) : '—'}
                  </strong>
                </span>
              </div>

              {produitCourant && stockDisponible !== null && Number(quantite) > stockDisponible && (
                <div className="small text-danger mt-2 fw-medium">
                  Quantité supérieure au stock vendable ({stockDisponible} max).
                </div>
              )}

              <hr className="my-3 border-light-subtle" />

              <div className="vp-form-grid">
                <div className="vp-col-6">
                  <label className="vp-label" htmlFor="vp-paiement">Mode de paiement</label>
                  <select
                    id="vp-paiement"
                    className="vp-select"
                    value={modePaiement}
                    onChange={(e) => setModePaiement(e.target.value)}
                  >
                    <option value="ESPECES">ESPECES</option>
                    <option value="MOBILE_MONEY">MOBILE_MONEY</option>
                    <option value="CARTE">CARTE</option>
                  </select>
                </div>

                <div className="vp-col-6">
                  <label className="vp-label" htmlFor="vp-remise">Remise globale</label>
                  <input
                    id="vp-remise"
                    type="number"
                    step="1"
                    min="0"
                    className="vp-input"
                    value={remise}
                    onChange={(e) => setRemise(e.target.value)}
                  />
                </div>

                <div className="vp-col-12 mt-1">
                  <button
                    type="submit"
                    className="vp-btn vp-btn-primary w-100"
                    disabled={
                      submitting ||
                      (panier.length === 0 &&
                        (!produitId || (stockDisponible !== null && stockDisponible <= 0)))
                    }
                  >
                    {submitting
                      ? 'Validation...'
                      : panier.length > 0
                        ? `Encaisser le panier (${panier.length}) & Ticket`
                        : 'Encaisser & Générer le ticket'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </section>

        <aside className="vp-card">
          <div className="vp-card-header">
            <h2 className="vp-card-title">Panier ({panier.length})</h2>
            {panier.length > 0 && (
              <button
                type="button"
                className="vp-btn-danger-sm"
                onClick={() => setPanier([])}
              >
                Vider
              </button>
            )}
          </div>

          <div className="vp-card-body">
            {panier.length === 0 ? (
              <div className="vp-panier-empty">
                Aucun article ajouté. Sélectionnez un produit ou encaissez directement.
              </div>
            ) : (
              <div className="vp-panier-list">
                {panier.map((item) => (
                  <div key={item.produit_id} className="vp-panier-item">
                    <div>
                      <div className="fw-semibold">{item.nom}</div>
                      <div className="small text-muted">
                        {item.quantite} × {formatMontant(item.prix_unitaire)}
                      </div>
                    </div>
                    <div className="d-flex align-items-center gap-2">
                      <span className="fw-bold">
                        {formatMontant(Number(item.prix_unitaire) * Number(item.quantite))}
                      </span>
                      <button
                        type="button"
                        className="vp-btn-danger-sm"
                        onClick={() => retirerDuPanier(item.produit_id)}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="vp-summary-box">
              <div className="vp-summary-row">
                <span className="text-muted">Montant brut estimé</span>
                <strong>{formatMontant(montantBrutEstime)}</strong>
              </div>
              <div className="vp-summary-row">
                <span className="text-muted">Remise</span>
                <span>-{formatMontant(remiseNum)}</span>
              </div>
              <div className="vp-summary-total">
                <span>Net à payer</span>
                <span>{formatMontant(montantNetEstime)}</span>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* HISTORIQUE DES VENTES */}
      <section className="vp-card no-print">
        <div className="vp-card-header">
          <h2 className="vp-card-title">Historique des ventes</h2>
          <span className="badge text-bg-secondary">{ventes.length}</span>
        </div>
        <div className="table-responsive">
          <table className="table table-hover table-sm align-middle mb-0">
            <thead className="table-light">
              <tr>
                <th>Ticket</th>
                <th>Ville</th>
                <th>Vendeur</th>
                <th>Paiement</th>
                <th>Statut</th>
                <th className="text-end">Montant net</th>
                <th className="text-end">Reçu</th>
              </tr>
            </thead>
            <tbody>
              {ventes.map((v) => {
                const estAnnulee = String(v.statut || '').toUpperCase() === 'ANNULEE';
                const isLoadingThis = loadingRecuId === v.id;
                return (
                  <tr key={v.id} className={estAnnulee ? 'table-light text-muted' : ''}>
                    <td className="fw-semibold">{v.numero_ticket || '—'}</td>
                    <td>{v.ville}</td>
                    <td>{v.vendeur_nom}</td>
                    <td>{v.mode_paiement}</td>
                    <td>
                      <span
                        className={`badge ${estAnnulee ? 'text-bg-danger' : 'text-bg-success'}`}
                      >
                        {v.statut || 'VALIDEE'}
                      </span>
                    </td>
                    <td className="text-end fw-semibold">{formatMontant(v.montant_net)}</td>
                    <td className="text-end">
                      <button
                        type="button"
                        className="vp-btn vp-btn-ghost py-1 px-2"
                        disabled={isLoadingThis}
                        onClick={() => ouvrirRecu(v.id)}
                      >
                        {isLoadingThis ? 'Chargement...' : 'Reçu'}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {ventes.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center text-muted py-4">
                    Aucune vente disponible.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* MODALE REÇU AVEC LOGO DE LA STRUCTURE */}
      {recuActif && (
        <div
          className="modal fade show d-block"
          tabIndex="-1"
          role="dialog"
          aria-modal="true"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
        >
          <div className="modal-dialog modal-dialog-centered" role="document">
            <div className="modal-content border-0 shadow-lg">
              <div className="modal-header no-print">
                <h5 className="modal-title">Reçu — {recuActif.numero_ticket}</h5>
                <button
                  type="button"
                  className="btn-close"
                  aria-label="Fermer"
                  onClick={() => setRecuActif(null)}
                />
              </div>

              <div className="modal-body" id="zone-recu-imprimable">
                <div className="vp-recu-header">
                  <div className="vp-recu-logo-wrap">
                    {logoStructure && !logoError ? (
                      <img
                        src={logoStructure}
                        alt={`Logo ${nomStructureRecu}`}
                        className="vp-recu-logo"
                        onError={() => setLogoError(true)}
                      />
                    ) : (
                      <div className="vp-recu-logo-fallback">
                        {getInitialesStructure(nomStructureRecu)}
                      </div>
                    )}
                  </div>
                  <div className="fw-bold fs-6">{nomStructureRecu}</div>
                  <div className="small text-muted">
                    Ville : {recuActif.ville} · Ticket : <strong>{recuActif.numero_ticket}</strong>
                  </div>
                  <div className="small text-muted">
                    Vendeur : {recuActif.vendeur_nom || '—'} · Statut :{' '}
                    <strong>{recuActif.statut || 'VALIDEE'}</strong>
                  </div>
                  <div className="small text-muted">
                    {recuActif.date_vente
                      ? new Date(recuActif.date_vente).toLocaleString('fr-FR')
                      : ''}
                  </div>
                </div>

                <table className="table table-sm mb-3">
                  <thead>
                    <tr>
                      <th>Article</th>
                      <th className="text-end">PU</th>
                      <th className="text-end">Qté</th>
                      <th className="text-end">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(recuActif.lignes || []).map((l, i) => (
                      <tr key={l.id || i}>
                        <td>{l.produit_nom}</td>
                        <td className="text-end">{formatMontant(l.prix_unitaire)}</td>
                        <td className="text-end">{l.quantite}</td>
                        <td className="text-end">{formatMontant(l.sous_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="border-top pt-2 small">
                  <div className="d-flex justify-content-between">
                    <span>Montant brut</span>
                    <span>{formatMontant(recuActif.montant_brut)}</span>
                  </div>
                  <div className="d-flex justify-content-between">
                    <span>Remise</span>
                    <span>-{formatMontant(recuActif.remise)}</span>
                  </div>
                  <div className="d-flex justify-content-between fw-bold fs-6 mt-1">
                    <span>Net à payer ({recuActif.mode_paiement})</span>
                    <span>{formatMontant(recuActif.montant_net)}</span>
                  </div>
                </div>
              </div>

              <div className="modal-footer no-print">
                <button
                  type="button"
                  className="vp-btn vp-btn-ghost"
                  onClick={() => setRecuActif(null)}
                >
                  Fermer
                </button>
                <button type="button" className="vp-btn vp-btn-primary" onClick={imprimerRecu}>
                  Imprimer le reçu
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}