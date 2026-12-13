import type { ToolName } from './desktop';

export interface ToolCall {
  name: ToolName;
  args: Record<string, unknown>;
}

export const TOOL_HELP: Record<ToolName, { label: string; syntax: string; mutates: boolean; hint: string }> = {
  read_file: { label: 'Read file', syntax: 'read_file {"path":"src/App.tsx"}', mutates: false, hint: 'Return the text of one file inside the workspace.' },
  list_dir: { label: 'List directory', syntax: 'list_dir {"path":"src"}', mutates: false, hint: 'List files and folders.' },
  search: { label: 'Search code', syntax: 'search {"query":"route","path":"."}', mutates: false, hint: 'Case-insensitive text search across the workspace.' },
  write_file: { label: 'Write file', syntax: 'write_file {"path":"src/new.ts","content":"..."}', mutates: true, hint: 'Create or overwrite a file (needs approval).' },
  run_command: { label: 'Run command', syntax: 'run_command {"command":"npm test"}', mutates: true, hint: 'Run a shell command in the workspace (needs approval).' },
};

export const TOOL_NAMES = Object.keys(TOOL_HELP) as ToolName[];

export function toolProtocolPrompt(workspace: string, allowed: ToolName[]): string {
  const lines = allowed.map((name) => `- ${name}: ${TOOL_HELP[name].syntax} — ${TOOL_HELP[name].hint}`);
  return [
    'You are an agent running inside a desktop app with access to the user\'s workspace.',
    `Workspace root: ${workspace}`,
    'To act, reply with exactly one fenced block and nothing else:',
    '```tool',
    '{"name":"read_file","args":{"path":"README.md"}}',
    '```',
    'Available tools:',
    ...lines,
    'Rules:',
    '- Use a tool only when you need real file or command output; otherwise answer normally.',
    '- Paths are relative to the workspace root and cannot leave it.',
    '- Mutating tools (write_file, run_command) require user approval and may be denied.',
    '- After a tool result is returned, continue the task or give the final answer.',
  ].join('\n');
}

const FENCE = /```(?:tool|agent-tool|json)\s*([\s\S]*?)```/gi;

export function parseToolCalls(text: string): ToolCall[] {
  const calls: ToolCall[] = [];
  for (const match of text.matchAll(FENCE)) {
    const body = (match[1] || '').trim();
    if (!body.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(body) as { name?: string; tool?: string; args?: unknown; arguments?: unknown };
      const name = (parsed.name || parsed.tool || '') as ToolName;
      if (!TOOL_NAMES.includes(name)) continue;
      const rawArgs = parsed.args ?? parsed.arguments ?? {};
      const args = typeof rawArgs === 'string' ? JSON.parse(rawArgs) : rawArgs;
      if (args && typeof args === 'object') calls.push({ name, args: args as Record<string, unknown> });
    } catch {
      /* not a tool block */
    }
  }
  return calls;
}

export function stripToolBlocks(text: string): string {
  return text.replace(FENCE, '').trim();
}

export interface SlashCall {
  call: ToolCall;
  preview: string;
}

/** `/read src/App.tsx`, `/search route`, `/run npm test`, `/write path :: content`, `/ls src` */
export function parseSlash(input: string): SlashCall | null {
  const trimmed = input.trim();
  if (!trimmed.startsWith('/')) return null;
  const firstLine = trimmed.split('\n')[0];
  const [head] = firstLine.slice(1).split(/\s+/);
  const command = (head || '').toLowerCase();
  const remainder = trimmed.slice(1 + head.length).trim();
  const newlineBody = trimmed.split('\n').slice(1).join('\n');

  if (command === 'read' && remainder) {
    return { call: { name: 'read_file', args: { path: remainder } }, preview: `read ${remainder}` };
  }
  if (command === 'ls' || command === 'list') {
    return { call: { name: 'list_dir', args: { path: remainder || '.' } }, preview: `ls ${remainder || '.'}` };
  }
  if (command === 'search' && remainder) {
    return { call: { name: 'search', args: { query: remainder } }, preview: `search ${remainder}` };
  }
  if (command === 'run' && remainder) {
    return { call: { name: 'run_command', args: { command: remainder } }, preview: `$ ${remainder}` };
  }
  if (command === 'write' && remainder) {
    const splitAt = remainder.indexOf('::');
    if (splitAt > 0) {
      const path = remainder.slice(0, splitAt).trim();
      const content = remainder.slice(splitAt + 2).replace(/^\s*\n?/, '');
      return { call: { name: 'write_file', args: { path, content } }, preview: `write ${path}` };
    }
    const [path, ...body] = remainder.split('\n');
    const content = [body.join('\n'), newlineBody].filter(Boolean).join('\n');
    if (path.trim() && content.trim()) {
      return { call: { name: 'write_file', args: { path: path.trim(), content } }, preview: `write ${path.trim()}` };
    }
  }
  return null;
}

export function summariseArgs(call: ToolCall): string {
  const { path, query, command } = call.args as { path?: string; query?: string; command?: string };
  if (call.name === 'run_command') return command ?? '';
  if (call.name === 'search') return query ?? '';
  return path ?? '';
}

export function formatToolResult(name: ToolName, result: unknown): string {
  try {
    return JSON.stringify(result, null, 2).slice(0, 12_000);
  } catch {
    return `${name} finished`;
  }
}

export function toolOutputPreview(result: unknown): string {
  if (!result || typeof result !== 'object') return String(result ?? '');
  const r = result as Record<string, unknown>;
  if (typeof r.content === 'string') return r.content;
  if (Array.isArray(r.matches)) {
    return (r.matches as { path: string; line: number; text: string }[])
      .slice(0, 12)
      .map((m) => `${m.path}:${m.line}: ${m.text}`)
      .join('\n');
  }
  if (Array.isArray(r.entries)) {
    return (r.entries as { name: string; type: string; size: number }[])
      .map((e) => (e.type === 'dir' ? `${e.name}/` : `${e.name}  ${e.size}b`))
      .join('\n');
  }
  if (typeof r.stdout === 'string' || typeof r.stderr === 'string') {
    return [String(r.stdout || '').trim(), String(r.stderr || '').trim()].filter(Boolean).join('\n');
  }
  if (typeof r.path === 'string') return r.created ? `created ${r.path} (${r.bytes} bytes)` : `wrote ${r.path} (${r.bytes} bytes)`;
  return JSON.stringify(result, null, 2);
}
