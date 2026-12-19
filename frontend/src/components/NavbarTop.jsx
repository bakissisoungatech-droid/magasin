import React from 'react';
import { useSession } from '../context/SessionContext';

export default function NavbarTop({ activePage, onNavigate }) {
  const { structure, user, deconnecterUtilisateur, changerStructure } = useSession();

  const role = String(user?.role || '').trim().toUpperCase();
  const isStaffStock = ['PROPRIO', 'ADMIN', 'APPROVISIONNEUR'].includes(role);
  const isAdminOrProprio = ['PROPRIO', 'ADMIN'].includes(role);
  const isProprio = role === 'PROPRIO';

  return (
    <nav className="navbar navbar-expand-lg navbar-dark bg-dark sticky-top no-print">
      <div className="container-fluid">
        <button
          type="button"
          className="navbar-brand btn btn-link text-white text-decoration-none fw-bold p-0 me-3"
          onClick={() => onNavigate('dashboard')}
        >
          {structure?.nom || 'Gestion Stock & Ventes'}
        </button>

        <button
          className="navbar-toggler"
          type="button"
          data-bs-toggle="collapse"
          data-bs-target="#mainNavbarContent"
          aria-controls="mainNavbarContent"
          aria-expanded="false"
          aria-label="Navigation"
        >
          <span className="navbar-toggler-icon" />
        </button>

        <div className="collapse navbar-collapse" id="mainNavbarContent">
          <ul className="navbar-nav me-auto mb-2 mb-lg-0">
            <li className="nav-item">
              <button
                type="button"
                className={`nav-link btn btn-link ${activePage === 'dashboard' ? 'active fw-semibold' : ''}`}
                onClick={() => onNavigate('dashboard')}
              >
                Tableau de bord
              </button>
            </li>

            <li className="nav-item">
              <button
                type="button"
                className={`nav-link btn btn-link ${activePage === 'ventes' ? 'active fw-semibold' : ''}`}
                onClick={() => onNavigate('ventes')}
              >
                Ventes
              </button>
            </li>

            {isStaffStock && (
              <>
                <li className="nav-item">
                  <button
                    type="button"
                    className={`nav-link btn btn-link ${activePage === 'stock' ? 'active fw-semibold' : ''}`}
                    onClick={() => onNavigate('stock')}
                  >
                    Approvisionnements
                  </button>
                </li>
                <li className="nav-item">
                  <button
                    type="button"
                    className={`nav-link btn btn-link ${activePage === 'fournisseurs' ? 'active fw-semibold' : ''}`}
                    onClick={() => onNavigate('fournisseurs')}
                  >
                    Fournisseurs
                  </button>
                </li>
              </>
            )}

            {isAdminOrProprio && (
              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link btn btn-link ${activePage === 'admin' ? 'active fw-semibold' : ''}`}
                  onClick={() => onNavigate('admin')}
                >
                  Administration
                </button>
              </li>
            )}
          </ul>

          <div className="d-flex flex-wrap align-items-center gap-2 text-light small">
            {user && (
              <span className="badge text-bg-secondary">
                {user.nom} • {user.role}
                {user.ville ? ` (${user.ville})` : ''}
              </span>
            )}
            {user && (
              <button
                type="button"
                className="btn btn-sm btn-outline-light"
                onClick={deconnecterUtilisateur}
              >
                Déconnexion
              </button>
            )}
            {structure && isProprio && (
              <button
                type="button"
                className="btn btn-sm btn-outline-warning"
                onClick={changerStructure}
              >
                Changer structure
              </button>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}