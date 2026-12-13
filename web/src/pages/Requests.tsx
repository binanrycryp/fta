import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  RefreshCw,
  Search,
  Timer,
  X,
  Zap,
} from 'lucide-react';
import { usePoll } from '../lib/usePoll';
import type { AccountsResponse, ModelsResponse, RequestsResponse, RequestRow } from '../lib/types';
import { fmtCompact, fmtDateTimeFull, fmtInt, fmtMs, fmtPct, fmtTime } from '../lib/format';
import { Card, EmptyState, PageHead, Spinner } from '../components/ui';

const PAGE_SIZE = 25;

export function RequestsPage() {
  const [status, setStatus] = useState('all');
  const [accountId, setAccountId] = useState('');
  const [model, setModel] = useState('');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);

  const { data: accounts } = usePoll<AccountsResponse>('/api/accounts', 30000);
  const { data: models } = usePoll<ModelsResponse>('/api/models', 60000);

  const params = useMemo(() => {
    const p = new URLSearchParams();
    p.set('limit', String(PAGE_SIZE));
    p.set('offset', String(offset));
    if (status !== 'all') p.set('status', status);
    if (accountId) p.set('accountId', accountId);
    if (model) p.set('model', model);
    if (q.trim()) p.set('q', q.trim());
    return p.toString();
  }, [status, accountId, model, q, offset]);

  const { data, loading, error, reload } = usePoll<RequestsResponse>(`/api/requests?${params}`, 5000);

  useEffect(() => {
    setOffset(0);
  }, [status, accountId, model, q]);

  const items = data?.items ?? [];
  const pageStats = useMemo(() => {
    if (!items.length) return { success: 100, latency: 0, tokens: 0, errors: 0 };
    const ok = items.filter((i) => i.ok).length;
    return {
      success: (ok / items.length) * 100,
      latency: Math.round(items.reduce((acc, i) => acc + i.latencyMs, 0) / items.length),
      tokens: items.reduce((acc, i) => acc + i.tokens, 0),
      errors: items.length - ok,
    };
  }, [items]);

  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const page = Math.floor(offset / PAGE_SIZE) + 1;
  const activeFilters = [status !== 'all', Boolean(accountId), Boolean(model), Boolean(q.trim())].filter(Boolean).length;

  const exportCsv = () => {
    const header = 'id,timestamp,account,model,endpoint,status,latency_ms,prompt_tokens,completion_tokens,key,client,error';
    const rows = items.map((r) =>
      [r.id, r.ts, r.account, r.model, r.endpoint, r.status, r.latencyMs, r.promptTokens, r.completionTokens, r.keyName ?? '', r.client, (r.error ?? '').replace(/,/g, ';')].join(','),
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `freebuff-requests-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const clearFilters = () => {
    setStatus('all');
    setAccountId('');
    setModel('');
    setQ('');
  };

  return (
    <div className="page">
      <PageHead
        title="Requests"
        subtitle={`${fmtInt(data?.total ?? 0)} matching requests · page ${page} of ${totalPages} · live polling every 5s`}
        actions={
          <>
            <button className="btn" onClick={exportCsv} disabled={!items.length} type="button">
              <Download size={13} /> Export CSV
            </button>
            <button className="icon-btn" onClick={reload} title="Refresh requests" type="button">
              {loading ? <Spinner size="sm" /> : <RefreshCw size={13} />}
            </button>
          </>
        }
      />

      {error && <div className="note" style={{ borderColor: '#4a1a12', background: 'var(--danger-wash)', color: '#ff6a4d' }}>{error}</div>}

      <div className="stat-strip">
        <div className="card stat">
          <div className="label"><Activity size={11} /> Page requests</div>
          <div className="value">{fmtInt(items.length)}</div>
          <div className="meta">of {fmtInt(data?.total ?? 0)} matching</div>
        </div>
        <div className="card stat">
          <div className="label"><Zap size={11} /> Page success</div>
          <div className="value" style={{ color: pageStats.success > 97 ? '#22e3a0' : '#ffc14d' }}>{fmtPct(pageStats.success)}</div>
          <div className="meta">{pageStats.errors} failures on this page</div>
        </div>
        <div className="card stat">
          <div className="label"><Timer size={11} /> Avg latency</div>
          <div className="value">{fmtMs(pageStats.latency)}</div>
          <div className="meta">page average</div>
        </div>
        <div className="card stat">
          <div className="label"><Filter size={11} /> Active filters</div>
          <div className="value">{activeFilters}</div>
          <div className="meta">{status === 'all' ? 'all statuses' : `status ${status}`}{accountId ? ' · account pinned' : ''}</div>
        </div>
      </div>

      <Card
        title="Request log"
        subtitle="Every gateway call, including the account it was routed to"
        actions={
          activeFilters > 0 ? (
            <button className="btn btn-xs" onClick={clearFilters} type="button">
              <X size={11} /> Clear filters
            </button>
          ) : (
            <span className="pill neutral">{fmtCompact(pageStats.tokens)} tokens this page</span>
          )
        }
        noBody
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '9px 12px', borderBottom: '1px solid var(--border)', alignItems: 'center' }}>
          <div className="search-input" style={{ width: 220 }}>
            <Search size={12} />
            <input className="input" placeholder="Search id, account, client…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 130 }} aria-label="Filter status">
            <option value="all">All statuses</option>
            <option value="ok">Success</option>
            <option value="error">Failures</option>
            <option value="200">HTTP 200</option>
            <option value="429">HTTP 429</option>
            <option value="401">HTTP 401</option>
            <option value="502">HTTP 502</option>
          </select>
          <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)} style={{ width: 170 }} aria-label="Filter account">
            <option value="">All accounts</option>
            {(accounts?.accounts ?? []).map((a) => (
              <option key={a.id} value={a.id}>{a.label}</option>
            ))}
          </select>
          <select className="select" value={model} onChange={(e) => setModel(e.target.value)} style={{ width: 180 }} aria-label="Filter model">
            <option value="">All models</option>
            {(models?.models ?? []).map((m) => (
              <option key={m.id} value={m.id}>{m.id}</option>
            ))}
            <option value="catalog">catalog</option>
          </select>
          <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--subtle)' }}>
            {loading ? 'refreshing…' : 'auto-refresh on'}
          </span>
        </div>

        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th style={{ width: 22 }}><span className="sr-only">Details</span></th>
                <th>Time</th>
                <th>Request</th>
                <th>Account</th>
                <th>Model</th>
                <th>Endpoint</th>
                <th>Status</th>
                <th className="num">Latency</th>
                <th className="num">Tokens</th>
                <th>Key</th>
                <th>Client</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <RequestRows
                  key={row.id}
                  row={row}
                  expanded={expanded === row.id}
                  onToggle={() => setExpanded((prev) => (prev === row.id ? null : row.id))}
                />
              ))}
            </tbody>
          </table>
          {items.length === 0 && (
            <EmptyState
              icon={AlertTriangle}
              title={activeFilters ? 'No requests match these filters' : 'No requests logged yet'}
              detail={activeFilters ? 'Clear the filters or widen the status selection.' : 'Calls to /v1/chat/completions appear here instantly.'}
            />
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderTop: '1px solid var(--border)', background: 'var(--surface-2)' }}>
          <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>
            Showing {data?.total ? offset + 1 : 0}–{Math.min(offset + PAGE_SIZE, data?.total ?? 0)} of {fmtInt(data?.total ?? 0)}
          </span>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 5 }}>
            <button className="btn btn-xs" disabled={page <= 1} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} type="button">
              <ChevronLeft size={12} /> Prev
            </button>
            <span className="pill neutral" style={{ height: 22 }}>{page} / {totalPages}</span>
            <button className="btn btn-xs" disabled={page >= totalPages} onClick={() => setOffset(offset + PAGE_SIZE)} type="button">
              Next <ChevronRight size={12} />
            </button>
          </div>
        </div>
      </Card>
    </div>
  );
}

function RequestRows({ row, expanded, onToggle }: { row: RequestRow; expanded: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className="clickable" onClick={onToggle}>
        <td>
          <span style={{ display: 'inline-grid', placeItems: 'center', color: 'var(--subtle)', transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform .12s' }}>
            <ChevronDown size={12} />
          </span>
        </td>
        <td className="mono" style={{ fontSize: 10.5, color: 'var(--muted)', whiteSpace: 'nowrap' }}>{fmtTime(row.ts)}</td>
        <td><span className="mono" style={{ fontSize: 10.5 }}>{row.id}</span></td>
        <td><span className="strong" style={{ fontSize: 11.5 }}>{row.account}</span></td>
        <td className="mono" style={{ fontSize: 10.5 }}>{row.model}</td>
        <td><span className="mono" style={{ fontSize: 10 }}>{row.endpoint}</span></td>
        <td><span className={`status-code ${row.ok ? 'ok' : 'err'}`}>{row.status}</span></td>
        <td className="num" style={{ color: row.latencyMs > 2000 ? '#ffc14d' : undefined }}>{fmtMs(row.latencyMs)}</td>
        <td className="num">{row.tokens > 0 ? fmtCompact(row.tokens) : '—'}</td>
        <td style={{ fontSize: 10.5 }}>{row.keyName ?? <span className="pill neutral" style={{ height: 16, fontSize: 8.5 }}>playground</span>}</td>
        <td style={{ fontSize: 10.5, color: 'var(--muted)' }}>{row.client}</td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={11} style={{ background: 'var(--surface-2)', padding: '10px 14px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
              <div className="info-row" style={{ padding: 0, borderBottom: 0 }}>
                <span className="k">Timestamp</span>
                <span className="v" style={{ fontSize: 10.5 }}>{fmtDateTimeFull(row.ts)}</span>
              </div>
              <div className="info-row" style={{ padding: 0, borderBottom: 0 }}>
                <span className="k">Prompt tokens</span>
                <span className="v">{fmtInt(row.promptTokens)}</span>
              </div>
              <div className="info-row" style={{ padding: 0, borderBottom: 0 }}>
                <span className="k">Completion tokens</span>
                <span className="v">{fmtInt(row.completionTokens)}</span>
              </div>
              <div className="info-row" style={{ padding: 0, borderBottom: 0 }}>
                <span className="k">Key</span>
                <span className="v">{row.keyName ?? 'playground'}</span>
              </div>
            </div>
            {row.error && (
              <div className="note" style={{ marginTop: 8, background: 'var(--danger-wash)', borderColor: '#4a1a12', color: '#ff6a4d' }}>
                {row.error}
              </div>
            )}
            <div className="mono" style={{ marginTop: 8, fontSize: 9.5, color: 'var(--subtle)' }}>
              routed to {row.accountId} · {row.endpoint} · client {row.client}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
