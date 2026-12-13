import { useMemo, useState } from 'react';
import { fmtPrice, fmtQty, type FlowSnapshot } from '../../lib/trading';

// Bookmap-style liquidity chart: time on X, price on Y, resting depth as heat,
// executed prints as bubbles and the mid price as a trace.
const HEAT_STOPS: [number, number, number][] = [
  [8, 10, 24],
  [26, 36, 92],
  [92, 26, 122],
  [186, 46, 70],
  [240, 132, 40],
  [255, 226, 132],
];

function heatColor(intensity: number): string {
  const t = Math.max(0, Math.min(1, intensity)) * (HEAT_STOPS.length - 1);
  const i = Math.min(HEAT_STOPS.length - 2, Math.floor(t));
  const f = t - i;
  const a = HEAT_STOPS[i];
  const b = HEAT_STOPS[i + 1];
  const r = Math.round(a[0] + (b[0] - a[0]) * f);
  const g = Math.round(a[1] + (b[1] - a[1]) * f);
  const bl = Math.round(a[2] + (b[2] - a[2]) * f);
  return `rgb(${r},${g},${bl})`;
}

export function BookmapHeatmap({ flow, digits }: { flow: FlowSnapshot; digits: number }) {
  const [hover, setHover] = useState<{ x: number; y: number; label: string } | null>(null);
  const frames = flow.heatmap?.frames ?? [];
  const buckets = flow.heatmap?.buckets ?? 48;

  const view = useMemo(() => {
    if (frames.length < 2) return null;
    const W = 1000;
    const H = 420;
    const PAD_L = 8;
    const PAD_R = 74;
    const PAD_T = 10;
    const PAD_B = 20;
    const plotW = W - PAD_L - PAD_R;
    const plotH = H - PAD_T - PAD_B;
    const mid = frames[frames.length - 1].m || flow.mid;
    const span = flow.heatmap.span || mid * 0.0025;
    const lo = mid - span;
    const hi = mid + span;
    const cellW = plotW / frames.length;
    const cellH = plotH / buckets;
    let max = 1;
    for (const f of frames) {
      for (const v of f.bid) max = Math.max(max, v);
      for (const v of f.ask) max = Math.max(max, v);
    }
    const y = (price: number) => PAD_T + ((hi - price) / (hi - lo)) * plotH;
    const x = (i: number) => PAD_L + (i + 0.5) * cellW;
    const t0 = frames[0].t;
    const t1 = frames[frames.length - 1].t;
    const xForTs = (ts: number) => PAD_L + ((ts - t0) / Math.max(1, t1 - t0)) * plotW;

    const midLine = frames
      .map((f, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(f.m || mid).toFixed(1)}`)
      .join(' ');

    const prints = flow.timeSales
      .filter((p) => p.t >= t0 && p.t <= t1 && p.p >= lo && p.p <= hi)
      .slice(0, 240)
      .map((p) => ({
        x: xForTs(p.t),
        y: y(p.p),
        r: Math.max(1.6, Math.min(6, Math.sqrt(p.q) * 0.9)),
        buy: p.s === 'buy',
        q: p.q,
        p: p.p,
      }));

    const gridPrices = Array.from({ length: 5 }, (_, i) => hi - ((hi - lo) * i) / 4);

    return { W, H, PAD_L, PAD_R, PAD_T, PAD_B, plotW, plotH, mid, span, lo, hi, cellW, cellH, max, y, x, xForTs, midLine, prints, gridPrices, t0, t1 };
  }, [frames, buckets, flow]);

  if (!flow.book || !view) {
    return (
      <div className="flow-empty">
        <b>Building Bookmap</b>
        <span>{flow.book ? 'Frames are captured every ~0.65s; the heat grid appears after a few polls.' : 'This venue has no book feed, so a liquidity map cannot be reconstructed.'}</span>
      </div>
    );
  }

  return (
    <div className="bookmap">
      <div className="bookmap-canvas">
      <svg viewBox={`0 0 ${view.W} ${view.H}`} className="bookmap-svg" role="img" aria-label="Liquidity heatmap">
        <rect x={view.PAD_L} y={view.PAD_T} width={view.plotW} height={view.plotH} fill="#050507" />

        {frames.map((f, fx) =>
          Array.from({ length: buckets }, (_, b) => {
            const bid = f.bid[b] ?? 0;
            const ask = f.ask[b] ?? 0;
            const value = Math.max(bid, ask);
            if (value <= 0) return null;
            return (
              <rect
                key={`h-${fx}-${b}`}
                x={view.PAD_L + fx * view.cellW}
                y={view.PAD_T + (buckets - 1 - b) * view.cellH}
                width={view.cellW + 0.2}
                height={view.cellH + 0.2}
                fill={heatColor(Math.pow(value / view.max, 0.55))}
                opacity={0.92}
              />
            );
          }),
        )}

        {view.gridPrices.map((p, i) => (
          <g key={`g-${i}`}>
            <line x1={view.PAD_L} x2={view.PAD_L + view.plotW} y1={view.y(p)} y2={view.y(p)} stroke="#ffffff" strokeOpacity="0.06" strokeWidth="1" />
            <text x={view.W - view.PAD_R + 8} y={view.y(p) + 3} fill="#9a9a9a" fontSize="9.5" fontFamily="ui-monospace, monospace">
              {fmtPrice(p, digits)}
            </text>
          </g>
        ))}

        <path d={view.midLine} fill="none" stroke="#ffffff" strokeWidth="1.2" strokeOpacity="0.85" />

        {view.prints.map((p, i) => (
          <circle
            key={`p-${i}`}
            cx={p.x}
            cy={p.y}
            r={p.r}
            fill={p.buy ? '#00e08a' : '#ff3d00'}
            fillOpacity="0.75"
            stroke="#000"
            strokeOpacity="0.4"
            strokeWidth="0.5"
          />
        ))}

        {hover && (
          <>
            <line x1={hover.x} x2={hover.x} y1={view.PAD_T} y2={view.PAD_T + view.plotH} stroke="#fff" strokeOpacity="0.25" />
            <line x1={view.PAD_L} x2={view.PAD_L + view.plotW} y1={hover.y} y2={hover.y} stroke="#fff" strokeOpacity="0.25" />
          </>
        )}

        <text x={view.PAD_L} y={view.H - 6} fill="#8a8a8a" fontSize="9" fontFamily="ui-monospace, monospace">
          {new Date(view.t0).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </text>
        <text x={view.PAD_L + view.plotW - 40} y={view.H - 6} fill="#8a8a8a" fontSize="9" fontFamily="ui-monospace, monospace">
          {new Date(view.t1).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </text>

        <rect
          x={view.PAD_L}
          y={view.PAD_T}
          width={view.plotW}
          height={view.plotH}
          fill="transparent"
          onMouseLeave={() => setHover(null)}
          onMouseMove={(event) => {
            const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
            if (!box) return;
            const px = ((event.clientX - box.left) / box.width) * view.W;
            const py = ((event.clientY - box.top) / box.height) * view.H;
            if (px < view.PAD_L || px > view.PAD_L + view.plotW) return setHover(null);
            if (py < view.PAD_T || py > view.PAD_T + view.plotH) return setHover(null);
            const price = view.hi - ((py - view.PAD_T) / view.plotH) * (view.hi - view.lo);
            const ts = view.t0 + ((px - view.PAD_L) / view.plotW) * (view.t1 - view.t0);
            setHover({ x: px, y: py, label: `${fmtPrice(price, digits)} · ${new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` });
          }}
        />
      </svg>

      {hover && (
        <div
          className="bookmap-tip"
          style={{
            left: `${Math.min(90, Math.max(10, (hover.x / view.W) * 100))}%`,
            top: `${(hover.y / view.H) * 100}%`,
          }}
        >
          {hover.label}
        </div>
      )}
      </div>

      <div className="bookmap-legend">
        <span className="bookmap-scale">
          <i style={{ background: heatColor(0.05) }} />
          <i style={{ background: heatColor(0.25) }} />
          <i style={{ background: heatColor(0.5) }} />
          <i style={{ background: heatColor(0.75) }} />
          <i style={{ background: heatColor(1) }} />
        </span>
        <span>Resting liquidity</span>
        <span className="bookmap-dot buy" /> <span>Buy print</span>
        <span className="bookmap-dot sell" /> <span>Sell print</span>
        <span className="bookmap-mid" /> <span>Mid</span>
        <span className="bookmap-meta">{frames.length} frames · {fmtQty(flow.metrics.liquidityDensity)} within 10 bps</span>
      </div>
    </div>
  );
}
