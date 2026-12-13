import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  FileText,
  Gauge,
  LineChart,
  History,
  Plus,
  Sparkles,
  SquareTerminal,
  Terminal,
  Waypoints,
  Wrench,
} from 'lucide-react';
import { usePoll } from '../lib/usePoll';
import type { ModelsResponse } from '../lib/types';
import { AiComposer } from '../components/prompt/AiComposer';
import { Modal, Spinner, Switch } from '../components/ui';
import { useToast } from '../lib/toast';
import { useAgentSession, type AgentTurn, type PromptFile, type PromptFlags } from '../lib/useAgentSession';
import { AgentResponse, AgentThinking } from '../components/agent/AgentResponse';
import { initials } from '../lib/format';
import { buildFlowContext, fetchOrderFlow, fmtPrice, priceDigits, TRADING_PAIRS, type MarketData } from '../lib/trading';

const SUGGESTIONS = [
  { icon: Waypoints, title: 'Trace a request', prompt: 'Walk me through how a request is routed from the Go gateway to an FTR account.' },
  { icon: SquareTerminal, title: 'Run the tests', prompt: 'Run the test suite and tell me what fails.' },
  { icon: Gauge, title: 'Review the pool', prompt: 'Review the pool scheduler for failure modes and suggest three hardening changes.' },
  { icon: Sparkles, title: 'Write a test', prompt: 'Write a test that covers the routing fallback when the first account expires.' },
];

interface SessionSnapshot {
  id: string;
  at: number;
  model: string;
  turns: AgentTurn[];
}

const HISTORY_KEY = 'ftr.agent.history';

function loadHistory(): SessionSnapshot[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHistory(items: SessionSnapshot[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
  } catch {
    /* storage unavailable */
  }
}

function folderLabel(workspace: string) {
  const drive = workspace.match(/^([A-Za-z]:)[\\/]/)?.[1];
  const parts = workspace.split(/[\\/]/).filter(Boolean);
  const name = parts[parts.length - 1] ?? workspace;
  return drive ? `${drive} · ${name}` : name;
}

export function AgentPage() {
  const [params] = useSearchParams();
  const { data: models } = usePoll<ModelsResponse>('/api/models', 60000);
  const session = useAgentSession();
  const { push } = useToast();
  const [model, setModel] = useState(params.get('model') ?? 'deepseek-v4.1-flash');
  const [text, setText] = useState('');
  const [sessionMenuOpen, setSessionMenuOpen] = useState(false);
  const [canvas, setCanvas] = useState(true);
  const threadRef = useRef<HTMLDivElement>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<SessionSnapshot[]>(() => loadHistory());
  const [flowPair, setFlowPair] = useState(() => localStorage.getItem('ftr.agent.flowPair') || 'BTCUSDT');
  const [flow, setFlow] = useState<MarketData | null>(null);
  const [flowBusy, setFlowBusy] = useState(false);

  const attachFlow = async () => {
    setFlowBusy(true);
    try {
      const data = await fetchOrderFlow(flowPair);
      setFlow(data);
      push(`Order flow attached · ${data.pair} (${data.provider})`);
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not load order flow', 'error');
    } finally {
      setFlowBusy(false);
    }
  };

  const modelOptions = useMemo(
    () => (models?.models ?? []).map((m) => ({ id: m.id, name: m.name, provider: m.provider, context: m.context })),
    [models],
  );

  const groups = useMemo(() => {
    const out: { key: string; user?: AgentTurn; tools: AgentTurn[]; notes: AgentTurn[] }[] = [];
    for (const turn of session.turns) {
      if (turn.role === 'user') {
        out.push({ key: turn.id, user: turn, tools: [], notes: [] });
        continue;
      }
      if (out.length === 0) out.push({ key: `intro-${turn.id}`, tools: [], notes: [] });
      const group = out[out.length - 1];
      if (turn.role === 'tool') group.tools.push(turn);
      else group.notes.push(turn);
    }
    return out;
  }, [session.turns]);

  useEffect(() => {
    const next = params.get('model');
    if (next) setModel(next);
  }, [params]);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' });
  }, [session.turns, session.sending]);

  const submit = (payload: { message: string; files: PromptFile[]; flags: PromptFlags }) => {
    setText('');
    const message = flow ? buildFlowContext(flow, payload.message) : payload.message;
    void session.run({ ...payload, message, model });
    setFlow(null);
  };

  const hasUserTurn = session.turns.some((turn) => turn.role === 'user');

  const reset = () => {
    if (hasUserTurn) {
      const next: SessionSnapshot[] = [
        { id: `${Date.now()}`, at: Date.now(), model, turns: session.turns },
        ...history,
      ].slice(0, 20);
      setHistory(next);
      saveHistory(next);
    }
    session.reset();
    setText('');
  };

  return (
    <div className="page page-fixed agent-page">
      {session.error && (
        <div className="note" style={{ borderColor: '#4a1a12', background: 'var(--danger-wash)', color: '#ff6a4d' }}>{session.error}</div>
      )}

      <div className="agent-layout">
        <div className="agent-shell">
          <div className="agent-shell-body aic-stage">
            <div className="agent-flowbar">
              <span className="agent-flow-label"><Activity size={11} /> Trading context</span>
              <select
                className="select agent-flow-select"
                value={flowPair}
                aria-label="Trading pair"
                onChange={(e) => {
                  setFlowPair(e.target.value);
                  localStorage.setItem('ftr.agent.flowPair', e.target.value);
                  setFlow(null);
                }}
              >
                {TRADING_PAIRS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
              <button className="btn btn-xs btn-soft" type="button" onClick={() => void attachFlow()} disabled={flowBusy}>
                {flowBusy ? <Spinner size="sm" /> : <LineChart size={11} />}
                {flow ? 'Refresh flow' : 'Attach order flow'}
              </button>
              {flow && (
                <>
                  <span className="pill success" title={flow.notice}>
                    attached · {flow.pair} · {fmtPrice(flow.price, priceDigits(flow.price))}
                  </span>
                  <button className="btn btn-xs" type="button" onClick={() => setFlow(null)}>Remove</button>
                </>
              )}
            </div>
            <AiComposer
              value={text}
              onChange={setText}
              onSend={(payload) => submit(payload)}
              isLoading={session.sending}
              placeholder="Ask the agent to read, edit or explain this repo..."
              models={modelOptions}
              model={model}
              onModelChange={setModel}
              textareaRef={promptRef}
              boxRef={boxRef}
              scrollRef={threadRef}
              empty={!hasUserTurn}
              suggestions={SUGGESTIONS}
              onSuggestion={(prompt) => {
                setText(prompt);
                promptRef.current?.focus();
              }}
              tools={session.toolInfo?.tools.length ?? 0}
              canvas={canvas}
              onMenu={() => setSessionMenuOpen(true)}
              onOpenFolder={
                session.toolInfo
                  ? () => {
                      void session.chooseFolder().then((res) => {
                        if (!res) return;
                        if (res.ok && res.info) push(`Agent folder: ${res.info.workspace}`);
                        else if (!res.canceled && res.error) push(res.error);
                      });
                    }
                  : undefined
              }
              footer={
                session.toolInfo ? (
                  <span title={session.toolInfo.workspace}><Wrench size={10} /> {folderLabel(session.toolInfo.workspace)}</span>
                ) : (
                  <>Web mode — open the desktop app to let the agent touch files and run commands.</>
                )
              }
            >
              {groups.map((group, index) => {
                const isLast = index === groups.length - 1;
                const pending = session.sending && isLast && group.notes.length === 0;
                return (
                  <div className="run" key={group.key}>
                    {group.user && (
                      <div className="msg user">
                        <div className="msg-avatar">{initials('OP')}</div>
                        <div className="msg-body">
                          <div className="msg-bubble">{group.user.content}</div>
                          {group.user.files && group.user.files.length > 0 && (
                            <div className="msg-meta">
                              <span>{group.user.files.length} file{group.user.files.length === 1 ? '' : 's'}: {group.user.files.join(', ')}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {pending ? (
                      <AgentThinking elapsed={session.elapsed} tools={group.tools.length} />
                    ) : group.notes.length > 0 || group.tools.length > 0 ? (
                      <AgentResponse notes={group.notes} tools={group.tools} />
                    ) : null}
                  </div>
                );
              })}
            </AiComposer>
          </div>
        </div>
      </div>

      <Modal
        open={Boolean(session.pendingApproval)}
        title="Approve tool action"
        description="The agent wants to change your workspace."
        onClose={() => session.settleApproval(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => session.settleApproval(false)}>Deny</button>
            <button type="button" className="btn btn-primary" onClick={() => session.settleApproval(true)}>Allow</button>
          </>
        }
      >
        {session.pendingApproval && (
          <div>
            <div className="approval-head">
              {session.pendingApproval.name === 'run_command' ? <Terminal size={13} /> : <FileText size={13} />}
              <span className="mono">{session.pendingApproval.name}</span>
            </div>
            <pre className="approval-body">
              {session.pendingApproval.name === 'run_command'
                ? String(session.pendingApproval.args.command ?? '')
                : `${String(session.pendingApproval.args.path ?? '')}\n\n${String(session.pendingApproval.args.content ?? '').slice(0, 1200)}`}
            </pre>
          </div>
        )}
      </Modal>

      <Modal
        open={sessionMenuOpen}
        title="Session"
        description="Tools, context and transcript controls"
        onClose={() => setSessionMenuOpen(false)}
      >
        <div className="session-menu">
          <div className="session-row">
            <div>
              <b>Canvas mode</b>
              <span>Let the agent write files and run commands, with approval.</span>
            </div>
            <Switch checked={canvas} onChange={setCanvas} label="Canvas mode" />
          </div>
          <button
            type="button"
            className="session-action"
            onClick={() => {
              reset();
              setSessionMenuOpen(false);
            }}
          >
            <Plus size={12} /> New session
          </button>
          <button
            type="button"
            className="session-action"
            onClick={() => {
              setSessionMenuOpen(false);
              setHistoryOpen(true);
            }}
          >
            <History size={12} /> Show session history
          </button>
        </div>
      </Modal>

      <Modal
        open={historyOpen}
        title="Session history"
        description="Transcripts archived in this browser"
        onClose={() => setHistoryOpen(false)}
      >
        {history.length === 0 ? (
          <div className="note">No archived sessions yet. Starting a new session archives the current transcript here.</div>
        ) : (
          <div className="hist-list">
            {history.map((entry) => {
              const prompts = entry.turns.filter((t) => t.role === 'user');
              return (
                <button
                  type="button"
                  className="hist-item"
                  key={entry.id}
                  onClick={() => {
                    session.loadTurns(entry.turns);
                    setHistoryOpen(false);
                  }}
                >
                  <div className="hist-main">
                    <b>{prompts[0]?.content.slice(0, 90) ?? 'Empty session'}</b>
                    <span>{new Date(entry.at).toLocaleString()} · {prompts.length} prompt{prompts.length === 1 ? '' : 's'} · {entry.model}</span>
                  </div>
                  <History size={12} />
                </button>
              );
            })}
          </div>
        )}
      </Modal>

    </div>
  );
}
