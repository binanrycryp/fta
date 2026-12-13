import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';
import {
  formatToolResult,
  parseSlash,
  parseToolCalls,
  stripToolBlocks,
  summariseArgs,
  toolOutputPreview,
  toolProtocolPrompt,
  TOOL_NAMES,
  type SlashCall,
  type ToolCall,
} from './agent';
import { desktop, type ToolInfo, type ToolName } from './desktop';
import type { PlaygroundResponse } from './types';

export interface PromptFile {
  id: string;
  name: string;
  size: number;
  type: string;
  text?: string;
  dataUrl?: string;
}

export interface PromptFlags {
  search: boolean;
  think: boolean;
  canvas: boolean;
}

export interface ToolState {
  name: ToolName;
  args: Record<string, unknown>;
  status: 'running' | 'ok' | 'error' | 'denied';
  output: string;
  durationMs?: number;
}

export interface AgentTurn {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  meta?: {
    account: string;
    model: string;
    latencyMs: number;
    tokens: number;
  };
  files?: string[];
  tool?: ToolState;
}

export interface SendPayload {
  message: string;
  files: PromptFile[];
  flags: PromptFlags;
  model: string;
}

const MAX_STEPS = 6;

let uid = 0;
const nextId = () => `${Date.now()}-${(uid += 1)}`;

function fileContext(files: PromptFile[]): string {
  return files
    .map((file) => {
      if (file.text) return `[attached: ${file.name} — ${file.size} bytes]\n${file.text}\n[/attached]`;
      return `[attached image: ${file.name} — ${file.size} bytes]`;
    })
    .join('\n\n');
}

export function useAgentSession() {
  const [turns, setTurns] = useState<AgentTurn[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [toolInfo, setToolInfo] = useState<ToolInfo | null>(null);
  const [pendingApproval, setPendingApproval] = useState<ToolCall | null>(null);
  const [allowCommands, setAllowCommands] = useState(true);
  const approvalRef = useRef<((ok: boolean) => void) | null>(null);
  const turnsRef = useRef(turns);
  turnsRef.current = turns;

  useEffect(() => {
    const desk = desktop();
    if (!desk) return;
    desk.info().then(setToolInfo).catch(() => setToolInfo(null));
  }, []);

  useEffect(() => {
    if (!sending) return;
    const startedAt = Date.now();
    setElapsed(0);
    const timer = window.setInterval(() => setElapsed((Date.now() - startedAt) / 1000), 100);
    return () => window.clearInterval(timer);
  }, [sending]);

  const askApproval = useCallback((call: ToolCall) => {
    return new Promise<boolean>((resolve) => {
      approvalRef.current = resolve;
      setPendingApproval(call);
    });
  }, []);

  const settleApproval = useCallback((ok: boolean) => {
    const resolve = approvalRef.current;
    approvalRef.current = null;
    setPendingApproval(null);
    resolve?.(ok);
  }, []);

  const pushTurn = useCallback((turn: AgentTurn) => {
    setTurns((prev) => [...prev, turn]);
  }, []);

  const updateTurn = useCallback((id: string, patch: Partial<AgentTurn>) => {
    setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }, []);

  const callModel = useCallback(async (model: string, prompt: string): Promise<PlaygroundResponse> => {
    return api.post<PlaygroundResponse>('/api/playground', { model, prompt });
  }, []);

  const assistantMeta = (res: PlaygroundResponse) => ({
    account: res.account.label,
    model: res.model,
    latencyMs: res.latencyMs,
    tokens: res.usage.totalTokens,
  });

  const runTool = useCallback(
    async (call: ToolCall, options: { needsApproval: boolean; via: 'agent' | 'slash'; slashOpen?: boolean }) => {
      const turnId = nextId();
      pushTurn({ id: turnId, role: 'tool', content: summariseArgs(call), tool: { name: call.name, args: call.args, status: 'running', output: '' } });
      const started = Date.now();
      const desk = desktop();
      if (!desk) {
        updateTurn(turnId, {
          tool: { name: call.name, args: call.args, status: 'error', output: 'Local tools need the desktop app.' },
        });
        return { ok: false, output: 'Local tools need the desktop app.' };
      }

      const writes = call.name === 'write_file' || call.name === 'run_command';
      if (writes && !options.slashOpen) {
        const approved = await askApproval(call);
        if (!approved) {
          updateTurn(turnId, {
            tool: { name: call.name, args: call.args, status: 'denied', output: 'Denied by the operator.', durationMs: Date.now() - started },
          });
          return { ok: false, output: 'The user denied this action.' };
        }
      }

      const res = await desk.tool(call.name, call.args);
      const durationMs = Date.now() - started;
      const output = res.ok ? toolOutputPreview(res.result) : res.error || 'Tool failed';
      updateTurn(turnId, {
        tool: { name: call.name, args: call.args, status: res.ok ? 'ok' : 'error', output, durationMs },
      });
      return { ok: res.ok, output: res.ok ? formatToolResult(call.name, res.result) : output };
    },
    [askApproval, pushTurn, updateTurn],
  );

  const runSlash = useCallback(
    async (slash: SlashCall) => {
      pushTurn({ id: nextId(), role: 'user', content: `/${slash.preview}` });
      setSending(true);
      try {
        await runTool(slash.call, { needsApproval: false, via: 'slash', slashOpen: true });
      } finally {
        setSending(false);
      }
    },
    [pushTurn, runTool],
  );

  const run = useCallback(
    async ({ message, files, flags, model }: SendPayload) => {
      const text = message.trim();
      if ((!text && files.length === 0) || sending) return;

      const slash = text && files.length === 0 ? parseSlash(text) : null;
      if (slash) {
        await runSlash(slash);
        return;
      }

      const desk = desktop();
      const enabled: ToolName[] = desk
        ? ['read_file', 'list_dir', 'search', ...(flags.canvas ? (allowCommands ? (['write_file', 'run_command'] as ToolName[]) : (['write_file'] as ToolName[])) : [])]
        : [];

      pushTurn({
        id: nextId(),
        role: 'user',
        content: text || '(attached files)',
        files: files.map((f) => f.name),
      });
      setSending(true);
      setError(null);

      const attachments = fileContext(files);
      const directContext = [
        '[agent session]',
        `workspace: ${toolInfo?.workspace ?? 'unknown'}`,
        `tools: ${enabled.length ? enabled.join(', ') : 'none'}`,
        `mode: ${flags.search ? 'search ' : ''}${flags.think ? 'think ' : ''}${flags.canvas ? 'canvas' : 'chat'}`,
        '---',
        '',
      ].join('\n');

      const history = turnsRef.current
        .filter((t) => t.role !== 'tool' && t.id !== 'welcome')
        .slice(-8)
        .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.content.slice(0, 2000)}`)
        .join('\n');

      let transcript = '';
      try {
        if (!desk || enabled.length === 0) {
          const res = await callModel(model, `${directContext}${history ? `${history}\n\n` : ''}${text}${attachments ? `\n\n${attachments}` : ''}`);
          pushTurn({ id: res.id, role: 'assistant', content: res.content, meta: assistantMeta(res) });
          return;
        }

        const protocol = toolProtocolPrompt(toolInfo?.workspace ?? 'workspace', enabled);
        for (let step = 0; step < MAX_STEPS; step += 1) {
          const prompt = [
            protocol,
            history ? `Conversation so far:\n${history}` : '',
            transcript ? `Tool work so far:\n${transcript}` : '',
            `User task: ${text}`,
            attachments,
          ]
            .filter(Boolean)
            .join('\n\n');

          const res = await callModel(model, prompt);
          const calls = parseToolCalls(res.content);
          const prose = stripToolBlocks(res.content);

          if (calls.length === 0) {
            pushTurn({ id: res.id, role: 'assistant', content: res.content.trim() || '(empty reply)', meta: assistantMeta(res) });
            return;
          }

          if (prose) pushTurn({ id: `${res.id}-note`, role: 'assistant', content: prose, meta: assistantMeta(res) });

          for (const call of calls) {
            const mutates = call.name === 'write_file' || call.name === 'run_command';
            if (mutates && !flags.canvas) {
              transcript += `\n[tool ${call.name}] blocked — Canvas mode is off. Ask the user to enable Canvas to allow writes or commands.\n`;
              pushTurn({
                id: nextId(),
                role: 'tool',
                content: summariseArgs(call),
                tool: { name: call.name, args: call.args, status: 'denied', output: 'Canvas mode is off — writes and commands are blocked.' },
              });
              continue;
            }
            if (call.name === 'run_command' && !allowCommands) {
              transcript += '\n[tool run_command] blocked — commands are disabled in capabilities.\n';
              pushTurn({
                id: nextId(),
                role: 'tool',
                content: summariseArgs(call),
                tool: { name: call.name, args: call.args, status: 'denied', output: 'Commands are disabled in Agent capabilities.' },
              });
              continue;
            }
            const result = await runTool(call, { needsApproval: mutates, via: 'agent' });
            transcript += `\n[tool ${call.name} ${summariseArgs(call)}]\n${result.output.slice(0, 6000)}\n`;
            if (!result.ok) transcript += '(the tool did not succeed — adapt or stop)\n';
          }
        }

        pushTurn({
          id: nextId(),
          role: 'assistant',
          content: `Stopped after ${MAX_STEPS} tool steps. Ask me to continue, or check the tool output above.`,
        });
      } catch (err) {
        const messageText = err instanceof ApiError ? err.message : 'The pool could not complete this run.';
        setError(messageText);
        pushTurn({ id: nextId(), role: 'assistant', content: `Run failed: ${messageText}` });
      } finally {
        setSending(false);
      }
    },
    [allowCommands, callModel, pushTurn, runSlash, runTool, sending, toolInfo],
  );

  const reset = useCallback(() => {
    setTurns([]);
    setError(null);
    setPendingApproval(null);
    approvalRef.current = null;
  }, []);

  const chooseFolder = useCallback(async () => {
    const desk = desktop();
    if (!desk?.chooseWorkspace) return null;
    const picked = await desk.chooseWorkspace();
    if (picked.ok && picked.info) setToolInfo(picked.info);
    return picked;
  }, []);

  const loadTurns = useCallback((next: AgentTurn[]) => {
    setTurns(next);
    setError(null);
  }, []);

  return {
    turns,
    sending,
    error,
    elapsed,
    toolInfo,
    tools: TOOL_NAMES,
    allowCommands,
    setAllowCommands,
    pendingApproval,
    settleApproval,
    run,
    reset,
    loadTurns,
    chooseFolder,
  };
}
