import { useMemo, useState } from 'react';
import type { MarketCandle } from '../../lib/trading';
import { fmtPrice, fmtQty } from '../../lib/trading';

const W = 1000;
const PAD_L = 6;
const PAD_R = 72;
const TOP = 10;
const PRICE_H = 250;
const GAP = 24;
const DELTA_H = 84;
const H = TOP + PRICE_H + GAP + DELTA_H + 16;

export function OrderFlowChart({ candles }: { candles: MarketCandle[] }) {
  const [hover, setHover] = useState<number | null>(null);

  const view = useMemo(() => {
    if (candles.length === 0) return null;
    const priceLo = Math.min(...candles.map((c) => c.l));
    const priceHi = Math.max(...candles.map((c) => c.h));
    const pad = (priceHi - priceLo) * 0.06 || priceHi * 0.001;
    const lo = priceLo - pad;
    const hi = priceHi + pad;

    let cum = 0;
    const cvd = candles.map((c) => {
      cum += c.delta;
      return cum;
    });
    const maxAbsDelta = Math.max(...candles.map((c) => Math.abs(c.delta)), 1);
    const cvdMin = Math.min(...cvd);
    const cvdMax = Math.max(...cvd);
    const cvdSpan = Math.max(cvdMax - cvdMin, 1e-9);

    const plotW = W - PAD_L - PAD_R;
    const step = plotW / candles.length;
    const bodyW = Math.max(2, step * 0.62);

    const priceY = (p: number) => TOP + PRICE_H - ((p - lo) / (hi - lo)) * PRICE_H;
    const deltaTop = TOP + PRICE_H + GAP;
    const zeroY = deltaTop + DELTA_H / 2;
    const deltaY = (d: number) => zeroY - (d / maxAbsDelta) * (DELTA_H / 2 - 3);
    const cvdY = (v: number) => deltaTop + DELTA_H - ((v - cvdMin) / cvdSpan) * (DELTA_H - 8) - 4;

    const grid = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
    const points = candles.map((_, i) => `${(PAD_L + step * (i + 0.5)).toFixed(2)},${cvdY(cvd[i]).toFixed(2)}`).join(' ');

    return { priceY, deltaY, cvdY, step, bodyW, grid, zeroY, deltaTop, points, cvd };
  }, [candles]);

  if (!view || candles.length === 0) {
    return <div className="of-chart-empty">Waiting for order flow…</div>;
  }

  const last = candles[candles.length - 1];
  const up = last.c >= last.o;
  const digits = 2;
  const hovered = hover !== null ? candles[hover] : null;

  return (
    <div className="of-chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="of-chart" role="img" aria-label="Order flow chart">
        <defs>
          <linearGradient id="of-up" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#00e08a" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#00e08a" stopOpacity="0.55" />
          </linearGradient>
          <linearGradient id="of-down" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ff3d00" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#ff3d00" stopOpacity="0.55" />
          </linearGradient>
        </defs>

        {view.grid.map((p, i) => (
          <g key={`grid-${i}`}>
            <line x1={PAD_L} x2={W - PAD_R} y1={view.priceY(p)} y2={view.priceY(p)} stroke="#1c1c1c" strokeWidth="1" />
            <text x={W - PAD_R + 8} y={view.priceY(p) + 3} fill="#8a8a8a" fontSize="9.5" fontFamily="ui-monospace, monospace">
              {fmtPrice(p, digits)}
            </text>
          </g>
        ))}

        {candles.map((c, i) => {
          const x = PAD_L + view.step * (i + 0.5);
          const bullish = c.c >= c.o;
          const top = Math.min(view.priceY(c.o), view.priceY(c.c));
          const height = Math.max(1, Math.abs(view.priceY(c.o) - view.priceY(c.c)));
          return (
            <g key={`c-${c.t}`}>
              <line x1={x} x2={x} y1={view.priceY(c.h)} y2={view.priceY(c.l)} stroke={bullish ? '#00e08a' : '#ff3d00'} strokeWidth="1" opacity="0.65" />
              <rect
                x={x - view.bodyW / 2}
                y={top}
                width={view.bodyW}
                height={height}
                fill={bullish ? 'url(#of-up)' : 'url(#of-down)'}
                rx="0.8"
              />
            </g>
          );
        })}

        <line x1={PAD_L} x2={W - PAD_R} y1={view.priceY(last.c)} y2={view.priceY(last.c)} stroke={up ? '#00e08a' : '#ff3d00'} strokeDasharray="3 3" strokeWidth="1" opacity="0.7" />
        <rect x={W - PAD_R + 2} y={view.priceY(last.c) - 8} width={PAD_R - 6} height="16" rx="3" fill={up ? '#00e08a' : '#ff3d00'} />
        <text x={W - PAD_R + 8} y={view.priceY(last.c) + 3.5} fill="#000" fontSize="9.5" fontWeight="700" fontFamily="ui-monospace, monospace">
          {fmtPrice(last.c, digits)}
        </text>

        <text x={PAD_L + 2} y={view.deltaTop - 7} fill="#8a8a8a" fontSize="9" letterSpacing=".08em">
          DELTA PER BAR
        </text>
        <line x1={PAD_L} x2={W - PAD_R} y1={view.zeroY} y2={view.zeroY} stroke="#333333" strokeWidth="1" />

        {candles.map((c, i) => {
          const x = PAD_L + view.step * (i + 0.5);
          const y = view.deltaY(c.delta);
          const zero = view.zeroY;
          const h = Math.max(1, Math.abs(zero - y));
          return (
            <rect
              key={`d-${c.t}`}
              x={x - view.bodyW / 2}
              y={Math.min(y, zero)}
              width={view.bodyW}
              height={h}
              rx="0.8"
              fill={c.delta >= 0 ? '#00e08a' : '#ff3d00'}
              opacity={hover === null || hover === i ? 0.55 : 0.22}
            />
          );
        })}

        <polyline points={view.points} fill="none" stroke="#ff6fe0" strokeWidth="1.4" opacity="0.9" />

        {hovered && (
          <line
            x1={PAD_L + view.step * (Number(hover) + 0.5)}
            x2={PAD_L + view.step * (Number(hover) + 0.5)}
            y1={TOP}
            y2={TOP + PRICE_H + GAP + DELTA_H}
            stroke="#ffffff"
            strokeOpacity="0.22"
            strokeWidth="1"
          />
        )}

        {candles.map((c, i) => (
          <rect
            key={`hit-${c.t}`}
            x={PAD_L + view.step * i}
            y={TOP}
            width={view.step}
            height={PRICE_H + GAP + DELTA_H}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          />
        ))}
      </svg>

      {hovered && (
        <div
          className="of-tip"
          style={{
            left: `${Math.min(84, Math.max(2, ((PAD_L + view.step * (Number(hover) + 0.5)) / W) * 100))}%`,
          }}
        >
          <div className="of-tip-time">{new Date(hovered.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
          <div className="of-tip-row"><span>O</span><b>{fmtPrice(hovered.o, digits)}</b></div>
          <div className="of-tip-row"><span>H</span><b>{fmtPrice(hovered.h, digits)}</b></div>
          <div className="of-tip-row"><span>L</span><b>{fmtPrice(hovered.l, digits)}</b></div>
          <div className="of-tip-row"><span>C</span><b>{fmtPrice(hovered.c, digits)}</b></div>
          <div className="of-tip-row"><span>Vol</span><b>{fmtQty(hovered.v)}</b></div>
          <div className="of-tip-row"><span>Delta</span><b style={{ color: hovered.delta >= 0 ? '#00e08a' : '#ff3d00' }}>{hovered.delta >= 0 ? '+' : ''}{fmtQty(hovered.delta)}</b></div>
        </div>
      )}

      <div className="of-legend">
        <span><i style={{ background: '#00e08a' }} />Taker buy</span>
        <span><i style={{ background: '#ff3d00' }} />Taker sell</span>
        <span><i className="line" />Cumulative delta</span>
      </div>
    </div>
  );
}
