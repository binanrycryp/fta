import { useMemo } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, BookOpen, Layers } from 'lucide-react';
import { Card } from '../ui';
import { fmtPrice, fmtQty, type FlowLevel, type FlowSnapshot } from '../../lib/trading';
import { BookmapHeatmap } from './BookmapHeatmap';

const timeOf = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function Empty({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flow-empty">
      <BookOpen size={16} />
      <b>{title}</b>
      <span>{detail}</span>
    </div>
  );
}

export function OrderBookPanel({ flow, digits }: { flow: FlowSnapshot; digits: number }) {
  if (!flow.book) {
    return (
      <Card title="Order book" subtitle="Best bid / ask · depth" icon={BookOpen}>
        <Empty title="No book feed" detail="This venue publishes OHLCV only, so resting liquidity cannot be reconstructed." />
      </Card>
    );
  }
  const bids: FlowLevel[] = flow.depth.bids.map(([price, qty]) => ({ price, qty }));
  const asks: FlowLevel[] = flow.depth.asks.map(([price, qty]) => ({ price, qty }));
  const maxQty = Math.max(...bids.map((l) => l.qty), ...asks.map((l) => l.qty), 1);
  const total = flow.depth.bidTotal + flow.depth.askTotal;
  const bidShare = total > 0 ? (flow.depth.bidTotal / total) * 100 : 0;
  const microBias = flow.microprice - flow.mid;

  return (
    <Card
      title="Order book"
      subtitle={`${flow.depth.bidLevels} bid / ${flow.depth.askLevels} ask levels`}
      icon={BookOpen}
      actions={<span className={`pill ${flow.imbalance >= 0 ? 'healthy' : 'error'}`}>{flow.imbalance >= 0 ? '+' : ''}{(flow.imbalance * 100).toFixed(0)}% imb</span>}
      bodyClass="flow-body"
    >
      <div className="ob-head">
        <div><span>Best bid</span><b className="up">{fmtPrice(flow.bestBid, digits)}</b></div>
        <div><span>Spread</span><b>{flow.spreadBps.toFixed(2)} bps</b></div>
        <div><span>Best ask</span><b className="down">{fmtPrice(flow.bestAsk, digits)}</b></div>
      </div>

      <div className="ob-micro">
        <span>Microprice</span>
        <b>{fmtPrice(flow.microprice, digits)}</b>
        <span className={microBias >= 0 ? 'up' : 'down'}>{microBias >= 0 ? '+' : ''}{fmtPrice(microBias, digits)} vs mid</span>
      </div>

      <div className="ob-ladder">
        {asks.slice().reverse().map((l) => (
          <div className="ob-row ask" key={`a-${l.price}`}>
            <span className="ob-bar" style={{ width: `${(l.qty / maxQty) * 100}%` }} />
            <span className="ob-price">{fmtPrice(l.price, digits)}</span>
            <span className="ob-qty">{fmtQty(l.qty)}</span>
          </div>
        ))}
        <div className="ob-mid">
          <span>{fmtPrice(flow.mid, digits)}</span>
          <i />
        </div>
        {bids.map((l) => (
          <div className="ob-row bid" key={`b-${l.price}`}>
            <span className="ob-bar" style={{ width: `${(l.qty / maxQty) * 100}%` }} />
            <span className="ob-price">{fmtPrice(l.price, digits)}</span>
            <span className="ob-qty">{fmtQty(l.qty)}</span>
          </div>
        ))}
      </div>

      <div className="ob-foot">
        <div className="ob-share">
          <span style={{ width: `${bidShare}%` }} />
        </div>
        <div className="ob-foot-row">
          <span className="up">{fmtQty(flow.depth.bidTotal)} bid</span>
          <span className="down">{fmtQty(flow.depth.askTotal)} ask</span>
        </div>
      </div>
    </Card>
  );
}

export function TimeSalesPanel({ flow, digits }: { flow: FlowSnapshot; digits: number }) {
  const rows = flow.timeSales.slice(0, 16);
  return (
    <Card
      title="Time & sales"
      subtitle={`${flow.metrics.tradeCount} prints in memory`}
      icon={Layers}
      actions={<span className="pill neutral">{flow.metrics.tradeIntensity.toFixed(1)}/s</span>}
      bodyClass="flow-body"
    >
      {rows.length === 0 ? (
        <Empty title="No prints yet" detail="Taker trades will stream here as the venue reports them." />
      ) : (
        <div className="tas">
          <div className="tas-head"><span>Time</span><span>Price</span><span>Size</span></div>
          {rows.map((t, i) => (
            <div className={`tas-row ${t.s}`} key={`${t.t}-${i}`}>
              <span className="tas-time">{timeOf(t.t)}</span>
              <span className="tas-price">{fmtPrice(t.p, digits)}</span>
              <span className="tas-qty">{fmtQty(t.q)}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function MiniSeries({ label, points, tone, format }: { label: string; points: { t: number; v: number }[]; tone: string; format: (v: number) => string }) {
  const path = useMemo(() => {
    if (points.length < 2) return { line: '', area: '', first: 0, last: 0 };
    const values = points.map((p) => p.v);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const step = 100 / (points.length - 1);
    const y = (v: number) => 34 - ((v - min) / span) * 30;
    const pts = points.map((p, i) => [i * step, y(p.v)] as const);
    const line = pts.map(([x, yy], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${yy.toFixed(2)}`).join(' ');
    return { line, area: `${line} L100,40 L0,40 Z`, first: values[0], last: values[values.length - 1] };
  }, [points]);

  const up = path.last >= path.first;
  return (
    <div className="mini-series">
      <div className="mini-series-head">
        <span>{label}</span>
        <b style={{ color: tone }}>{format(path.last)}</b>
      </div>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="mini-series-svg">
        <path d={path.area} fill={tone} opacity="0.12" />
        <path d={path.line} fill="none" stroke={tone} strokeWidth="1.3" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className={`mini-series-foot ${up ? 'up' : 'down'}`}>{points.length > 1 ? `${format(path.last - path.first)} over ${points.length}s` : 'collecting…'}</span>
    </div>
  );
}

export function FlowChartsPanel({ flow }: { flow: FlowSnapshot }) {
  const signed = (v: number) => `${v >= 0 ? '+' : ''}${fmtQty(v)}`;
  return (
    <Card title="Delta, book & OFI" subtitle="Per-second flow series" icon={Layers} bodyClass="flow-body" actions={<span className="pill neutral">{flow.cvd.length}s</span>}>
      <div className="flow-charts">
        <MiniSeries label="CVD" points={flow.cvd} tone="#ff6fe0" format={signed} />
        <MiniSeries label="Book delta" points={flow.bookDeltaSeries} tone="#ffb020" format={signed} />
        <MiniSeries label="OFI" points={flow.ofiSeries} tone="#1EAEDB" format={signed} />
      </div>
      <div className="flow-spread-stats">
        <div><span>Spread avg</span><b>{flow.spreadStats.avg.toFixed(4)}</b></div>
        <div><span>Min</span><b>{flow.spreadStats.min.toFixed(4)}</b></div>
        <div><span>Max</span><b>{flow.spreadStats.max.toFixed(4)}</b></div>
      </div>
    </Card>
  );
}

export function HeatmapPanel({ flow, digits }: { flow: FlowSnapshot; digits: number }) {
  return (
    <Card
      title="Liquidity heatmap"
      subtitle="Bookmap · price on Y, time on X"
      icon={Layers}
      actions={<span className="pill neutral">{flow.heatmap?.frames?.length ?? 0} frames</span>}
      bodyClass="flow-body"
    >
      <BookmapHeatmap flow={flow} digits={digits} />
    </Card>
  );
}

export function FootprintPanel({ flow, digits }: { flow: FlowSnapshot; digits: number }) {
  const rows = flow.footprint.slice(0, 20);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.b, r.s)));
  return (
    <Card title="Footprint & volume profile" subtitle="Traded volume by price" icon={Layers} bodyClass="flow-body" actions={<span className="pill neutral">POC</span>}>
      {rows.length === 0 ? (
        <Empty title="No footprint yet" detail="Waiting for executed volume to bucket by price." />
      ) : (
        <div className="footprint">
          <div className="fp-head"><span>Price</span><span>Bid</span><span>Ask</span><span>Δ</span><span>Profile</span></div>
          {rows.map((r) => (
            <div className="fp-row" key={r.p}>
              <span className="fp-price">{fmtPrice(r.p, digits)}</span>
              <span className="fp-cell sell"><i style={{ width: `${(r.s / max) * 100}%` }} /><b>{fmtQty(r.s)}</b></span>
              <span className="fp-cell buy"><i style={{ width: `${(r.b / max) * 100}%` }} /><b>{fmtQty(r.b)}</b></span>
              <span className={`fp-delta ${r.d >= 0 ? 'up' : 'down'}`}>{r.d >= 0 ? '+' : ''}{fmtQty(r.d)}</span>
              <span className="fp-profile"><i style={{ width: `${(Math.max(r.b, r.s) / max) * 100}%` }} /></span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function FlowMetricsPanel({ flow }: { flow: FlowSnapshot }) {
  const m = flow.metrics;
  return (
    <Card title="Microstructure" icon={AlertTriangle} bodyClass="flow-body" actions={<span className="pill neutral">C++</span>}>
      <div className="flow-metrics">
        <div className="flow-metric"><span>Book imbalance</span><b className={flow.imbalance >= 0 ? 'up' : 'down'}>{(flow.imbalance * 100).toFixed(1)}%</b></div>
        <div className="flow-metric"><span>Microprice</span><b>{fmtPrice(flow.microprice, 2)}</b></div>
        <div className="flow-metric"><span>Cancel rate</span><b>{(m.cancelRate * 100).toFixed(0)}%</b></div>
        <div className="flow-metric"><span>Trade intensity</span><b>{m.tradeIntensity.toFixed(1)}/s</b></div>
        <div className="flow-metric"><span>Volatility</span><b>{m.volatilityBps.toFixed(2)} bps</b></div>
        <div className="flow-metric"><span>Liquidity density</span><b>{fmtQty(m.liquidityDensity)}</b></div>
        <div className="flow-metric"><span>OFI</span><b className={m.ofi >= 0 ? 'up' : 'down'}>{m.ofi >= 0 ? '+' : ''}{fmtQty(m.ofi)}</b></div>
        <div className="flow-metric"><span>Spread</span><b>{flow.spreadBps.toFixed(2)} bps</b></div>
      </div>

      <div className="flow-notes">
        <div className="flow-note">
          {m.absorption ? <><AlertTriangle size={12} /><span>{m.absorption}</span></> : <span>{flow.book ? 'No absorption flagged in the current window.' : 'Absorption requires a live book; not available for this venue.'}</span>}
        </div>
        <div className="flow-note">
          {flow.sweeps.length === 0 ? (
            <span>No liquidity sweeps in the last snapshots.</span>
          ) : (
            flow.sweeps.slice(0, 4).map((s) => (
              <span key={`${s.t}-${s.bps}`} className="flow-sweep">
                {s.side === 'buy' ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                {Math.abs(s.bps).toFixed(1)} bps sweep at {fmtPrice(s.price, 2)} · {timeOf(s.t)}
              </span>
            ))
          )}
        </div>
      </div>
    </Card>
  );
}
