import React, { useState } from 'react';
import { SessionProvider, useSession } from './context/SessionContext';
import NavbarTop from './components/NavbarTop';
import AuthPage from './pages/AuthPage';
import DashboardPage from './pages/DashboardPage';
import StockOperationsPage from './pages/StockOperationsPage';
import VentesPage from './pages/VentesPage';
import FournisseursPage from './pages/FournisseursPage';
import AdministrationPage from './pages/AdministrationPage';

function AppShell() {
  const { structure, user } = useSession();
  const [activePage, setActivePage] = useState('dashboard');

  if (!structure || !user) {
    return <AuthPage />;
  }

  return (
    <>
      <NavbarTop activePage={activePage} onNavigate={setActivePage} />
      {activePage === 'dashboard' && <DashboardPage onNavigate={setActivePage} />}
      {activePage === 'ventes' && <VentesPage />}
      {activePage === 'stock' && <StockOperationsPage />}
      {activePage === 'fournisseurs' && <FournisseursPage />}
      {activePage === 'admin' && <AdministrationPage />}
    </>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <AppShell />
    </SessionProvider>
  );
}