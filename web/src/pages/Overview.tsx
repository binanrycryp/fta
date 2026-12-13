import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CircleDot,
  Layers,
  Plus,
  RefreshCw,
  Server,
  Timer,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { usePoll } from '../lib/usePoll';
import type { Overview } from '../lib/types';
import { fmtCompact, fmtDelta, fmtInt, fmtMs, fmtPct, fmtTime, relativeRange, timeAgo } from '../lib/format';
import { Card, EmptyState, MiniBars, PageHead, Seg, Spinner } from '../components/ui';
import { BarChart, Donut, HBars, Sparkline, TrendChart } from '../components/charts';

const STATUS_COLORS: Record<string, string> = {
  healthy: 'var(--primary)',
  warming: 'var(--primary-soft)',
  rate_limited: '#ffb020',
  expired: '#ff6a4d',
  disabled: 'var(--surface-3)',
};

function Delta({ value, invert = false }: { value: number; invert?: boolean }) {
  if (!Number.isFinite(value) || Math.abs(value) < 0.0005) {
    return <span className="delta flat">0.0%</span>;
  }
  const up = value > 0;
  const good = invert ? !up : up;
  return (
    <span className={`delta ${good ? 'up' : 'down'}`}>
      {up ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
      {fmtDelta(value)}
    </span>
  );
}

function KpiCard({
  label,
  icon: Icon,
  value,
  delta,
  spark,
  invert,
  foot,
  color = 'var(--primary)',
}: {
  label: string;
  icon: LucideIcon;
  value: string;
  delta: number;
  spark: number[];
  invert?: boolean;
  foot?: string;
  color?: string;
}) {
  return (
    <div className="card kpi">
      <div className="kpi-head">
        <span className="kpi-label">{label}</span>
        <span className="kpi-icon" aria-hidden="true">
          <Icon size={14} strokeWidth={1.8} />
        </span>
      </div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-foot">
        <div className="kpi-meta">
          <Delta value={delta} invert={invert} />
          {foot && <span className="kpi-desc" title={foot}>{foot}</span>}
        </div>
        <span className="kpi-spark">
          <Sparkline values={spark} color={color} width={92} height={32} />
        </span>
      </div>
    </div>
  );
}

export function OverviewPage() {
  const [range, setRange] = useState<'24h' | '7d' | '30d'>('24h');
  const [metric, setMetric] = useState<'requests' | 'tokens'>('requests');
  const { data, loading, error, reload } = usePoll<Overview>(`/api/overview?range=${range}`, 8000);

  const k = data?.kpis;
  const pool = data?.pool;
  const statuses = data?.status ?? [];
  const countOf = (s: string) => statuses.find((x) => x.status === s)?.count ?? 0;
  const statusSegments = ['healthy', 'warming', 'rate_limited', 'expired', 'disabled']
    .map((s) => ({ label: s, value: countOf(s), color: STATUS_COLORS[s] }))
    .filter((s) => s.value > 0);

  return (
    <div className="page">
      <PageHead
        title="Overview"
        subtitle={
          data
            ? `${relativeRange(data.range)} · ${data.summary.requests.toLocaleString()} requests · ${data.summary.successRate}% success · ${pool?.demoMode ? 'demo pool' : 'live upstream'}`
            : 'Loading pool telemetry…'
        }
        actions={
          <>
            <Seg
              value={range}
              onChange={setRange}
              options={[
                { value: '24h', label: '24h' },
                { value: '7d', label: '7d' },
                { value: '30d', label: '30d' },
              ]}
            />
            <button className="icon-btn" onClick={reload} title="Refresh metrics" type="button">
              {loading ? <Spinner size="sm" /> : <RefreshCw size={13} />}
            </button>
            <Link to="/accounts?new=1" className="btn btn-primary">
              <Plus size={13} /> Add account
            </Link>
          </>
        }
      />

      {error && (
        <div className="note" style={{ borderColor: '#4a1a12', background: 'var(--danger-wash)', color: '#ff6a4d' }}>
          {error}
        </div>
      )}

      <div className="grid grid-kpis">
        {k ? (
          <>
            <KpiCard
              label="Requests"
              icon={Activity}
              value={fmtInt(k.requests.value)}
              delta={k.requests.delta}
              spark={k.requests.spark}
              foot={`${fmtInt(data?.summary.success)} succeeded`}
            />
            <KpiCard
              label="Success rate"
              icon={CircleDot}
              value={fmtPct(k.successRate.value)}
              delta={k.successRate.delta}
              spark={k.successRate.spark}
              foot={`${fmtInt(data?.summary.errors)} failed`}
              color="#22e3a0"
            />
            <KpiCard
              label="Avg latency"
              icon={Timer}
              value={fmtMs(k.avgLatency.value)}
              delta={k.avgLatency.delta}
              spark={k.avgLatency.spark}
              invert
              foot={`${pool?.requestsToday ?? 0} today`}
              color="#ffb020"
            />
            <KpiCard
              label="Tokens served"
              icon={Zap}
              value={fmtCompact(k.tokens.value)}
              delta={k.tokens.delta}
              spark={k.tokens.spark}
              foot="prompt + completion"
            />
            <KpiCard
              label="Errors"
              icon={AlertTriangle}
              value={fmtInt(k.errors.value)}
              delta={k.errors.delta}
              spark={k.errors.spark}
              invert
              foot="4xx / 5xx upstream"
              color="#ff6a4d"
            />
            <KpiCard
              label="Active accounts"
              icon={Server}
              value={`${k.activeAccounts.value}/${pool?.total ?? 0}`}
              delta={k.activeAccounts.delta}
              spark={k.activeAccounts.spark}
              foot={`${pool?.healthy ?? 0} healthy · ${pool?.cooldown ?? 0} cooling`}
              color="#8a8a8a"
            />
          </>
        ) : (
          Array.from({ length: 6 }).map((_, i) => (
            <div className="card kpi" key={i}>
              <div className="skeleton" style={{ width: 70, height: 9 }} />
              <div className="skeleton" style={{ width: 92, height: 22, marginTop: 8 }} />
              <div className="skeleton" style={{ width: '100%', height: 18, marginTop: 10 }} />
            </div>
          ))
        )}
      </div>

      <div className="grid grid-main" style={{ alignItems: 'stretch' }}>
        <Card
          title="Traffic trend"
          subtitle={data ? `${relativeRange(data.range)} · requests vs errors` : undefined}
          actions={
            <>
              <Seg
                value={metric}
                onChange={setMetric}
                options={[
                  { value: 'requests', label: 'Requests' },
                  { value: 'tokens', label: 'Tokens' },
                ]}
              />
            </>
          }
          bodyClass="pad-10"
        >
          <div style={{ height: 226 }}>
            {data && <TrendChart data={data.series} metric={metric} height={226} />}
          </div>
          <div className="legend" style={{ marginTop: 6, paddingLeft: 4 }}>
            <span className="legend-item"><span className="legend-swatch" style={{ background: 'var(--primary)' }} /> {metric === 'tokens' ? 'Tokens' : 'Requests'}</span>
            <span className="legend-item"><span className="legend-swatch" style={{ background: '#ff6a4d' }} /> Errors</span>
            <span style={{ marginLeft: 'auto', fontSize: 9.5 }}>bucket {range === '24h' ? '1h' : '1d'}</span>
          </div>
        </Card>

        <Card title="Live pool" subtitle="Account state & routing" actions={<span className="pill blue">{pool?.strategy ?? 'weighted'}</span>}>
          <div className="donut-wrap" style={{ marginTop: 2 }}>
            <Donut
              segments={statusSegments.length ? statusSegments : [{ label: 'none', value: 1, color: 'var(--surface-3)' }]}
              centerValue={`${pool?.healthy ?? 0}/${pool?.total ?? 0}`}
              centerLabel="healthy"
            />
            <div className="donut-legend">
              {['healthy', 'warming', 'rate_limited', 'expired'].map((s) => (
                <div className="donut-legend-row" key={s}>
                  <span className="dot" style={{ background: STATUS_COLORS[s] }} />
                  <span style={{ textTransform: 'capitalize' }}>{s.replace('_', ' ')}</span>
                  <b>{countOf(s)}</b>
                </div>
              ))}
              <div className="donut-legend-row">
                <span className="dot" style={{ background: 'var(--surface-3)' }} />
                <span>Disabled</span>
                <b>{countOf('disabled')}</b>
              </div>
            </div>
          </div>

          <div style={{ borderTop: '1px solid #1c1c1c', marginTop: 10, paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="info-row" style={{ padding: 0 }}>
              <span className="k">Requests today</span>
              <span className="v">{fmtInt(pool?.requestsToday ?? 0)}</span>
            </div>
            <div className="info-row" style={{ padding: 0 }}>
              <span className="k">Pool latency</span>
              <span className="v">{fmtMs(pool?.avgLatency ?? 0)}</span>
            </div>
            <div className="info-row" style={{ padding: 0 }}>
              <span className="k">Cooldown queue</span>
              <span className="v">{pool?.cooldown ?? 0} account{pool?.cooldown === 1 ? '' : 's'}</span>
            </div>
            <div className="info-row" style={{ padding: 0, borderBottom: 0 }}>
              <span className="k">Mode</span>
              <span className="v">
                <span className={`pill ${pool?.demoMode ? 'warming' : 'active'}`} style={{ height: 17 }}>
                  {pool?.demoMode ? 'Demo upstream' : 'Live FTR'}
                </span>
              </span>
            </div>
          </div>
          <Link to="/pool" className="btn btn-soft btn-block" style={{ marginTop: 8 }}>
            <Layers size={12} /> Open routing
          </Link>
        </Card>
      </div>

      <div className="grid grid-wide">
        <Card
          title={range === '24h' ? 'Requests by hour' : 'Requests by day'}
          subtitle={data ? `${fmtInt(data.summary.requests)} requests in ${relativeRange(data.range)}` : undefined}
          actions={
            <div className="legend">
              <span className="legend-item"><span className="legend-swatch" style={{ background: 'var(--primary)' }} /> Requests</span>
              <span className="legend-item"><span className="legend-swatch" style={{ background: 'var(--primary-soft)' }} /> Successful</span>
            </div>
          }
          bodyClass="pad-10"
        >
          <BarChart data={data?.series ?? []} height={205} />
        </Card>

        <Card
          title="Top models"
          subtitle="Share of traffic"
          actions={<Link to="/models" className="btn btn-xs">Catalog</Link>}
        >
          {data ? (
            <HBars
              items={data.models.map((m) => ({
                label: m.model,
                value: m.requests,
                meta: `${(m.share * 100).toFixed(1)}%`,
              }))}
            />
          ) : (
            <div className="skeleton" style={{ height: 140 }} />
          )}
        </Card>
      </div>

      <div className="grid grid-wide">
        <Card
          title="Recent requests"
          subtitle="Newest first · live"
          actions={<Link to="/requests" className="btn btn-xs">View all</Link>}
          noBody
        >
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Account</th>
                  <th>Model</th>
                  <th>Status</th>
                  <th className="num">Latency</th>
                  <th className="num">Tokens</th>
                  <th>Client</th>
                </tr>
              </thead>
              <tbody>
                {(data?.recent ?? []).map((row) => (
                  <tr key={row.id}>
                    <td className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>{fmtTime(row.ts)}</td>
                    <td>
                      <span className="strong" style={{ fontSize: 11.5 }}>{row.account}</span>
                    </td>
                    <td className="mono" style={{ fontSize: 10.5 }}>{row.model}</td>
                    <td><span className={`status-code ${row.ok ? 'ok' : 'err'}`}>{row.status}</span></td>
                    <td className="num">{fmtMs(row.latencyMs)}</td>
                    <td className="num">{row.tokens > 0 ? fmtCompact(row.tokens) : '—'}</td>
                    <td style={{ fontSize: 10.5, color: 'var(--muted)' }}>{row.client}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(data?.recent ?? []).length === 0 && <EmptyState title="No requests yet" detail="Send a request through the pool to see it here." />}
          </div>
        </Card>

        <Card
          title="Pool activity"
          subtitle="Account and upstream events"
          actions={<Link to="/requests" className="btn btn-xs">Log</Link>}
          bodyClass="pad-10"
        >
          <div className="feed">
            {(data?.events ?? []).map((event) => (
              <div className="feed-row" key={event.id}>
                <div className={`feed-icon ${event.kind}`}>
                  {event.kind === 'error' ? <AlertTriangle size={10} /> : event.kind === 'account' ? <Plus size={10} /> : <Activity size={10} />}
                </div>
                <div className="feed-main">
                  <div className="feed-title" title={event.title}>{event.title}</div>
                  <div className="feed-detail" title={event.detail}>{event.detail}</div>
                </div>
                <div className="feed-time">{timeAgo(event.ts)}</div>
              </div>
            ))}
            {!data && <div className="skeleton" style={{ height: 220 }} />}
          </div>
          {data && (
            <div style={{ marginTop: 'auto', paddingTop: 8, borderTop: '1px solid #1c1c1c', display: 'flex', alignItems: 'center', gap: 8 }}>
              <MiniBars values={data.series.map((s) => s.requests)} />
              <span style={{ fontSize: 9.5, color: 'var(--subtle)', marginLeft: 'auto' }}>{data.series.length} buckets</span>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
