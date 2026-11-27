/**
 * Electron main process. Hosts the Mozaik runtime: every committed revision
 * starts a ripple run whose events stream to the renderer over IPC.
 */
import { app, BrowserWindow, ipcMain } from 'electron';
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runRipple, liveAvailable } from '../src/agents/ripple';
import type { RunMode } from '../src/agents/types';
import type { Terms } from '../src/engine';

const envPath = resolve(process.cwd(), '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const argOf = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
const captureScript = argOf('capture');
const captureOut = argOf('out') ?? 'docs/capture';
let win: BrowserWindow | null = null;
let active: { cancelled: boolean } | null = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, useContentSize: true, minWidth: 1240, minHeight: 780,
    title: 'GPU Infrastructure Finance Simulator', backgroundColor: '#121417', show: false,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(join(__dirname, '..', 'dist', 'index.html'));
  win.once('ready-to-show', () => win?.show());
  if (process.env.SIM_DEBUG) win.webContents.on('console-message', (e: any) => console.log('[renderer]', e.message ?? e));
}

ipcMain.handle('sim:liveAvailable', () => liveAvailable());

ipcMain.handle('sim:commit', async (e, req: { prevTerms: Terms; nextTerms: Terms; rev: number; label: string; mode: RunMode }) => {
  if (req.mode === 'live' && !liveAvailable().ok) return { error: liveAvailable().reason };
  // A new revision supersedes the previous run; its late events are dropped.
  if (active) active.cancelled = true;
  const signal = { cancelled: false };
  active = signal;
  runRipple({ ...req, signal, onMessage: (m) => { if (!signal.cancelled && !e.sender.isDestroyed()) e.sender.send('sim:message', m); } })
    .then((res) => {
      try {
        mkdirSync('replays', { recursive: true });
        writeFileSync(join('replays', `last-${req.mode}.json`), JSON.stringify(res.messages, null, 2));
      } catch { /* read-only cwd */ }
    })
    .catch((err) => console.error('[ripple]', err));
  return { ok: true };
});

ipcMain.on('sim:captureMode', (e) => { e.returnValue = !!captureScript; });
ipcMain.on('sim:captureOptions', (e) => { e.returnValue = { script: captureScript ?? null, out: captureOut }; });
ipcMain.handle('sim:captureFrame', async (_e, name: string) => {
  if (!win) return;
  const img = await win.webContents.capturePage();
  mkdirSync(resolve(captureOut), { recursive: true });
  writeFileSync(resolve(captureOut, `${name}.png`), img.toPNG());
});
ipcMain.on('sim:captureDone', () => { console.log(`capture complete → ${resolve(captureOut)}`); app.quit(); });

process.on('unhandledRejection', (r) => console.error('[agents] unhandled rejection:', r));
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
