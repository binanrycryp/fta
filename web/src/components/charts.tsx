import { useId, useState } from 'react';
import { useSize } from '../lib/usePoll';
import { fmtCompact, fmtInt, fmtPct, fmtTime, fmtDay } from '../lib/format';
import type { SeriesPoint } from '../lib/types';

const PRIMARY = 'var(--primary)';
const SOFT = '#8b5cf6';
const DANGER = '#ff6a4d';

const niceMax = (value: number): number => {
  if (!Number.isFinite(value) || value <= 0) return 4;
  const exponent = Math.floor(Math.log10(value));
  const base = Math.pow(10, exponent);
  const scaled = value / base;
  const step = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return step * base;
};

export function Sparkline({
  values,
  color = PRIMARY,
  width = 64,
  height = 22,
  fill = true,
}: {
  values: number[];
  color?: string;
  width?: number;
  height?: number;
  fill?: boolean;
}) {
  const gradientId = `sp-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  if (!values.length) return <svg width={width} height={height} className="sparkline" />;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = max - min || 1;
  const pts = values.map((v, i) => {
    const x = values.length === 1 ? width / 2 : (i / (values.length - 1)) * width;
    const y = height - 2 - ((v - min) / range) * (height - 5);
    return [x, y] as const;
  });
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${width},${height} L0,${height} Z`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="sparkline" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.18" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {fill && <path d={area} fill={`url(#${gradientId})`} />}
      <path d={line} fill="none" stroke={color} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function TrendChart({
  data,
  metric = 'requests',
  height = 208,
}: {
  data: SeriesPoint[];
  metric?: 'requests' | 'tokens';
  height?: number;
}) {
  const { ref, width } = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const gradientId = `tr-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const pad = { left: 40, right: 12, top: 12, bottom: 22 };
  const innerW = Math.max(10, width - pad.left - pad.right);
  const innerH = Math.max(10, height - pad.top - pad.bottom);

  if (!data.length) return <div ref={ref} style={{ height }} />;

  const values = data.map((d) => (metric === 'tokens' ? d.tokens : d.requests));
  const yMax = niceMax(Math.max(...values, 1));
  const xAt = (i: number) => pad.left + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const yAt = (v: number) => pad.top + innerH - (v / yMax) * innerH;

  const line = data
    .map((_, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(values[i]).toFixed(1)}`)
    .join(' ');
  const area = `${line} L${xAt(data.length - 1).toFixed(1)},${pad.top + innerH} L${xAt(0).toFixed(1)},${pad.top + innerH} Z`;

  const errMax = niceMax(Math.max(...data.map((d) => d.errors), 1));
  const errLine = data
    .map((d, i) => {
      const y = pad.top + innerH - (d.errors / errMax) * innerH * 0.55;
      return `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const labelEvery = Math.max(1, Math.ceil(data.length / 6));
  const daily = data.length > 1
    ? (new Date(data[data.length - 1].ts).getTime() - new Date(data[0].ts).getTime()) / 3_600_000 / (data.length - 1) >= 20
    : false;
  const tooltipIdx = hover;
  const tooltipLeft = tooltipIdx !== null ? Math.min(Math.max(xAt(tooltipIdx), 70), width - 70) : 0;

  return (
    <div ref={ref} className="chart-box" style={{ height }}>
      {width > 20 && (
        <svg
          width={width}
          height={height}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const x = e.clientX - rect.left - pad.left;
            const idx = Math.round((x / innerW) * (data.length - 1));
            setHover(Math.max(0, Math.min(data.length - 1, idx)));
          }}
          role="img"
          aria-label={`${metric === 'tokens' ? 'Token' : 'Request'} trend`}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={PRIMARY} stopOpacity="0.2" />
              <stop offset="100%" stopColor={PRIMARY} stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {ticks.map((t) => {
            const y = pad.top + innerH - t * innerH;
            return (
              <g key={t}>
                <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} className="chart-grid" />
                <text x={pad.left - 7} y={y + 3} textAnchor="end" className="chart-axis">
                  {metric === 'tokens' ? fmtCompact(t * yMax) : fmtCompact(t * yMax)}
                </text>
              </g>
            );
          })}
          <path d={area} fill={`url(#${gradientId})`} />
          <path d={line} fill="none" stroke={PRIMARY} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <path d={errLine} fill="none" stroke={DANGER} strokeWidth="1.2" strokeDasharray="3 2" opacity="0.9" />
          {data.map((d, i) =>
            i % labelEvery === 0 ? (
              <text key={d.ts} x={xAt(i)} y={height - 6} textAnchor="middle" className="chart-axis">
                {daily ? fmtDay(d.ts) : fmtTime(d.ts)}
              </text>
            ) : null,
          )}
          {hover !== null && (
            <g>
              <line x1={xAt(hover)} y1={pad.top} x2={xAt(hover)} y2={pad.top + innerH} className="chart-cross" />
              <circle cx={xAt(hover)} cy={yAt(values[hover])} r="3" fill="#ffffff" stroke={PRIMARY} strokeWidth="1.8" />
              <circle
                cx={xAt(hover)}
                cy={pad.top + innerH - (data[hover].errors / errMax) * innerH * 0.55}
                r="2.4"
                fill={DANGER}
              />
            </g>
          )}
        </svg>
      )}
      {hover !== null && (
        <div className="chart-tooltip" style={{ left: tooltipLeft, top: 6, transform: 'translate(-50%, 0)' }}>
          <div className="tt-title">
            {fmtDay(data[hover].ts)} · {fmtTime(data[hover].ts)}
          </div>
          <div className="tt-row">
            <span>
              <span className="tt-dot" style={{ background: PRIMARY, display: 'inline-block', marginRight: 4 }} />
              Requests
            </span>
            <b>{fmtInt(data[hover].requests)}</b>
          </div>
          <div className="tt-row">
            <span>
              <span className="tt-dot" style={{ background: DANGER, display: 'inline-block', marginRight: 4 }} />
              Errors
            </span>
            <b>{fmtInt(data[hover].errors)}</b>
          </div>
          <div className="tt-row">
            <span style={{ color: '#444444' }}>Success</span>
            <b>{fmtPct(data[hover].successRate)}</b>
          </div>
        </div>
      )}
    </div>
  );
}

export function BarChart({
  data,
  height = 186,
  showErrors = true,
}: {
  data: SeriesPoint[];
  height?: number;
  showErrors?: boolean;
}) {
  const { ref, width } = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { left: 36, right: 8, top: 10, bottom: 22 };
  const innerW = Math.max(10, width - pad.left - pad.right);
  const innerH = Math.max(10, height - pad.top - pad.bottom);

  if (!data.length) return <div ref={ref} style={{ height }} />;

  const max = niceMax(Math.max(...data.map((d) => d.requests), 1));
  const group = innerW / data.length;
  const barW = Math.max(2, Math.min(9, group * 0.28));
  const gap = Math.max(1, group * 0.08);
  const xFor = (i: number) => pad.left + group * i + group / 2;
  const labelEvery = Math.max(1, Math.ceil(data.length / 8));
  const tooltipLeft = hover !== null ? Math.min(Math.max(xFor(hover), 70), width - 70) : 0;
  const daily = data.length > 1
    ? (new Date(data[data.length - 1].ts).getTime() - new Date(data[0].ts).getTime()) / 3_600_000 / (data.length - 1) >= 20
    : false;

  return (
    <div ref={ref} className="chart-box" style={{ height }}>
      {width > 20 && (
        <svg width={width} height={height} onMouseLeave={() => setHover(null)} role="img" aria-label="Requests by bucket">
          {[0, 0.5, 1].map((t) => (
            <g key={t}>
              <line x1={pad.left} y1={pad.top + innerH - t * innerH} x2={width - pad.right} y2={pad.top + innerH - t * innerH} className="chart-grid" />
              <text x={pad.left - 7} y={pad.top + innerH - t * innerH + 3} textAnchor="end" className="chart-axis">
                {fmtCompact(t * max)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const success = Math.max(0, d.requests - d.errors);
            const hSuccess = Math.max(1, (success / max) * innerH);
            const hErr = showErrors && d.errors > 0 ? Math.max(1, (d.errors / max) * innerH) : 0;
            const x = xFor(i);
            return (
              <g key={d.ts} onMouseEnter={() => setHover(i)}>
                <rect x={pad.left + group * i} y={pad.top} width={group} height={innerH} fill="transparent" />
                <rect
                  x={x - barW - gap / 2}
                  y={pad.top + innerH - hSuccess}
                  width={barW}
                  height={hSuccess}
                  fill={SOFT}
                  rx="1.5"
                />
                <rect
                  x={x + gap / 2}
                  y={pad.top + innerH - (d.requests / max) * innerH}
                  width={barW}
                  height={Math.max(1, (d.requests / max) * innerH)}
                  fill={PRIMARY}
                  rx="1.5"
                />
                {hErr > 0 && (
                  <rect
                    x={x - barW / 2}
                    y={pad.top + innerH - hErr}
                    width={barW}
                    height={hErr}
                    fill={DANGER}
                    rx="1"
                    opacity="0.9"
                  />
                )}
                {i % labelEvery === 0 && (
                  <text x={x} y={height - 6} textAnchor="middle" className="chart-axis">
                    {daily ? fmtDay(d.ts) : fmtTime(d.ts)}
                  </text>
                )}
              </g>
            );
          })}
          {hover !== null && (
            <line x1={xFor(hover)} y1={pad.top} x2={xFor(hover)} y2={pad.top + innerH} className="chart-cross" />
          )}
        </svg>
      )}
      {hover !== null && (
        <div className="chart-tooltip" style={{ left: tooltipLeft, top: 4, transform: 'translate(-50%, 0)' }}>
          <div className="tt-title">{fmtDay(data[hover].ts)} · {fmtTime(data[hover].ts)}</div>
          <div className="tt-row">
            <span><span className="tt-dot" style={{ background: PRIMARY, display: 'inline-block', marginRight: 4 }} />Requests</span>
            <b>{fmtInt(data[hover].requests)}</b>
          </div>
          <div className="tt-row">
            <span><span className="tt-dot" style={{ background: SOFT, display: 'inline-block', marginRight: 4 }} />Successful</span>
            <b>{fmtInt(data[hover].requests - data[hover].errors)}</b>
          </div>
          <div className="tt-row">
            <span><span className="tt-dot" style={{ background: DANGER, display: 'inline-block', marginRight: 4 }} />Errors</span>
            <b>{fmtInt(data[hover].errors)}</b>
          </div>
        </div>
      )}
    </div>
  );
}

export function HBars({
  items,
  color = PRIMARY,
}: {
  items: { label: string; value: number; meta?: string; tone?: 'default' | 'soft' | 'success' | 'warn' | 'danger' }[];
  color?: string;
}) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="hbars">
      {items.map((item) => (
        <div className="hbar-row" key={item.label}>
          <div className="hbar-top">
            <span className="hbar-label" title={item.label}>{item.label}</span>
            {item.meta && <span className="hbar-meta">{item.meta}</span>}
            <span className="hbar-value" style={{ marginLeft: 'auto' }}>{fmtInt(item.value)}</span>
          </div>
          <div className="hbar-track">
            <div
              className={`hbar-fill ${item.tone && item.tone !== 'default' ? item.tone : ''}`}
              style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, background: item.tone ? undefined : color }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Donut({
  segments,
  size = 104,
  thickness = 11,
  centerValue,
  centerLabel,
}: {
  segments: { label: string; value: number; color: string }[];
  size?: number;
  thickness?: number;
  centerValue: string;
  centerLabel: string;
}) {
  const total = segments.reduce((acc, s) => acc + s.value, 0) || 1;
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div style={{ position: 'relative', width: size, height: size, flex: '0 0 auto' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={centerLabel}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#1c1c1c" strokeWidth={thickness} />
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {segments.map((s) => {
            const len = (s.value / total) * circumference;
            const dash = `${Math.max(0, len - 2)} ${circumference - Math.max(0, len - 2)}`;
            const el = (
              <circle
                key={s.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={s.color}
                strokeWidth={thickness}
                strokeDasharray={dash}
                strokeDashoffset={-offset}
                strokeLinecap="butt"
              />
            );
            offset += len;
            return el;
          })}
        </g>
      </svg>
      <div className="donut-center">
        <b>{centerValue}</b>
        <span>{centerLabel}</span>
      </div>
    </div>
  );
}

export function LatencyBars({ series, height = 60 }: { series: SeriesPoint[]; height?: number }) {
  const max = Math.max(...series.map((s) => s.latency), 1);
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height }}>
      {series.map((s) => (
        <div
          key={s.ts}
          title={`${fmtTime(s.ts)} · ${s.latency}ms`}
          style={{
            flex: 1,
            height: `${Math.max(6, (s.latency / max) * 100)}%`,
            background: s.latency > max * 0.8 ? '#ffb020' : PRIMARY,
            opacity: 0.75,
            borderRadius: '2px 2px 0 0',
          }}
        />
      ))}
    </div>
  );
}
