import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Fingerprint,
  Gauge,
  Lock,
  RefreshCw,
  Save,
  ServerCog,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { usePoll } from '../lib/usePoll';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import type { Settings } from '../lib/types';
import { fmtInt, fmtDateTime } from '../lib/format';
import { Card, FormError, Modal, PageHead, Spinner, Switch } from '../components/ui';

const strategies = [
  { value: 'weighted', label: 'Weighted round robin' },
  { value: 'round_robin', label: 'Strict round robin' },
  { value: 'least_latency', label: 'Least latency' },
];

export function SettingsPage() {
  const { user } = useAuth();
  const { data, error, loading, reload } = usePoll<Settings>('/api/settings', 60000);
  const { push } = useToast();
  const [workspaceName, setWorkspaceName] = useState('');
  const [strategy, setStrategy] = useState('weighted');
  const [demoMode, setDemoMode] = useState(true);
  const [retries, setRetries] = useState('2');
  const [cooldown, setCooldown] = useState('90');
  const [health, setHealth] = useState('120');
  const [autoDisable, setAutoDisable] = useState('5');
  const [dailyLimit, setDailyLimit] = useState('1200');
  const [busy, setBusy] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordBusy, setPasswordBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    setWorkspaceName(data.workspaceName);
    setStrategy(data.strategy);
    setDemoMode(data.demoMode);
    setRetries(String(data.retries));
    setCooldown(String(data.cooldownSeconds));
    setHealth(String(data.healthIntervalSecs));
    setAutoDisable(String(data.autoDisableAfter));
    setDailyLimit(String(data.defaultDailyLimit));
  }, [data]);

  const save = async (key: string, payload: Record<string, unknown>) => {
    setBusy(key);
    try {
      await api.patch('/api/settings', payload);
      push('Settings saved');
      reload();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'Could not save settings', 'error');
    } finally {
      setBusy(null);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }
    setPasswordBusy(true);
    try {
      await api.post('/api/auth/password', { currentPassword, newPassword });
      push('Password updated · sessions stay valid until expiry');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPasswordError(err instanceof ApiError ? err.message : 'Could not change password');
    } finally {
      setPasswordBusy(false);
    }
  };

  const resetDemo = async () => {
    try {
      await api.post('/api/reset');
      push('Demo pool regenerated');
      setResetOpen(false);
      reload();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'Could not reset demo data', 'error');
    }
  };

  return (
    <div className="page">
      <PageHead
        title="Settings"
        subtitle={data ? `Workspace last updated ${fmtDateTime(data.updatedAt)} · Rust core at ${data.upstreamBase}` : 'Loading workspace configuration…'}
        actions={
          <button className="btn" onClick={reload} disabled={loading} type="button">
            {loading ? <Spinner size="sm" /> : <RefreshCw size={13} />} Reload
          </button>
        }
      />

      {error && <div className="note" style={{ borderColor: '#4a1a12', background: 'var(--danger-wash)', color: '#ff6a4d' }}>{error}</div>}

      <div className="stat-strip">
        <div className="card stat">
          <div className="label"><ServerCog size={11} /> Mode</div>
          <div className="value" style={{ fontSize: 16 }}>{data?.demoMode ? 'Demo upstream' : 'Live FTR'}</div>
          <div className="meta">{data?.upstreamChatPath ?? '/api/agent/chat'}</div>
        </div>
        <div className="card stat">
          <div className="label"><Gauge size={11} /> Default budget</div>
          <div className="value">{fmtInt(Number(dailyLimit) || 0)}</div>
          <div className="meta">requests / account / day</div>
        </div>
        <div className="card stat">
          <div className="label"><ShieldCheck size={11} /> Access token</div>
          <div className="value" style={{ fontSize: 16 }}>30 minutes</div>
          <div className="meta">refresh rotates every 7 days</div>
        </div>
        <div className="card stat">
          <div className="label"><Database size={11} /> Log retention</div>
          <div className="value">{fmtInt(data?.maxLogs ?? 8000)}</div>
          <div className="meta">JSON store on disk</div>
        </div>
      </div>

      <div className="grid grid-main">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Card title="Workspace" subtitle="Naming and scheduler strategy" actions={<SlidersHorizontal size={13} color="var(--subtle)" />}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="ws-name">Workspace name</label>
                  <input id="ws-name" className="input" value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="ws-strategy">Routing strategy</label>
                  <select id="ws-strategy" className="select" value={strategy} onChange={(e) => setStrategy(e.target.value)}>
                    {strategies.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--border)', borderRadius: 6, padding: '8px 10px' }}>
                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 500 }}>Demo upstream</div>
                  <div style={{ fontSize: 10, color: 'var(--subtle)' }}>Fabricate replies instead of calling FTR. Disable only with a valid session token.</div>
                </div>
                <span style={{ marginLeft: 'auto' }}><Switch checked={demoMode} onChange={setDemoMode} label="Demo upstream" /></span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={busy === 'workspace'}
                  onClick={() => void save('workspace', { workspaceName, strategy, demoMode })}
                  type="button"
                >
                  <Save size={12} /> {busy === 'workspace' ? 'Saving…' : 'Save workspace'}
                </button>
              </div>
            </div>
          </Card>

          <Card title="Failover defaults" subtitle="Applied to new accounts and cooldown handling">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 9 }}>
              <div className="field">
                <label htmlFor="set-retries">Retries</label>
                <input id="set-retries" className="input" type="number" min={0} max={5} value={retries} onChange={(e) => setRetries(e.target.value)} />
                <span className="hint">before failover</span>
              </div>
              <div className="field">
                <label htmlFor="set-cooldown">Cooldown (s)</label>
                <input id="set-cooldown" className="input" type="number" min={5} max={3600} value={cooldown} onChange={(e) => setCooldown(e.target.value)} />
                <span className="hint">on upstream 429</span>
              </div>
              <div className="field">
                <label htmlFor="set-health">Health (s)</label>
                <input id="set-health" className="input" type="number" min={15} max={3600} value={health} onChange={(e) => setHealth(e.target.value)} />
                <span className="hint">probe interval</span>
              </div>
              <div className="field">
                <label htmlFor="set-disable">Disable after</label>
                <input id="set-disable" className="input" type="number" min={1} max={50} value={autoDisable} onChange={(e) => setAutoDisable(e.target.value)} />
                <span className="hint">consecutive errors</span>
              </div>
              <div className="field">
                <label htmlFor="set-limit">Daily budget</label>
                <input id="set-limit" className="input" type="number" min={10} max={100000} value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} />
                <span className="hint">new accounts</span>
              </div>
              <div className="field">
                <label aria-hidden="true" style={{ visibility: 'hidden' }}>&nbsp;</label>
                <button
                  className="btn btn-primary btn-sm"
                  style={{ height: 30, width: '100%' }}
                  disabled={busy === 'failover'}
                  onClick={() =>
                    void save('failover', {
                      retries: Number(retries) || 2,
                      cooldownSeconds: Number(cooldown) || 90,
                      healthIntervalSecs: Number(health) || 120,
                      autoDisableAfter: Number(autoDisable) || 5,
                      defaultDailyLimit: Number(dailyLimit) || 1200,
                    })
                  }
                  type="button"
                >
                  <Save size={12} /> Save
                </button>
              </div>
            </div>
          </Card>

          <Card title="Operator password" subtitle={`Signed in as ${user?.email ?? 'operator'}`} actions={<Fingerprint size={13} color="var(--subtle)" />}>
            <form onSubmit={changePassword} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="pw-current">Current password</label>
                  <input id="pw-current" className="input" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
                </div>
                <div className="field">
                  <label htmlFor="pw-new">New password</label>
                  <input id="pw-new" className="input" type="password" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
                </div>
              </div>
              <div className="field">
                <label htmlFor="pw-confirm">Confirm new password</label>
                <input id="pw-confirm" className="input" type="password" minLength={8} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
              </div>
              <FormError message={passwordError} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="note" style={{ flex: 1, background: 'transparent', border: 0, padding: 0 }}>
                  PBKDF2-SHA256 (120k iterations) · new password minimum 8 characters.
                </span>
                <button className="btn btn-primary btn-sm" type="submit" disabled={passwordBusy}>
                  <Lock size={12} /> {passwordBusy ? 'Updating…' : 'Update password'}
                </button>
              </div>
            </form>
          </Card>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Card title="Danger zone" subtitle="Destructive, immediate" style={{ borderColor: '#5a2018' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9 }}>
              <div style={{ width: 28, height: 28, borderRadius: 6, background: 'var(--danger-wash)', color: 'var(--danger)', display: 'grid', placeItems: 'center', flex: '0 0 auto' }}>
                <AlertTriangle size={13} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11.5, fontWeight: 500 }}>Reset demo data</div>
                <div style={{ fontSize: 10.5, color: 'var(--muted)', lineHeight: 1.5, marginTop: 2 }}>
                  Regenerates the seeded pool, keys and 30 days of logs. Real accounts you added are removed.
                </div>
              </div>
              <button className="btn btn-danger btn-sm" onClick={() => setResetOpen(true)} type="button">
                <Trash2 size={12} /> Reset
              </button>
            </div>
          </Card>
        </div>
      </div>

      <Modal
        open={resetOpen}
        title="Reset the demo pool?"
        description="All accounts, API keys and request logs are replaced by the seed fixture."
        onClose={() => setResetOpen(false)}
        footer={
          <>
            <button className="btn" onClick={() => setResetOpen(false)} type="button">Cancel</button>
            <button className="btn btn-danger" onClick={() => void resetDemo()} type="button">
              <Trash2 size={12} /> Reset everything
            </button>
          </>
        }
      >
        <div className="note" style={{ background: 'var(--danger-wash)', borderColor: '#4a1a12', color: '#ff6a4d' }}>
          <AlertTriangle size={12} style={{ marginRight: 4, verticalAlign: -1 }} />
          Existing API keys stop working immediately. Export any key you still need first.
        </div>
        <div className="note">
          Useful after experimenting with routing, or to return to a clean demo state for screenshots.
        </div>
      </Modal>
    </div>
  );
}
