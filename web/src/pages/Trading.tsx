import { Navigate, NavLink, useParams } from 'react-router-dom';
import { Activity, BrainCircuit, Gauge, RefreshCw, Waves } from 'lucide-react';
import { Card, EmptyState, PageHead, Spinner } from '../components/ui';
import { OrderFlowChart } from '../components/trading/OrderFlowChart';
import { FlowChartsPanel, FlowMetricsPanel, FootprintPanel, HeatmapPanel, OrderBookPanel, TimeSalesPanel } from '../components/trading/FlowPanels';
import { usePoll } from '../lib/usePoll';
import { fmtPrice, fmtQty, pairFromSlug, priceDigits, TRADING_PAIRS, type MarketData } from '../lib/trading';

export function TradingPage() {
  const { pair: slug } = useParams();
  const meta = pairFromSlug(slug);
  const { data, loading, error, reload } = usePoll<MarketData>(
    meta ? `/api/market/orderflow?pair=${meta.id}` : null,
    8000,
  );

  if (!meta) return <Navigate to="/trading/xauusd" replace />;

  const digits = data ? priceDigits(data.price) : 2;
  const modeLabel = data?.mode === 'live' ? 'Live tape' : data?.mode === 'estimated' ? 'Flow modelled' : 'Simulated';
  const modeClass = data?.mode === 'live' ? 'live' : data?.mode === 'estimated' ? 'warn' : 'neutral';

  return (
    <div className="page trade-page">
      <PageHead
        title={`${meta.label} order flow`}
        subtitle={`${meta.category} · ${data?.provider ?? 'connecting'} · ${meta.interval} bars`}
        actions={
          <>
            {data?.engine === 'cpp' && <span className="pill neutral engine-pill">C++ flow engine</span>}
            <button type="button" className="btn btn-sm" onClick={reload} disabled={loading}>
              {loading ? <Spinner size="sm" /> : <RefreshCw size={12} />}
              Refresh
            </button>
          </>
        }
      />

      <div className="trade-tabs">
        {TRADING_PAIRS.map((p) => (
          <NavLink
            key={p.id}
            to={`/trading/${p.id.toLowerCase()}`}
            className={({ isActive }) => `trade-tab ${isActive ? 'active' : ''}`}
          >
            {p.label}
          </NavLink>
        ))}
      </div>

      {data?.notice && <div className="trade-notice">{data.notice}</div>}

      <div className="trade-quote-row">
        <div className="trade-quote">
          <span className="trade-sym">{meta.label}</span>
          <span className="trade-price">{data ? fmtPrice(data.price, digits) : '—'}</span>
          {data && (
            <span className={`trade-change ${data.changePct >= 0 ? 'up' : 'down'}`}>
              {data.changePct >= 0 ? '+' : ''}{data.changePct.toFixed(2)}%
            </span>
          )}
          <span className={`pill ${modeClass}`}>{modeLabel}</span>
        </div>
        <div className="trade-facts">
          <div><span>High</span><b>{data ? fmtPrice(data.high, digits) : '—'}</b></div>
          <div><span>Low</span><b>{data ? fmtPrice(data.low, digits) : '—'}</b></div>
          <div><span>30-bar delta</span><b className={data && data.metrics.delta >= 0 ? 'up' : 'down'}>{data ? `${data.metrics.delta >= 0 ? '+' : ''}${fmtQty(data.metrics.delta)}` : '—'}</b></div>
          <div><span>Book</span><b>{data?.metrics.depth ? `${(data.metrics.depth.imbalance * 100).toFixed(0)}%` : '—'}</b></div>
        </div>
      </div>

      <Card
        title="Order flow"
        subtitle={data ? `${data.candles.length} bars · ${data.metrics.tradeCount > 0 ? `${data.metrics.tradeCount} taker prints` : 'OHLCV-derived flow'}` : 'Loading tape'}
        noBody
      >
        {error && !data ? (
          <EmptyState icon={Waves} title="Could not load market data" detail={error} />
        ) : data ? (
          <div className="trade-chart">
            <OrderFlowChart candles={data.candles} />
          </div>
        ) : (
          <div className="trade-chart-skeleton">
            {Array.from({ length: 14 }, (_, i) => (
              <span key={i} style={{ height: `${24 + ((i * 37) % 60)}%` }} />
            ))}
          </div>
        )}
      </Card>

      {data?.flow && (
        <div className="flow-section">
          <div className="flow-section-head">
            <h2>Order flow lab</h2>
            <span>Reconstructed book, taker prints and liquidity structure</span>
          </div>
          <div className="grid flow-row flow-row-3">
            <OrderBookPanel flow={data.flow} digits={digits} />
            <TimeSalesPanel flow={data.flow} digits={digits} />
            <FlowChartsPanel flow={data.flow} />
          </div>
          <div className="grid flow-row flow-row-2">
            <FootprintPanel flow={data.flow} digits={digits} />
            <HeatmapPanel flow={data.flow} digits={digits} />
          </div>
          <FlowMetricsPanel flow={data.flow} />
        </div>
      )}

      <div className="grid grid-2 trade-insights">
        <Card title="AI analysis" subtitle="Flow model · refreshes with the tape" icon={BrainCircuit}>
          {data ? (
            <div className="ai-block">
              <div className="ai-head">
                <span className={`bias ${data.ai.bias}`}>{data.ai.bias}</span>
                <div className="ai-conf">
                  <div className="ai-conf-track"><span style={{ width: `${data.ai.confidence}%` }} /></div>
                  <b>{data.ai.confidence}% confidence</b>
                </div>
              </div>
              <p className="ai-summary">{data.ai.summary}</p>
              <ul className="ai-points">
                {data.ai.points.map((point) => <li key={point}>{point}</li>)}
              </ul>
              <div className="ai-foot">
                Rule-based read of taker delta, book imbalance and price structure. Not financial advice.
              </div>
            </div>
          ) : (
            <div className="ai-block"><p className="ai-summary">Waiting for the first tape snapshot…</p></div>
          )}
        </Card>

        <Card title="Order flow insights" subtitle="Depth, delta and absorption" icon={Gauge}>
          {data ? (
            <div className="of-insights">
              <div className="of-pressure">
                <div className="of-pressure-head">
                  <span>Buy pressure</span>
                  <b>{Math.round(data.metrics.buyRatio * 100)}%</b>
                  <span>Sell</span>
                </div>
                <div className="of-pressure-track">
                  <span className="buy" style={{ width: `${data.metrics.buyRatio * 100}%` }} />
                  <span className="sell" style={{ width: `${(1 - data.metrics.buyRatio) * 100}%` }} />
                </div>
                <div className="of-pressure-foot">
                  <span>{fmtQty(data.metrics.buyVol)} bought</span>
                  <span>{fmtQty(data.metrics.sellVol)} sold</span>
                </div>
              </div>

              <div className="of-tiles">
                <div className="of-tile"><span>Cumulative delta</span><b className={data.metrics.cumDelta >= 0 ? 'up' : 'down'}>{data.metrics.cumDelta >= 0 ? '+' : ''}{fmtQty(data.metrics.cumDelta)}</b></div>
                <div className="of-tile"><span>VWAP</span><b>{fmtPrice(data.metrics.vwap, digits)}</b></div>
                <div className="of-tile"><span>POC</span><b>{fmtPrice(data.metrics.poc, digits)}</b></div>
                <div className="of-tile"><span>Bid / ask</span><b>{data.metrics.depth ? `${fmtQty(data.metrics.depth.bidVol)} / ${fmtQty(data.metrics.depth.askVol)}` : '—'}</b></div>
                <div className="of-tile"><span>Largest print</span><b>{data.metrics.largePrint.qty > 0 ? `${fmtQty(data.metrics.largePrint.qty)} @ ${fmtPrice(data.metrics.largePrint.price, digits)}` : '—'}</b></div>
                <div className="of-tile"><span>Absorbed by</span><b className={data.metrics.absorbSide === 'buyers' ? 'up' : data.metrics.absorbSide === 'sellers' ? 'down' : ''}>{data.metrics.absorbSide || '—'}</b></div>
              </div>

              <div className="of-notes">
                <div><Activity size={12} />{data.metrics.absorption}</div>
                <div><Waves size={12} />{data.metrics.divergence}</div>
              </div>
            </div>
          ) : (
            <p className="ai-summary">Reading the book…</p>
          )}
        </Card>
      </div>
    </div>
  );
}
