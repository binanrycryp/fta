import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Boxes,
  CircleHelp,
  Command,
  Gauge,
  KeyRound,
  Layers,
  LogOut,
  Menu,
  Search,
  Settings,
  Terminal,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../lib/toast';

interface PaletteItem {
  to: string;
  label: string;
  group: string;
  icon: LucideIcon;
}

const palette: PaletteItem[] = [
  { to: '/overview', label: 'Overview', group: 'Monitor', icon: Gauge },
  { to: '/requests', label: 'Request log', group: 'Monitor', icon: Activity },
  { to: '/models', label: 'Model catalog', group: 'Monitor', icon: Boxes },
  { to: '/pool', label: 'Routing & pool', group: 'Pool', icon: Layers },
  { to: '/accounts', label: 'Accounts', group: 'Pool', icon: Users },
  { to: '/keys', label: 'API keys', group: 'Pool', icon: KeyRound },
  { to: '/agent', label: 'Agent Coding', group: 'Workbench', icon: Terminal },
  { to: '/settings', label: 'Settings', group: 'Workbench', icon: Settings },
];

const titles: Record<string, string> = Object.fromEntries(palette.map((p) => [p.to, p.label]));

export function Topbar() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { push } = useToast();

  const pageTitle = titles[location.pathname] ?? 'Overview';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      if (e.key === 'Escape') {
        setPaletteOpen(false);
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (paletteOpen) {
      setQuery('');
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [paletteOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return palette;
    return palette.filter((p) => `${p.label} ${p.group}`.toLowerCase().includes(q));
  }, [query]);

  const go = (to: string) => {
    setPaletteOpen(false);
    navigate(to);
  };

  return (
    <header className="topbar">
      <div className="crumbs">
        <span>FTR Pool</span>
        <span style={{ color: '#444444' }}>/</span>
        <b>{pageTitle}</b>
      </div>

      <button type="button" className="top-search" onClick={() => setPaletteOpen(true)} aria-label="Search pages (Ctrl K)">
        <Search size={13} />
        <span>Jump to…</span>
        <kbd>⌘K</kbd>
      </button>

      <button type="button" className="icon-btn" title="Recent events" onClick={() => navigate('/requests')}>
        <Bell size={14} />
        <span className="badge">3</span>
      </button>

      <button
        type="button"
        className="icon-btn"
        title="Keyboard shortcuts"
        onClick={() => push('Shortcuts: ⌘K jump · Enter runs a prompt in Agent Coding · Esc close')}
      >
        <CircleHelp size={14} />
      </button>

      <div className="top-sep" />

      <div style={{ position: 'relative' }} ref={menuRef}>
        <button type="button" className="icon-btn" onClick={() => setMenuOpen((v) => !v)} aria-expanded={menuOpen} aria-label="Profile menu" title="Menu">
          <Menu size={15} />
        </button>
        {menuOpen && (
          <div className="menu">
            <div className="menu-sep" />
            <button type="button" className="menu-item" onClick={() => { setMenuOpen(false); navigate('/keys'); }}>
              <KeyRound size={13} /> API keys
            </button>
            <button type="button" className="menu-item" onClick={() => { setMenuOpen(false); navigate('/settings'); }}>
              <Settings size={13} /> Settings
            </button>
            <button type="button" className="menu-item" onClick={() => { setMenuOpen(false); navigate('/agent'); }}>
              <Terminal size={13} /> Open Agent Coding
            </button>
            <div className="menu-sep" />
            <button type="button" className="menu-item" onClick={() => void signOut()}>
              <LogOut size={13} /> Sign out
            </button>
          </div>
        )}
      </div>

      {paletteOpen && (
        <div className="overlay palette-overlay" onMouseDown={(e) => e.target === e.currentTarget && setPaletteOpen(false)}>
          <div className="palette" role="dialog" aria-modal="true" aria-label="Jump to page">
            <div className="palette-input">
              <Search size={14} />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pages, pool actions, models…"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && results[0]) go(results[0].to);
                }}
              />
              <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => setPaletteOpen(false)} aria-label="Close search">
                <X size={12} />
              </button>
            </div>
            <div className="palette-list">
              {results.map((item) => {
                const Icon = item.icon;
                return (
                  <button key={item.to} type="button" className="palette-item" onClick={() => go(item.to)}>
                    <Icon size={14} />
                    <span>{item.label}</span>
                    <span className="palette-group">{item.group}</span>
                  </button>
                );
              })}
              {results.length === 0 && <div className="palette-empty">No matches for “{query}”</div>}
            </div>
            <div className="palette-foot">
              <span><Command size={11} /> K to open</span>
              <span>↑↓ navigate</span>
              <span>↵ open</span>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
