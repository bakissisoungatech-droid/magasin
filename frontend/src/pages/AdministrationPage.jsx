// src/pages/AdministrationPage.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { apiRequest } from '../services/api';
import { useSession } from '../context/SessionContext';
import '../css/AdministrationPage.css';

const STATUTS_STRUCTURE = ['ACTIF', 'SUSPENDU', 'EXPIRE', 'INACTIF'];
const ROLES_UTILISATEUR = ['VENDEUR', 'APPROVISIONNEUR', 'GESTIONNAIRE', 'ADMIN', 'PROPRIO'];
const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 Mo max pour base64 en base

const FORM_STRUCTURE_VIDE = {
  nom: '',
  mdp: '',
  adresse: '',
  telephone: '',
  logo: '',
  pays: '',
  ville: '',
  statut: 'ACTIF',
  date_expiration: '',
  villesTexte: '',
};

const FORM_UTILISATEUR_VIDE = {
  nom: '',
  mot_de_passe: '',
  role: 'VENDEUR',
  ville: '',
  actif: true,
};

function formaterDateInput(val) {
  if (!val) return '';
  return String(val).slice(0, 10);
}

function lireFichierEnBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire le fichier image sélectionné.'));
    reader.readAsDataURL(file);
  });
}

export default function AdministrationPage() {
  const { user, structure, villes, rafraichirVilles } = useSession();

  const [utilisateurs, setUtilisateurs] = useState([]);
  const [inclureUtilisateursInactifs, setInclureUtilisateursInactifs] = useState(false);
  const [structures, setStructures] = useState([]);

  // Formulaire création ville
  const [nouvelleVille, setNouvelleVille] = useState('');
  const [villeEnEditionId, setVilleEnEditionId] = useState(null);
  const [villeEditionNom, setVilleEditionNom] = useState('');
  const [savingVille, setSavingVille] = useState(false);

  // Formulaire création rapide utilisateur
  const [uNom, setUNom] = useState('');
  const [uMdp, setUMdp] = useState('');
  const [uRole, setURole] = useState('VENDEUR');
  const [uVille, setUVille] = useState('');
  const [savingUserCreate, setSavingUserCreate] = useState(false);

  // Modal édition utilisateur
  const [modalUserOuvert, setModalUserOuvert] = useState(false);
  const [utilisateurEnEdition, setUtilisateurEnEdition] = useState(null);
  const [formUser, setFormUser] = useState(FORM_UTILISATEUR_VIDE);
  const [savingUserEdit, setSavingUserEdit] = useState(false);

  // Modal structure (création / édition)
  const [modalOuvert, setModalOuvert] = useState(false);
  const [structureEnEdition, setStructureEnEdition] = useState(null);
  const [formStruct, setFormStruct] = useState(FORM_STRUCTURE_VIDE);
  const [savingStruct, setSavingStruct] = useState(false);
  const [logoError, setLogoError] = useState('');

  const [alert, setAlert] = useState(null);

  const isProprio = String(user?.role || '').trim().toUpperCase() === 'PROPRIO';

  const chargerAdmin = useCallback(async () => {
    try {
      const query = inclureUtilisateursInactifs ? '?inclure_inactifs=true' : '';
      const usersRes = await apiRequest(`/utilisateurs${query}`).catch(() => []);
      setUtilisateurs(Array.isArray(usersRes) ? usersRes : []);

      if (isProprio) {
        const structsRes = await apiRequest('/structures').catch(() => []);
        setStructures(Array.isArray(structsRes) ? structsRes : []);
      }
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    }
  }, [inclureUtilisateursInactifs, isProprio]);

  useEffect(() => {
    chargerAdmin();
  }, [chargerAdmin]);

  // --- CRUD VILLES ---
  async function handleAjouterVille(e) {
    e.preventDefault();
    if (!nouvelleVille.trim()) return;
    setAlert(null);
    setSavingVille(true);
    try {
      await apiRequest('/structures/villes', {
        method: 'POST',
        body: JSON.stringify({ nom: nouvelleVille.trim() }),
      });
      setNouvelleVille('');
      await rafraichirVilles();
      setAlert({ type: 'success', text: 'Ville ajoutée à la structure.' });
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    } finally {
      setSavingVille(false);
    }
  }

  function commencerEditionVille(v) {
    setVilleEnEditionId(v.id);
    setVilleEditionNom(v.nom || '');
  }

  function annulerEditionVille() {
    setVilleEnEditionId(null);
    setVilleEditionNom('');
  }

  async function handleEnregistrerVille(villeId, actif = undefined) {
    const nomClean = String(villeEditionNom || '').trim();
    if (!nomClean) {
      setAlert({ type: 'danger', text: 'Le nom de la ville est requis.' });
      return;
    }
    setAlert(null);
    setSavingVille(true);
    try {
      const body = { nom: nomClean };
      if (typeof actif === 'boolean') body.actif = actif;
      await apiRequest(`/structures/villes/${villeId}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setVilleEnEditionId(null);
      setVilleEditionNom('');
      await rafraichirVilles();
      setAlert({ type: 'success', text: 'Ville mise à jour.' });
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    } finally {
      setSavingVille(false);
    }
  }

  async function handleSupprimerVille(v) {
    if (!v?.id) return;
    const confirmed = window.confirm(
      `Désactiver / retirer la ville « ${v.nom} » de la structure ?`
    );
    if (!confirmed) return;
    setAlert(null);
    try {
      await apiRequest(`/structures/villes/${v.id}`, {
        method: 'DELETE',
      });
      if (villeEnEditionId === v.id) annulerEditionVille();
      await rafraichirVilles();
      setAlert({ type: 'success', text: `Ville « ${v.nom} » retirée.` });
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    }
  }

  // --- CRUD UTILISATEURS ---
  async function handleCreerUtilisateur(e) {
    e.preventDefault();
    setAlert(null);
    setSavingUserCreate(true);
    try {
      await apiRequest('/utilisateurs', {
        method: 'POST',
        body: JSON.stringify({
          nom: uNom.trim(),
          mot_de_passe: uMdp,
          role: uRole,
          ville: uVille || null,
        }),
      });
      setUNom('');
      setUMdp('');
      setURole('VENDEUR');
      setUVille('');
      setAlert({ type: 'success', text: 'Utilisateur créé.' });
      await chargerAdmin();
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    } finally {
      setSavingUserCreate(false);
    }
  }

  function ouvrirEditionUtilisateur(u) {
    setUtilisateurEnEdition(u);
    setFormUser({
      nom: u.nom || '',
      mot_de_passe: '',
      role: String(u.role || 'VENDEUR').toUpperCase(),
      ville: u.ville || '',
      actif: Boolean(u.actif),
    });
    setModalUserOuvert(true);
  }

  function fermerModalUtilisateur() {
    if (savingUserEdit) return;
    setModalUserOuvert(false);
    setUtilisateurEnEdition(null);
    setFormUser(FORM_UTILISATEUR_VIDE);
  }

  async function handleSoumettreUtilisateur(e) {
    e.preventDefault();
    if (!utilisateurEnEdition?.id) return;
    setAlert(null);
    setSavingUserEdit(true);
    try {
      const payload = {
        nom: formUser.nom.trim(),
        role: formUser.role,
        ville: formUser.ville || null,
        actif: Boolean(formUser.actif),
      };
      if (formUser.mot_de_passe && formUser.mot_de_passe.trim() !== '') {
        payload.mot_de_passe = formUser.mot_de_passe;
      }

      await apiRequest(`/utilisateurs/${utilisateurEnEdition.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });

      setModalUserOuvert(false);
      setUtilisateurEnEdition(null);
      setFormUser(FORM_UTILISATEUR_VIDE);
      setAlert({ type: 'success', text: 'Utilisateur mis à jour.' });
      await chargerAdmin();
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    } finally {
      setSavingUserEdit(false);
    }
  }

  async function handleSupprimerUtilisateur(u) {
    if (!u?.id) return;
    const confirmed = window.confirm(
      `Supprimer ou désactiver l’utilisateur « ${u.nom} » ?`
    );
    if (!confirmed) return;

    setAlert(null);
    try {
      const res = await apiRequest(`/utilisateurs/${u.id}`, {
        method: 'DELETE',
      });
      setAlert({
        type: 'success',
        text:
          res?.message ||
          (res?.archived
            ? `Utilisateur « ${u.nom} » désactivé.`
            : `Utilisateur « ${u.nom} » supprimé.`),
      });
      await chargerAdmin();
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    }
  }

  // --- CRUD STRUCTURES ---
  function ouvrirCreationStructure() {
    setLogoError('');
    setStructureEnEdition(null);
    setFormStruct(FORM_STRUCTURE_VIDE);
    setModalOuvert(true);
  }

  function ouvrirEditionStructure(item) {
    setLogoError('');
    setStructureEnEdition(item);
    setFormStruct({
      nom: item.nom || '',
      mdp: '',
      adresse: item.adresse || '',
      telephone: item.telephone || '',
      logo: item.logo || '',
      pays: item.pays || '',
      ville: item.ville || '',
      statut: item.statut || 'ACTIF',
      date_expiration: formaterDateInput(item.date_expiration),
      villesTexte: Array.isArray(item.villes) ? item.villes.join(', ') : '',
    });
    setModalOuvert(true);
  }

  function fermerModalStructure() {
    if (savingStruct) return;
    setLogoError('');
    setModalOuvert(false);
    setStructureEnEdition(null);
    setFormStruct(FORM_STRUCTURE_VIDE);
  }

  function handleChangeStruct(field, value) {
    setFormStruct((prev) => ({ ...prev, [field]: value }));
  }

  async function handleLogoFileChange(e) {
    setLogoError('');
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setLogoError('Veuillez sélectionner un fichier image valide (PNG, JPG, WEBP...).');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_LOGO_BYTES) {
      setLogoError('La taille du logo ne doit pas dépasser 2 Mo.');
      e.target.value = '';
      return;
    }

    try {
      const base64 = await lireFichierEnBase64(file);
      handleChangeStruct('logo', base64);
    } catch (err) {
      setLogoError(err.message);
    }
  }

  async function handleSoumettreStructure(e) {
    e.preventDefault();
    setAlert(null);
    setSavingStruct(true);

    try {
      const villesList = Array.from(
        new Set([
          ...(formStruct.ville ? [formStruct.ville.trim()] : []),
          ...String(formStruct.villesTexte || '')
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean),
        ])
      );

      const payload = {
        nom: formStruct.nom.trim(),
        adresse: formStruct.adresse.trim() || null,
        telephone: formStruct.telephone.trim() || null,
        logo: formStruct.logo ? String(formStruct.logo).trim() : null,
        pays: formStruct.pays.trim() || null,
        ville: formStruct.ville.trim() || null,
        statut: formStruct.statut || 'ACTIF',
        date_expiration: formStruct.date_expiration || null,
        villes: villesList,
      };

      if (formStruct.mdp && formStruct.mdp.trim() !== '') {
        payload.mdp = formStruct.mdp;
      }

      if (structureEnEdition?.id) {
        await apiRequest(`/structures/${structureEnEdition.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setAlert({ type: 'success', text: 'Structure mise à jour.' });
      } else {
        if (!payload.mdp) {
          throw new Error('Le mot de passe de la structure est requis à la création.');
        }
        await apiRequest('/structures', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setAlert({ type: 'success', text: 'Structure créée.' });
      }

      setLogoError('');
      setModalOuvert(false);
      setStructureEnEdition(null);
      setFormStruct(FORM_STRUCTURE_VIDE);
      await chargerAdmin();
      await rafraichirVilles();
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    } finally {
      setSavingStruct(false);
    }
  }

  async function handleSupprimerStructure(item) {
    if (!item?.id) return;
    const confirmed = window.confirm(
      `Supprimer définitivement la structure « ${item.nom} » ? Cette action est irréversible.`
    );
    if (!confirmed) return;

    setAlert(null);
    try {
      await apiRequest(`/structures/${item.id}`, {
        method: 'DELETE',
      });
      setAlert({ type: 'success', text: `Structure « ${item.nom} » supprimée.` });
      await chargerAdmin();
    } catch (err) {
      setAlert({ type: 'danger', text: err.message });
    }
  }

  const rolesDisponiblesCreation = ROLES_UTILISATEUR.filter(
    (r) => r !== 'PROPRIO' || isProprio
  );

  return (
    <div className="container-fluid py-4 admin-page">
      <div className="admin-header">
        <div>
          <h1 className="admin-title">Administration</h1>
          {structure?.nom && (
            <span className="admin-subtitle">
              Structure active : <strong>{structure.nom}</strong>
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

      {/* CRUD Villes de la structure */}
      <div className="card mb-4">
        <div className="card-header">
          <strong>Villes actives — {structure?.nom}</strong>
        </div>
        <div className="card-body">
          <form onSubmit={handleAjouterVille} className="row g-2 mb-3">
            <div className="col-sm-6 col-md-4">
              <input
                type="text"
                className="form-control"
                placeholder="Nom de la ville"
                required
                value={nouvelleVille}
                onChange={(e) => setNouvelleVille(e.target.value)}
                disabled={savingVille}
              />
            </div>
            <div className="col-auto">
              <button type="submit" className="btn btn-primary" disabled={savingVille}>
                Ajouter la ville
              </button>
            </div>
          </form>

          <div className="d-flex flex-wrap gap-2">
            {villes.map((v) => {
              const enEdition = villeEnEditionId === v.id;
              return (
                <div
                  key={v.id}
                  className="d-inline-flex align-items-center gap-1 admin-ville-chip"
                >
                  {enEdition ? (
                    <>
                      <input
                        type="text"
                        className="form-control form-control-sm admin-ville-edit-input"
                        value={villeEditionNom}
                        onChange={(e) => setVilleEditionNom(e.target.value)}
                        disabled={savingVille}
                      />
                      <button
                        type="button"
                        className="btn btn-success btn-sm py-0 px-2"
                        onClick={() => handleEnregistrerVille(v.id)}
                        disabled={savingVille}
                      >
                        OK
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline-secondary btn-sm py-0 px-2"
                        onClick={annulerEditionVille}
                        disabled={savingVille}
                      >
                        Annuler
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="text-dark fw-medium">{v.nom}</span>
                      <button
                        type="button"
                        className="btn btn-link btn-sm text-primary p-0 ms-1 text-decoration-none"
                        onClick={() => commencerEditionVille(v)}
                        title="Modifier"
                      >
                        Modifier
                      </button>
                      <button
                        type="button"
                        className="btn btn-link btn-sm text-danger p-0 ms-1 text-decoration-none"
                        onClick={() => handleSupprimerVille(v)}
                        title="Retirer"
                      >
                        ×
                      </button>
                    </>
                  )}
                </div>
              );
            })}
            {villes.length === 0 && (
              <span className="text-muted small">Aucune ville enregistrée pour cette structure.</span>
            )}
          </div>
        </div>
      </div>

      {/* CRUD Utilisateurs */}
      <div className="card mb-4">
        <div className="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
          <strong>Utilisateurs de la structure</strong>
          <div className="form-check form-switch mb-0">
            <input
              className="form-check-input"
              type="checkbox"
              id="switchInactifs"
              checked={inclureUtilisateursInactifs}
              onChange={(e) => setInclureUtilisateursInactifs(e.target.checked)}
            />
            <label className="form-check-label small" htmlFor="switchInactifs">
              Inclure inactifs
            </label>
          </div>
        </div>
        <div className="card-body">
          <form onSubmit={handleCreerUtilisateur} className="row g-2 mb-3">
            <div className="col-md-3">
              <input
                type="text"
                className="form-control"
                placeholder="Nom"
                required
                value={uNom}
                onChange={(e) => setUNom(e.target.value)}
              />
            </div>
            <div className="col-md-3">
              <input
                type="password"
                className="form-control"
                placeholder="Mot de passe"
                required
                value={uMdp}
                onChange={(e) => setUMdp(e.target.value)}
              />
            </div>
            <div className="col-md-2">
              <select
                className="form-select"
                value={uRole}
                onChange={(e) => setURole(e.target.value)}
              >
                {rolesDisponiblesCreation.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-2">
              <select
                className="form-select"
                value={uVille}
                onChange={(e) => setUVille(e.target.value)}
              >
                <option value="">-- Ville --</option>
                {villes.map((v) => (
                  <option key={v.id} value={v.nom}>
                    {v.nom}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-2 d-grid">
              <button
                type="submit"
                className="btn btn-success"
                disabled={savingUserCreate}
              >
                {savingUserCreate ? 'Création...' : 'Créer'}
              </button>
            </div>
          </form>

          <div className="table-responsive">
            <table className="table table-sm table-striped align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th>Nom</th>
                  <th>Rôle</th>
                  <th>Ville</th>
                  <th>État</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {utilisateurs.map((u) => {
                  const isSelf = String(u.id) === String(user?.id);
                  return (
                    <tr key={u.id}>
                      <td className="fw-medium">{u.nom}</td>
                      <td>{u.role}</td>
                      <td>{u.ville || '—'}</td>
                      <td>
                        <span
                          className={`badge ${
                            u.actif ? 'text-bg-success' : 'text-bg-secondary'
                          }`}
                        >
                          {u.actif ? 'Actif' : 'Inactif'}
                        </span>
                      </td>
                      <td className="text-end">
                        <div className="btn-group btn-group-sm">
                          <button
                            type="button"
                            className="btn btn-outline-primary"
                            onClick={() => ouvrirEditionUtilisateur(u)}
                          >
                            Modifier
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-danger"
                            disabled={isSelf}
                            onClick={() => handleSupprimerUtilisateur(u)}
                          >
                            Supprimer
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {utilisateurs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-center text-muted py-3">
                      Aucun utilisateur trouvé.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Structures (PROPRIO uniquement) */}
      {isProprio && (
        <div className="card">
          <div className="card-header d-flex justify-content-between align-items-center">
            <strong>Structures (PROPRIO)</strong>
            <button
              type="button"
              className="btn btn-dark btn-sm"
              onClick={ouvrirCreationStructure}
            >
              + Nouvelle structure
            </button>
          </div>
          <div className="card-body p-0">
            <div className="table-responsive">
              <table className="table table-sm table-striped align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th>Nom</th>
                    <th>Pays / Ville</th>
                    <th>Téléphone</th>
                    <th>Adresse</th>
                    <th>Statut</th>
                    <th>Expiration</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {structures.map((s) => (
                    <tr key={s.id}>
                      <td className="fw-medium">
                        {s.logo && (
                          <img
                            src={s.logo}
                            alt={s.nom}
                            className="admin-struct-logo"
                          />
                        )}
                        {s.nom}
                      </td>
                      <td>{[s.pays, s.ville].filter(Boolean).join(' — ') || '—'}</td>
                      <td>{s.telephone || '—'}</td>
                      <td>{s.adresse || '—'}</td>
                      <td>
                        <span
                          className={`badge ${
                            s.statut === 'ACTIF'
                              ? 'text-bg-success'
                              : s.statut === 'SUSPENDU'
                              ? 'text-bg-warning'
                              : 'text-bg-secondary'
                          }`}
                        >
                          {s.statut}
                        </span>
                      </td>
                      <td>{formaterDateInput(s.date_expiration) || '—'}</td>
                      <td className="text-end">
                        <div className="btn-group btn-group-sm">
                          <button
                            type="button"
                            className="btn btn-outline-primary"
                            onClick={() => ouvrirEditionStructure(s)}
                          >
                            Modifier
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-danger"
                            onClick={() => handleSupprimerStructure(s)}
                          >
                            Supprimer
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {structures.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center text-muted py-3">
                        Aucune structure enregistrée.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal Modification Utilisateur */}
      {modalUserOuvert && (
        <div
          className="modal fade show d-block admin-modal-overlay"
          tabIndex="-1"
          role="dialog"
        >
          <div className="modal-dialog modal-dialog-centered" role="document">
            <div className="modal-content">
              <form onSubmit={handleSoumettreUtilisateur}>
                <div className="modal-header">
                  <h5 className="modal-title">
                    Modifier l’utilisateur — {utilisateurEnEdition?.nom}
                  </h5>
                  <button
                    type="button"
                    className="btn-close"
                    onClick={fermerModalUtilisateur}
                    disabled={savingUserEdit}
                  />
                </div>
                <div className="modal-body">
                  <div className="row g-3">
                    <div className="col-md-6">
                      <label className="form-label">Nom *</label>
                      <input
                        type="text"
                        className="form-control"
                        required
                        value={formUser.nom}
                        onChange={(e) =>
                          setFormUser((prev) => ({ ...prev, nom: e.target.value }))
                        }
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label">
                        Nouveau mot de passe (optionnel)
                      </label>
                      <input
                        type="password"
                        className="form-control"
                        placeholder="Laisser vide pour conserver"
                        value={formUser.mot_de_passe}
                        onChange={(e) =>
                          setFormUser((prev) => ({
                            ...prev,
                            mot_de_passe: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label">Rôle *</label>
                      <select
                        className="form-select"
                        value={formUser.role}
                        onChange={(e) =>
                          setFormUser((prev) => ({ ...prev, role: e.target.value }))
                        }
                      >
                        {rolesDisponiblesCreation.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-md-6">
                      <label className="form-label">Ville</label>
                      <select
                        className="form-select"
                        value={formUser.ville}
                        onChange={(e) =>
                          setFormUser((prev) => ({ ...prev, ville: e.target.value }))
                        }
                      >
                        <option value="">-- Ville --</option>
                        {villes.map((v) => (
                          <option key={v.id} value={v.nom}>
                            {v.nom}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-md-12">
                      <div className="form-check">
                        <input
                          type="checkbox"
                          className="form-check-input"
                          id="userActifCheck"
                          checked={formUser.actif}
                          onChange={(e) =>
                            setFormUser((prev) => ({
                              ...prev,
                              actif: e.target.checked,
                            }))
                          }
                        />
                        <label className="form-check-label" htmlFor="userActifCheck">
                          Compte actif
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={fermerModalUtilisateur}
                    disabled={savingUserEdit}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={savingUserEdit}
                  >
                    {savingUserEdit ? 'Enregistrement...' : 'Enregistrer'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal Création / Modification Structure */}
      {modalOuvert && (
        <div
          className="modal fade show d-block admin-modal-overlay"
          tabIndex="-1"
          role="dialog"
        >
          <div className="modal-dialog modal-lg modal-dialog-centered" role="document">
            <div className="modal-content">
              <form onSubmit={handleSoumettreStructure}>
                <div className="modal-header">
                  <h5 className="modal-title">
                    {structureEnEdition
                      ? `Modifier la structure — ${structureEnEdition.nom}`
                      : 'Créer une structure'}
                  </h5>
                  <button
                    type="button"
                    className="btn-close"
                    onClick={fermerModalStructure}
                    disabled={savingStruct}
                  />
                </div>

                <div className="modal-body">
                  <div className="row g-3">
                    <div className="col-md-6">
                      <label className="form-label">Nom de la structure *</label>
                      <input
                        type="text"
                        className="form-control"
                        required
                        value={formStruct.nom}
                        onChange={(e) => handleChangeStruct('nom', e.target.value)}
                      />
                    </div>

                    <div className="col-md-6">
                      <label className="form-label">
                        {structureEnEdition
                          ? 'Nouveau mot de passe (optionnel)'
                          : 'Mot de passe *'}
                      </label>
                      <input
                        type="password"
                        className="form-control"
                        required={!structureEnEdition}
                        placeholder={
                          structureEnEdition ? 'Laisser vide pour conserver' : ''
                        }
                        value={formStruct.mdp}
                        onChange={(e) => handleChangeStruct('mdp', e.target.value)}
                      />
                    </div>

                    <div className="col-md-6">
                      <label className="form-label">Téléphone</label>
                      <input
                        type="text"
                        className="form-control"
                        value={formStruct.telephone}
                        onChange={(e) => handleChangeStruct('telephone', e.target.value)}
                      />
                    </div>

                    <div className="col-md-6">
                      <label className="form-label">Adresse</label>
                      <input
                        type="text"
                        className="form-control"
                        value={formStruct.adresse}
                        onChange={(e) => handleChangeStruct('adresse', e.target.value)}
                      />
                    </div>

                    <div className="col-md-4">
                      <label className="form-label">Pays</label>
                      <input
                        type="text"
                        className="form-control"
                        value={formStruct.pays}
                        onChange={(e) => handleChangeStruct('pays', e.target.value)}
                      />
                    </div>

                    <div className="col-md-4">
                      <label className="form-label">Ville principale</label>
                      <input
                        type="text"
                        className="form-control"
                        value={formStruct.ville}
                        onChange={(e) => handleChangeStruct('ville', e.target.value)}
                      />
                    </div>

                    <div className="col-md-4">
                      <label className="form-label">Statut</label>
                      <select
                        className="form-select"
                        value={formStruct.statut}
                        onChange={(e) => handleChangeStruct('statut', e.target.value)}
                      >
                        {STATUTS_STRUCTURE.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-md-6">
                      <label className="form-label">Date d’expiration</label>
                      <input
                        type="date"
                        className="form-control"
                        value={formStruct.date_expiration}
                        onChange={(e) =>
                          handleChangeStruct('date_expiration', e.target.value)
                        }
                      />
                    </div>

                    <div className="col-md-6">
                      <label className="form-label">
                        Villes supplémentaires (séparées par virgule)
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="Ex: Brazzaville, Pointe-Noire"
                        value={formStruct.villesTexte}
                        onChange={(e) => handleChangeStruct('villesTexte', e.target.value)}
                      />
                    </div>

                    <div className="col-md-12">
                      <label className="form-label">Logo (max 2 Mo)</label>
                      <div className="d-flex align-items-center gap-3">
                        {formStruct.logo && (
                          <img
                            src={formStruct.logo}
                            alt="Aperçu logo"
                            className="admin-logo-preview"
                          />
                        )}
                        <div className="flex-grow-1">
                          <input
                            type="file"
                            accept="image/*"
                            className="form-control"
                            onChange={handleLogoFileChange}
                          />
                          {logoError && (
                            <div className="text-danger small mt-1">{logoError}</div>
                          )}
                        </div>
                        {formStruct.logo && (
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm"
                            onClick={() => handleChangeStruct('logo', '')}
                          >
                            Retirer
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={fermerModalStructure}
                    disabled={savingStruct}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={savingStruct}
                  >
                    {savingStruct ? 'Enregistrement...' : 'Enregistrer'}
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