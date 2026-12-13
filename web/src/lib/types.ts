export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: string;
}

export interface Kpi {
  value: number;
  delta: number;
  spark: number[];
  unit: 'count' | 'percent' | 'ms' | 'accounts';
}

export interface SeriesPoint {
  ts: string;
  requests: number;
  errors: number;
  tokens: number;
  latency: number;
  successRate: number;
  accounts: number;
}

export interface ModelBreakdown {
  model: string;
  requests: number;
  share: number;
  successRate: number;
  avgLatency: number;
}

export interface AccountBreakdown {
  id: string;
  label: string;
  region: string;
  plan: string;
  status: string;
  requests: number;
  share: number;
  successRate: number;
  usedToday: number;
  dailyLimit: number;
}

export interface RequestRow {
  id: string;
  ts: string;
  account: string;
  accountId: string;
  model: string;
  endpoint: string;
  status: number;
  ok: boolean;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  tokens: number;
  keyName: string | null;
  client: string;
  error: string | null;
}

export interface Account {
  id: string;
  label: string;
  email: string;
  plan: 'free' | 'pro' | string;
  region: string;
  status: string;
  enabled: boolean;
  priority: number;
  weight: number;
  tokenHint: string;
  dailyLimit: number;
  usedToday: number;
  rpmLimit: number;
  latencyMs: number;
  successRate: number;
  requestsTotal: number;
  errorsTotal: number;
  lastUsedAt: string | null;
  lastError: string | null;
  cooldownUntil: string | null;
  createdAt: string;
  source: string;
}

export interface AccountTotals {
  total: number;
  healthy: number;
  rateLimited: number;
  expired: number;
  disabled: number;
  usedToday: number;
  dailyLimit: number;
}

export interface Overview {
  range: string;
  generatedAt: string;
  kpis: {
    requests: Kpi;
    successRate: Kpi;
    avgLatency: Kpi;
    tokens: Kpi;
    errors: Kpi;
    activeAccounts: Kpi;
  };
  series: SeriesPoint[];
  models: ModelBreakdown[];
  endpoints: { endpoint: string; requests: number; share: number; successRate: number }[];
  accounts: AccountBreakdown[];
  status: { status: string; count: number }[];
  recent: RequestRow[];
  events: { id: string; ts: string; kind: string; title: string; detail: string }[];
  pool: {
    strategy: string;
    healthy: number;
    active: number;
    total: number;
    cooldown: number;
    requestsToday: number;
    avgLatency: number;
    demoMode: boolean;
  };
  summary: {
    requests: number;
    success: number;
    errors: number;
    tokens: number;
    avgLatency: number;
    successRate: number;
  };
}

export interface AccountsResponse {
  accounts: Account[];
  totals: AccountTotals;
  generatedAt: string;
}

export interface RequestsResponse {
  items: RequestRow[];
  total: number;
  limit: number;
  offset: number;
}

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
  requests: number;
  limitPerMin: number;
  models: string[];
}

export interface KeysResponse {
  keys: ApiKey[];
  generatedAt: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  context: number;
  tier: string;
  creditsPer1k: number;
  description: string;
  speed: string;
  requests7d: number;
  successRate: number;
  accountsAvailable: number;
}

export interface ModelsResponse {
  models: ModelInfo[];
  healthyAccounts: number;
  generatedAt: string;
}

export interface PoolAccount {
  id: string;
  label: string;
  region: string;
  plan: string;
  status: string;
  enabled: boolean;
  weight: number;
  priority: number;
  latencyMs: number;
  successRate: number;
  usedToday: number;
  dailyLimit: number;
  rpmLimit: number;
  cooldownUntil: string | null;
  lastError: string | null;
  lastUsedAt: string | null;
  timeline: number[];
}

export interface PoolResponse {
  strategy: string;
  retries: number;
  cooldownSeconds: number;
  healthIntervalSecs: number;
  accounts: PoolAccount[];
  totals: {
    requests24h: number;
    accounts: number;
    enabled: number;
    rateLimited: number;
    quotas: { used: number; limit: number };
  };
  generatedAt: string;
}

export interface Settings {
  workspaceName: string;
  strategy: string;
  demoMode: boolean;
  retries: number;
  cooldownSeconds: number;
  healthIntervalSecs: number;
  autoDisableAfter: number;
  defaultDailyLimit: number;
  maxLogs: number;
  updatedAt: string;
  upstreamBase: string;
  upstreamChatPath: string;
}

export interface PlaygroundResponse {
  id: string;
  model: string;
  content: string;
  account: { id: string; label: string };
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  latencyMs: number;
  finishReason: string;
  createdAt: string;
}
