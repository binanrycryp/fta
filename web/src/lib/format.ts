export const fmtInt = (n: number | null | undefined): string =>
  typeof n === 'number' && Number.isFinite(n) ? new Intl.NumberFormat('en-US').format(Math.round(n)) : '0';

export const fmtCompact = (n: number | null | undefined): string => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '0';
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return fmtInt(n);
};

export const fmtPct = (n: number | null | undefined, digits = 1): string =>
  typeof n === 'number' && Number.isFinite(n) ? `${n.toFixed(digits)}%` : '—';

export const fmtMs = (n: number | null | undefined): string => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  if (n >= 1000) return `${(n / 1000).toFixed(2)}s`;
  return `${Math.round(n)}ms`;
};

export const fmtDelta = (n: number): string => {
  const pct = Math.abs(n) * 100;
  return `${pct >= 100 ? '>100' : pct.toFixed(1)}%`;
};

export const timeAgo = (iso: string | null | undefined): string => {
  if (!iso) return 'never';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '—';
  const diff = Math.max(0, Date.now() - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 5) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

export const fmtTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });

export const fmtDateTime = (iso: string): string =>
  new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

export const fmtDay = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export const fmtDateTimeFull = (iso: string): string =>
  new Date(iso).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

export const statusLabel = (s: string): string =>
  ({
    healthy: 'Healthy',
    warming: 'Warming',
    rate_limited: 'Cooling',
    expired: 'Expired',
    error: 'Error',
    disabled: 'Disabled',
    free: 'Free',
    pro: 'Pro',
    weighted: 'Weighted',
    round_robin: 'Round robin',
    least_latency: 'Least latency',
  })[s] ?? s.replace(/_/g, ' ');

export const initials = (label: string): string => {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

export const pctOf = (used: number, limit: number): number =>
  limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;

export const relativeRange = (range: string): string =>
  ({ '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' })[range] ?? range;
