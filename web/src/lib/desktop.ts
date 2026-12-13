export type ToolName = 'read_file' | 'write_file' | 'list_dir' | 'search' | 'run_command';

export interface ToolInfo {
  workspace: string;
  platform: string;
  exists: boolean;
  tools: ToolName[];
  drive?: string;
  drives?: string[];
  home?: string;
}

export interface ReadFileResult {
  path: string;
  bytes: number;
  content: string;
  truncated: boolean;
}

export interface WriteFileResult {
  path: string;
  bytes: number;
  created: boolean;
}

export interface ListDirResult {
  path: string;
  entries: { name: string; type: 'dir' | 'file'; size: number }[];
}

export interface SearchResult {
  query: string;
  matches: { path: string; line: number; text: string }[];
  scanned: number;
  truncated: boolean;
}

export interface RunCommandResult {
  command: string;
  cwd: string;
  code: number | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export type ToolResult = ReadFileResult | WriteFileResult | ListDirResult | SearchResult | RunCommandResult;

export interface ToolResponse {
  ok: boolean;
  tool?: ToolName;
  result?: ToolResult;
  error?: string;
}

interface DesktopApi {
  isDesktop: true;
  platform: string;
  versions: { electron: string; chrome: string; node: string };
  info: () => Promise<ToolInfo>;
  chooseWorkspace?: () => Promise<{ ok: boolean; canceled?: boolean; error?: string; info?: ToolInfo }>;
  detectFreebuffToken?: () => Promise<{ ok: boolean; token?: string; source?: string; account?: string; error?: string }>;
  tool: (name: ToolName, args: Record<string, unknown>) => Promise<ToolResponse>;
}

declare global {
  interface Window {
    freebuffDesktop?: DesktopApi;
  }
}

export function desktop(): DesktopApi | null {
  return typeof window !== 'undefined' && window.freebuffDesktop?.isDesktop ? window.freebuffDesktop : null;
}

export function isDesktop(): boolean {
  return Boolean(desktop());
}
