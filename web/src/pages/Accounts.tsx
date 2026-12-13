import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Download,
  Gauge,
  Plus,
  RefreshCw,
  Search,
  ScanSearch,
  Server,
  Link2,
  Trash2,
  Upload,
  Users,
  Wifi,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { desktop } from '../lib/desktop';
import { usePoll } from '../lib/usePoll';
import { useToast } from '../lib/toast';
import type { AccountsResponse, Account } from '../lib/types';
import { fmtInt, fmtMs, pctOf, timeAgo } from '../lib/format';
import profileAccount from '../img/profile-account.png';
import { Card, CopyButton, EmptyState, FormError, Modal, PageHead, QuotaBar, Spinner, StatusPill, Switch } from '../components/ui';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'healthy', label: 'Healthy' },
  { key: 'warming', label: 'Warming' },
  { key: 'rate_limited', label: 'Cooling' },
  { key: 'expired', label: 'Expired' },
  { key: 'disabled', label: 'Disabled' },
];

export function AccountsPage() {
  const [params, setParams] = useSearchParams();
  const { data, loading, error, reload } = usePoll<AccountsResponse>('/api/accounts', 8000);
  const { push } = useToast();
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [upstreamOpen, setUpstreamOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Account | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (params.get('new') === '1') {
      setAddOpen(true);
      params.delete('new');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  const accounts = data?.accounts ?? [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return accounts.filter((a) => {
      const statusMatch =
        filter === 'all'
          ? true
          : filter === 'disabled'
            ? !a.enabled || a.status === 'disabled'
            : a.status === filter && a.enabled;
      const queryMatch = !q || `${a.label} ${a.email} ${a.region} ${a.plan}`.toLowerCase().includes(q);
      return statusMatch && queryMatch;
    });
  }, [accounts, filter, query]);

  const totals = data?.totals;
  const avgLatency = accounts.length
    ? Math.round(accounts.filter((a) => a.enabled).reduce((acc, a) => acc + a.latencyMs, 0) / Math.max(1, accounts.filter((a) => a.enabled).length))
    : 0;
  const counts = (status: string) =>
    status === 'disabled'
      ? accounts.filter((a) => !a.enabled || a.status === 'disabled').length
      : accounts.filter((a) => a.status === status && a.enabled).length;

  const testAccount = async (account: Account) => {
    setBusyId(account.id);
    try {
      const res = await api.post<{ ok: boolean; message: string }>(`/api/accounts/${account.id}/test`);
      push(`${account.label}: ${res.message}`, res.ok ? 'success' : 'error');
      reload();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'Health check failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const toggleAccount = async (account: Account, enabled: boolean) => {
    setBusyId(account.id);
    try {
      await api.patch(`/api/accounts/${account.id}`, { enabled });
      push(`${account.label} ${enabled ? 'resumed' : 'paused'}`);
      reload();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'Could not update account', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const deleteAccount = async () => {
    if (!toDelete) return;
    try {
      await api.delete(`/api/accounts/${toDelete.id}`);
      push(`${toDelete.label} removed from the pool`);
      setToDelete(null);
      reload();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'Could not remove account', 'error');
    }
  };

  return (
    <div className="page">
      <PageHead
        title="Accounts"
        subtitle={`${accounts.length} FTR accounts pooled · ${counts('healthy')} healthy · ${counts('rate_limited')} cooling down`}
        actions={
          <>
            <button className="btn" onClick={reload} disabled={loading} type="button">
              {loading ? <Spinner size="sm" /> : <RefreshCw size={13} />} Refresh
            </button>
            <button className="btn" onClick={() => setImportOpen(true)} type="button">
              <Upload size={13} /> Bulk import
            </button>
            <div style={{ position: 'relative' }}>
              <button className="btn btn-primary" onClick={() => setAddMenuOpen((v) => !v)} type="button" aria-haspopup="menu" aria-expanded={addMenuOpen}>
                <Plus size={13} /> Add account
              </button>
              {addMenuOpen && (
                <>
                  <div
                    style={{ position: 'fixed', inset: 0, zIndex: 40 }}
                    onClick={() => setAddMenuOpen(false)}
                  />
                  <div className="menu" role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 50, minWidth: 190 }}>
                    <button
                      className="menu-item"
                      role="menuitem"
                      type="button"
                      onClick={() => { setAddMenuOpen(false); setAddOpen(true); }}
                    >
                      <Server size={13} /> Freebuff
                    </button>
                    <button
                      className="menu-item"
                      role="menuitem"
                      type="button"
                      onClick={() => { setAddMenuOpen(false); setUpstreamOpen(true); }}
                    >
                      <Link2 size={13} /> Upstream URL
                    </button>
                  </div>
                </>
              )}
            </div>
          </>
        }
      />

      {error && (
        <div className="note" style={{ borderColor: '#4a1a12', background: 'var(--danger-wash)', color: '#ff6a4d' }}>{error}</div>
      )}

      <div className="stat-strip">
        <div className="card stat">
          <div className="label"><Users size={11} /> Accounts</div>
          <div className="value">{fmtInt(totals?.total ?? accounts.length)}</div>
          <div className="meta">{accounts.filter((a) => a.plan === 'pro').length} pro · {accounts.filter((a) => a.plan === 'free').length} free</div>
        </div>
        <div className="card stat">
          <div className="label"><CheckCircle2 size={11} /> Healthy</div>
          <div className="value" style={{ color: '#22e3a0' }}>{fmtInt(totals?.healthy ?? counts('healthy'))}</div>
          <div className="meta">{counts('warming')} warming up</div>
        </div>
        <div className="card stat">
          <div className="label"><Gauge size={11} /> Daily quota</div>
          <div className="value">
            {pctOf(totals?.usedToday ?? 0, totals?.dailyLimit ?? 1)}%
          </div>
          <div className="meta">{fmtInt(totals?.usedToday ?? 0)} / {fmtInt(totals?.dailyLimit ?? 0)} requests</div>
        </div>
        <div className="card stat">
          <div className="label"><Activity size={11} /> Avg latency</div>
          <div className="value">{fmtMs(avgLatency)}</div>
          <div className="meta">{accounts.reduce((acc, a) => acc + a.requestsTotal, 0).toLocaleString()} lifetime requests</div>
        </div>
      </div>

      <Card
        title="Pool accounts"
        subtitle="Sessions are encrypted at rest and never returned by the API"
        actions={<span className="pill neutral">{filtered.length} shown</span>}
        noBody
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderBottom: '1px solid var(--border)' }}>
          <div className="tabs" style={{ borderBottom: 0, padding: 0, height: 30, flex: '1 1 auto', overflowX: 'auto' }}>
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                className={`tab ${filter === f.key ? 'active' : ''}`}
                style={{ height: 30 }}
                onClick={() => setFilter(f.key)}
              >
                {f.label}
                <span className="count">{f.key === 'all' ? accounts.length : counts(f.key)}</span>
              </button>
            ))}
          </div>
          <div className="search-input" style={{ width: 210 }}>
            <Search size={12} />
            <input className="input" placeholder="Filter accounts…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <CopyButton text={accounts.map((a) => `${a.label},${a.email}`).join('\n')} label="Export" className="btn btn-sm" />
        </div>

        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Account</th>
                <th>Plan</th>
                <th>Status</th>
                <th>Daily quota</th>
                <th className="num">Weight</th>
                <th className="num">Latency</th>
                <th className="num">Success</th>
                <th>Last used</th>
                <th style={{ width: 96 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((account) => (
                <tr key={account.id}>
                  <td>
                    <div className="cell-account">
                      <img className="avatar-sm avatar-img" src={profileAccount} alt={account.label} />
                      <span>
                        <span className="strong">{account.label}</span>
                        <span className="sub">{account.email}</span>
                      </span>
                    </div>
                  </td>
                  <td><span className={`pill plan ${account.plan}`}>{account.plan}</span></td>
                  <td><StatusPill status={account.enabled ? account.status : 'disabled'} /></td>
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <QuotaBar used={account.usedToday} limit={account.dailyLimit} />
                      <span style={{ fontSize: 9.5, color: 'var(--subtle)' }}>
                        {fmtInt(account.usedToday)} / {fmtInt(account.dailyLimit)} · {account.rpmLimit} rpm
                      </span>
                    </div>
                  </td>
                  <td className="num">{account.weight}</td>
                  <td className="num">{fmtMs(account.latencyMs)}</td>
                  <td className="num" style={{ color: account.successRate > 0.97 ? '#22e3a0' : '#ffc14d' }}>
                    {(account.successRate * 100).toFixed(1)}%
                  </td>
                  <td style={{ fontSize: 10.5, color: 'var(--muted)' }}>{timeAgo(account.lastUsedAt)}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 24, height: 24 }}
                        title="Verify session"
                        disabled={busyId === account.id}
                        onClick={() => void testAccount(account)}
                      >
                        {busyId === account.id ? <Spinner size="sm" /> : <Wifi size={11} />}
                      </button>
                      <Switch checked={account.enabled} onChange={(v) => void toggleAccount(account, v)} label={`Toggle ${account.label}`} />
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 24, height: 24 }}
                        title="Remove account"
                        onClick={() => setToDelete(account)}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <EmptyState
              icon={filter === 'all' && !query ? Users : Ban}
              title={accounts.length ? 'No accounts match this filter' : 'No accounts in the pool yet'}
              detail={accounts.length ? 'Try a different status tab or clear the search.' : 'Add a session token or import a list to start pooling.'}
            />
          )}
        </div>
      </Card>

      <UpstreamModal
        open={upstreamOpen}
        onClose={() => setUpstreamOpen(false)}
        onCreated={reload}
      />

      <AddAccountModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={() => {
          setAddOpen(false);
          reload();
        }}
      />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} onImported={reload} />

      <Modal
        open={Boolean(toDelete)}
        title="Remove account"
        description="The account stops receiving traffic immediately. Historic logs are kept."
        onClose={() => setToDelete(null)}
        footer={
          <>
            <button className="btn" onClick={() => setToDelete(null)}>Cancel</button>
            <button className="btn btn-danger" onClick={() => void deleteAccount()}>
              <Trash2 size={12} /> Remove account
            </button>
          </>
        }
      >
        <div className="note">
          <b>{toDelete?.label}</b>
          <div>{toDelete?.email}</div>
          <div style={{ marginTop: 6 }}>{fmtInt(toDelete?.requestsTotal ?? 0)} requests served since {timeAgo(toDelete?.createdAt)}.</div>
        </div>
        <div className="note" style={{ background: 'var(--danger-wash)', borderColor: '#4a1a12', color: '#ff6a4d' }}>
          <AlertTriangle size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
          Remove only accounts you control. Re-adding needs a fresh FTR session token.
        </div>
      </Modal>
    </div>
  );
}

function UpstreamModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { push } = useToast();
  const [label, setLabel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setLabel('');
      setBaseUrl('');
      setKey('');
      setError(null);
    }
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!baseUrl.trim()) {
      setError('A base URL is required');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/accounts', {
        kind: 'upstream',
        label: label.trim() || undefined,
        baseUrl: baseUrl.trim(),
        sessionToken: key.trim() || undefined,
      });
      push(`${label.trim() || baseUrl.trim()} added · models fetched`);
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add the upstream provider');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Upstream provider"
      description="Any OpenAI-compatible endpoint"
      footer={
        <>
          <button className="btn" onClick={onClose} type="button">Cancel</button>
          <button className="btn btn-primary" type="submit" form="upstream-form" disabled={busy}>
            <Plus size={12} /> {busy ? 'Connecting…' : 'Add upstream'}
          </button>
        </>
      }
    >
      <form id="upstream-form" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
        <div className="field">
          <label htmlFor="up-label">Label (optional)</label>
          <input
            id="up-label"
            className="input"
            placeholder="OpenRouter"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="up-base">Base URL</label>
          <input
            id="up-base"
            className="input mono"
            style={{ fontSize: 11 }}
            placeholder="https://openrouter.ai/api/v1"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="up-key">API key</label>
          <input
            id="up-key"
            className="input mono"
            style={{ fontSize: 11 }}
            type="password"
            placeholder="sk-…"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <span className="hint">
            Models are fetched automatically from <span className="mono">{baseUrl.trim() ? `${baseUrl.trim().replace(/\/$/, '')}/models` : '<base>/models'}</span> and added to the sidebar.
          </span>
        </div>
        <FormError message={error} />
      </form>
    </Modal>
  );
}

function AddAccountModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { push } = useToast();
  const [label, setLabel] = useState('');
  const [email, setEmail] = useState('');
  const [plan, setPlan] = useState('free');
  const [region, setRegion] = useState('us-east');
  const [token, setToken] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [dailyLimit, setDailyLimit] = useState('1200');
  const [weight, setWeight] = useState('10');
  const [priority, setPriority] = useState('2');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [detecting, setDetecting] = useState(false);

  const detectToken = async () => {
    const desk = desktop();
    if (!desk?.detectFreebuffToken) {
      push('Auto-detect needs the desktop app', 'error');
      return;
    }
    setDetecting(true);
    try {
      const found = await desk.detectFreebuffToken();
      if (found.ok && found.token) {
        setToken(found.token);
        if (found.account && !email) setEmail(found.account);
        push(`Token detected (${found.source})`);
      } else {
        push(found.error ?? 'No CLI login found — run `freebuff login` first', 'error');
      }
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not scan for a token', 'error');
    } finally {
      setDetecting(false);
    }
  };

  useEffect(() => {
    if (open) {
      setLabel('');
      setEmail('');
      setPlan('free');
      setRegion('us-east');
      setToken('');
      setBaseUrl('');
      setDailyLimit('1200');
      setWeight('10');
      setPriority('2');
      setError(null);
    }
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/accounts', {
        label: label.trim(),
        email: email.trim(),
        plan,
        region,
        sessionToken: token.trim() || undefined,
        baseUrl: baseUrl.trim() || undefined,
        dailyLimit: Number(dailyLimit) || 1200,
        weight: Number(weight) || 10,
        priority: Number(priority) || 2,
      });
      push(`${label.trim()} added to the pool`);
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add account');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Add FTR account"
      description="Store a session token from an account you control."
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose} type="button">Cancel</button>
          <button className="btn btn-primary" type="submit" form="add-account-form" disabled={busy}>
            <Plus size={12} /> {busy ? 'Adding…' : 'Add account'}
          </button>
        </>
      }
    >
      <form id="add-account-form" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
        <div className="field-row">
          <div className="field">
            <label htmlFor="acc-label">Pool label</label>
            <input id="acc-label" className="input" placeholder="Nova Studio" value={label} onChange={(e) => setLabel(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="acc-email">FTR email</label>
            <input id="acc-email" className="input" type="email" placeholder="ops@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="acc-plan">Plan</label>
            <select id="acc-plan" className="select" value={plan} onChange={(e) => setPlan(e.target.value)}>
              <option value="free">Free</option>
              <option value="pro">Pro</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="acc-region">Region</label>
            <select id="acc-region" className="select" value={region} onChange={(e) => setRegion(e.target.value)}>
              <option value="us-east">us-east</option>
              <option value="us-west">us-west</option>
              <option value="eu-west">eu-west</option>
              <option value="eu-central">eu-central</option>
              <option value="ap-south">ap-south</option>
              <option value="ap-northeast">ap-northeast</option>
            </select>
          </div>
        </div>
        <div className="field">
          <div className="field-label-row">
            <label htmlFor="acc-token">Session token or cookie</label>
            <button
              type="button"
              className="btn btn-xs btn-soft"
              onClick={() => void detectToken()}
              disabled={detecting || !desktop()}
              title={desktop() ? 'Scan this machine for a Freebuff session' : 'Requires the desktop app'}
            >
              {detecting ? <Spinner size="sm" /> : <ScanSearch size={11} />}
              {detecting ? 'Scanning…' : 'Auto Detect FTR Auth Token'}
            </button>
          </div>
          <input
            id="acc-token"
            className="input mono"
            style={{ fontSize: 11 }}
            placeholder="fbs_sess_… (leave empty in demo mode)"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <span className="hint">Sent upstream as a bearer token and session cookie. Never returned by the API.</span>
        </div>
        <div className="field">
          <label htmlFor="acc-base">Upstream base URL (optional)</label>
          <input
            id="acc-base"
            className="input mono"
            style={{ fontSize: 11 }}
            placeholder="https://openrouter.ai/api/v1"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <span className="hint">
            OpenAI-compatible endpoint used for Agent Coding. Leave empty to use the Freebuff session only (models and quota, no chat).
          </span>
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="acc-limit">Daily request budget</label>
            <input id="acc-limit" className="input" type="number" min={10} max={100000} value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="acc-weight">Routing weight</label>
            <input id="acc-weight" className="input" type="number" min={1} max={100} value={weight} onChange={(e) => setWeight(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="acc-priority">Priority tier</label>
          <select id="acc-priority" className="select" value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="1">1 · production accounts first</option>
            <option value="2">2 · standard</option>
            <option value="3">3 · overflow only</option>
          </select>
        </div>
        <FormError message={error} />
      </form>
    </Modal>
  );
}

function ImportModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  const { push } = useToast();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);  const [result, setResult] = useState<{ imported: number; skipped: number } | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await api.post<{ imported: unknown[]; skipped: string[] }>('/api/accounts/import', { text });
      setResult({ imported: res.imported.length, skipped: res.skipped.length });
      push(`${res.imported.length} accounts imported`);
      setText('');
      onImported();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Bulk import accounts"
      description="One account per line: email, session token, label"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose} type="button">Close</button>
          <button className="btn btn-primary" onClick={() => void submit()} disabled={busy || !text.trim()} type="button">
            <Upload size={12} /> {busy ? 'Importing…' : 'Import accounts'}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="import-text">Accounts</label>
        <textarea
          id="import-text"
          className="textarea mono"
          rows={7}
          style={{ fontSize: 11 }}
          placeholder={'nova@example.com, fbs_sess_abc123, Nova Studio\norbit@example.com, fbs_sess_def456, Orbit Dev'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <span className="hint">CSV, tab or pipe separated. In demo mode the token may be “-”.</span>
      </div>
      {result && (
        <div className="note blue">
          Imported {result.imported} account{result.imported === 1 ? '' : 's'}.
          {result.skipped > 0 && ` ${result.skipped} line${result.skipped === 1 ? '' : 's'} skipped (duplicate or invalid).`}
        </div>
      )}
      <FormError message={error} />
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn btn-sm" onClick={() => setText('nova@example.com, -, Nova Studio\norbit@example.com, -, Orbit Dev\nhelix@example.com, -, Helix Team')}>
          <Download size={11} /> Use sample
        </button>
        <span className="note" style={{ flex: 1, background: 'transparent', border: 0, padding: 0 }}>
          Imported accounts start in the warming state and are health-checked on their first request.
        </span>
      </div>
    </Modal>
  );
}
