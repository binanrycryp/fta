import { useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, KeyRound, Layers, ShieldCheck, Zap } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { ApiError } from '../lib/api';
import { BarChart } from '../components/charts';
import type { SeriesPoint } from '../lib/types';
import logo from '../img/logo.png';

function demoSeries(): SeriesPoint[] {
  const now = Date.now();
  return Array.from({ length: 24 }, (_, i) => {
    const wave = Math.sin(i / 2.3) * 9 + Math.cos(i / 1.6) * 5;
    const requests = Math.max(4, Math.round(22 + wave + (i > 17 ? 8 : 0)));
    const errors = i % 9 === 4 ? 2 : i % 7 === 3 ? 1 : 0;
    return {
      ts: new Date(now - (23 - i) * 3_600_000).toISOString(),
      requests,
      errors,
      tokens: requests * 420,
      latency: 900 + Math.round(Math.abs(wave) * 31),
      successRate: 100 - (errors / requests) * 100,
      accounts: 6,
    };
  });
}

export function LoginPage() {
  const { user, signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const series = useMemo(demoSeries, []);

  if (user) return <Navigate to="/overview" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== '/login' ? from : '/overview', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not sign in. Is the API running?');
    } finally {
      setBusy(false);
    }
  };

  const fillDemo = () => {
    setEmail('rememberbinary@free.com');
    setPassword('rememberbinary');
    setError(null);
  };

  return (
    <main className="login">
      <div className="login-side">
        <div className="login-brand">
          <span className="brand-mark logo">
            <img src={logo} alt="" />
          </span>
          <div>
            <div style={{ fontWeight: 650, fontSize: 14, letterSpacing: '-.01em' }}>FTR Pool</div>
            <div style={{ fontSize: 10.5, color: 'var(--subtle)' }}>Account-to-API gateway</div>
          </div>
          <span className="brand-badge" style={{ marginLeft: 10 }}>V1.0</span>
        </div>

        <div>
          <div className="login-title">
            <h1>Every FTR account.<br />One clean API.</h1>
            <p>
              Pool the accounts you already own behind a single OpenAI-compatible endpoint.
              Weighted routing, quota headroom checks, cooldown handling and a full request log —
              all from one console.
            </p>
          </div>

          <div className="login-points">
            <div className="login-point">
              <Layers size={15} />
              <b>Weighted pool</b>
              <span>Route by weight, round robin or lowest latency with automatic failover.</span>
            </div>
            <div className="login-point">
              <ShieldCheck size={15} />
              <b>JWT sessions</b>
              <span>Short-lived access tokens, rotating refresh tokens and hashed API keys.</span>
            </div>
            <div className="login-point">
              <Zap size={15} />
              <b>Live telemetry</b>
              <span>Bar charts, trend lines, quota meters and per-request traces in real time.</span>
            </div>
          </div>

          <div className="login-chart">
            <div className="login-chart-head">
              <b>Pool throughput · last 24h</b>
              <span className="live-chip" style={{ height: 20, fontSize: 9.5 }}>
                <span className="dot" style={{ background: 'var(--success)' }} /> 6 accounts live
              </span>
            </div>
            <BarChart data={series} height={92} showErrors={false} />
            <div style={{ display: 'flex', gap: 18, marginTop: 6, fontSize: 10, color: 'var(--muted)' }}>
              <span><b style={{ color: 'var(--fg)' }}>24.8k</b> requests</span>
              <span><b style={{ color: 'var(--fg)' }}>96.2%</b> success</span>
              <span><b style={{ color: 'var(--fg)' }}>1.1s</b> p50 latency</span>
              <span style={{ marginLeft: 'auto' }}>weighted · 2 retries</span>
            </div>
          </div>
        </div>

        <div className="login-foot">
          <span>FTR accounts never leave this machine.</span>
          <span>Access tokens expire in 30 minutes.</span>
        </div>
      </div>

      <div className="login-form-wrap">
        <div className="login-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 18 }}>
            <span className="brand-mark logo" style={{ width: 28, height: 28 }}>
              <img src={logo} alt="" />
            </span>
            <span className="pill blue" style={{ height: 20 }}>
              <KeyRound size={10} /> operator access
            </span>
          </div>
          <h2>Sign in</h2>
          <p className="muted">Open the pool console with your operator credentials.</p>

          <form className="login-form" onSubmit={submit}>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                className="input"
                type="email"
                autoComplete="username"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                className="input"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {error && <div className="login-error">{error}</div>}
            <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
              {!busy && <ArrowRight size={13} />}
            </button>
          </form>

          <div className="login-divider">demo access</div>
          <div className="login-demo">
            <div>
              <div><code>rememberbinary@free.com</code></div>
              <div><code>rememberbinary</code></div>
            </div>
            <button type="button" className="btn btn-xs" onClick={fillDemo}>
              Fill form
            </button>
          </div>

          <div className="note" style={{ marginTop: 16 }}>
            The Rust core seeds a demo pool on first boot, so every chart and table is populated
            before you add a real FTR session.
          </div>
        </div>
      </div>
    </main>
  );
}
