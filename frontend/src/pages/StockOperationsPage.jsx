// src/pages/StockOperationsPage.jsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Modal } from 'bootstrap';
import { apiRequest } from '../services/api';
import { useSession } from '../context/SessionContext';
import '../css/StockPage.css';

function formatDateCourte(val) {
  if (!val) return '—';
  const s = String(val).slice(0, 10);
  return s || '—';
}

function getNomProduitExpiration(lot) {
  return (
    lot?.produit_nom ||
    lot?.nom_produit ||
    lot?.produit?.nom ||
    lot?.designation ||
    'Produit non renseigné'
  );
}

function getEtatExpiration(lot) {
  const dateExp = lot?.date_peremption ? String(lot.date_peremption).slice(0, 10) : null;
  const todayIso = new Date().toISOString().slice(0, 10);
  const jours = Number(lot?.jours_restants);

  if (String(lot?.statut || '').toUpperCase() === 'PERIME') {
    return 'PERIME';
  }
  if ((dateExp && dateExp < todayIso) || (!Number.isNaN(jours) && jours < 0)) {
    return 'PERIME';
  }

  const raw =
    lot?.etat_expiration ||
    lot?.statut_expiration ||
    lot?.etat ||
    lot?.statut;

  if (raw) return String(raw);
  if (!Number.isNaN(jours)) {
    if (jours === 0) return 'Expire aujourd’hui';
    return `Expire dans ${jours} j`;
  }
  return 'Alerte';
}

export default function StockOperationsPage() {
  const { structure, user, villes, realtimeTick } = useSession();

  const [produits, setProduits] = useState([]);
  const [lotsExpiration, setLotsExpiration] = useState([]);
  const [fournisseurs, setFournisseurs] = useState([]);
  const [rechercheProduit, setRechercheProduit] = useState('');
  const [produitVerrouille, setProduitVerrouille] = useState(false);

  const [openExpiration, setOpenExpiration] = useState(true);
  const [openVisibilite, setOpenVisibilite] = useState(true);

  const [busyProduitId, setBusyProduitId] = useState(null);
  const [busyLotId, setBusyLotId] = useState(null);
  const [busyLotActionId, setBusyLotActionId] = useState(null);
  const [banner, setBanner] = useState(null);
  const [toasts, setToasts] = useState([]);

  const modalElRef = useRef(null);
  const modalInstanceRef = useRef(null);
  const toastTimersRef = useRef(new Map());

  const [modeNouveauProduit, setModeNouveauProduit] = useState(false);
  const [produitId, setProduitId] = useState('');
  const [nomProduit, setNomProduit] = useState('');
  const [fournisseurId, setFournisseurId] = useState('');
  const [referenceBon, setReferenceBon] = useState('');
  const [prixAchat, setPrixAchat] = useState('');
  const [datePeremption, setDatePeremption] = useState('');
  const [repartitions, setRepartitions] = useState([]);
  const [submittingAppro, setSubmittingAppro] = useState(false);
  const [modalError, setModalError] = useState('');

  // Modal modification produit
  const [produitEnEdition, setProduitEnEdition] = useState(null);
  const [formProduit, setFormProduit] = useState({
    nom: '',
    seuil_alerte: '0',
    visible_aux_utilisateurs: true,
    actif: true,
  });
  const [savingProduit, setSavingProduit] = useState(false);

  // Modal modification lot (avant toute vente)
  const [lotEnEdition, setLotEnEdition] = useState(null);
  const [formLot, setFormLot] = useState({
    quantite: '',
    prix_vente: '',
    date_peremption: '',
  });

  const dismissToast = useCallback((id) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (text, type = 'success') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((prev) => [...prev.slice(-3), { id, text, type }]);
      const timer = setTimeout(() => {
        dismissToast(id);
      }, 4000);
      toastTimersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  useEffect(() => {
    return () => {
      toastTimersRef.current.forEach((timer) => clearTimeout(timer));
      toastTimersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const el = modalElRef.current;
    if (!el) return;

    const instance = Modal.getOrCreateInstance(el, {
      backdrop: true,
      keyboard: true,
    });
    modalInstanceRef.current = instance;

    return () => {
      instance.hide();
      instance.dispose();
      modalInstanceRef.current = null;
      document.querySelectorAll('.modal-backdrop').forEach((b) => b.remove());
      document.body.classList.remove('modal-open');
      document.body.style.removeProperty('overflow');
      document.body.style.removeProperty('padding-right');
    };
  }, []);

  useEffect(() => {
    if (villes.length > 0) {
      setRepartitions((prev) =>
        villes.map((v) => {
          const existing = prev.find((r) => r.ville === v.nom);
          return existing || { ville: v.nom, quantite: '', prix_vente: '' };
        })
      );
    }
  }, [villes]);

  const chargerTout = useCallback(async () => {
    if (!structure?.id) return;
    try {
      const [prodRows, expRows, fourRows] = await Promise.all([
        apiRequest('/produits'),
        apiRequest('/approvisionnements/expiration-3-mois').catch(() => []),
        apiRequest('/fournisseurs').catch(() => []),
      ]);
      setProduits(Array.isArray(prodRows) ? prodRows : []);
      setLotsExpiration(Array.isArray(expRows) ? expRows : []);
      setFournisseurs(Array.isArray(fourRows) ? fourRows : []);
    } catch (err) {
      setBanner({ type: 'danger', text: err.message });
    }
  }, [structure?.id]);

  useEffect(() => {
    chargerTout();
  }, [chargerTout, realtimeTick]);

  function ouvrirModalAppro(preselectedId = '') {
    setModalError('');

    if (preselectedId) {
      setModeNouveauProduit(false);
      setProduitId(String(preselectedId));
      setProduitVerrouille(true);
    } else {
      setProduitId('');
      setProduitVerrouille(false);
    }

    const villesDisponibles =
      villes.length > 0
        ? villes.map((v) => v.nom)
        : [user?.ville || structure?.ville].filter(Boolean);

    if (villesDisponibles.length > 0) {
      setRepartitions((prev) =>
        villesDisponibles.map((nomVille) => {
          const existing = prev.find((r) => r.ville === nomVille);
          return existing || { ville: nomVille, quantite: '', prix_vente: '' };
        })
      );
    }

    const el = modalElRef.current;
    if (el) {
      const instance = modalInstanceRef.current || Modal.getOrCreateInstance(el);
      modalInstanceRef.current = instance;
      instance.show();
    }
  }

  function fermerModalAppro() {
    const el = modalElRef.current;
    if (el) {
      const instance = modalInstanceRef.current || Modal.getInstance(el);
      instance?.hide();
    }
  }

  function majRepartition(index, champ, valeur) {
    setRepartitions((prev) =>
      prev.map((ligne, idx) => (idx === index ? { ...ligne, [champ]: valeur } : ligne))
    );
  }

  async function handleApproSubmit(e) {
    e.preventDefault();
    setModalError('');

    if (!modeNouveauProduit && !produitId) {
      setModalError('Sélectionnez un produit existant ou cochez "Nouveau produit".');
      return;
    }
    if (modeNouveauProduit && !nomProduit.trim()) {
      setModalError('Saisissez le nom du nouveau produit.');
      return;
    }

    const lignesActives = repartitions
      .filter((r) => Number(r.quantite) > 0)
      .map((r) => ({
        ville: r.ville,
        quantite: Number(r.quantite),
        ...(r.prix_vente !== '' && Number(r.prix_vente) >= 0
          ? { prix_vente: Number(r.prix_vente) }
          : {}),
      }));

    if (lignesActives.length === 0) {
      setModalError('Saisissez une quantité supérieure à 0 pour au moins une ville.');
      return;
    }

    setSubmittingAppro(true);
    try {
      await apiRequest('/approvisionnements', {
        method: 'POST',
        body: JSON.stringify({
          produit_id: modeNouveauProduit ? null : produitId,
          nom_produit: modeNouveauProduit ? nomProduit.trim() : null,
          fournisseur_id: fournisseurId || null,
          reference_bon: referenceBon.trim() || null,
          prix_achat: Number(prixAchat || 0),
          date_peremption: datePeremption || null,
          repartitions: lignesActives,
        }),
      });

      setRepartitions((prev) => prev.map((r) => ({ ...r, quantite: '', prix_vente: '' })));
      setNomProduit('');
      setReferenceBon('');
      setPrixAchat('');
      setDatePeremption('');
      fermerModalAppro();
      setBanner(null);
      showToast('Produits enregistrés avec succès.', 'success');
      await chargerTout();
    } catch (err) {
      setModalError(err.message);
    } finally {
      setSubmittingAppro(false);
    }
  }

  // --- MODAL MODIFICATION PRODUIT ---
  function ouvrirEditionProduit(produit) {
    setProduitEnEdition(produit);
    setFormProduit({
      nom: produit.nom || '',
      seuil_alerte: String(produit.seuil_alerte ?? 0),
      visible_aux_utilisateurs: Boolean(produit.visible_aux_utilisateurs ?? true),
      actif: Boolean(produit.actif ?? true),
    });
  }

  function fermerEditionProduit() {
    if (savingProduit) return;
    setProduitEnEdition(null);
  }

  async function handleSauvegarderProduit(e) {
    e.preventDefault();
    if (!produitEnEdition?.id) return;

    const nomClean = String(formProduit.nom || '').trim();
    if (!nomClean) {
      setBanner({ type: 'danger', text: 'Le nom du produit est requis.' });
      return;
    }

    setSavingProduit(true);
    setBanner(null);
    try {
      await apiRequest(`/produits/${produitEnEdition.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          nom: nomClean,
          seuil_alerte: Number(formProduit.seuil_alerte || 0),
          visible_aux_utilisateurs: Boolean(formProduit.visible_aux_utilisateurs),
          actif: Boolean(formProduit.actif),
        }),
      });
      setProduitEnEdition(null);
      showToast(`Produit "${nomClean}" mis à jour avec succès.`, 'success');
      await chargerTout();
    } catch (err) {
      setBanner({ type: 'danger', text: err.message });
    } finally {
      setSavingProduit(false);
    }
  }

  async function handleToggleVisibilite(produit) {
    setBusyProduitId(produit.id);
    setBanner(null);
    try {
      await apiRequest(`/produits/${produit.id}/visibilite`, {
        method: 'PATCH',
        body: JSON.stringify({
          visible_aux_utilisateurs: !produit.visible_aux_utilisateurs,
        }),
      });
      showToast(
        `Produit "${produit.nom}" ${!produit.visible_aux_utilisateurs ? 'autorisé à la vente' : 'bloqué à la vente'}.`,
        'success'
      );
      await chargerTout();
    } catch (err) {
      setBanner({ type: 'danger', text: err.message });
    } finally {
      setBusyProduitId(null);
    }
  }

  async function handleRebutLot(lot) {
    const lotId = lot.lot_id || lot.id;
    setBusyLotId(lotId);
    setBanner(null);
    try {
      await apiRequest('/rebuts', {
        method: 'POST',
        body: JSON.stringify({
          lot_id: lotId,
          produit_id: lot.produit_id,
          ville: lot.ville,
          quantite_rebutee: Number(lot.quantite_restante || 0),
          motif: 'PERIME',
          commentaire: 'Vidage lot expiré ou proche expiration',
        }),
      });
      showToast(
        `Lot de "${getNomProduitExpiration(lot)}" (${lot.ville || '—'}) vidé et marqué PERIME.`,
        'success'
      );
      await chargerTout();
    } catch (err) {
      setBanner({ type: 'danger', text: err.message });
      showToast(err.message, 'danger');
    } finally {
      setBusyLotId(null);
    }
  }

  function peutModifierOuSupprimerLot(produit, lot) {
    const venteDejaLancee =
      Boolean(produit?.a_des_ventes) ||
      Boolean(produit?.vente_commencee) ||
      Boolean(lot?.a_des_ventes) ||
      Number(lot?.quantite_restante ?? 0) < Number(lot?.quantite_initiale ?? 0);

    return !venteDejaLancee;
  }

  function ouvrirEditionLot(produit, lot) {
    if (!peutModifierOuSupprimerLot(produit, lot)) {
      showToast(
        'Ce lot ne peut plus être modifié car la vente a déjà commencé pour ce produit.',
        'warning'
      );
      return;
    }

    setLotEnEdition({ ...lot, produit_id: produit.id, produit_nom: produit.nom });
    setFormLot({
      quantite: String(lot.quantite_restante ?? lot.quantite_initiale ?? ''),
      prix_vente: lot.prix_vente ?? '',
      date_peremption: lot.date_peremption ? String(lot.date_peremption).slice(0, 10) : '',
    });
  }

  async function handleSauvegarderLot(e) {
    e.preventDefault();
    if (!lotEnEdition) return;

    setBusyLotActionId(lotEnEdition.id);
    setBanner(null);
    try {
      await apiRequest(`/approvisionnements/lots/${lotEnEdition.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          quantite: Number(formLot.quantite),
          date_peremption: formLot.date_peremption || null,
        }),
      });
      setLotEnEdition(null);
      showToast('Lot mis à jour avec succès.', 'success');
      await chargerTout();
    } catch (err) {
      setBanner({ type: 'danger', text: err.message });
    } finally {
      setBusyLotActionId(null);
    }
  }

  async function handleSupprimerLot(produit, lot) {
    if (!peutModifierOuSupprimerLot(produit, lot)) {
      showToast(
        'Suppression impossible : des ventes ont déjà démarré pour ce produit.',
        'warning'
      );
      return;
    }

    setBusyLotActionId(lot.id);
    setBanner(null);
    try {
      await apiRequest(`/approvisionnements/lots/${lot.id}`, {
        method: 'DELETE',
      });
      if (lotEnEdition?.id === lot.id) {
        setLotEnEdition(null);
      }
      showToast(`Lot supprimé pour "${produit.nom}".`, 'success');
      await chargerTout();
    } catch (err) {
      setBanner({ type: 'danger', text: err.message });
    } finally {
      setBusyLotActionId(null);
    }
  }

  const produitsFiltres = produits.filter((p) =>
    String(p.nom || '').toLowerCase().includes(rechercheProduit.trim().toLowerCase())
  );

  return (
    <div className="container-fluid py-4 stock-ops-page">
      {/* TOASTS DE VALIDATION */}
      <div
        className="toast-container position-fixed top-0 end-0 p-3"
        aria-live="polite"
        aria-atomic="true"
      >
        {toasts.map((t) => {
          const bgClass =
            t.type === 'warning'
              ? 'text-bg-warning'
              : t.type === 'danger'
                ? 'text-bg-danger'
                : 'text-bg-success';

          return (
            <div
              key={t.id}
              className={`toast show align-items-center ${bgClass} border-0 mb-2`}
              role="status"
            >
              <div className="d-flex">
                <div className="toast-body fw-medium">{t.text}</div>
                <button
                  type="button"
                  className={`btn-close ${t.type === 'warning' ? '' : 'btn-close-white'} me-2 m-auto`}
                  aria-label="Fermer"
                  onClick={() => dismissToast(t.id)}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* EN-TÊTE */}
      <div className="stock-ops-header">
        <div>
          <h1 className="stock-ops-title">Stock, Expirations &amp; Visibilité</h1>
          <span className="text-muted small">
            Structure : <strong>{structure?.nom}</strong>
          </span>
        </div>

        <div className="d-flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => ouvrirModalAppro('')}
          >
            + Approvisionnement multi-villes
          </button>

          <button
            type="button"
            className="btn btn-outline-warning text-dark"
            aria-expanded={openExpiration}
            aria-controls="collapseExpiration3Mois"
            onClick={() => setOpenExpiration((prev) => !prev)}
          >
            Expirations moins de 3 mois ({lotsExpiration.length})
          </button>

          <button
            type="button"
            className="btn btn-outline-secondary"
            aria-expanded={openVisibilite}
            aria-controls="collapseProduitsVisibilite"
            onClick={() => setOpenVisibilite((prev) => !prev)}
          >
            Catalogue &amp; visibilité ({produits.length})
          </button>
        </div>
      </div>

      {banner && (
        <div className={`alert alert-${banner.type} alert-dismissible fade show`} role="alert">
          {banner.text}
          <button type="button" className="btn-close" onClick={() => setBanner(null)} />
        </div>
      )}

      {/* COLLAPSE 1 : Expirations < 3 mois + Rebut */}
      <div className={`collapse mb-4 ${openExpiration ? 'show' : ''}`} id="collapseExpiration3Mois">
        <div className="card border-warning">
          <div className="card-header bg-warning-subtle d-flex justify-content-between align-items-center">
            <strong>Lots expirant dans les 3 mois</strong>
            <span className="badge text-bg-warning">{lotsExpiration.length}</span>
          </div>
          <div className="card-body p-0">
            {lotsExpiration.length === 0 ? (
              <div className="p-3 text-muted">Aucun lot critique dans les 3 prochains mois.</div>
            ) : (
              <div className="table-responsive">
                <table className="table table-hover table-sm align-middle mb-0">
                  <thead className="table-light">
                    <tr>
                      <th>Produit</th>
                      <th>Ville</th>
                      <th>Péremption</th>
                      <th>Reste</th>
                      <th>État</th>
                      <th className="text-end">Rebut</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lotsExpiration.map((lot, idx) => {
                      const lotId = lot.lot_id || lot.id;
                      const nomExp = getNomProduitExpiration(lot);
                      const etatExp = getEtatExpiration(lot);
                      const jours = lot?.jours_restants;
                      const reste = Number(lot?.quantite_restante ?? 0);

                      return (
                        <tr key={lotId ? `exp-${lotId}-${idx}` : `exp-${nomExp}-${idx}`}>
                          <td className="fw-medium">{nomExp}</td>
                          <td>{lot.ville || '—'}</td>
                          <td>
                            {formatDateCourte(lot.date_peremption)}{' '}
                            {jours != null && (
                              <span className="text-muted small">({jours} j)</span>
                            )}
                          </td>
                          <td>{reste}</td>
                          <td>
                            <span
                              className={`badge ${
                                etatExp === 'PERIME' || Number(jours) < 0
                                  ? 'text-bg-dark'
                                  : 'text-bg-danger'
                              }`}
                            >
                              {etatExp}
                            </span>
                          </td>
                          <td className="text-end">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger"
                              disabled={busyLotId === lotId || reste <= 0}
                              onClick={() => handleRebutLot(lot)}
                            >
                              {busyLotId === lotId
                                ? 'Rebut...'
                                : reste <= 0
                                  ? 'PERIME'
                                  : 'Mettre au rebut'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* COLLAPSE 2 : Catalogue, seuil / stock bas, lots & visibilité vente */}
      <div className={`collapse ${openVisibilite ? 'show' : ''}`} id="collapseProduitsVisibilite">
        <div className="card">
          <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
            <strong>Catalogue, seuil &amp; visibilité vente</strong>
            <div className="d-flex flex-wrap align-items-center gap-2">
              <input
                type="search"
                className="form-control form-control-sm stock-ops-search"
                placeholder="Rechercher un produit..."
                value={rechercheProduit}
                onChange={(e) => setRechercheProduit(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => ouvrirModalAppro('')}
              >
                Approvisionner
              </button>
            </div>
          </div>
          <div className="card-body p-0">
            <div className="table-responsive">
              <table className="table table-striped table-sm align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th>Produit &amp; lots</th>
                    <th>Seuil / Statut stock</th>
                    <th>Vente</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {produitsFiltres.map((p, pIdx) => {
                    const stockActuel = Number(p.stock_total ?? p.quantite_totale ?? p.stock ?? 0);
                    const seuil = Number(p.seuil_alerte ?? 0);
                    const estStockBas = seuil > 0 && stockActuel <= seuil;

                    return (
                      <tr key={p.id ? `prod-${p.id}` : `prod-${p.nom}-${pIdx}`}>
                        <td className="fw-medium">
                          <div>{p.nom}</div>
                          {Array.isArray(p.lots) && p.lots.length > 0 && (
                            <div className="stock-ops-lots-box">
                              <div className="small text-muted mb-1">Lots enregistrés :</div>
                              <ul className="list-unstyled mb-0">
                                {p.lots.map((lot, lIdx) => {
                                  const modifiable = peutModifierOuSupprimerLot(p, lot);
                                  return (
                                    <li
                                      key={lot.id ? `lot-${lot.id}` : `lot-${p.id}-${lIdx}`}
                                      className="stock-ops-lot-row"
                                    >
                                      <div>
                                        <strong>{lot.ville}</strong> — Qté :{' '}
                                        <strong>{lot.quantite_restante}</strong>
                                        {lot.prix_vente != null && ` · Prix vente : ${lot.prix_vente}`}
                                        {lot.date_peremption &&
                                          ` · Exp : ${formatDateCourte(lot.date_peremption)}`}
                                        {lot.statut === 'PERIME' && (
                                          <span className="badge text-bg-dark ms-2">PERIME</span>
                                        )}
                                        {!modifiable && (
                                          <span className="badge text-bg-secondary ms-2">
                                            Vente en cours (verrouillé)
                                          </span>
                                        )}
                                      </div>

                                      <div className="btn-group btn-group-sm">
                                        <button
                                          type="button"
                                          className="btn btn-outline-secondary"
                                          disabled={!modifiable || busyLotActionId === lot.id}
                                          onClick={() => ouvrirEditionLot(p, lot)}
                                        >
                                          Modifier
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-outline-danger"
                                          disabled={!modifiable || busyLotActionId === lot.id}
                                          onClick={() => handleSupprimerLot(p, lot)}
                                        >
                                          Supprimer
                                        </button>
                                      </div>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          )}
                        </td>
                        <td>
                          <span className="me-2">Seuil : {seuil}</span>
                          {estStockBas ? (
                            <span className="badge text-bg-danger">Stock bas ({stockActuel})</span>
                          ) : (
                            <span className="badge text-bg-light text-dark border">
                              OK ({stockActuel})
                            </span>
                          )}
                        </td>
                        <td>
                          {p.visible_aux_utilisateurs ? (
                            <span className="badge text-bg-success">Autorisé vente</span>
                          ) : (
                            <span className="badge text-bg-secondary">Bloqué vente</span>
                          )}
                        </td>
                        <td className="text-end">
                          <div className="btn-group btn-group-sm">
                            <button
                              type="button"
                              className="btn btn-outline-primary"
                              onClick={() => ouvrirModalAppro(p.id)}
                            >
                              + Stock
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline-secondary"
                              onClick={() => ouvrirEditionProduit(p)}
                            >
                              Modifier
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline-dark"
                              disabled={busyProduitId === p.id}
                              onClick={() => handleToggleVisibilite(p)}
                            >
                              {busyProduitId === p.id
                                ? '...'
                                : p.visible_aux_utilisateurs
                                  ? 'Bloquer vente'
                                  : 'Autoriser vente'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {produitsFiltres.length === 0 && (
                    <tr>
                      <td colSpan={4} className="text-center text-muted py-3">
                        {rechercheProduit.trim()
                          ? 'Aucun produit ne correspond à la recherche.'
                          : 'Aucun produit enregistré.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* MODAL MODIFICATION PRODUIT */}
      {produitEnEdition && (
        <div
          className="modal fade show d-block stock-ops-modal-overlay"
          tabIndex="-1"
          role="dialog"
        >
          <div className="modal-dialog modal-dialog-centered" role="document">
            <div className="modal-content">
              <form onSubmit={handleSauvegarderProduit}>
                <div className="modal-header">
                  <h5 className="modal-title">
                    Modifier le produit — {produitEnEdition.nom}
                  </h5>
                  <button
                    type="button"
                    className="btn-close"
                    onClick={fermerEditionProduit}
                    disabled={savingProduit}
                  />
                </div>
                <div className="modal-body">
                  <div className="row g-3">
                    <div className="col-md-8">
                      <label className="form-label">Nom du produit *</label>
                      <input
                        type="text"
                        className="form-control"
                        required
                        value={formProduit.nom}
                        onChange={(e) =>
                          setFormProduit((prev) => ({ ...prev, nom: e.target.value }))
                        }
                      />
                    </div>
                    <div className="col-md-4">
                      <label className="form-label">Seuil d’alerte</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        className="form-control"
                        value={formProduit.seuil_alerte}
                        onChange={(e) =>
                          setFormProduit((prev) => ({
                            ...prev,
                            seuil_alerte: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="col-md-6">
                      <div className="form-check">
                        <input
                          type="checkbox"
                          className="form-check-input"
                          id="prodVisibleCheck"
                          checked={formProduit.visible_aux_utilisateurs}
                          onChange={(e) =>
                            setFormProduit((prev) => ({
                              ...prev,
                              visible_aux_utilisateurs: e.target.checked,
                            }))
                          }
                        />
                        <label className="form-check-label" htmlFor="prodVisibleCheck">
                          Visible / autorisé à la vente
                        </label>
                      </div>
                    </div>
                    <div className="col-md-6">
                      <div className="form-check">
                        <input
                          type="checkbox"
                          className="form-check-input"
                          id="prodActifCheck"
                          checked={formProduit.actif}
                          onChange={(e) =>
                            setFormProduit((prev) => ({
                              ...prev,
                              actif: e.target.checked,
                            }))
                          }
                        />
                        <label className="form-check-label" htmlFor="prodActifCheck">
                          Produit actif
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={fermerEditionProduit}
                    disabled={savingProduit}
                  >
                    Annuler
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={savingProduit}>
                    {savingProduit ? 'Enregistrement...' : 'Enregistrer'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* MODAL MODIFICATION LOT */}
      {lotEnEdition && (
        <div
          className="modal fade show d-block stock-ops-modal-overlay"
          tabIndex="-1"
          role="dialog"
        >
          <div className="modal-dialog modal-dialog-centered" role="document">
            <div className="modal-content">
              <form onSubmit={handleSauvegarderLot}>
                <div className="modal-header">
                  <h5 className="modal-title">
                    Modifier le lot — {lotEnEdition.produit_nom} ({lotEnEdition.ville})
                  </h5>
                  <button
                    type="button"
                    className="btn-close"
                    onClick={() => setLotEnEdition(null)}
                  />
                </div>
                <div className="modal-body">
                  <div className="row g-3">
                    <div className="col-md-6">
                      <label className="form-label">Quantité *</label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        required
                        className="form-control"
                        value={formLot.quantite}
                        onChange={(e) =>
                          setFormLot((prev) => ({ ...prev, quantite: e.target.value }))
                        }
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label">Date de péremption</label>
                      <input
                        type="date"
                        className="form-control"
                        value={formLot.date_peremption}
                        onChange={(e) =>
                          setFormLot((prev) => ({
                            ...prev,
                            date_peremption: e.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>
                </div>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setLotEnEdition(null)}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={busyLotActionId === lotEnEdition.id}
                  >
                    Enregistrer le lot
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* MODAL APPROVISIONNEMENT MULTI-VILLES (BOOTSTRAP) */}
      <div className="modal fade" ref={modalElRef} tabIndex="-1" aria-hidden="true">
        <div className="modal-dialog modal-lg modal-dialog-centered">
          <div className="modal-content">
            <form onSubmit={handleApproSubmit}>
              <div className="modal-header">
                <h5 className="modal-title">Approvisionnement multi-villes</h5>
                <button
                  type="button"
                  className="btn-close"
                  onClick={fermerModalAppro}
                  disabled={submittingAppro}
                />
              </div>
              <div className="modal-body">
                {modalError && (
                  <div className="alert alert-danger py-2">{modalError}</div>
                )}

                <div className="form-check mb-3">
                  <input
                    type="checkbox"
                    className="form-check-input"
                    id="modeNouveauProduitCheck"
                    disabled={produitVerrouille}
                    checked={modeNouveauProduit}
                    onChange={(e) => {
                      setModeNouveauProduit(e.target.checked);
                      setProduitId('');
                    }}
                  />
                  <label className="form-check-label" htmlFor="modeNouveauProduitCheck">
                    Nouveau produit
                  </label>
                </div>

                <div className="row g-3 mb-3">
                  {modeNouveauProduit ? (
                    <div className="col-md-6">
                      <label className="form-label">Nom du produit *</label>
                      <input
                        type="text"
                        className="form-control"
                        value={nomProduit}
                        onChange={(e) => setNomProduit(e.target.value)}
                      />
                    </div>
                  ) : (
                    <div className="col-md-6">
                      <label className="form-label">Produit *</label>
                      <select
                        className="form-select"
                        disabled={produitVerrouille}
                        value={produitId}
                        onChange={(e) => setProduitId(e.target.value)}
                      >
                        <option value="">-- Choisir --</option>
                        {produits.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nom}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="col-md-6">
                    <label className="form-label">Fournisseur</label>
                    <select
                      className="form-select"
                      value={fournisseurId}
                      onChange={(e) => setFournisseurId(e.target.value)}
                    >
                      <option value="">-- Aucun --</option>
                      {fournisseurs.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.nom}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-md-4">
                    <label className="form-label">Référence bon</label>
                    <input
                      type="text"
                      className="form-control"
                      value={referenceBon}
                      onChange={(e) => setReferenceBon(e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label">Prix d’achat</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="form-control"
                      value={prixAchat}
                      onChange={(e) => setPrixAchat(e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label">Date de péremption</label>
                    <input
                      type="date"
                      className="form-control"
                      value={datePeremption}
                      onChange={(e) => setDatePeremption(e.target.value)}
                    />
                  </div>
                </div>

                <div className="table-responsive">
                  <table className="table table-sm table-bordered align-middle mb-0 stock-ops-repartition-table">
                    <thead className="table-light">
                      <tr>
                        <th>Ville</th>
                        <th>Quantité</th>
                        <th>Prix de vente (optionnel)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {repartitions.map((r, idx) => (
                        <tr key={r.ville}>
                          <td className="fw-medium">{r.ville}</td>
                          <td>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              className="form-control form-control-sm"
                              value={r.quantite}
                              onChange={(e) => majRepartition(idx, 'quantite', e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              className="form-control form-control-sm"
                              value={r.prix_vente}
                              onChange={(e) => majRepartition(idx, 'prix_vente', e.target.value)}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={fermerModalAppro}
                  disabled={submittingAppro}
                >
                  Annuler
                </button>
                <button type="submit" className="btn btn-primary" disabled={submittingAppro}>
                  {submittingAppro ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}