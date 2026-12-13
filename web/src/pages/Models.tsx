import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  Cpu,
  Gauge,
  Route,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { usePoll } from '../lib/usePoll';
import type { AccountsResponse, ModelsResponse } from '../lib/types';
import { fmtCompact, fmtInt, fmtPct } from '../lib/format';
import { Card, CopyButton, EmptyState, PageHead, Spinner, StatusPill } from '../components/ui';
import { HBars } from '../components/charts';

const tierClass: Record<string, string> = {
  recommended: 'blue',
  standard: 'neutral',
  lite: 'neutral',
  pro: 'warming',
};

export function ModelsPage() {
  const { data, loading, error, reload } = usePoll<ModelsResponse>('/api/models', 20000);
  const { data: accounts } = usePoll<AccountsResponse>('/api/accounts', 30000);
  const [query, setQuery] = useState('');
  const [fetching, setFetching] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  async function autoFetch() {
    setFetching(true);
    setNotice(null);
    try {
      const res = await api.post<{ ok: boolean; count: number; source?: string }>('/api/models/refresh');
      setNotice({ tone: 'ok', text: `Fetched ${res.count} models from ${res.source ?? 'Freebuff'}.` });
      reload();
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Could not fetch models from Freebuff.' });
    } finally {
      setFetching(false);
    }
  }

  const models = data?.models ?? [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? models.filter((m) => `${m.id} ${m.name} ${m.provider} ${m.tier}`.toLowerCase().includes(q)) : models;
  }, [models, query]);

  const total7d = models.reduce((acc, m) => acc + m.requests7d, 0);
  const top = [...models].sort((a, b) => b.requests7d - a.requests7d)[0];
  const avgSuccess = models.length ? models.reduce((acc, m) => acc + m.successRate, 0) / models.length : 100;

  const providers = useMemo(() => {
    const map = new Map<string, number>();
    models.forEach((m) => map.set(m.provider, (map.get(m.provider) ?? 0) + m.requests7d));
    return Array.from(map.entries())
      .map(([label, value]) => ({ label, value, meta: `${((value / Math.max(1, total7d)) * 100).toFixed(0)}%` }))
      .sort((a, b) => b.value - a.value);
  }, [models, total7d]);

  return (
    <div className="page">
      <PageHead
        title="Models"
        subtitle="Catalog served by the pool · availability follows healthy accounts"
        actions={
          <>
            <div className="search-input" style={{ width: 210 }}>
              <Search size={12} />
              <input className="input" placeholder="Search models…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <button className="btn" onClick={autoFetch} disabled={fetching} type="button" title="Pull the model list from your Freebuff CLI login">
              {fetching ? <Spinner size="sm" /> : <RefreshCw size={13} />} Auto Fetch Models
            </button>
            <button className="btn" onClick={reload} disabled={loading} type="button">
              {loading ? <Spinner size="sm" /> : <Zap size={13} />} Refresh
            </button>
            <Link to="/agent" className="btn btn-primary">
              <Sparkles size={13} /> Agent Coding
            </Link>
          </>
        }
      />

      {error && <div className="note" style={{ borderColor: '#4a1a12', background: 'var(--danger-wash)', color: '#ff6a4d' }}>{error}</div>}
      {notice && (
        <div
          className="note"
          style={notice.tone === 'ok'
            ? { borderColor: 'rgba(34,227,160,.35)', background: 'rgba(34,227,160,.08)', color: '#22e3a0' }
            : { borderColor: '#4a1a12', background: 'var(--danger-wash)', color: '#ff6a4d' }}
        >
          {notice.text}
        </div>
      )}

      <div className="stat-strip">
        <div className="card stat">
          <div className="label"><Boxes size={11} /> Catalog</div>
          <div className="value">{models.length}</div>
          <div className="meta">{new Set(models.map((m) => m.provider)).size} providers</div>
        </div>
        <div className="card stat">
          <div className="label"><Server size={11} /> Available on</div>
          <div className="value">{data?.healthyAccounts ?? 0}<small style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 2 }}>accounts</small></div>
          <div className="meta">{accounts?.totals.rateLimited ?? 0} cooling · {accounts?.totals.disabled ?? 0} disabled</div>
        </div>
        <div className="card stat">
          <div className="label"><Cpu size={11} /> 7-day volume</div>
          <div className="value">{fmtCompact(total7d)}</div>
          <div className="meta">requests across the catalog</div>
        </div>
        <div className="card stat">
          <div className="label"><CheckCircle2 size={11} /> Avg success</div>
          <div className="value" style={{ color: '#22e3a0' }}>{fmtPct(avgSuccess)}</div>
          <div className="meta">weighted by model usage</div>
        </div>
      </div>

      <div className="grid grid-wide">
        <div className="models-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, alignContent: 'start' }}>
          {filtered.map((model) => (
            <div className="card" key={model.id} style={{ padding: 11, display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <b style={{ fontSize: 12.5, fontWeight: 600, letterSpacing: '-.01em' }}>{model.name}</b>
                    <span className={`pill ${tierClass[model.tier] ?? 'neutral'}`} style={{ height: 16, fontSize: 8.5, textTransform: 'uppercase' }}>
                      {model.tier}
                    </span>
                    {top?.id === model.id && <span className="pill success" style={{ height: 16, fontSize: 8.5 }}>TOP</span>}
                  </div>
                  <div className="mono" style={{ fontSize: 9.5, color: 'var(--subtle)', marginTop: 2 }}>{model.id}</div>
                </div>
                <CopyButton text={model.id} label="" className="icon-btn" />
              </div>

              <p style={{ margin: 0, fontSize: 10.5, lineHeight: 1.55, color: 'var(--muted)', minHeight: 32 }}>{model.description}</p>

              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                <span className="pill neutral" style={{ height: 17 }}>{model.provider}</span>
                <span className="pill neutral" style={{ height: 17 }}>{fmtCompact(model.context)} ctx</span>
                <span className="pill neutral" style={{ height: 17 }}>{model.speed}</span>
                <span className="pill neutral" style={{ height: 17 }}>{model.accountsAvailable} accounts</span>
              </div>

              <div style={{ marginTop: 'auto' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, color: 'var(--subtle)', marginBottom: 3 }}>
                  <span>7d traffic</span>
                  <span>{fmtInt(model.requests7d)} · {fmtPct(model.successRate)}</span>
                </div>
                <div className="hbar-track" style={{ height: 5 }}>
                  <div className="hbar-fill" style={{ width: `${Math.max(2, (model.requests7d / Math.max(1, top?.requests7d ?? 1)) * 100)}%` }} />
                </div>
                <div style={{ display: 'flex', gap: 5, marginTop: 8 }}>
                  <Link to={`/agent?model=${encodeURIComponent(model.id)}`} className="btn btn-xs" style={{ flex: 1 }}>
                    <Sparkles size={10} /> Try model
                  </Link>
                  <Link to="/keys" className="btn btn-xs" style={{ flex: 1 }}>
                    Scope key
                  </Link>
                </div>
              </div>
            </div>
          ))}
          {filtered.length === 0 && (
            <div className="card" style={{ gridColumn: '1 / -1' }}>
              <EmptyState icon={Boxes} title="No models match the search" detail="Try a provider name or a model id." />
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          <Card title="Traffic by model" subtitle="Last 7 days" bodyClass="pad-10">
            {models.length ? (
              <HBars
                items={[...models]
                  .sort((a, b) => b.requests7d - a.requests7d)
                  .slice(0, 7)
                  .map((m) => ({
                    label: m.id,
                    value: m.requests7d,
                    meta: `${total7d ? ((m.requests7d / total7d) * 100).toFixed(0) : 0}%`,
                    tone: top?.id === m.id ? ('default' as const) : ('soft' as const),
                  }))}
              />
            ) : (
              <div className="skeleton" style={{ height: 160 }} />
            )}
          </Card>

          <Card title="Provider coverage" subtitle="Requests grouped by vendor" bodyClass="pad-10">
            <HBars items={providers} />
          </Card>

          <Card title="Routing guardrails" subtitle="Applied before an account is chosen" bodyClass="pad-10">
            <div className="info-list">
              <div className="info-row">
                <span className="k"><Route size={11} style={{ marginRight: 4, verticalAlign: -1 }} /> Strategy</span>
                <span className="v">weighted</span>
              </div>
              <div className="info-row">
                <span className="k"><ShieldCheck size={11} style={{ marginRight: 4, verticalAlign: -1 }} /> Model allowlist</span>
                <span className="v">per API key</span>
              </div>
              <div className="info-row">
                <span className="k"><Gauge size={11} style={{ marginRight: 4, verticalAlign: -1 }} /> Quota check</span>
                <span className="v">before selection</span>
              </div>
              <div className="info-row">
                <span className="k"><Zap size={11} style={{ marginRight: 4, verticalAlign: -1 }} /> Cooldown</span>
                <span className="v">429 → bench account</span>
              </div>
            </div>
            <div className="note blue" style={{ marginTop: 8 }}>
              Every model call returns <span className="mono">x-pool-account</span> and <span className="mono">x-pool-latency-ms</span> headers so clients can trace routing.
            </div>
          </Card>

          <Card title="Top account" subtitle="Fastest healthy node" bodyClass="pad-10">
            {accounts?.accounts.filter((a) => a.enabled && a.status === 'healthy').slice().sort((a, b) => a.latencyMs - b.latencyMs).slice(0, 1).map((a) => (
              <div key={a.id}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <span className="avatar-sm">{a.label.slice(0, 2).toUpperCase()}</span>
                  <div style={{ minWidth: 0 }}>
                    <b style={{ fontSize: 11.5 }}>{a.label}</b>
                    <div style={{ fontSize: 10, color: 'var(--subtle)' }}>{a.region} · {a.latencyMs}ms avg</div>
                  </div>
                  <span style={{ marginLeft: 'auto' }}><StatusPill status={a.status} /></span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 10, color: 'var(--muted)' }}>
                  <span>{(a.successRate * 100).toFixed(1)}% success</span>
                  <span>{fmtInt(a.usedToday)} / {fmtInt(a.dailyLimit)} today</span>
                </div>
                <Link to="/agent" className="btn btn-soft btn-block btn-sm" style={{ marginTop: 8 }}>
                  <ArrowUpRight size={11} /> Send a test request
                </Link>
              </div>
            ))}
          </Card>
        </div>
      </div>
    </div>
  );
}
