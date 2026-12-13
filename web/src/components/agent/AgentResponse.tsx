import { useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  Copy,
  FileText,
  FolderOpen,
  Search,
  Terminal,
  Wrench,
} from 'lucide-react';
import type { AgentTurn } from '../../lib/useAgentSession';
import { summariseArgs } from '../../lib/agent';
import aiRespon from '../../img/ai-respon-160.png';
import type { ToolName } from '../../lib/desktop';
import { DiffBlock, InlineMarkdown, isDiff } from './markdown';

const TOOL_ICONS: Record<ToolName, typeof FileText> = {
  read_file: FileText,
  write_file: FileText,
  list_dir: FolderOpen,
  search: Search,
  run_command: Terminal,
};

function toolLabel(turn: AgentTurn): string {
  if (!turn.tool) return '';
  if (turn.tool.name === 'run_command') return 'Run command';
  if (turn.tool.name === 'read_file') return 'Read file';
  if (turn.tool.name === 'write_file') return 'Write file';
  if (turn.tool.name === 'list_dir') return 'List directory';
  return 'Search';
}

function statusLabel(status: string) {
  return status === 'ok' ? 'done' : status === 'running' ? 'running' : status === 'denied' ? 'denied' : 'failed';
}

export interface AgentResponseProps {
  notes: AgentTurn[];
  tools: AgentTurn[];
}

export function AgentResponse({ notes, tools }: AgentResponseProps) {
  const [open, setOpen] = useState(false);
  const [expandedTool, setExpandedTool] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [at] = useState(() => Date.now());
  const stamp = new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const final = notes[notes.length - 1];
  const meta = final?.meta;

  const totalMs = useMemo(
    () => tools.reduce((sum, t) => sum + (t.tool?.durationMs ?? 0), 0),
    [tools],
  );

  const summary = tools.length === 1 ? '1 tool call' : `${tools.length} tool calls`;

  const copy = async () => {
    const text = notes.map((n) => n.content).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="resp">
      <div className="resp-card">
        <div className="resp-head">
          <span className="resp-avatar" aria-hidden="true"><img src={aiRespon} alt="" /></span>
          <span className="resp-author">Agent</span>
          <span className="resp-time">{stamp}</span>
          {meta && (
            <>
              <span className="resp-dot" aria-hidden="true" />
              <span className="resp-meta">{meta.account}</span>
              <span className="resp-dot" aria-hidden="true" />
              <span className="resp-meta">{meta.latencyMs}ms · {meta.tokens} tok</span>
            </>
          )}
          <span className="resp-model mono">{meta?.model ?? ''}</span>
        </div>

        {tools.length > 0 && (
          <div className="trace">
            <button type="button" className={`trace-head ${open ? 'open' : ''}`} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
              <ChevronRight size={12} className="trace-chevron" />
              <Wrench size={11} />
              <span className="trace-title">{summary}</span>
              <span className="trace-dur">{totalMs > 0 ? `${(totalMs / 1000).toFixed(1)}s` : ''}</span>
              <span className="trace-hint">{open ? 'hide' : 'show'}</span>
            </button>

            {open && (
              <div className="trace-list">
                {tools.map((turn) => {
                  const tool = turn.tool;
                  if (!tool) return null;
                  const Icon = TOOL_ICONS[tool.name] ?? Wrench;
                  const expanded = expandedTool === turn.id;
                  return (
                    <div key={turn.id} className="trace-step">
                      <button
                        type="button"
                        className={`trace-tool ${expanded ? 'expanded' : ''}`}
                        onClick={() => setExpandedTool(expanded ? null : turn.id)}
                      >
                        <span className="trace-tool-icon"><Icon size={10} /></span>
                        <span className="trace-tool-name">{toolLabel(turn)}</span>
                        <span className="trace-tool-args">{summariseArgs({ name: tool.name, args: tool.args })}</span>
                        {tool.durationMs !== undefined && <span className="trace-tool-dur">{tool.durationMs}ms</span>}
                        <span className={`trace-status ${tool.status}`}>{statusLabel(tool.status)}</span>
                        <ChevronRight size={11} className={`trace-tool-chev ${expanded ? 'open' : ''}`} />
                      </button>
                      {expanded && (
                        tool.status === 'running'
                          ? <div className="trace-pending"><span className="typing"><i /><i /><i /></span> working…</div>
                          : isDiff(tool.output)
                            ? <DiffBlock text={tool.output} />
                            : <pre className="trace-out">{tool.output || '(no output)'}</pre>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="resp-body">
          {notes.map((note) => (
            <InlineMarkdown key={note.id} text={note.content} />
          ))}
        </div>

        <div className="resp-foot">
          <button type="button" className="resp-action" onClick={() => void copy()}>
            {copied ? <Check size={11} /> : <Copy size={11} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          {final?.meta && <span className="resp-action-static">{final.meta.model}</span>}
        </div>
      </div>
    </div>
  );
}

export function AgentThinking({ elapsed, tools }: { elapsed: number; tools: number }) {
  const [at] = useState(() => Date.now());
  const stamp = new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const steps = [
    { label: 'Routing through the pool scheduler', done: elapsed > 0.4 },
    { label: 'Model is drafting the answer', done: elapsed > 0.9 },
    ...(tools > 0 ? [{ label: `${tools} local tool${tools === 1 ? '' : 's'} running`, done: false }] : []),
  ];
  return (
    <div className="resp thinking">
      <div className="resp-card">
        <div className="resp-head">
          <span className="resp-avatar thinking-avatar" aria-hidden="true"><img src={aiRespon} alt="" /></span>
          <span className="resp-author">Agent</span>
          <span className="resp-time">{stamp}</span>
          <span className="resp-meta"><span className="thinking-dot" aria-hidden="true" /> thinking · {elapsed.toFixed(1)}s</span>
        </div>
        <div className="thinking-steps">
          {steps.map((step, i) => (
            <div key={step.label} className={`thinking-step ${step.done ? 'done' : 'pending'}`}>
              <span className="thinking-node" aria-hidden="true" />
              <span>{step.label}</span>
              {i === steps.length - 1 && !step.done && <span className="typing"><i /><i /><i /></span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
