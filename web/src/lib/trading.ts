import { api } from './api';

export interface MarketCandle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  buy: number;
  sell: number;
  delta: number;
}

export interface MarketMetrics {
  delta: number;
  cumDelta: number;
  buyVol: number;
  sellVol: number;
  buyRatio: number;
  vwap: number;
  poc: number;
  depth?: { bidVol: number; askVol: number; imbalance: number };
  absorption: string;
  absorbSide: string;
  largePrint: { price: number; qty: number; side: string };
  tradeCount: number;
  divergence: string;
}

export interface MarketAI {
  bias: 'bullish' | 'bearish' | 'neutral' | string;
  confidence: number;
  summary: string;
  points: string[];
}

export interface FlowLevel { price: number; qty: number }

export interface FlowSnapshot {
  symbol: string;
  ts: number;
  book: boolean;
  bestBid: number;
  bestAsk: number;
  mid: number;
  microprice: number;
  spread: number;
  spreadBps: number;
  bidVol: number;
  askVol: number;
  bookDelta: number;
  imbalance: number;
  metrics: {
    cancelRate: number;
    tradeIntensity: number;
    volatilityBps: number;
    liquidityDensity: number;
    ofi: number;
    absorption: string;
    absorbSide: string;
    tradeCount: number;
  };
  spreadStats: { avg: number; min: number; max: number; last: number };
  depth: { bids: [number, number][]; asks: [number, number][]; bidTotal: number; askTotal: number; bidLevels: number; askLevels: number };
  timeSales: { t: number; p: number; q: number; s: 'buy' | 'sell' }[];
  cvd: { t: number; v: number }[];
  bookDeltaSeries: { t: number; v: number }[];
  ofiSeries: { t: number; v: number }[];
  volumeProfile: { p: number; v: number }[];
  footprint: { p: number; b: number; s: number; d: number }[];
  heatmap: { buckets: number; span: number; frames: { t: number; m?: number; bid: number[]; ask: number[] }[] };
  sweeps: { t: number; bps: number; price: number; side: 'buy' | 'sell' }[];
}

export interface MarketData {
  pair: string;
  provider: string;
  mode: 'live' | 'estimated' | 'simulated' | string;
  notice: string;
  price: number;
  changePct: number;
  high: number;
  low: number;
  updatedAt: string;
  candles: MarketCandle[];
  metrics: MarketMetrics;
  ai: MarketAI;
  flow?: FlowSnapshot;
  engine?: string;
}

export interface TradingPair {
  id: string;
  label: string;
  venue: string;
  category: 'Metal' | 'Crypto' | 'Forex' | 'Equity';
  interval: string;
}

export const TRADING_PAIRS: TradingPair[] = [
  { id: 'XAUUSD', label: 'XAU/USD', venue: 'Binance Futures', category: 'Metal', interval: '1m' },
  { id: 'BTCUSDT', label: 'BTC/USDT', venue: 'Binance', category: 'Crypto', interval: '1m' },
  { id: 'ETHUSDT', label: 'ETH/USDT', venue: 'Binance', category: 'Crypto', interval: '1m' },
  { id: 'SOLUSDT', label: 'SOL/USDT', venue: 'Binance', category: 'Crypto', interval: '1m' },
  { id: 'AUDCAD', label: 'AUDCAD', venue: 'Yahoo FX', category: 'Forex', interval: '5m' },
  { id: 'GBPUSD', label: 'GBPUSD', venue: 'Yahoo FX', category: 'Forex', interval: '5m' },
  { id: 'AAOIUSDT', label: 'AAOIUSDT', venue: 'Binance Futures', category: 'Equity', interval: '1m' },
  { id: 'AAPLUSDT', label: 'AAPLUSDT', venue: 'Binance Futures', category: 'Equity', interval: '1m' },
  { id: 'ANTUSDT', label: 'ANTUSDT', venue: 'Binance', category: 'Crypto', interval: '1m' },
];

export async function fetchOrderFlow(pairId: string): Promise<MarketData> {
  return api.get<MarketData>(`/api/market/orderflow?pair=${encodeURIComponent(pairId)}`);
}

/** Compact, text-friendly digest of a market snapshot for the coding agent. */
export function flowDigest(data: MarketData) {
  const f = data.flow;
  const m = f?.metrics;
  const lastCvd = f?.cvd?.length ? f.cvd[f.cvd.length - 1].v : undefined;
  return {
    pair: data.pair,
    provider: data.provider,
    mode: data.mode,
    price: data.price,
    changePct: data.changePct,
    high: data.high,
    low: data.low,
    mid: f?.mid,
    microprice: f?.microprice,
    spreadBps: f?.spreadBps,
    imbalance: f?.imbalance,
    bookDelta: f?.bookDelta,
    cvd: lastCvd,
    delta: data.metrics.delta,
    buyRatio: data.metrics.buyRatio,
    vwap: data.metrics.vwap,
    poc: data.metrics.poc,
    absorption: m?.absorption ?? data.metrics.absorption,
    absorbSide: m?.absorbSide ?? data.metrics.absorbSide,
    ofi: m?.ofi,
    tradeIntensity: m?.tradeIntensity,
    volatilityBps: m?.volatilityBps,
    liquidityDensity: m?.liquidityDensity,
    cancelRate: m?.cancelRate,
    tradeCount: m?.tradeCount ?? data.metrics.tradeCount,
    sweeps: (f?.sweeps ?? []).slice(-4).map((s) => ({ side: s.side, price: s.price, bps: s.bps })),
    largePrint: data.metrics.largePrint,
    topBids: (f?.depth.bids ?? []).slice(0, 5),
    topAsks: (f?.depth.asks ?? []).slice(0, 5),
  };
}

/** Message prefix that hands the snapshot to the agent for analysis. */
export function buildFlowContext(data: MarketData, message: string): string {
  const digest = JSON.stringify(flowDigest(data), null, 1);
  return [
    `Order flow snapshot from the FTR Trading workspace (${data.pair}, ${data.provider}, ${data.mode}).`,
    'Analyse this order-flow data. Call out bias, absorption, sweeps, liquidity and the levels that matter.',
    '```json',
    digest,
    '```',
    '',
    message,
  ].join('\n');
}

export function pairFromSlug(slug?: string): TradingPair | undefined {
  if (!slug) return undefined;
  const id = slug.toLowerCase();
  return TRADING_PAIRS.find((p) => p.id.toLowerCase() === id);
}

export function priceDigits(value: number): number {
  const abs = Math.abs(value);
  if (abs >= 1000) return 2;
  if (abs >= 100) return 2;
  if (abs >= 10) return 3;
  if (abs >= 1) return 4;
  return 5;
}

export function fmtPrice(value: number, digits = priceDigits(value)): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtQty(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(2)}K`;
  if (Math.abs(value) >= 10) return value.toFixed(2);
  return value.toFixed(3);
}
