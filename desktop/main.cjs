'use strict';

/**
 * FTR Pool — desktop shell.
 *
 * Boots the Go gateway (:8080) and the Rust core (:8787) if they are not
 * already running, then hosts the built React console in a native window.
 *
 * Flags:
 *   --smoke   headless check: load the console, save a screenshot, exit 0/1
 */

const { app, BrowserWindow, Menu, dialog, shell, ipcMain, session } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PACKAGED = app.isPackaged;
// Packaged builds keep binaries and the console under resources/.
const RESOURCES = PACKAGED ? process.resourcesPath : ROOT;
// User data lives in %APPDATA%tr (or FTR_DATA_DIR) — never in the install folder.
const DATA_DIR = process.env.FTR_DATA_DIR || path.join(app.getPath('appData'), 'ftr');
const SMOKE = process.argv.includes('--smoke');
const ICON_CANDIDATES = [
  path.join(__dirname, 'build', 'icon.png'),
  path.join(ROOT, 'web', 'src', 'img', 'logo.png'),
];
const APP_ICON = ICON_CANDIDATES.find((p) => fs.existsSync(p)) || undefined;
const SMOKE_TOOLS = process.argv.includes('--smoke-tools');
const SMOKE_AGENT = process.argv.includes('--smoke-agent');
const SMOKE_WORKSPACE_ARG = process.argv.find((a) => a.startsWith('--smoke-workspace='));
function availableDrives() {
  if (process.platform !== 'win32') return ['/'];
  const drives = [];
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    const root = `${letter}:\\`;
    try {
      if (fs.existsSync(root)) drives.push(root);
    } catch {
      /* inaccessible drive */
    }
  }
  return drives;
}

function homedirSafe() {
  try {
    return os.homedir();
  } catch {
    return ROOT;
  }
}

function detectWorkspace() {
  const override = String(process.env.FREEBUFF_WORKSPACE || '').trim();
  if (override) {
    const resolved = path.resolve(override);
    if (fs.existsSync(resolved)) return resolved;
  }
  // Default to the signed-in user's own folder on their drive.
  const home = os.homedir();
  if (home && fs.existsSync(home)) return home;
  return ROOT;
}

let WORKSPACE = detectWorkspace();
const API_PORT = Number(process.env.PORT || 8080);
const CORE_PORT = Number(process.env.CORE_PORT || 8787);
const APP_URL = `http://127.0.0.1:${API_PORT}`;
const HEALTH_URL = `${APP_URL}/healthz`;
const LOG_DIR = path.join(DATA_DIR, 'logs');
const children = [];
let win = null;
let reusedServices = false;

function log(...args) {
  if (SMOKE) console.log('[freebuff]', ...args);
}


/* ------------------------------------------------------------ freebuff CLI token */
// The freebuff CLI (manicode) stores its login token in the OS keychain under the
// service "freebuff-cli" with the credentials file path as the account name.

function cliCredentialPaths() {
  const home = homedirSafe();
  const candidates = [
    path.join(home, '.config', 'manicode', 'credentials.json'),
    path.join(home, '.config', 'codebuff', 'credentials.json'),
    path.join(home, '.codebuff', 'credentials.json'),
  ];
  return candidates;
}

function readCliTokenFile() {
  for (const file of cliCredentialPaths()) {
    try {
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw);
      const entry = parsed.default || parsed;
      if (entry && typeof entry.authToken === 'string' && entry.authToken.trim()) {
        return { token: entry.authToken.trim(), source: 'CLI credentials file', account: entry.email, file };
      }
      if (entry && entry.tokenStore === 'keychain') return { keychain: true, account: entry.email, file };
    } catch {
      /* not present */
    }
  }
  return null;
}

function readWindowsKeychain(targets) {
  const ps = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -TypeDefinition @"',
    'using System;',
    'using System.Runtime.InteropServices;',
    'public class FBCred {',
    '  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]',
    '  public struct CREDENTIAL {',
    '    public int Flags; public int Type; public string TargetName; public string Comment;',
    '    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;',
    '    public int CredentialBlobSize; public IntPtr CredentialBlob;',
    '    public int Persist; public int AttributeCount; public IntPtr Attributes;',
    '    public string TargetAlias; public string UserName;',
    '  }',
    '  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]',
    '  public static extern bool CredReadW(string target, int type, int flags, out IntPtr cred);',
    '  [DllImport("advapi32.dll", SetLastError=true)]',
    '  public static extern void CredFree(IntPtr cred);',
    '}',
    '"@',
    '$targets = ($env:FB_CRED_TARGETS -split "`n") | Where-Object { $_ }',
    'foreach ($target in $targets) {',
    '  $ptr = [IntPtr]::Zero',
    '  if ([FBCred]::CredReadW($target, 1, 0, [ref]$ptr)) {',
    '    $c = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][FBCred+CREDENTIAL])',
    '    $bytes = New-Object byte[] $c.CredentialBlobSize',
    '    [Runtime.InteropServices.Marshal]::Copy($c.CredentialBlob, $bytes, 0, $c.CredentialBlobSize)',
    '    [FBCred]::CredFree($ptr)',
    '    $utf8 = [Text.Encoding]::UTF8.GetString($bytes).Trim([char]0)',
    '    $utf16 = [Text.Encoding]::Unicode.GetString($bytes).Trim([char]0)',
    '    $token = $utf8.Trim()',
    '    if (($token -notmatch "^[\x20-\x7E]+$") -or $token.Length -lt 8) { $token = $utf16.Trim() }',
    '    if ($token) { Write-Output $token; exit 0 }',
    '  }',
    '}',
    'exit 3',
  ].join('\n');
  const encoded = Buffer.from(ps, 'utf16le').toString('base64');
  const result = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    env: { ...process.env, FB_CRED_TARGETS: targets.join('\n') },
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
  });
  const token = String(result.stdout || '').trim();
  if (result.status === 0 && token) return token;
  return null;
}

function readKeychainToken(fileHint) {
  const credPath = fileHint || cliCredentialPaths()[0];
  if (process.platform === 'win32') {
    const targets = [
      `LegacyGeneric:target=freebuff-cli/${credPath}`,
      `freebuff-cli/${credPath}`,
      'freebuff-cli',
    ];
    return readWindowsKeychain(targets);
  }
  if (process.platform === 'darwin') {
    const res = spawnSync('security', ['find-generic-password', '-s', 'freebuff-cli', '-a', credPath, '-w'], { encoding: 'utf8', timeout: 8000 });
    return res.status === 0 ? String(res.stdout || '').trim() : null;
  }
  const res = spawnSync('secret-tool', ['lookup', 'service', 'freebuff-cli', 'account', credPath], { encoding: 'utf8', timeout: 8000 });
  return res.status === 0 ? String(res.stdout || '').trim() : null;
}

function detectCliAuth() {
  const info = readCliTokenFile();
  if (!info) return null;
  if (info.token) return { token: info.token, source: info.source, account: info.account };
  const token = readKeychainToken(info.file);
  if (token) return { token, source: 'CLI keychain', account: info.account };
  return null;
}

/* ------------------------------------------------------------------ agent tools */

const IGNORED_DIRS = new Set(['node_modules', '.git', 'target', 'dist', '.tmp', '.logs', '.next', 'build']);
const MAX_READ_BYTES = 200_000;
const MAX_WRITE_BYTES = 400_000;
const MAX_OUTPUT = 32_000;
const MAX_TIMEOUT_MS = 30_000;

function makeTools(root) {
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;

  const safe = (rel) => {
    const target = path.resolve(root, String(rel || '.'));
    if (target !== root && !target.startsWith(prefix)) {
      throw new Error(`Path is outside the workspace: ${rel}`);
    }
    return target;
  };

  const clip = (text) => {
    if (text.length <= MAX_OUTPUT) return { text, truncated: false };
    return { text: `${text.slice(0, MAX_OUTPUT)}\n… truncated (${text.length} bytes)` , truncated: true };
  };

  const isTextish = (file) => {
    try {
      const fd = fs.openSync(file, 'r');
      const buf = Buffer.alloc(512);
      const read = fs.readSync(fd, buf, 0, 512, 0);
      fs.closeSync(fd);
      for (let i = 0; i < read; i += 1) if (buf[i] === 0) return false;
      return true;
    } catch {
      return false;
    }
  };

  return {
    info() {
      return {
        workspace: root,
        drive: path.parse(root).root,
        drives: availableDrives(),
        home: os.homedir(),
        platform: process.platform,
        exists: fs.existsSync(root),
        tools: ['read_file', 'write_file', 'list_dir', 'search', 'run_command'],
      };
    },

    read_file({ path: rel, maxBytes = MAX_READ_BYTES }) {
      const file = safe(rel);
      const stat = fs.statSync(file);
      if (stat.isDirectory()) throw new Error(`${rel} is a directory — use list_dir`);
      if (!isTextish(file)) throw new Error(`${rel} looks binary; read_file only returns text`);
      const limit = Math.min(Number(maxBytes) || MAX_READ_BYTES, MAX_READ_BYTES);
      const content = fs.readFileSync(file, 'utf8');
      const clipped = content.slice(0, limit);
      return {
        path: path.relative(root, file) || path.basename(file),
        bytes: stat.size,
        content: clipped,
        truncated: content.length > clipped.length,
      };
    },

    write_file({ path: rel, content = '' }) {
      if (typeof content !== 'string') throw new Error('content must be a string');
      if (content.length > MAX_WRITE_BYTES) throw new Error(`content exceeds ${MAX_WRITE_BYTES} bytes`);
      const file = safe(rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const existed = fs.existsSync(file);
      fs.writeFileSync(file, content, 'utf8');
      return {
        path: path.relative(root, file) || path.basename(file),
        bytes: Buffer.byteLength(content, 'utf8'),
        created: !existed,
      };
    },

    list_dir({ path: rel = '.' }) {
      const dir = safe(rel);
      const entries = fs.readdirSync(dir, { withFileTypes: true })
        .filter((e) => !IGNORED_DIRS.has(e.name))
        .slice(0, 300)
        .map((e) => {
          const full = path.join(dir, e.name);
          let size = 0;
          try { size = e.isFile() ? fs.statSync(full).size : 0; } catch { /* ignore */ }
          return { name: e.name, type: e.isDirectory() ? 'dir' : 'file', size };
        })
        .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
      return { path: path.relative(root, dir) || '.', entries };
    },

    search({ query, path: rel = '.', limit = 60 }) {
      const needle = String(query || '').trim();
      if (!needle) throw new Error('query is required');
      const max = Math.min(Number(limit) || 60, 200);
      const matches = [];
      let scanned = 0;
      let truncated = false;

      const walk = (dir, depth) => {
        if (matches.length >= max || depth > 8 || truncated) return;
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const entry of entries) {
          if (matches.length >= max) return;
          if (IGNORED_DIRS.has(entry.name)) continue;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) { walk(full, depth + 1); continue; }
          if (!entry.isFile()) continue;
          let stat;
          try { stat = fs.statSync(full); } catch { continue; }
          if (stat.size > 512_000) continue;
          scanned += 1;
          let text;
          try { text = fs.readFileSync(full, 'utf8'); } catch { continue; }
          if (text.includes('\u0000')) continue;
          const lines = text.split(/\r?\n/);
          const lower = needle.toLowerCase();
          for (let i = 0; i < lines.length; i += 1) {
            const line = lines[i];
            if (line.toLowerCase().includes(lower)) {
              matches.push({ path: path.relative(root, full), line: i + 1, text: line.trim().slice(0, 240) });
              if (matches.length >= max) { truncated = true; return; }
            }
          }
        }
      };
      walk(safe(rel), 0);
      return { query: needle, matches, scanned, truncated };
    },

    run_command({ command, cwd = '.', timeoutMs = 20_000 }) {
      const cmd = String(command || '').trim();
      if (!cmd) throw new Error('command is required');
      const dir = safe(cwd);
      const timeout = Math.min(Math.max(Number(timeoutMs) || 20_000, 1_000), MAX_TIMEOUT_MS);
      const started = Date.now();
      const child = spawnSync(cmd, {
        cwd: dir,
        shell: true,
        timeout,
        encoding: 'utf8',
        windowsHide: true,
        maxBuffer: MAX_OUTPUT * 4,
        env: process.env,
      });
      const out = clip(child.stdout || '');
      const err = clip(child.stderr || '');
      return {
        command: cmd,
        cwd: path.relative(root, dir) || '.',
        code: child.status,
        timedOut: child.error ? child.error.code === 'ETIMEDOUT' : false,
        stdout: out.text,
        stderr: err.text,
        durationMs: Date.now() - started,
      };
    },
  };
}

let tools = makeTools(WORKSPACE);

function registerAgentIpc() {
  const allowed = new Set(['read_file', 'write_file', 'list_dir', 'search', 'run_command']);
  ipcMain.handle('freebuff:detect-token', async () => {
    const cli = detectCliAuth();
    if (cli) return { ok: true, token: cli.token, source: cli.source, account: cli.account };

    const fromEnv = [
      ['FREEBUFF_SESSION_TOKEN', process.env.FREEBUFF_SESSION_TOKEN],
      ['FREEBUFF_TOKEN', process.env.FREEBUFF_TOKEN],
      ['FREEBUFF_COOKIE', process.env.FREEBUFF_COOKIE],
    ];
    for (const [source, value] of fromEnv) {
      if (value && String(value).trim()) return { ok: true, token: String(value).trim(), source };
    }

    // Cookies captured by this app's own Electron session (if the user signed in).
    try {
      const jar = await session.defaultSession.cookies.get({ domain: '.freebuff.com' });
      const all = jar.length ? jar : await session.defaultSession.cookies.get({ domain: 'freebuff.com' });
      if (all.length) {
        const cookie = all.map((c) => `${c.name}=${c.value}`).join('; ');
        return { ok: true, token: cookie, source: 'Electron cookies' };
      }
    } catch {
      /* no cookie store available */
    }

    const files = [
      path.join(os.homedir(), '.freebuff', 'session.json'),
      path.join(os.homedir(), '.freebuff', 'token'),
      path.join(homedirSafe(), '.config', 'freebuff', 'token'),
      path.join(ROOT, 'data', 'freebuff-session.json'),
    ];
    for (const file of files) {
      try {
        const raw = fs.readFileSync(file, 'utf8').trim();
        if (!raw) continue;
        let token = raw;
        try {
          const parsed = JSON.parse(raw);
          token = parsed.token || parsed.sessionToken || parsed.cookie || parsed.session || '';
        } catch {
          /* plain text token */
        }
        if (token) return { ok: true, token: String(token).trim(), source: path.basename(file) };
      } catch {
        /* file not present */
      }
    }
    return { ok: false, error: 'No Freebuff CLI login found. Run `freebuff login` in a terminal, then try again.' };
  });

  ipcMain.handle('agent:info', () => tools.info());

  ipcMain.handle('agent:choose-workspace', async () => {
    const target = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showOpenDialog(target, {
      title: 'Open a folder for the agent',
      defaultPath: fs.existsSync(WORKSPACE) ? WORKSPACE : os.homedir(),
      buttonLabel: 'Use this folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true };
    const dir = path.resolve(picked.filePaths[0]);
    try {
      if (!fs.statSync(dir).isDirectory()) return { ok: false, error: 'That path is not a folder' };
    } catch {
      return { ok: false, error: 'That folder cannot be opened' };
    }
    WORKSPACE = dir;
    tools = makeTools(WORKSPACE);
    return { ok: true, info: tools.info() };
  });
  ipcMain.handle('agent:tool', async (_event, payload) => {
    try {
      const name = payload && payload.name;
      if (!allowed.has(name)) throw new Error(`Unknown tool: ${name}`);
      const result = tools[name](payload.args || {});
      return { ok: true, tool: name, result };
    } catch (err) {
      return { ok: false, tool: payload && payload.name, error: String(err.message || err) };
    }
  });
}

function binary(name) {
  const packagedExe = process.platform === 'win32' ? `${name}.exe` : name;
  const packagedPath = path.join(RESOURCES, 'bin', packagedExe);
  if (fs.existsSync(packagedPath)) return packagedPath;
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const candidates = [
    path.join(ROOT, 'bin', exe),
    path.join(ROOT, 'core', 'target', 'release', exe),
    path.join(ROOT, 'core', 'target', 'debug', exe),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function isUp(url, timeoutMs = 700) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

function streamTo(name) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const file = path.join(LOG_DIR, name);
  // Keep logs small: rotate at 5 MB, one backup generation.
  try {
    if (fs.statSync(file).size > 5 * 1024 * 1024) fs.renameSync(file, `${file}.1`);
  } catch {
    /* first run */
  }
  return fs.createWriteStream(file, { flags: 'a' });
}

function launch(bin, args, env, logName) {
  const out = streamTo(logName);
  const child = spawn(bin, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.pipe(out);
  child.stderr.pipe(out);
  child.on('error', (err) => log(`${path.basename(bin)} failed:`, err.message));
  child.on('exit', (code) => log(`${path.basename(bin)} exited (${code})`));
  children.push(child);
  return child;
}

async function boot() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const distIndex = path.join(RESOURCES, 'web', 'dist', 'index.html');
  if (!fs.existsSync(distIndex)) {
    throw new Error('The console build is missing (web/dist/index.html).\n\nBuild it with:\n  npm run build   # or: npm --prefix web run build');
  }

  if (await isUp(HEALTH_URL)) {
    reusedServices = true;
    log('reusing services already running on', APP_URL);
    return;
  }

  const coreBin = binary('freebuff-core');
  const apiBin = binary('freebuff-api');
  if (!coreBin || !apiBin) {
    const missing = [!coreBin && 'Rust core (core/target/{release,debug}/freebuff-core)', !apiBin && 'Go gateway (bin/freebuff-api)']
      .filter(Boolean)
      .join('\n• ');
    throw new Error(`Missing binaries:\n• ${missing}\n\nBuild them with:\n  cargo build --release --manifest-path core/Cargo.toml\n  cd api && go build -o ../bin/freebuff-api .`);
  }

  // Optional C++ order-flow engine (Trading workspace analytics).
  const flowBin = binary('orderflow');
  if (flowBin && !(await isUp('http://127.0.0.1:8790/healthz'))) {
    launch(flowBin, [], {}, 'orderflow.log');
  }

  if (!(await isUp(`http://127.0.0.1:${CORE_PORT}/healthz`))) {
    launch(coreBin, [], {
      DATA_FILE: path.join(DATA_DIR, 'core.json'),
      PORT: String(CORE_PORT),
      DEMO_MODE: process.env.DEMO_MODE || 'false',
    }, 'core.log');
  }
  if (!(await isUp(HEALTH_URL))) {
    launch(apiBin, [], {
      ADDR: `127.0.0.1:${API_PORT}`,
      PORT: String(API_PORT),
      CORE_URL: `http://127.0.0.1:${CORE_PORT}`,
      WEB_DIST: path.join(RESOURCES, 'web', 'dist'),
      USERS_FILE: path.join(DATA_DIR, 'users.json'),
    }, 'api.log');
  }

  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (await isUp(HEALTH_URL)) return;
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`The gateway did not answer on ${HEALTH_URL}. See desktop/.logs/api.log.`);
}

function shutdown() {
  for (const child of children) {
    if (!child.killed) child.kill();
  }
}

function buildMenu() {
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    {
      label: 'Session',
      submenu: [
        {
          label: 'New agent session',
          accelerator: 'CmdOrCtrl+N',
          click: () => {
            win?.webContents
              .executeJavaScript("document.querySelector('[aria-label=\"New session\"]')?.click();")
              .catch(() => {});
          },
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'API reference (docs/API.md)', click: () => shell.openPath(path.join(ROOT, 'docs', 'API.md')) },
        { label: `Gateway: ${APP_URL}`, enabled: false },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.setAppUserModelId('com.ftr.pool');

const GOT_LOCK = app.requestSingleInstanceLock();
if (!GOT_LOCK) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows().find((b) => !b.isDestroyed());
    if (w) {
      if (w.isMinimized()) w.restore();
      w.focus();
    }
  });
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: '#fafafa',
    title: 'FTR Pool',
    icon: APP_ICON,
    autoHideMenuBar: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  win.once('ready-to-show', () => {
    if (!SMOKE && !SMOKE_AGENT) win.show();
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1')) return { action: 'allow' };
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  await win.loadURL(APP_URL);
  return win;
}

async function smoke(win) {
  await new Promise((r) => setTimeout(r, 1800));
  const shot = await win.webContents.capturePage();
  const file = path.join(__dirname, '.smoke.png');
  fs.writeFileSync(file, shot.toPNG());
  const title = win.webContents.getTitle();
  const url = win.webContents.getURL();
  console.log(JSON.stringify({ ok: true, title, url, screenshot: file, reusedServices }, null, 2));
  app.exit(0);
}

function smokeWorkspace(dir) {
  WORKSPACE = path.resolve(dir);
  tools = makeTools(WORKSPACE);
  const out = { ok: false, workspace: tools.info().workspace };
  try {
    out.write = tools.write_file({ path: 'notes/hello.txt', content: 'hello from the picked folder' });
    out.read = tools.read_file({ path: 'notes/hello.txt' });
    out.list = tools.list_dir({ path: '.' });
    out.run = tools.run_command({ command: 'echo folder-ok' });
    out.escapeBlocked = (() => {
      try { tools.read_file({ path: '../outside.txt' }); return false; } catch { return true; }
    })();
    out.ok =
      out.write.created === true &&
      out.read.content.includes('picked folder') &&
      String(out.run.stdout).trim() === 'folder-ok' &&
      out.escapeBlocked;
  } catch (err) {
    out.error = String(err.message || err);
  }
  console.log(JSON.stringify({ smokeWorkspace: out }, null, 2));
  app.exit(out.ok ? 0 : 1);
}

function smokeTools() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freebuff-agent-'));
  const t = makeTools(dir);
  const out = { ok: false };
  try {
    out.write = t.write_file({
      path: 'src/hello.ts',
      content: ['export const greet = (n) => `hi ${n}`;', ''].join(String.fromCharCode(10)),
    });
    out.read = t.read_file({ path: 'src/hello.ts' });
    out.list = t.list_dir({ path: '.' });
    out.search = t.search({ query: 'greet', path: '.' });
    out.run = t.run_command({ command: 'node -e "console.log(2+2)"' });
    out.runEcho = t.run_command({ command: 'echo hi' });
    out.runVersion = t.run_command({ command: 'node -v' });
    out.escapeBlocked = (() => {
      try { t.read_file({ path: '../outside.txt' }); return false; } catch { return true; }
    })();
    out.ok =
      out.write.created === true &&
      out.read.content.includes('greet') &&
      out.search.matches.length > 0 &&
      String(out.run.stdout).trim() === '4' &&
      String(out.runEcho.stdout).trim() === 'hi' &&
      String(out.runVersion.stdout).trim().startsWith('v') &&
      out.run.code === 0 &&
      out.escapeBlocked;
  } catch (err) {
    out.error = String(err.message || err);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(JSON.stringify(out, null, 2));
  app.exit(out.ok ? 0 : 1);
}

async function smokeAgent(win) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const creds = JSON.stringify({
    email: process.env.DEMO_EMAIL || 'rememberbinary@free.com',
    password: process.env.DEMO_PASSWORD || 'rememberbinary',
  });
  const report = { ok: false };

  try {
    const loggedIn = await win.webContents.executeJavaScript(
      `(async () => {
        const res = await fetch('/api/auth/login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(${creds}),
        });
        const session = await res.json();
        if (!session.accessToken) return false;
        localStorage.setItem('freebuff.pool.session', JSON.stringify(session));
        return true;
      })()`,
    );
    report.loggedIn = loggedIn;
    await win.loadURL(`${APP_URL}/agent`);
    await sleep(1500);

    report.bridge = await win.webContents.executeJavaScript(
      `(async () => {
        const d = window.freebuffDesktop;
        if (!d) return { ok: false, error: 'bridge missing' };
        const info = await d.info();
        const read = await d.tool('list_dir', { path: '.' });
        const detect = await d.detectFreebuffToken();
        return { ok: true, workspace: info.workspace, drive: info.drive, drives: info.drives, tools: info.tools.length, readOk: read.ok, bytes: read.result && read.result.entries && read.result.entries.length, detectOk: detect.ok, detectSource: detect.source, detectToken: detect.token ? 'present' : 'missing' };
      })()`,
    );

    report.typed = await win.webContents.executeJavaScript(
      `(() => {
        const ta = document.querySelector('.aic-input');
        if (!ta) return 'no textarea';
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        setter.call(ta, '/run node -v');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`,
    );
    await sleep(250);
    await win.webContents.executeJavaScript("document.querySelector('.aic-send').click(); true");
    await sleep(1500);

    for (let i = 0; i < 40; i += 1) {
      report.toolOutput = await win.webContents.executeJavaScript(
        "document.querySelector('.trace-out')?.textContent || ''",
      );
      if (/v\d+\.\d+/.test(report.toolOutput)) break;
      await sleep(250);
    }

    report.footer = await win.webContents.executeJavaScript(
      "document.querySelector('.aic-foot')?.innerText || ''",
    );

    report.openFolder = await win.webContents.executeJavaScript(
      "!!Array.from(document.querySelectorAll('.aic-pill')).find((b) => b.textContent.includes('Open Folder'))",
    );

    report.trace = await win.webContents.executeJavaScript(
      `(async () => {
        const head = document.querySelector('.trace-head');
        if (!head) return { ok: false, error: 'no trace' };
        head.click();
        await new Promise((r) => setTimeout(r, 250));
        const tool = document.querySelector('.trace-tool');
        if (tool) { tool.click(); await new Promise((r) => setTimeout(r, 250)); }
        return {
          ok: true,
          summary: document.querySelector('.trace-title')?.textContent || '',
          rows: document.querySelectorAll('.trace-tool').length,
          status: document.querySelector('.trace-status')?.textContent || '',
          output: (document.querySelector('.trace-out')?.textContent || '').slice(0, 60),
        };
      })()`,
    );

    report.toolOutput = report.trace?.output || report.toolOutput || '';

    const shot = await win.webContents.capturePage();
    fs.writeFileSync(path.join(__dirname, '.smoke-agent.png'), shot.toPNG());
    report.ok =
      report.loggedIn === true &&
      report.bridge?.ok === true &&
      report.bridge?.readOk === true &&
      report.trace?.ok === true &&
      report.trace?.rows > 0 &&
      /v\d+\.\d+/.test(report.toolOutput || '');
  } catch (err) {
    report.error = String(err.message || err);
  }

  console.log(JSON.stringify({ smokeAgent: report }, null, 2));
  app.exit(report.ok ? 0 : 1);
}

let launcher = null;

function createLauncher() {
  launcher = new BrowserWindow({
    width: 460,
    height: 600,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    backgroundColor: '#000000',
    title: 'FTR Pool',
    icon: APP_ICON,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'launcher-preload.cjs'),
    },
  });
  launcher.loadFile(path.join(__dirname, 'launcher.html'));
  launcher.once('ready-to-show', () => launcher?.show());
  launcher.on('closed', () => { launcher = null; });
  return launcher;
}

function registerLauncherIpc() {
  ipcMain.handle('launcher:info', () => ({
    dataDir: DATA_DIR,
    logDir: LOG_DIR,
    version: app.getVersion(),
    packaged: PACKAGED,
  }));
  ipcMain.handle('launcher:open-data', async () => {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const result = await shell.openPath(DATA_DIR);
    return { ok: !result, error: result || undefined };
  });
  ipcMain.handle('launcher:quit', () => app.quit());
  ipcMain.handle('launcher:start', async () => {
    const send = (text, error = false) => {
      if (launcher && !launcher.isDestroyed()) launcher.webContents.send('launcher:status', { text, error });
    };
    try {
      send('Preparing data folder…');
      fs.mkdirSync(DATA_DIR, { recursive: true });
      send('Starting core, gateway and order-flow engine…');
      await boot();
      send('Opening FTR Pool…');
      await createWindow();
      if (launcher && !launcher.isDestroyed()) launcher.close();
      return { ok: true };
    } catch (err) {
      send(String(err.message || err), true);
      return { ok: false, error: String(err.message || err) };
    }
  });
}

app.whenReady().then(async () => {
  if (SMOKE_WORKSPACE_ARG) {
    smokeWorkspace(SMOKE_WORKSPACE_ARG.split('=').slice(1).join('='));
    return;
  }
  if (SMOKE_TOOLS) {
    smokeTools();
    return;
  }
  registerAgentIpc();
  registerLauncherIpc();
  buildMenu();

  if (process.argv.includes('--smoke-launcher')) {
    const l = createLauncher();
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const report = { ok: false, dataDir: DATA_DIR };
    try {
      await sleep(1500);
      report.launcherShown = !!l && !l.isDestroyed();
      report.dataDirShown = await l.webContents.executeJavaScript("document.getElementById('dataDir').textContent");
      await l.webContents.executeJavaScript("document.getElementById('start').click(); true");
      const deadline = Date.now() + 45000;
      while (Date.now() < deadline) {
        if (BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.webContents.getURL().includes(String(API_PORT)))) break;
        await sleep(300);
      }
      report.mainWindow = BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.webContents.getURL().includes(String(API_PORT)));
      report.gatewayUp = await isUp(HEALTH_URL);
      const coreFile = path.join(DATA_DIR, 'core.json');
      report.coreFile = fs.existsSync(coreFile);
      report.usersFile = fs.existsSync(path.join(DATA_DIR, 'users.json'));
      if (report.coreFile) {
        const st = JSON.parse(fs.readFileSync(coreFile, 'utf8'));
        report.accounts = (st.accounts || []).length;
        report.keys = (st.keys || []).length;
        report.demoMode = !!st.settings?.demoMode;
      }
      report.dataDirCreated = fs.existsSync(DATA_DIR);
      report.ok = report.launcherShown && report.mainWindow && report.gatewayUp && report.coreFile && report.accounts === 0 && report.demoMode === false;
    } catch (err) {
      report.error = String(err.message || err);
    }
    console.log(JSON.stringify({ smokeLauncher: report }, null, 2));
    app.exit(report.ok ? 0 : 1);
    return;
  }

  if (!SMOKE && !SMOKE_AGENT) {
    createLauncher();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createLauncher();
    });
    return;
  }

  try {
    await boot();
    const w = await createWindow();

    if (SMOKE_AGENT) {
      await smokeAgent(w);
      return;
    }

    if (SMOKE) {
      w.webContents.on('console-message', (_e, level, message) => {
        if (level >= 2) console.error('[console]', message);
      });
      await smoke(w);
      return;
    }

    app.on('activate', async () => {
      if (BrowserWindow.getAllWindows().length === 0) await createWindow();
    });
  } catch (err) {
    if (SMOKE) {
      console.error(JSON.stringify({ ok: false, error: String(err.message || err) }));
      app.exit(1);
      return;
    }
    dialog.showErrorBox('FTR Pool could not start', String(err.message || err));
    app.exit(1);
  }
});

app.on('window-all-closed', () => {
  shutdown();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', shutdown);
process.on('exit', shutdown);
