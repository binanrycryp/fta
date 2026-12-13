import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { usePoll } from '../lib/usePoll';
import { useToast } from '../lib/toast';
import type { ApiKey, KeysResponse, ModelsResponse } from '../lib/types';
import { fmtInt, timeAgo } from '../lib/format';
import { Card, CopyButton, EmptyState, FormError, Modal, PageHead, Spinner, StatusPill, Switch } from '../components/ui';
import profileKey from '../img/profile-key.png';

export function KeysPage() {
  const { data, loading, error, reload } = usePoll<KeysResponse>('/api/keys', 15000);
  const { data: models } = usePoll<ModelsResponse>('/api/models', 30000);
  const { push } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);

  const keys = data?.keys ?? [];
  const active = keys.filter((k) => !k.revoked);
  const totalRequests = keys.reduce((acc, k) => acc + k.requests, 0);
  const avgRpm = active.length ? Math.round(active.reduce((acc, k) => acc + k.limitPerMin, 0) / active.length) : 0;


  const revoke = async () => {
    if (!revoking) return;
    try {
      await api.delete(`/api/keys/${revoking.id}`);
      push(`${revoking.name} revoked`);
      setRevoking(null);
      reload();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'Could not revoke key', 'error');
    }
  };

  return (
    <div className="page">
      <PageHead
        title="API keys"
        subtitle="Clients authenticate to the Go gateway with these keys. Only a SHA-256 hash is stored."
        actions={
          <>
            <button className="btn" onClick={reload} disabled={loading} type="button">
              {loading ? <Spinner size="sm" /> : <RefreshCw size={13} />} Refresh
            </button>
            <button className="btn btn-primary" onClick={() => setCreateOpen(true)} type="button">
              <Plus size={13} /> Create key
            </button>
          </>
        }
      />

      {error && <div className="note" style={{ borderColor: '#4a1a12', background: 'var(--danger-wash)', color: '#ff6a4d' }}>{error}</div>}

      <div className="stat-strip">
        <div className="card stat">
          <div className="label"><KeyRound size={11} /> Active keys</div>
          <div className="value">{active.length}</div>
          <div className="meta">{keys.filter((k) => k.revoked).length} revoked</div>
        </div>
        <div className="card stat">
          <div className="label"><Activity size={11} /> Key requests</div>
          <div className="value">{fmtInt(totalRequests)}</div>
          <div className="meta">since workspace creation</div>
        </div>
        <div className="card stat">
          <div className="label"><ShieldCheck size={11} /> Avg rate cap</div>
          <div className="value">{avgRpm}<small style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 2 }}>rpm</small></div>
          <div className="meta">enforced at the edge</div>
        </div>
        <div className="card stat">
          <div className="label"><Terminal size={11} /> Base URL</div>
          <div className="value" style={{ fontSize: 12.5, wordBreak: 'break-all' }}>{window.location.origin}/v1</div>
          <div className="meta">OpenAI-compatible</div>
        </div>
      </div>

      <Card
        title="Workspace keys"
        subtitle="Scoped by model and rate limit"
        actions={<span className="pill neutral">{keys.length} total</span>}
        noBody
      >
        <div className="table-wrap keys-table-wrap">
          <table className="data keys-table">
            <colgroup>
              <col style={{ width: '20%' }} />
              <col style={{ width: '23%' }} />
              <col style={{ width: '16%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '8%' }} />
            </colgroup>
            <thead>
              <tr>
                <th>Name</th>
                <th>Key</th>
                <th>Scopes</th>
                <th className="num">Rate limit</th>
                <th className="num">Requests</th>
                <th>Last used</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => (
                <tr key={key.id}>
                  <td>
                    <div className="cell-account">
                      <img className="avatar-sm avatar-img" src={profileKey} alt="" />
                      <span className="cell-account-text">
                        <span className="strong">{key.name}</span>
                        <span className="sub">created {timeAgo(key.createdAt)}</span>
                      </span>
                    </div>
                  </td>
                  <td>
                    <span className="mono key-cell" title={`${key.prefix}••••••`}>{key.prefix}••••••</span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                      {key.models.includes('*') ? (
                        <span className="pill blue" style={{ height: 16, fontSize: 8.5 }}>ALL MODELS</span>
                      ) : (
                        key.models.slice(0, 2).map((m) => <span key={m} className="pill neutral" style={{ height: 16, fontSize: 8.5 }}>{m}</span>)
                      )}
                      {key.models.length > 2 && !key.models.includes('*') && <span className="pill neutral" style={{ height: 16, fontSize: 8.5 }}>+{key.models.length - 2}</span>}
                    </div>
                  </td>
                  <td className="num">{key.limitPerMin} rpm</td>
                  <td className="num">{fmtInt(key.requests)}</td>
                  <td style={{ fontSize: 10.5, color: 'var(--muted)' }}>{timeAgo(key.lastUsedAt)}</td>
                  <td><StatusPill status={key.revoked ? 'disabled' : 'healthy'} label={key.revoked ? 'Revoked' : 'Active'} /></td>
                  <td>
                    {!key.revoked ? (
                      <button className="btn btn-xs btn-danger" onClick={() => setRevoking(key)} type="button">
                        Revoke
                      </button>
                    ) : (
                      <span style={{ fontSize: 10, color: 'var(--subtle)' }}>—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {keys.length === 0 && <EmptyState icon={KeyRound} title="No API keys yet" detail="Create a key to call the OpenAI-compatible gateway." />}
        </div>
      </Card>

      <CreateKeyModal
        open={createOpen}
        models={models?.models ?? []}
        onClose={() => setCreateOpen(false)}
        onCreated={(full) => {
          setCreateOpen(false);
          setCreatedKey(full);
          reload();
        }}
      />

      <Modal
        open={Boolean(createdKey)}
        title="API key created"
        description="Copy it now — the full value cannot be recovered."
        onClose={() => setCreatedKey(null)}
        footer={<button className="btn btn-primary" onClick={() => setCreatedKey(null)} type="button">Done</button>}
      >
        <div className="code-box" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px' }}>
          <span style={{ wordBreak: 'break-all' }}>{createdKey}</span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <CopyButton text={createdKey ?? ''} className="btn btn-soft btn-sm" label="Copy full key" />
          <span className="note" style={{ flex: 1, background: 'transparent', border: 0, padding: 0 }}>
            The Rust core stores only {createdKey ? createdKey.slice(0, 12) : ''}… and its hash.
          </span>
        </div>
      </Modal>

      <Modal
        open={Boolean(revoking)}
        title="Revoke API key"
        description="Clients using this key start failing immediately."
        onClose={() => setRevoking(null)}
        footer={
          <>
            <button className="btn" onClick={() => setRevoking(null)} type="button">Cancel</button>
            <button className="btn btn-danger" onClick={() => void revoke()} type="button">
              <Trash2 size={12} /> Revoke key
            </button>
          </>
        }
      >
        <div className="note">
          <b>{revoking?.name}</b>
          <div className="mono" style={{ fontSize: 10.5, marginTop: 3 }}>{revoking?.prefix}••••••</div>
          <div style={{ marginTop: 6 }}>{fmtInt(revoking?.requests ?? 0)} requests served · last used {timeAgo(revoking?.lastUsedAt)}.</div>
        </div>
        <div className="note" style={{ background: 'var(--danger-wash)', borderColor: '#4a1a12', color: '#ff6a4d' }}>
          <AlertTriangle size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
          This cannot be undone. Create a replacement key before revoking.
        </div>
      </Modal>
    </div>
  );
}

function CreateKeyModal({
  open,
  models,
  onClose,
  onCreated,
}: {
  open: boolean;
  models: { id: string; name: string }[];
  onClose: () => void;
  onCreated: (fullKey: string) => void;
}) {
  const { push } = useToast();
  const [name, setName] = useState('');
  const [limit, setLimit] = useState('120');
  const [allModels, setAllModels] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setLimit('120');
      setAllModels(true);
      setSelected([]);
      setError(null);
    }
  }, [open]);

  const toggleModel = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allModels && selected.length === 0) {
      setError('Pick at least one model, or allow all models.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ key: string; meta: { name: string } }>('/api/keys', {
        name: name.trim(),
        limitPerMin: Number(limit) || 120,
        models: allModels ? ['*'] : selected,
      });
      push(`Key “${res.meta.name}” created`);
      onCreated(res.key);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create key');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Create API key"
      description="Issue a scoped credential for one client or environment."
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose} type="button">Cancel</button>
          <button className="btn btn-primary" type="submit" form="create-key-form" disabled={busy}>
            <KeyRound size={12} /> {busy ? 'Creating…' : 'Create key'}
          </button>
        </>
      }
    >
      <form id="create-key-form" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
        <div className="field-row">
          <div className="field">
            <label htmlFor="key-name">Key name</label>
            <input id="key-name" className="input" placeholder="Production CLI" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="key-rpm">Rate limit (rpm)</label>
            <input id="key-rpm" className="input" type="number" min={1} max={5000} value={limit} onChange={(e) => setLimit(e.target.value)} />
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--border)', borderRadius: 6, padding: '7px 9px' }}>
          <span style={{ fontSize: 11.5, fontWeight: 500 }}>Allow all models</span>
          <span style={{ marginLeft: 'auto' }}><Switch checked={allModels} onChange={setAllModels} label="Allow all models" /></span>
        </div>

        {!allModels && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, maxHeight: 160, overflowY: 'auto' }}>
            {models.map((m) => (
              <label
                key={m.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  border: '1px solid ' + (selected.includes(m.id) ? '#4d003f' : 'var(--border)'),
                  background: selected.includes(m.id) ? '#140010' : 'var(--surface)',
                  borderRadius: 5,
                  padding: '5px 7px',
                  fontSize: 10.5,
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={selected.includes(m.id)}
                  onChange={() => toggleModel(m.id)}
                  style={{ accentColor: 'var(--primary)', margin: 0 }}
                />
                <span className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.id}</span>
                {selected.includes(m.id) && <Check size={10} style={{ marginLeft: 'auto', color: 'var(--primary-ink)' }} />}
              </label>
            ))}
          </div>
        )}

        <FormError message={error} />
        <div className="note">
          The gateway enforces the model allowlist and rate limit before it touches an FTR account.
          The plaintext key is returned once.
        </div>
      </form>
    </Modal>
  );
}
