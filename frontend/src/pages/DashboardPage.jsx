import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Chart,
  LineController,
  LineElement,
  PointElement,
  BarController,
  BarElement,
  DoughnutController,
  ArcElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { apiRequest } from '../services/api';
import { useSession } from '../context/SessionContext';
import '../css/DashboardPage.css';

Chart.register(
  LineController,
  LineElement,
  PointElement,
  BarController,
  BarElement,
  DoughnutController,
  ArcElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  Filler
);

const TODAY_ISO = () => new Date().toISOString().slice(0, 10);

const DAYS_AGO_ISO = (days) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
};

function formatMontant(val) {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function estDansIntervalle(dateVal, dateDebut, dateFin) {
  if (!dateDebut && !dateFin) return true;
  if (!dateVal) return false;
  const iso = String(dateVal).slice(0, 10);
  if (dateDebut && iso < dateDebut) return false;
  if (dateFin && iso > dateFin) return false;
  return true;
}

function useChartInstance(canvasRef, config, active = true) {
  const chartRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active) return undefined;

    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    chartRef.current = new Chart(canvas.getContext('2d'), config);

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [canvasRef, config, active]);
}

export default function DashboardPage() {
  const { structure, user, villes, realtimeTick } = useSession();
  const role = String(user?.role || '').trim().toUpperCase();
  const isVendeur = role === 'VENDEUR';
  const isStaffStock = ['PROPRIO', 'ADMIN', 'APPROVISIONNEUR'].includes(role);

  // Filtres dynamiques
  const [villeFiltre, setVilleFiltre] = useState(isVendeur ? user?.ville || '' : '');
  const [dateDebut, setDateDebut] = useState(() => DAYS_AGO_ISO(14));
  const [dateFin, setDateFin] = useState(() => TODAY_ISO());
  const [paiementFiltre, setPaiementFiltre] = useState('');
  const [fournisseurFiltre, setFournisseurFiltre] = useState('');

  // Navigation interne (zéro scroll)
  const [onglet, setOnglet] = useState('apercu'); // 'apercu' | 'repartition' | 'stock'
  const [modalDetail, setModalDetail] = useState(null); // null | 'expiration' | 'alertes' | 'appro' | 'rebuts'

  // Données brutes de tes contrôleurs
  const [ventes, setVentes] = useState([]);
  const [produits, setProduits] = useState([]);
  const [tarifs, setTarifs] = useState([]);
  const [appros, setAppros] = useState([]);
  const [expirationLots, setExpirationLots] = useState([]);
  const [fournisseurs, setFournisseurs] = useState([]);
  const [rebuts, setRebuts] = useState([]);

  const [loading, setLoading] = useState(false);
  const [actionLotId, setActionLotId] = useState(null);
  const [alert, setAlert] = useState(null);

  const lineRef = useRef(null);
  const doughnutRef = useRef(null);
  const villesBarRef = useRef(null);
  const vendeursBarRef = useRef(null);
  const stockBarRef = useRef(null);
  const approBarRef = useRef(null);

  useEffect(() => {
    if (isVendeur && user?.ville) {
      setVilleFiltre(user.ville);
    }
  }, [isVendeur, user?.ville]);

  const chargerTout = useCallback(async () => {
    if (!structure?.id) return;
    setLoading(true);
    try {
      const villeParam = isVendeur ? user?.ville || '' : villeFiltre;
      const villeQuery = villeParam ? `?ville=${encodeURIComponent(villeParam)}` : '';

      const [
        ventesRows,
        produitsRows,
        tarifsRows,
        approRows,
        expRows,
        fournRows,
        rebutRows,
      ] = await Promise.all([
        apiRequest(`/ventes${villeQuery}`).catch(() => []),
        apiRequest('/produits').catch(() => []),
        apiRequest(`/tarifs${villeQuery}`).catch(() => []),
        isStaffStock ? apiRequest('/approvisionnements').catch(() => []) : Promise.resolve([]),
        apiRequest('/approvisionnements/expiration-3-mois').catch(() => []),
        isStaffStock ? apiRequest('/fournisseurs').catch(() => []) : Promise.resolve([]),
        apiRequest(`/rebuts${villeQuery}`).catch(() => []),
      ]);

      setVentes(Array.isArray(ventesRows) ? ventesRows : []);
      setProduits(Array.isArray(produitsRows) ? produitsRows : []);
      setTarifs(Array.isArray(tarifsRows) ? tarifsRows : []);
      setAppros(Array.isArray(approRows) ? approRows : []);
      setExpirationLots(Array.isArray(expRows) ? expRows : []);
      setFournisseurs(Array.isArray(fournRows) ? fournRows : []);
      setRebuts(Array.isArray(rebutRows) ? rebutRows : []);
      setAlert(null);
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [structure?.id, isVendeur, isStaffStock, user?.ville, villeFiltre]);

  useEffect(() => {
    chargerTout();
  }, [chargerTout, realtimeTick]);

  // --- FILTRAGES CALCULÉS PAR INTERVALLE DE DATES ---
  const ventesValidees = useMemo(() => {
    const vLow = String(villeFiltre || '').trim().toLowerCase();
    return ventes.filter((v) => {
      if (String(v.statut || '').toUpperCase() === 'ANNULEE') return false;
      if (vLow && String(v.ville || '').trim().toLowerCase() !== vLow) return false;
      if (paiementFiltre && String(v.mode_paiement || '') !== paiementFiltre) return false;
      if (!estDansIntervalle(v.date_vente, dateDebut, dateFin)) return false;
      return true;
    });
  }, [ventes, villeFiltre, paiementFiltre, dateDebut, dateFin]);

  const approsFiltres = useMemo(() => {
    return appros.filter((a) => {
      if (String(a.statut || '').toUpperCase() === 'ANNULE') return false;
      if (fournisseurFiltre && String(a.fournisseur_id || '') !== fournisseurFiltre) return false;
      if (!estDansIntervalle(a.date_enregistrement, dateDebut, dateFin)) return false;
      return true;
    });
  }, [appros, fournisseurFiltre, dateDebut, dateFin]);

  const rebutsFiltres = useMemo(() => {
    return rebuts.filter((r) => estDansIntervalle(r.date_rebut, dateDebut, dateFin));
  }, [rebuts, dateDebut, dateFin]);

  const expirationFiltres = useMemo(() => {
    const vLow = String(villeFiltre || '').trim().toLowerCase();
    return expirationLots.filter((l) =>
      vLow ? String(l.ville || '').trim().toLowerCase() === vLow : true
    );
  }, [expirationLots, villeFiltre]);

  const alertesStock = useMemo(() => {
    const vLow = String(villeFiltre || '').trim().toLowerCase();
    if (isVendeur) {
      return produits
        .filter((p) => Number(p.quantite_vendable ?? 0) <= 0)
        .map((p) => ({
          id: p.id,
          nom: p.nom,
          ville: p.ville || user?.ville || '—',
          stock: Number(p.quantite_vendable ?? 0),
          seuil: 0,
        }));
    }

    return produits
      .map((p) => {
        const lots = Array.isArray(p.lots) ? p.lots : [];
        const lotsFiltres = vLow
          ? lots.filter((l) => String(l.ville || '').trim().toLowerCase() === vLow)
          : lots;
        const stockVille = lotsFiltres.reduce(
          (sum, l) => sum + Number(l.quantite_restante || 0),
          0
        );
        const seuil = Number(p.seuil_alerte || 0);
        return { id: p.id, nom: p.nom, ville: villeFiltre || 'Toutes', stock: stockVille, seuil };
      })
      .filter((x) => x.stock <= x.seuil || x.stock === 0)
      .sort((a, b) => a.stock - b.stock);
  }, [produits, villeFiltre, isVendeur, user?.ville]);

  // --- KPIs ---
  const kpis = useMemo(() => {
    const today = TODAY_ISO();
    const caNet = ventesValidees.reduce((s, v) => s + Number(v.montant_net || 0), 0);
    const caBrut = ventesValidees.reduce((s, v) => s + Number(v.montant_brut || 0), 0);
    const totalRemises = ventesValidees.reduce((s, v) => s + Number(v.remise || 0), 0);
    const caAuj = ventesValidees
      .filter((v) => String(v.date_vente || '').slice(0, 10) === today)
      .reduce((s, v) => s + Number(v.montant_net || 0), 0);

    const stockTotal = isVendeur
      ? produits.reduce((s, p) => s + Number(p.quantite_vendable || 0), 0)
      : produits.reduce((s, p) => {
          const lots = Array.isArray(p.lots) ? p.lots : [];
          const vLow = String(villeFiltre || '').trim().toLowerCase();
          return (
            s +
            lots
              .filter((l) => !vLow || String(l.ville || '').trim().toLowerCase() === vLow)
              .reduce((ls, l) => ls + Number(l.quantite_restante || 0), 0)
          );
        }, 0);

    const totalRebuts = rebutsFiltres.reduce((s, r) => s + Number(r.quantite_rebutee || 0), 0);
    const totalAppro = approsFiltres.reduce((s, a) => s + Number(a.montant_total || 0), 0);

    return {
      caNet,
      caBrut,
      totalRemises,
      caAuj,
      nbVentes: ventesValidees.length,
      stockTotal,
      totalRebuts,
      totalAppro,
    };
  }, [ventesValidees, produits, rebutsFiltres, approsFiltres, isVendeur, villeFiltre]);

  // --- SÉRIES CHART.JS ---
  const serieQuotidienne = useMemo(() => {
    const map = {};
    for (const v of ventesValidees) {
      const jour = String(v.date_vente || '').slice(0, 10);
      if (!jour) continue;
      map[jour] = (map[jour] || 0) + Number(v.montant_net || 0);
    }
    const keys = Object.keys(map).sort();
    return {
      labels: keys.map((k) => k.slice(5).split('-').reverse().join('/')),
      values: keys.map((k) => map[k]),
    };
  }, [ventesValidees]);

  const seriePaiements = useMemo(() => {
    const map = {};
    for (const v of ventesValidees) {
      const key = v.mode_paiement || 'AUTRE';
      map[key] = (map[key] || 0) + Number(v.montant_net || 0);
    }
    return { labels: Object.keys(map), values: Object.values(map) };
  }, [ventesValidees]);

  const serieVilles = useMemo(() => {
    const map = {};
    for (const v of ventesValidees) {
      const key = v.ville || '—';
      map[key] = (map[key] || 0) + Number(v.montant_net || 0);
    }
    const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]);
    return { labels: sorted.map(([k]) => k), values: sorted.map(([, val]) => val) };
  }, [ventesValidees]);

  const serieVendeurs = useMemo(() => {
    const map = {};
    for (const v of ventesValidees) {
      const key = v.vendeur_nom || '—';
      map[key] = (map[key] || 0) + Number(v.montant_net || 0);
    }
    const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 6);
    return { labels: sorted.map(([k]) => k), values: sorted.map(([, val]) => val) };
  }, [ventesValidees]);

  const serieTopStock = useMemo(() => {
    const rows = produits.map((p) => {
      const qte = isVendeur
        ? Number(p.quantite_vendable || 0)
        : (Array.isArray(p.lots) ? p.lots : []).reduce(
            (s, l) => s + Number(l.quantite_restante || 0),
            0
          );
      return { nom: p.nom, qte };
    });
    rows.sort((a, b) => b.qte - a.qte);
    const top = rows.slice(0, 8);
    return { labels: top.map((r) => r.nom), values: top.map((r) => r.qte) };
  }, [produits, isVendeur]);

  const serieApproFournisseurs = useMemo(() => {
    const map = {};
    for (const a of approsFiltres) {
      const key = a.fournisseur_nom || 'Sans fournisseur';
      map[key] = (map[key] || 0) + Number(a.montant_total || 0);
    }
    const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 6);
    return { labels: sorted.map(([k]) => k), values: sorted.map(([, val]) => val) };
  }, [approsFiltres]);

  // --- INSTANCES CHART.JS ---
  useChartInstance(
    lineRef,
    {
      type: 'line',
      data: {
        labels: serieQuotidienne.labels,
        datasets: [
          {
            label: 'CA Net',
            data: serieQuotidienne.values,
            borderColor: '#0f766e',
            backgroundColor: 'rgba(15, 118, 110, 0.14)',
            fill: true,
            tension: 0.32,
            pointRadius: 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true } },
      },
    },
    onglet === 'apercu'
  );

  useChartInstance(
    doughnutRef,
    {
      type: 'doughnut',
      data: {
        labels: seriePaiements.labels,
        datasets: [
          {
            data: seriePaiements.values,
            backgroundColor: ['#0f766e', '#0284c7', '#d97706', '#7c3aed', '#64748b'],
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom' } },
      },
    },
    onglet === 'apercu'
  );

  useChartInstance(
    villesBarRef,
    {
      type: 'bar',
      data: {
        labels: serieVilles.labels,
        datasets: [
          { label: 'CA Net', data: serieVilles.values, backgroundColor: '#0284c7', borderRadius: 8 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true } },
      },
    },
    onglet === 'repartition'
  );

  useChartInstance(
    vendeursBarRef,
    {
      type: 'bar',
      data: {
        labels: serieVendeurs.labels,
        datasets: [
          { label: 'CA Net', data: serieVendeurs.values, backgroundColor: '#0f766e', borderRadius: 8 },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { x: { beginAtZero: true } },
      },
    },
    onglet === 'repartition'
  );

  useChartInstance(
    stockBarRef,
    {
      type: 'bar',
      data: {
        labels: serieTopStock.labels,
        datasets: [
          { label: 'Quantité', data: serieTopStock.values, backgroundColor: '#7c3aed', borderRadius: 8 },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { x: { beginAtZero: true } },
      },
    },
    onglet === 'stock'
  );

  useChartInstance(
    approBarRef,
    {
      type: 'bar',
      data: {
        labels: serieApproFournisseurs.labels,
        datasets: [
          {
            label: 'Montant Appro',
            data: serieApproFournisseurs.values,
            backgroundColor: '#d97706',
            borderRadius: 8,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true } },
      },
    },
    onglet === 'stock'
  );

  // Action directe : mettre un lot expirant au rebut depuis la modale
  async function mettreAuRebut(lot) {
    const lotId = lot.lot_id || lot.id;
    if (!lotId) return;
    setActionLotId(lotId);
    try {
      await apiRequest('/rebuts', {
        method: 'POST',
        body: JSON.stringify({
          lot_id: lotId,
          produit_id: lot.produit_id,
          ville: lot.ville,
          quantite_rebutee: Number(lot.quantite_restante || 0),
          commentaire: 'Mise au rebut rapide depuis le tableau de bord',
        }),
      });
      await chargerTout();
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    } finally {
      setActionLotId(null);
    }
  }

  return (
    <div className="dash-page">
      {/* EN-TÊTE + FILTRES (INTERVALLE DE DATES) */}
      <div className="dash-header">
        <div>
          <h1 className="dash-title">Tableau de bord</h1>
          <p className="dash-subtitle">
            {structure?.nom || 'Structure'} · {tarifs.length} tarif(s) · {fournisseurs.length} fournisseur(s)
          </p>
        </div>

        <div className="dash-filters">
          {!isVendeur && (
            <select
              className="dash-select"
              value={villeFiltre}
              onChange={(e) => setVilleFiltre(e.target.value)}
            >
              <option value="">Toutes les villes</option>
              {villes.map((v) => (
                <option key={v.id} value={v.nom}>{v.nom}</option>
              ))}
            </select>
          )}

          <div className="d-flex align-items-center gap-1">
            <label htmlFor="dash-date-debut" className="small text-muted mb-0">Du</label>
            <input
              id="dash-date-debut"
              type="date"
              className="dash-select"
              value={dateDebut}
              max={dateFin || undefined}
              onChange={(e) => setDateDebut(e.target.value)}
            />
          </div>

          <div className="d-flex align-items-center gap-1">
            <label htmlFor="dash-date-fin" className="small text-muted mb-0">Au</label>
            <input
              id="dash-date-fin"
              type="date"
              className="dash-select"
              value={dateFin}
              min={dateDebut || undefined}
              onChange={(e) => setDateFin(e.target.value)}
            />
          </div>

          {(dateDebut || dateFin) && (
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              title="Tout l’historique"
              onClick={() => {
                setDateDebut('');
                setDateFin('');
              }}
            >
              Tout
            </button>
          )}

          <select
            className="dash-select"
            value={paiementFiltre}
            onChange={(e) => setPaiementFiltre(e.target.value)}
          >
            <option value="">Tous paiements</option>
            <option value="ESPECES">ESPECES</option>
            <option value="MOBILE_MONEY">MOBILE_MONEY</option>
            <option value="CARTE">CARTE</option>
            <option value="CREDIT">CREDIT</option>
            <option value="MIXTE">MIXTE</option>
          </select>

          {isStaffStock && fournisseurs.length > 0 && (
            <select
              className="dash-select"
              value={fournisseurFiltre}
              onChange={(e) => setFournisseurFiltre(e.target.value)}
            >
              <option value="">Tous fournisseurs</option>
              {fournisseurs.map((f) => (
                <option key={f.id} value={f.id}>{f.nom}</option>
              ))}
            </select>
          )}

          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            disabled={loading}
            onClick={chargerTout}
          >
            {loading ? '...' : 'Actualiser'}
          </button>
        </div>
      </div>

      {alert && (
        <div className={`alert alert-${alert.type} py-2 mb-3 alert-dismissible`}>
          {alert.text}
          <button type="button" className="btn-close" onClick={() => setAlert(null)} />
        </div>
      )}

      {/* 4 KPIs COMPACTS */}
      <div className="dash-kpis">
        <div className="dash-kpi-card" style={{ '--kpi-color': '#0f766e' }}>
          <div className="dash-kpi-label">CA Net Validé</div>
          <div className="dash-kpi-value">{formatMontant(kpis.caNet)}</div>
          <div className="dash-kpi-sub">
            Aujourd’hui : {formatMontant(kpis.caAuj)} · {kpis.nbVentes} ticket(s)
          </div>
        </div>

        <div
          className="dash-kpi-card dash-kpi-clickable"
          style={{ '--kpi-color': '#0284c7' }}
          onClick={() => setModalDetail('alertes')}
        >
          <div className="dash-kpi-label">Stock Total</div>
          <div className="dash-kpi-value">{kpis.stockTotal}</div>
          <div className="dash-kpi-sub">{alertesStock.length} alerte(s) sous seuil</div>
        </div>

        <div
          className="dash-kpi-card dash-kpi-clickable"
          style={{ '--kpi-color': '#d97706' }}
          onClick={() => setModalDetail('expiration')}
        >
          <div className="dash-kpi-label">Expiration ≤ 3 mois</div>
          <div className="dash-kpi-value">{expirationFiltres.length}</div>
          <div className="dash-kpi-sub">Cliquer pour gérer / rebuter</div>
        </div>

        <div
          className="dash-kpi-card dash-kpi-clickable"
          style={{ '--kpi-color': '#dc2626' }}
          onClick={() => setModalDetail('rebuts')}
        >
          <div className="dash-kpi-label">Rebuts (PERIME)</div>
          <div className="dash-kpi-value">{kpis.totalRebuts}</div>
          <div className="dash-kpi-sub">
            {isStaffStock
              ? `Appro : ${formatMontant(kpis.totalAppro)}`
              : `Remises : ${formatMontant(kpis.totalRemises)}`}
          </div>
        </div>
      </div>

      {/* ZONE GRAPHIQUES À ONGLETS (ZÉRO SCROLL) */}
      <section className="dash-card">
        <div className="dash-card-header">
          <ul className="nav nav-pills gap-2">
            <li className="nav-item">
              <button
                type="button"
                className={`nav-link py-1 px-3 ${onglet === 'apercu' ? 'active' : ''}`}
                onClick={() => setOnglet('apercu')}
              >
                Ventes & Paiements
              </button>
            </li>
            <li className="nav-item">
              <button
                type="button"
                className={`nav-link py-1 px-3 ${onglet === 'repartition' ? 'active' : ''}`}
                onClick={() => setOnglet('repartition')}
              >
                Villes & Vendeurs
              </button>
            </li>
            <li className="nav-item">
              <button
                type="button"
                className={`nav-link py-1 px-3 ${onglet === 'stock' ? 'active' : ''}`}
                onClick={() => setOnglet('stock')}
              >
                Stock & Fournisseurs
              </button>
            </li>
          </ul>

          <div className="d-flex gap-2">
            <button
              type="button"
              className="btn btn-sm btn-outline-warning"
              onClick={() => setModalDetail('expiration')}
            >
              Péremptions ({expirationFiltres.length})
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger"
              onClick={() => setModalDetail('alertes')}
            >
              Alertes ({alertesStock.length})
            </button>
            {isStaffStock && (
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={() => setModalDetail('appro')}
              >
                Appros ({approsFiltres.length})
              </button>
            )}
          </div>
        </div>

        <div className="dash-card-body">
          {onglet === 'apercu' && (
            <div className="dash-charts-grid">
              <div className="dash-span-8">
                <div className="small fw-semibold text-muted mb-2">Évolution du CA Net</div>
                <div className="dash-chart-box"><canvas ref={lineRef} /></div>
              </div>
              <div className="dash-span-4">
                <div className="small fw-semibold text-muted mb-2">Modes de paiement</div>
                <div className="dash-chart-box"><canvas ref={doughnutRef} /></div>
              </div>
            </div>
          )}

          {onglet === 'repartition' && (
            <div className="dash-charts-grid">
              <div className="dash-span-6">
                <div className="small fw-semibold text-muted mb-2">CA Net par ville</div>
                <div className="dash-chart-box"><canvas ref={villesBarRef} /></div>
              </div>
              <div className="dash-span-6">
                <div className="small fw-semibold text-muted mb-2">Top vendeurs (CA)</div>
                <div className="dash-chart-box"><canvas ref={vendeursBarRef} /></div>
              </div>
            </div>
          )}

          {onglet === 'stock' && (
            <div className="dash-charts-grid">
              <div className="dash-span-6">
                <div className="small fw-semibold text-muted mb-2">Top stocks disponibles</div>
                <div className="dash-chart-box"><canvas ref={stockBarRef} /></div>
              </div>
              <div className="dash-span-6">
                <div className="small fw-semibold text-muted mb-2">
                  Approvisionnements par fournisseur
                </div>
                <div className="dash-chart-box"><canvas ref={approBarRef} /></div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* MODALE DÉTAILS BOOTSTRAP */}
      {modalDetail && (
        <div
          className="modal fade show d-block"
          tabIndex="-1"
          role="dialog"
          aria-modal="true"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
        >
          <div className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
            <div className="modal-content border-0 shadow-lg">
              <div className="modal-header">
                <h5 className="modal-title">
                  {modalDetail === 'expiration' && `Lots expirant ≤ 3 mois (${expirationFiltres.length})`}
                  {modalDetail === 'alertes' && `Alertes stock sous seuil (${alertesStock.length})`}
                  {modalDetail === 'appro' && `Derniers approvisionnements (${approsFiltres.length})`}
                  {modalDetail === 'rebuts' && `Historique des rebuts (${rebutsFiltres.length})`}
                </h5>
                <button type="button" className="btn-close" onClick={() => setModalDetail(null)} />
              </div>

              <div className="modal-body p-0">
                {modalDetail === 'expiration' && (
                  <table className="table table-sm table-hover align-middle mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>Produit</th>
                        <th>Ville</th>
                        <th>Expiration</th>
                        <th className="text-end">Reste</th>
                        <th className="text-end">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {expirationFiltres.map((l) => {
                        const id = l.lot_id || l.id;
                        return (
                          <tr key={id}>
                            <td className="fw-medium">{l.designation}</td>
                            <td>{l.ville}</td>
                            <td>
                              {l.date_peremption
                                ? new Date(l.date_peremption).toLocaleDateString('fr-FR')
                                : '—'}{' '}
                              <span className="badge text-bg-warning ms-1">{l.jours_restants}j</span>
                            </td>
                            <td className="text-end">{Number(l.quantite_restante)}</td>
                            <td className="text-end">
                              {isStaffStock && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-danger py-0 px-2"
                                  disabled={actionLotId === id}
                                  onClick={() => mettreAuRebut(l)}
                                >
                                  {actionLotId === id ? '...' : 'Rebuter'}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {expirationFiltres.length === 0 && (
                        <tr><td colSpan={5} className="text-center text-muted py-4">Aucun lot à risque.</td></tr>
                      )}
                    </tbody>
                  </table>
                )}

                {modalDetail === 'alertes' && (
                  <table className="table table-sm table-hover align-middle mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>Produit</th>
                        <th>Ville</th>
                        <th className="text-end">Stock</th>
                        <th className="text-end">Seuil</th>
                      </tr>
                    </thead>
                    <tbody>
                      {alertesStock.map((a) => (
                        <tr key={a.id}>
                          <td className="fw-medium">{a.nom}</td>
                          <td>{a.ville}</td>
                          <td className="text-end text-danger fw-bold">{a.stock}</td>
                          <td className="text-end">{a.seuil}</td>
                        </tr>
                      ))}
                      {alertesStock.length === 0 && (
                        <tr><td colSpan={4} className="text-center text-muted py-4">Aucune alerte stock.</td></tr>
                      )}
                    </tbody>
                  </table>
                )}

                {modalDetail === 'appro' && (
                  <table className="table table-sm table-hover align-middle mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>Réf bon</th>
                        <th>Fournisseur</th>
                        <th>Auteur</th>
                        <th>Statut</th>
                        <th className="text-end">Montant</th>
                      </tr>
                    </thead>
                    <tbody>
                      {approsFiltres.slice(0, 30).map((a) => (
                        <tr key={a.id}>
                          <td className="fw-medium">{a.reference_bon || '—'}</td>
                          <td>{a.fournisseur_nom || '—'}</td>
                          <td>{a.approvisionneur_nom || '—'}</td>
                          <td><span className="badge text-bg-secondary">{a.statut}</span></td>
                          <td className="text-end fw-semibold">{formatMontant(a.montant_total)}</td>
                        </tr>
                      ))}
                      {approsFiltres.length === 0 && (
                        <tr><td colSpan={5} className="text-center text-muted py-4">Aucun approvisionnement.</td></tr>
                      )}
                    </tbody>
                  </table>
                )}

                {modalDetail === 'rebuts' && (
                  <table className="table table-sm table-hover align-middle mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>Produit</th>
                        <th>Ville</th>
                        <th>Par</th>
                        <th>Date</th>
                        <th className="text-end">Qté</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rebutsFiltres.slice(0, 30).map((r) => (
                        <tr key={r.id}>
                          <td className="fw-medium">{r.produit_nom}</td>
                          <td>{r.ville}</td>
                          <td>{r.effectue_par_nom}</td>
                          <td>
                            {r.date_rebut
                              ? new Date(r.date_rebut).toLocaleDateString('fr-FR')
                              : '—'}
                          </td>
                          <td className="text-end text-danger fw-bold">
                            {Number(r.quantite_rebutee)}
                          </td>
                        </tr>
                      ))}
                      {rebutsFiltres.length === 0 && (
                        <tr><td colSpan={5} className="text-center text-muted py-4">Aucun rebut enregistré.</td></tr>
                      )}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setModalDetail(null)}
                >
                  Fermer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}