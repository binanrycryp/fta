import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { LoginPage } from './pages/Login';
import { OverviewPage } from './pages/Overview';
import { AccountsPage } from './pages/Accounts';
import { PoolPage } from './pages/Pool';
import { KeysPage } from './pages/Keys';
import { RequestsPage } from './pages/Requests';
import { ModelsPage } from './pages/Models';
import { AgentPage } from './pages/Agent';
import { SettingsPage } from './pages/Settings';
import { TradingPage } from './pages/Trading';
import { useAuth } from './lib/auth';
import logo from './img/logo.png';

function Splash() {
  return (
    <div style={{ height: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--muted)', fontSize: 12 }}>
        <span className="brand-mark logo" style={{ width: 26, height: 26 }}>
          <img src={logo} alt="" />
        </span>
        Loading pool console…
      </div>
    </div>
  );
}

function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/overview" replace />} />
          <Route path="/overview" element={<OverviewPage />} />
          <Route path="/requests" element={<RequestsPage />} />
          <Route path="/accounts" element={<AccountsPage />} />
          <Route path="/pool" element={<PoolPage />} />
          <Route path="/keys" element={<KeysPage />} />
          <Route path="/models" element={<ModelsPage />} />
          <Route path="/agent" element={<AgentPage />} />
          <Route path="/playground" element={<Navigate to="/agent" replace />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/trading" element={<Navigate to="/trading/xauusd" replace />} />
          <Route path="/trading/:pair" element={<TradingPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/overview" replace />} />
    </Routes>
  );
}
