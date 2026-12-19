import React, { useState } from 'react';
import { useSession } from '../context/SessionContext';

export default function UserLoginModal({ show, onClose }) {
  const { structure, connecterUtilisateur } = useSession();
  const [nom, setNom] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!show) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await connecterUtilisateur({ nom, mot_de_passe: motDePasse });
      setNom('');
      setMotDePasse('');
      if (onClose) onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="modal fade show d-block"
      tabIndex="-1"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.5)' }}
    >
      <div className="modal-dialog modal-dialog-centered">
        <div className="modal-content">
          <form onSubmit={handleSubmit}>
            <div className="modal-header">
              <h5 className="modal-title">Connexion Utilisateur (sessionStorage)</h5>
              {onClose && (
                <button type="button" className="btn-close" onClick={onClose} />
              )}
            </div>
            <div className="modal-body">
              {structure && (
                <p className="text-muted small mb-3">
                  Structure active : <strong>{structure.nom}</strong>
                </p>
              )}
              <div className="mb-3">
                <label className="form-label">Nom d’utilisateur</label>
                <input
                  type="text"
                  className="form-control"
                  required
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                />
              </div>
              <div className="mb-3">
                <label className="form-label">Mot de passe</label>
                <input
                  type="password"
                  className="form-control"
                  required
                  value={motDePasse}
                  onChange={(e) => setMotDePasse(e.target.value)}
                />
              </div>
              {error && <div className="alert alert-danger mb-0">{error}</div>}
            </div>
            <div className="modal-footer">
              {onClose && (
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Fermer
                </button>
              )}
              <button type="submit" className="btn btn-success" disabled={loading}>
                {loading ? 'Connexion...' : 'Ouvrir la session'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}