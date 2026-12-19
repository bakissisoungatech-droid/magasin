import React, { useState } from 'react';
import { useSession } from '../context/SessionContext';
import StructureLoginModal from '../components/StructureLoginModal';
import UserLoginModal from '../components/UserLoginModal';

export default function AuthPage() {
  const { structure, changerStructure } = useSession();
  const [openStructModal, setOpenStructModal] = useState(false);
  const [openUserModal, setOpenUserModal] = useState(false);

  return (
    <div className="container py-5">
      <div className="row justify-content-center">
        <div className="col-md-7 col-lg-6">
          <div className="card shadow-sm">
            <div className="card-body p-4">
              <h1 className="h4 mb-2">Connexion à l’application</h1>

              <div className="border rounded p-3 mb-3">
                <div className="d-flex justify-content-between align-items-center">
                  <div>
                    <div className="fw-semibold">1. Structure du poste</div>
                    {structure ? (
                      <div className="text-success small">
                        Active : <strong>{structure.nom}</strong>
                      </div>
                    ) : (
                      <div className="text-muted small">Aucune structure enregistrée</div>
                    )}
                  </div>
                  {!structure ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setOpenStructModal(true)}
                    >
                      Configurer structure
                    </button>
                  ) 
                  : (
                    <label htmlFor=""></label>
                    // <button
                    //   type="button"
                    //   className="btn btn-outline-danger btn-sm"
                    //   onClick={changerStructure}
                    // >
                    //   Réinitialiser
                    // </button>
                  )
                  }
                </div>
              </div>

              <div className="border rounded p-3">
                <div className="d-flex justify-content-between align-items-center">
                  <div>
                    <div className="fw-semibold">2. Session utilisateur</div>
                    <div className="text-muted small">
                      Authentification par rôle (PROPRIO, ADMIN, APPROVISIONNEUR, VENDEUR)
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    disabled={!structure}
                    onClick={() => setOpenUserModal(true)}
                  >
                    Se connecter
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <StructureLoginModal
        show={openStructModal}
        onClose={() => setOpenStructModal(false)}
      />
      <UserLoginModal
        show={openUserModal}
        onClose={() => setOpenUserModal(false)}
      />
    </div>
  );
}