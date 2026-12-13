import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import logo from '../../img/logo.png';
import profileAccount from '../../img/profile-account.png';
import {
  Activity,
  Boxes,
  CandlestickChart,
  ChevronDown,
  Gauge,
  KeyRound,
  Layers,
  LogOut,
  Settings,
  Terminal,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { usePoll } from '../../lib/usePoll';
import { fmtInt, pctOf } from '../../lib/format';
import type { AccountsResponse, Overview } from '../../lib/types';
import { TRADING_PAIRS } from '../../lib/trading';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  live?: boolean;
  count?: 'accounts' | 'keys';
}

const nav: { section: string; items: NavItem[] }[] = [
  { section: 'Monitor', items: [
    { to: '/overview', label: 'Overview', icon: Gauge },
    { to: '/requests', label: 'Requests', icon: Activity, live: true },
    { to: '/models', label: 'Models', icon: Boxes },
  ] },
  { section: 'Pool', items: [
    { to: '/pool', label: 'Routing', icon: Layers },
    { to: '/accounts', label: 'Accounts', icon: Users },
    { to: '/keys', label: 'API keys', icon: KeyRound },
  ] },
  { section: 'Workbench', items: [
    { to: '/agent', label: 'Agent Coding', icon: Terminal, live: true },
    { to: '/settings', label: 'Settings', icon: Settings },
  ] },
];

export function Sidebar() {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const isTrading = location.pathname.startsWith('/trading');
  const [tradingOpen, setTradingOpen] = useState(isTrading);

  useEffect(() => {
    if (isTrading) setTradingOpen(true);
  }, [isTrading]);

  const { data: overview } = usePoll<Overview>('/api/overview?range=24h', 15000);
  const { data: accounts } = usePoll<AccountsResponse>('/api/accounts', 20000);

  const totals = accounts?.totals;
  const usedPct = totals ? pctOf(totals.usedToday, totals.dailyLimit) : 0;
  const healthy = overview?.pool.healthy ?? 0;
  const active = overview?.pool.active ?? 0;
  const total = overview?.pool.total ?? totals?.total ?? 0;

  const topAccounts = (accounts?.accounts ?? [])
    .filter((a) => a.enabled)
    .sort((a, b) => a.latencyMs - b.latencyMs)
    .slice(0, 3);

  const renderGroup = (group: (typeof nav)[number]) => (
    <div className="nav-section" key={group.section}>
      <div className="nav-label">
        <span>{group.section}</span>
      </div>
      {group.items.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
          >
            <Icon size={14} />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </div>
  );

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark logo" aria-hidden="true">
          <img src={logo} alt="" />
        </div>
        <div>
          <div className="brand-name">FTR</div>
          <div className="brand-sub">Account pool console</div>
        </div>
      </div>


      <nav className="nav">
        {nav.slice(0, 2).map(renderGroup)}

        <div className="nav-section">
          <div className="nav-label">
            <span>Trading</span>
          </div>
          <button
            type="button"
            className={`nav-item nav-drop ${tradingOpen ? 'open' : ''} ${isTrading ? 'active' : ''}`}
            onClick={() => setTradingOpen((value) => !value)}
            aria-expanded={tradingOpen}
          >
            <CandlestickChart size={14} />
            <span>Trading</span>
            <ChevronDown size={12} className="nav-chevron" />
          </button>
          {tradingOpen && (
            <div className="trade-menu">
              {TRADING_PAIRS.map((pair) => (
                <NavLink
                  key={pair.id}
                  to={`/trading/${pair.id.toLowerCase()}`}
                  className={({ isActive }) => `trade-item ${isActive ? 'active' : ''}`}
                >
                  <span>{pair.label}</span>
                  <span className="trade-item-venue">{pair.venue}</span>
                </NavLink>
              ))}
            </div>
          )}
        </div>

        {nav.slice(2).map(renderGroup)}
      </nav>

      <div className="sidebar-foot">
        <div className="mini-panel">
          <div className="mini-panel-head">
            <b>Pool health</b>
            <span style={{ color: healthy === total ? '#22e3a0' : '#ffc14d' }}>{healthy}/{total} online</span>
          </div>
          <div className="mini-meter">
            <span style={{ width: `${total ? (healthy / total) * 100 : 0}%`, background: 'var(--primary)' }} />
            <span style={{ width: `${total ? (Math.max(0, active - healthy) / total) * 100 : 0}%`, background: '#ffb020' }} />
            <span style={{ width: `${total ? (Math.max(0, total - active) / total) * 100 : 0}%`, background: 'var(--surface-3)' }} />
          </div>
          <div className="mini-stats">
            <span>{active} active</span>
            <span>{overview?.pool.cooldown ?? 0} cooling</span>
          </div>
          <div className="mini-accounts" style={{ marginTop: 8 }}>
            {topAccounts.map((a) => (
              <div className="mini-account" key={a.id}>
                <span className={`dot ${a.status}`} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.label}</span>
                <span>{a.latencyMs}ms</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mini-panel">
          <div className="mini-panel-head">
            <b>Daily budget</b>
            <span>{usedPct}%</span>
          </div>
          <div className="mini-meter">
            <span style={{ width: `${usedPct}%`, background: usedPct > 80 ? '#ffb020' : 'var(--primary)' }} />
          </div>
          <div className="mini-stats">
            <span>{fmtInt(totals?.usedToday ?? 0)} used</span>
            <span>{fmtInt(totals?.dailyLimit ?? 0)} cap</span>
          </div>
        </div>

        <div className="side-user">
          <img className="avatar avatar-img" src={profileAccount} alt={user?.name ?? 'Operator'} />
          <div className="who">
            <b>{user?.name ?? 'Operator'}</b>
            <span>{user?.email ?? 'rememberbinary@free.com'}</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 22, height: 22, border: 0, background: 'transparent' }}
            title="Sign out"
            onClick={() => void signOut()}
          >
            <LogOut size={12} />
          </button>
        </div>
      </div>
    </aside>
  );
}
