// src/pages/FournisseursPage.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { apiRequest } from '../services/api';
import { useSession } from '../context/SessionContext';
import '../css/FournisseurPage.css';

const FORM_VIDE = {
  nom: '',
  telephone: '',
  adresse: '',
  actif: true,
};

export default function FournisseursPage() {
  const { structure, realtimeTick } = useSession();

  const [fournisseurs, setFournisseurs] = useState([]);
  const [inclureInactifs, setInclureInactifs] = useState(false);

  // Formulaire création
  const [nom, setNom] = useState('');
  const [telephone, setTelephone] = useState('');
  const [adresse, setAdresse] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Modal édition
  const [modalOuvert, setModalOuvert] = useState(false);
  const [fournisseurEnEdition, setFournisseurEnEdition] = useState(null);
  const [formEdit, setFormEdit] = useState(FORM_VIDE);
  const [savingEdit, setSavingEdit] = useState(false);

  const [alert, setAlert] = useState(null);

  const chargerFournisseurs = useCallback(async () => {
    if (!structure?.id) return;
    try {
      const query = inclureInactifs ? '?inclure_inactifs=true' : '';
      const rows = await apiRequest(`/fournisseurs${query}`);
      setFournisseurs(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    }
  }, [structure?.id, realtimeTick, inclureInactifs]);

  useEffect(() => {
    chargerFournisseurs();
  }, [chargerFournisseurs]);

  async function handleCreate(e) {
    e.preventDefault();
    setAlert(null);
    setSubmitting(true);
    try {
      await apiRequest('/fournisseurs', {
        method: 'POST',
        body: JSON.stringify({
          nom: nom.trim(),
          telephone: telephone.trim() || null,
          adresse: adresse.trim() || null,
        }),
      });
      setNom('');
      setTelephone('');
      setAdresse('');
      setAlert({ type: 'success', text: 'Fournisseur ajouté.' });
      await chargerFournisseurs();
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    } finally {
      setSubmitting(false);
    }
  }

  function ouvrirEdition(item) {
    setFournisseurEnEdition(item);
    setFormEdit({
      nom: item.nom || '',
      telephone: item.telephone || '',
      adresse: item.adresse || '',
      actif: Boolean(item.actif),
    });
    setModalOuvert(true);
  }

  function fermerEdition() {
    if (savingEdit) return;
    setModalOuvert(false);
    setFournisseurEnEdition(null);
    setFormEdit(FORM_VIDE);
  }

  async function handleUpdate(e) {
    e.preventDefault();
    if (!fournisseurEnEdition?.id) return;
    setAlert(null);
    setSavingEdit(true);
    try {
      await apiRequest(`/fournisseurs/${fournisseurEnEdition.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          nom: formEdit.nom.trim(),
          telephone: formEdit.telephone.trim() || null,
          adresse: formEdit.adresse.trim() || null,
          actif: Boolean(formEdit.actif),
        }),
      });
      setModalOuvert(false);
      setFournisseurEnEdition(null);
      setFormEdit(FORM_VIDE);
      setAlert({ type: 'success', text: 'Fournisseur mis à jour.' });
      await chargerFournisseurs();
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete(item) {
    if (!item?.id) return;
    const confirmed = window.confirm(
      `Supprimer ou désactiver le fournisseur « ${item.nom} » ?`
    );
    if (!confirmed) return;

    setAlert(null);
    try {
      const res = await apiRequest(`/fournisseurs/${item.id}`, {
        method: 'DELETE',
      });
      setAlert({
        type: 'success',
        text:
          res?.message ||
          (res?.archived
            ? `Fournisseur « ${item.nom} » désactivé.`
            : `Fournisseur « ${item.nom} » supprimé.`),
      });
      await chargerFournisseurs();
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    }
  }

  return (
    <div className="container-fluid py-4 fournisseurs-page">
      <div className="fournisseurs-header">
        <div>
          <h1 className="fournisseurs-title">Fournisseurs (optionnel)</h1>
          {structure?.nom && (
            <span className="fournisseurs-subtitle">
              Structure : <strong>{structure.nom}</strong>
            </span>
          )}
        </div>
      </div>

      {alert && (
        <div className={`alert alert-${alert.type} alert-dismissible fade show`} role="alert">
          {alert.text}
          <button type="button" className="btn-close" onClick={() => setAlert(null)} />
        </div>
      )}

      <div className="card mb-4">
        <div className="card-header">
          <strong>Ajouter un fournisseur</strong>
        </div>
        <div className="card-body">
          <form onSubmit={handleCreate} className="row g-3">
            <div className="col-md-4">
              <label className="form-label">Nom *</label>
              <input
                type="text"
                className="form-control"
                required
                value={nom}
                onChange={(e) => setNom(e.target.value)}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label">Téléphone</label>
              <input
                type="text"
                className="form-control"
                value={telephone}
                onChange={(e) => setTelephone(e.target.value)}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label">Adresse</label>
              <input
                type="text"
                className="form-control"
                value={adresse}
                onChange={(e) => setAdresse(e.target.value)}
              />
            </div>
            <div className="col-12">
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Ajout...' : 'Enregistrer le fournisseur'}
              </button>
            </div>
          </form>
        </div>
      </div>

      <div className="card">
        <div className="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
          <strong>Liste des fournisseurs ({fournisseurs.length})</strong>
          <div className="form-check form-switch mb-0">
            <input
              className="form-check-input"
              type="checkbox"
              id="switchFournisseursInactifs"
              checked={inclureInactifs}
              onChange={(e) => setInclureInactifs(e.target.checked)}
            />
            <label className="form-check-label small" htmlFor="switchFournisseursInactifs">
              Inclure inactifs
            </label>
          </div>
        </div>
        <div className="card-body p-0">
          <div className="table-responsive">
            <table className="table table-sm table-striped align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th>Nom</th>
                  <th>Téléphone</th>
                  <th>Adresse</th>
                  <th>État</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {fournisseurs.map((f) => (
                  <tr key={f.id}>
                    <td className="fw-medium">{f.nom}</td>
                    <td>{f.telephone || '—'}</td>
                    <td>{f.adresse || '—'}</td>
                    <td>
                      <span
                        className={`badge ${
                          f.actif ? 'text-bg-success' : 'text-bg-secondary'
                        }`}
                      >
                        {f.actif ? 'Actif' : 'Inactif'}
                      </span>
                    </td>
                    <td className="text-end">
                      <div className="btn-group btn-group-sm">
                        <button
                          type="button"
                          className="btn btn-outline-primary"
                          onClick={() => ouvrirEdition(f)}
                        >
                          Modifier
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-danger"
                          onClick={() => handleDelete(f)}
                        >
                          Supprimer
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {fournisseurs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-center text-muted py-3">
                      Aucun fournisseur enregistré.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {modalOuvert && (
        <div
          className="modal fade show d-block fournisseurs-modal-overlay"
          tabIndex="-1"
          role="dialog"
        >
          <div className="modal-dialog modal-dialog-centered" role="document">
            <div className="modal-content">
              <form onSubmit={handleUpdate}>
                <div className="modal-header">
                  <h5 className="modal-title">
                    Modifier le fournisseur — {fournisseurEnEdition?.nom}
                  </h5>
                  <button
                    type="button"
                    className="btn-close"
                    onClick={fermerEdition}
                    disabled={savingEdit}
                  />
                </div>
                <div className="modal-body">
                  <div className="row g-3">
                    <div className="col-md-12">
                      <label className="form-label">Nom *</label>
                      <input
                        type="text"
                        className="form-control"
                        required
                        value={formEdit.nom}
                        onChange={(e) =>
                          setFormEdit((prev) => ({ ...prev, nom: e.target.value }))
                        }
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label">Téléphone</label>
                      <input
                        type="text"
                        className="form-control"
                        value={formEdit.telephone}
                        onChange={(e) =>
                          setFormEdit((prev) => ({ ...prev, telephone: e.target.value }))
                        }
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label">Adresse</label>
                      <input
                        type="text"
                        className="form-control"
                        value={formEdit.adresse}
                        onChange={(e) =>
                          setFormEdit((prev) => ({ ...prev, adresse: e.target.value }))
                        }
                      />
                    </div>
                    <div className="col-md-12">
                      <div className="form-check">
                        <input
                          type="checkbox"
                          className="form-check-input"
                          id="fournisseurActifCheck"
                          checked={formEdit.actif}
                          onChange={(e) =>
                            setFormEdit((prev) => ({ ...prev, actif: e.target.checked }))
                          }
                        />
                        <label className="form-check-label" htmlFor="fournisseurActifCheck">
                          Fournisseur actif
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={fermerEdition}
                    disabled={savingEdit}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={savingEdit}
                  >
                    {savingEdit ? 'Enregistrement...' : 'Enregistrer'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}