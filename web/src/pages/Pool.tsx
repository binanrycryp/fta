import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Clock,
  Gauge,
  Layers,
  RefreshCw,
  Repeat,
  Scale,
  ShieldCheck,
  TimerReset,
  TriangleAlert,
  Weight,
  Zap,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { usePoll } from '../lib/usePoll';
import { useToast } from '../lib/toast';
import type { PoolResponse, PoolAccount } from '../lib/types';
import { fmtInt, fmtMs, pctOf } from '../lib/format';
import profileAccount from '../img/profile-account.png';
import { Card, EmptyState, PageHead, QuotaBar, Spinner, StatusPill, Switch } from '../components/ui';
import { HBars } from '../components/charts';

const strategies = [
  { id: 'weighted', name: 'Weighted', icon: Scale, detail: 'Smooth weighted round robin. Highest weight wins ties.' },
  { id: 'round_robin', name: 'Round robin', icon: Repeat, detail: 'Strict rotation across healthy, in-quota accounts.' },
  { id: 'least_latency', name: 'Least latency', icon: Zap, detail: 'Sends the next call to the fastest healthy account.' },
];

function WeightInput({ account, onSave }: { account: PoolAccount; onSave: (id: string, weight: number) => Promise<void> }) {
  const [value, setValue] = useState(String(account.weight));
  useEffect(() => setValue(String(account.weight)), [account.weight]);
  return (
    <input
      className="input"
      style={{ width: 54, height: 26, textAlign: 'right', fontSize: 11.5 }}
      type="number"
      min={1}
      max={100}
      value={value}
      aria-label={`Weight for ${account.label}`}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => {
        const next = Number(value);
        if (Number.isFinite(next) && next !== account.weight) void onSave(account.id, Math.max(1, Math.min(100, Math.round(next))));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

export function PoolPage() {
  const { data, loading, error, reload } = usePoll<PoolResponse>('/api/pool', 7000);
  const { push } = useToast();
  const [now, setNow] = useState(Date.now());
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [checkingAll, setCheckingAll] = useState(false);
  const [retries, setRetries] = useState('2');
  const [cooldown, setCooldown] = useState('90');
  const [health, setHealth] = useState('120');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!data) return;
    setRetries(String(data.retries));
    setCooldown(String(data.cooldownSeconds));
    setHealth(String(data.healthIntervalSecs));
  }, [data]);

  const accounts = data?.accounts ?? [];
  const totalTimeline = useMemo(() => {
    const map = new Map<string, number>();
    accounts.forEach((a) => map.set(a.id, a.timeline.reduce((x, y) => x + y, 0)));
    return map;
  }, [accounts]);
  const totalRequests = Math.max(1, Array.from(totalTimeline.values()).reduce((a, b) => a + b, 0));
  const cooldowns = accounts.filter((a) => a.status === 'rate_limited' || a.status === 'expired');

  const setStrategy = async (strategy: string) => {
    try {
      await api.patch('/api/pool', { strategy });
      push(`Routing switched to ${strategy.replace('_', ' ')}`);
      reload();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'Could not change strategy', 'error');
    }
  };

  const saveWeight = async (id: string, weight: number) => {
    try {
      await api.patch(`/api/accounts/${id}`, { weight });
      push('Routing weight updated');
      reload();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'Could not update weight', 'error');
    }
  };

  const toggleAccount = async (account: PoolAccount, enabled: boolean) => {
    try {
      await api.patch(`/api/accounts/${account.id}`, { enabled });
      push(`${account.label} ${enabled ? 'resumed' : 'paused'}`);
      reload();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'Could not update account', 'error');
    }
  };

  const clearCooldown = async (account: PoolAccount) => {
    try {
      await api.patch(`/api/accounts/${account.id}`, { status: 'healthy', enabled: true });
      push(`${account.label} cleared for routing`);
      reload();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'Could not reset account', 'error');
    }
  };

  const savePolicy = async () => {
    setSavingPolicy(true);
    try {
      await api.patch('/api/pool', {
        retries: Number(retries) || 2,
        cooldownSeconds: Number(cooldown) || 90,
        healthIntervalSecs: Number(health) || 120,
      });
      push('Failover policy saved');
      reload();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'Could not save policy', 'error');
    } finally {
      setSavingPolicy(false);
    }
  };

  const checkAll = async () => {
    setCheckingAll(true);
    let ok = 0;
    for (const account of accounts.filter((a) => a.enabled)) {
      try {
        const res = await api.post<{ ok: boolean }>(`/api/accounts/${account.id}/test`);
        if (res.ok) ok += 1;
      } catch {
        /* keep going */
      }
    }
    setCheckingAll(false);
    push(`Health check finished · ${ok}/${accounts.filter((a) => a.enabled).length} accounts healthy`, ok > 0 ? 'success' : 'error');
    reload();
  };

  const countdown = (iso: string | null) => {
    if (!iso) return '—';
    const diff = Math.max(0, Math.floor((new Date(iso).getTime() - now) / 1000));
    if (diff === 0) return 'ready';
    const m = Math.floor(diff / 60);
    const s = diff % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="page">
      <PageHead
        title="Routing"
        subtitle={`${data?.totals.enabled ?? 0} of ${data?.totals.accounts ?? 0} accounts enabled · ${fmtInt(data?.totals.requests24h ?? 0)} requests in 24h`}
        actions={
          <>
            <button className="btn" onClick={() => void checkAll()} disabled={checkingAll} type="button">
              {checkingAll ? <Spinner size="sm" /> : <ShieldCheck size={13} />} {checkingAll ? 'Checking…' : 'Health check all'}
            </button>
            <button className="icon-btn" onClick={reload} title="Refresh routing" type="button">
              {loading ? <Spinner size="sm" /> : <RefreshCw size={13} />}
            </button>
          </>
        }
      />

      {error && <div className="note" style={{ borderColor: '#4a1a12', background: 'var(--danger-wash)', color: '#ff6a4d' }}>{error}</div>}

      <div className="stat-strip">
        <div className="card stat">
          <div className="label"><Layers size={11} /> Enabled nodes</div>
          <div className="value">{data?.totals.enabled ?? 0}</div>
          <div className="meta">{data?.totals.accounts ?? 0} in pool · {data?.totals.rateLimited ?? 0} cooling</div>
        </div>
        <div className="card stat">
          <div className="label"><Activity size={11} /> Requests / 24h</div>
          <div className="value">{fmtInt(data?.totals.requests24h ?? 0)}</div>
          <div className="meta">across {accounts.filter((a) => a.timeline.some((v) => v > 0)).length} serving accounts</div>
        </div>
        <div className="card stat">
          <div className="label"><Gauge size={11} /> Quota load</div>
          <div className="value">{pctOf(data?.totals.quotas.used ?? 0, data?.totals.quotas.limit ?? 1)}%</div>
          <div className="meta">{fmtInt(data?.totals.quotas.used ?? 0)} / {fmtInt(data?.totals.quotas.limit ?? 0)} daily requests</div>
        </div>
        <div className="card stat">
          <div className="label"><TimerReset size={11} /> Cooldown</div>
          <div className="value">{data?.cooldownSeconds ?? 90}<small style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 3 }}>s</small></div>
          <div className="meta">{data?.retries ?? 2} retries before failover</div>
        </div>
      </div>

      <div className="grid grid-4">
        {strategies.map((s) => {
          const Icon = s.icon;
          const active = data?.strategy === s.id;
          return (
            <button
              key={s.id}
              type="button"
              className="card"
              onClick={() => void setStrategy(s.id)}
              style={{
                textAlign: 'left',
                padding: 11,
                borderColor: active ? '#5a0048' : 'var(--border)',
                background: active ? '#140010' : 'var(--surface)',
                cursor: 'pointer',
                minHeight: 92,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 6,
                    display: 'grid',
                    placeItems: 'center',
                    background: active ? '#330a2a' : 'var(--surface-2)',
                    color: active ? 'var(--primary-ink)' : 'var(--muted)',
                    border: '1px solid ' + (active ? '#4d003f' : 'var(--border)'),
                  }}
                >
                  <Icon size={13} />
                </span>
                <b style={{ fontSize: 12, fontWeight: 550 }}>{s.name}</b>
                {active && <span className="pill blue" style={{ marginLeft: 'auto', height: 16, fontSize: 8.5 }}>ACTIVE</span>}
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--muted)', lineHeight: 1.5, marginTop: 7 }}>{s.detail}</div>
            </button>
          );
        })}

        <div className="card" style={{ padding: 11, minHeight: 92, display: 'flex', flexDirection: 'column', gap: 7 }}>
          <div className="section-title"><ShieldCheck size={12} /> Failover policy</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <label style={{ fontSize: 9.5, color: 'var(--subtle)' }}>
              Retries
              <input className="input" style={{ height: 26, marginTop: 3, width: '100%' }} type="number" min={0} max={5} value={retries} onChange={(e) => setRetries(e.target.value)} />
            </label>
            <label style={{ fontSize: 9.5, color: 'var(--subtle)' }}>
              Cooldown (s)
              <input className="input" style={{ height: 26, marginTop: 3, width: '100%' }} type="number" min={5} max={3600} value={cooldown} onChange={(e) => setCooldown(e.target.value)} />
            </label>
            <label style={{ fontSize: 9.5, color: 'var(--subtle)' }}>
              Health (s)
              <input className="input" style={{ height: 26, marginTop: 3, width: '100%' }} type="number" min={15} max={3600} value={health} onChange={(e) => setHealth(e.target.value)} />
            </label>
            <button className="btn btn-soft btn-sm" style={{ marginTop: 16, height: 26 }} onClick={() => void savePolicy()} disabled={savingPolicy} type="button">
              {savingPolicy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-wide">
        <Card
          title="Account routing"
          subtitle="Priority tier gates traffic first, then the active strategy"
          actions={<span className="pill neutral"><Weight size={9} /> edit weights inline</span>}
          noBody
        >
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th className="num">Weight</th>
                  <th style={{ width: 150 }}>24h share</th>
                  <th>Quota</th>
                  <th className="num">Latency</th>
                  <th style={{ width: 46 }}>On</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => {
                  const share = (totalTimeline.get(account.id) ?? 0) / totalRequests;
                  return (
                    <tr key={account.id}>
                      <td>
                        <div className="cell-account">
                          <img className="avatar-sm avatar-img" src={profileAccount} alt={account.label} />
                          <span>
                            <span className="strong">{account.label}</span>
                            <span className="sub">{account.region} · {account.plan} · {account.rpmLimit} rpm</span>
                          </span>
                        </div>
                      </td>
                      <td><StatusPill status={account.enabled ? account.status : 'disabled'} /></td>
                      <td><span className="pill neutral" style={{ height: 17 }}>P{account.priority}</span></td>
                      <td className="num"><WeightInput account={account} onSave={saveWeight} /></td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                          <div className="hbar-track" style={{ flex: 1 }}>
                            <div className="hbar-fill" style={{ width: `${Math.max(2, share * 100)}%` }} />
                          </div>
                          <span style={{ fontSize: 9.5, color: 'var(--muted)', width: 32, textAlign: 'right' }}>{(share * 100).toFixed(1)}%</span>
                        </div>
                      </td>
                      <td style={{ minWidth: 118 }}><QuotaBar used={account.usedToday} limit={account.dailyLimit} /></td>
                      <td className="num">{fmtMs(account.latencyMs)}</td>
                      <td><Switch checked={account.enabled} onChange={(v) => void toggleAccount(account, v)} label={`Toggle ${account.label}`} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {accounts.length === 0 && <EmptyState icon={Layers} title="No routing nodes" detail="Add FTR accounts to start the scheduler." />}
          </div>
        </Card>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          <Card title="Traffic split" subtitle="24h requests per account" bodyClass="pad-10">
            <HBars
              items={accounts
                .map((a) => ({
                  label: a.label,
                  value: totalTimeline.get(a.id) ?? 0,
                  meta: `${((totalTimeline.get(a.id) ?? 0) / totalRequests * 100).toFixed(1)}%`,
                  tone: a.status === 'healthy' ? ('default' as const) : ('soft' as const),
                }))
                .filter((a) => a.value > 0)
                .sort((a, b) => b.value - a.value)
                .slice(0, 7)}
            />
          </Card>

          <Card
            title="Cooldown queue"
            subtitle="Upstream limits and expired sessions"
            actions={<span className="pill warming" style={{ height: 17 }}>{cooldowns.length}</span>}
            bodyClass="pad-10"
          >
            {cooldowns.length === 0 && <div className="empty" style={{ padding: '18px 8px' }}><ShieldCheck size={16} /><span>No accounts cooling down</span></div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              {cooldowns.map((a) => (
                <div key={a.id} style={{ border: '1px solid var(--border)', borderRadius: 6, padding: '7px 8px', background: 'var(--surface-2)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <StatusPill status={a.status} />
                    <b style={{ fontSize: 11, fontWeight: 550, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.label}</b>
                    <span className="mono" style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--muted)' }}>
                      {a.status === 'expired' ? 'login' : countdown(a.cooldownUntil)}
                    </span>
                  </div>
                  <div style={{ fontSize: 9.5, color: 'var(--subtle)', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {a.lastError ?? 'Awaiting cooldown window'}
                  </div>
                  <button className="btn btn-xs" style={{ marginTop: 5 }} onClick={() => void clearCooldown(a)} type="button">
                    <Clock size={10} /> Reset account
                  </button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <Card title="Routing timeline" subtitle="3-hour windows over the last 24 hours" bodyClass="pad-10">
        {accounts.length === 0 ? (
          <EmptyState icon={TriangleAlert} title="Nothing routed yet" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {accounts.map((a) => {
              const max = Math.max(1, ...a.timeline);
              return (
                <div key={a.id} style={{ display: 'grid', gridTemplateColumns: '150px minmax(0, 1fr) 44px', gap: 8, alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: 'var(--muted)', minWidth: 0 }}>
                    <span className={`dot ${a.status}`} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.label}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 2, height: 14 }}>
                    {a.timeline.map((v, i) => (
                      <div
                        key={i}
                        title={`${v} requests`}
                        style={{
                          flex: 1,
                          borderRadius: 2,
                          background: v === 0 ? '#1c1c1c' : 'var(--primary)',
                          opacity: v === 0 ? 1 : 0.35 + 0.65 * (v / max),
                          border: '1px solid ' + (v === 0 ? 'var(--surface-3)' : '#ff7ae6'),
                        }}
                      />
                    ))}
                  </div>
                  <span className="num" style={{ fontSize: 9.5, color: 'var(--subtle)', textAlign: 'right' }}>
                    {pctOf(a.usedToday, a.dailyLimit)}%
                  </span>
                </div>
              );
            })}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: 'var(--subtle)', marginTop: 3, paddingLeft: 158 }}>
              <span>24h ago</span>
              <span>18h</span>
              <span>12h</span>
              <span>6h</span>
              <span>now</span>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
