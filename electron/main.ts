import { app, BrowserWindow, ipcMain, dialog, protocol, net, nativeImage, shell } from 'electron'
import { join, dirname } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import fs from 'fs'
import { spawn, type ChildProcess } from 'child_process'
import {
  buildFfmpegArgs,
  buildFfmpegArgsSingleClip,
  shouldUseSingleClipFastPath,
  type ExportVideoPayload,
} from './export-video'

let activeExportProcess: ChildProcess | null = null
let exportCancelledByUser = false

async function getFfmpegBin(): Promise<string | null> {
  try {
    // Important: Electron main runs as ESM in this project, so `require()` is not available.
    // Dynamic import keeps this compatible with ESM and with packaged builds.
    const mod = (await import('ffmpeg-static')) as unknown as { default?: string | null } | string | null
    if (typeof mod === 'string') return mod
    return mod?.default ?? null
  } catch (e) {
    console.error('[Export] Could not load ffmpeg-static:', e)
    return null
  }
}

function parseFfmpegTimeSeconds(line: string): number | null {
  const m = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/)
  if (!m) return null
  const h = parseInt(m[1], 10)
  const min = parseInt(m[2], 10)
  const s = parseFloat(m[3])
  return h * 3600 + min * 60 + s
}

// Register privileged schemes
protocol.registerSchemesAsPrivileged([
  { 
    scheme: 'vibx-media', 
    privileges: { 
      stream: true, 
      secure: true, 
      supportFetchAPI: true, 
      bypassCSP: true,
      standard: true,
      corsEnabled: true
    } 
  }
])

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

// The built directory structure
//
// ├─┬─┬ dist
// │ │ └── index.html
// │ │
// │ ├─┬ dist-electron
// │ │ ├── main.js
// │ │ └── preload.js
// │
process.env.DIST = join(__dirname, '../dist')
process.env.PUBLIC = app.isPackaged ? process.env.DIST : join(__dirname, '../public')

let win: BrowserWindow | null

// 🚧 Use ['ENV_NAME'] avoid vite:define dev replacement
const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    icon: join(process.env.PUBLIC || '', 'favicon.ico'),
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      // Recommended security settings
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0d1117',
      symbolColor: '#FFFFFF',
      height: 40
    }
  })

  // Test active push message to Renderer-process.
  win.webContents.on('did-finish-load', () => {
    win?.webContents.send('main-process-message', (new Date).toLocaleString())
  })

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL)
  } else {
    // win.loadFile('dist/index.html')
    win.loadFile(join(process.env.DIST || '', 'index.html'))
  }
}

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
    win = null
  }
})

app.on('activate', () => {
  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})

app.whenReady().then(() => {
  // Register vibx-media protocol to handle local file loading
  protocol.handle('vibx-media', async (request) => {
    try {
      // Clean the URL to get the raw file path
      // Handle both vibx-media://C:/ and vibx-media:///C:/
      let pathPart = request.url.replace(/^vibx-media:\/\/+/i, '')
      pathPart = pathPart.split(/[?#]/)[0]
      let filePath = decodeURIComponent(pathPart)
      
      // Normalize for Windows
      if (process.platform === 'win32') {
        // Fix case where "C:/..." becomes "C/..." due to URL parsing
        if (/^[a-zA-Z]\//.test(filePath)) {
          filePath = filePath[0] + ':' + filePath.substring(1)
        }
        filePath = filePath.replace(/\//g, '\\')
        // Strip leading backslash if present (e.g. \C:\...)
        if (filePath.startsWith('\\')) filePath = filePath.substring(1)
      }

      if (fs.existsSync(filePath)) {
        // Return direct stream — preserves Range request support for video/audio
        const fileUrl = pathToFileURL(filePath).toString()
        return net.fetch(fileUrl, {
          headers: request.headers,
          method: request.method,
          bypassCustomProtocolHandlers: true
        })
      } else {
        console.error('[Media Protocol] File not found:', filePath)
        return new Response('File not found on disk', { status: 404 })
      }
    } catch (error) {
      console.error('[Media Protocol] Error:', error)
      return new Response('Error loading file', { status: 500 })
    }
  })

  createWindow()
})

ipcMain.handle('import-media', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Media Files', extensions: ['mp4', 'mov', 'avi', 'mp3', 'wav', 'png', 'jpg', 'mkv', 'webm', 'ogg', 'm4a'] }
    ]
  })
  
  if (result.canceled) return []
  
  return result.filePaths
})

// Generate video thumbnail using Electron's native nativeImage API
ipcMain.handle('generate-thumbnail', async (_, filePath: string) => {
  try {
    if (!fs.existsSync(filePath)) {
      console.error('[IPC Thumbnail] File not found:', filePath)
      return ''
    }
    // nativeImage.createThumbnailFromPath returns the OS-native video thumbnail
    const img = await nativeImage.createThumbnailFromPath(filePath, { width: 320, height: 180 })
    if (img.isEmpty()) {
      console.warn('[IPC Thumbnail] Empty image returned for:', filePath)
      return ''
    }
    return img.toDataURL()
  } catch (e) {
    console.error('[IPC Thumbnail] Error:', e)
    return ''
  }
})

// Read a file as a base64 buffer — used for waveform generation in renderer
ipcMain.handle('read-file-buffer', async (_, filePath: string) => {
  try {
    if (!fs.existsSync(filePath)) return null
    const buffer = fs.readFileSync(filePath)
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
  } catch (e) {
    console.error('[IPC ReadFile] Error:', e)
    return null
  }
})

ipcMain.handle(
  'export-save-dialog',
  async (
    _,
    opts: { defaultPath?: string; defaultFilename?: string; format: 'mp4' | 'mov' | 'gif' }
  ) => {
    const ext = opts.format === 'gif' ? 'gif' : opts.format === 'mov' ? 'mov' : 'mp4'
    const result = await dialog.showSaveDialog({
      title: 'Export video',
      defaultPath: opts.defaultPath || opts.defaultFilename,
      filters: [
        { name: 'MP4', extensions: ['mp4'] },
        { name: 'QuickTime', extensions: ['mov'] },
        { name: 'GIF', extensions: ['gif'] },
        { name: 'All files', extensions: ['*'] },
      ],
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    })
    if (result.canceled || !result.filePath) return null
    let out = result.filePath
    const lower = out.toLowerCase()
    if (!lower.endsWith('.mp4') && !lower.endsWith('.mov') && !lower.endsWith('.gif')) {
      out = `${out}.${ext}`
    }
    return out
  }
)

ipcMain.handle('write-text-file', async (_, filePath: string, contents: string) => {
  try {
    fs.writeFileSync(filePath, contents, 'utf8')
    return true
  } catch (e) {
    console.error('[IPC write-text-file]', e)
    return false
  }
})

ipcMain.handle('export-render-video', async (event, payload: ExportVideoPayload) => {
  const bin = await getFfmpegBin()
  if (!bin || !fs.existsSync(bin)) {
    return {
      ok: false,
      error: 'FFmpeg is not available. Run npm install or reinstall the desktop build.',
    }
  }

  for (const c of payload.clips) {
    if (!c.path || !fs.existsSync(c.path)) {
      return { ok: false, error: `Media file not found: ${c.path || '(unknown)'}` }
    }
  }

  let args: string[]
  let durationSec: number
  try {
    if (shouldUseSingleClipFastPath(payload.clips)) {
      ;({ args, durationSec } = buildFfmpegArgsSingleClip(payload, payload.clips[0]))
    } else {
      ;({ args, durationSec } = buildFfmpegArgs(payload))
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return { ok: false, error: msg }
  }

  return await new Promise<{ ok: boolean; error?: string; cancelled?: boolean }>((resolve) => {
    exportCancelledByUser = false
    const child = spawn(bin, args, { windowsHide: true }) as ChildProcess
    activeExportProcess = child
    let stderr = ''

    if (!child.stderr) {
      resolve({ ok: false, error: 'Failed to start ffmpeg stderr' })
      return
    }

    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
      for (const line of chunk.split(/\r?\n/)) {
        const t = parseFfmpegTimeSeconds(line)
        if (t != null && durationSec > 0) {
          const pct = Math.min(99.9, Math.max(0, (t / durationSec) * 100))
          event.sender.send('export-progress', pct)
        }
      }
    })

    child.on('error', (err) => {
      activeExportProcess = null
      resolve({ ok: false, error: err.message })
    })

    child.on('close', (code) => {
      activeExportProcess = null
      if (exportCancelledByUser) {
        exportCancelledByUser = false
        event.sender.send('export-progress', 0)
        resolve({ ok: false, cancelled: true })
        return
      }
      if (code === 0) {
        event.sender.send('export-progress', 100)
        resolve({ ok: true })
      } else {
        const tail = stderr
          .split(/\r?\n/)
          .filter(Boolean)
          .slice(-12)
          .join('\n')
        resolve({
          ok: false,
          error: tail || `Encoding failed (exit code ${code ?? 'unknown'}).`,
        })
      }
    })
  })
})

ipcMain.handle('export-cancel', () => {
  if (activeExportProcess && !activeExportProcess.killed) {
    exportCancelledByUser = true
    activeExportProcess.kill('SIGTERM')
    activeExportProcess = null
    return true
  }
  return false
})

ipcMain.handle('show-item-in-folder', async (_, filePath: string) => {
  try {
    if (filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath)
      return true
    }
    return false
  } catch (e) {
    console.error('[IPC show-item-in-folder]', e)
    return false
  }
})

ipcMain.handle('save-project-file', async (_, filePath: string, contents: string) => {
  try {
    fs.writeFileSync(filePath, contents, 'utf8')
    return true
  } catch (e) {
    console.error('[IPC save-project-file]', e)
    return false
  }
})

ipcMain.handle('open-project-file', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Open VibX project',
    filters: [{ name: 'VibX Project', extensions: ['vibx', 'json'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  try {
    const contents = fs.readFileSync(result.filePaths[0], 'utf8')
    return { path: result.filePaths[0], contents }
  } catch (e) {
    console.error('[IPC open-project-file]', e)
    return null
  }
})
