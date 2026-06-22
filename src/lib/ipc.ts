/** Typed IPC bridge for Electron renderer. Falls back gracefully in browser dev. */

const ALLOWED_CHANNELS = [
  'import-media',
  'generate-thumbnail',
  'read-file-buffer',
  'export-save-dialog',
  'export-render-video',
  'export-cancel',
  'write-text-file',
  'show-item-in-folder',
  'save-project-file',
  'open-project-file',
] as const

export type IpcChannel = (typeof ALLOWED_CHANNELS)[number]

export interface ExportVideoPayload {
  outputPath: string
  width: number
  height: number
  fps: number
  codec: 'H.264' | 'HEVC'
  format: 'mp4' | 'mov' | 'gif'
  videoBitrateKbps: number
  audioEnabled: boolean
  colorspace?: string
  clips: ExportClipPayload[]
  overlayClips?: ExportClipPayload[]
}

export interface ExportClipPayload {
  path: string
  startTime: number
  duration: number
  position: number
  assetType?: 'video' | 'audio' | 'image'
  trackId?: string
  transform?: {
    scale: number
    positionX: number
    positionY: number
    rotate: number
  }
  textContent?: string
}

function getIpc() {
  return window.ipcRenderer ?? null
}

export const isElectron = () => Boolean(getIpc())

export const ipc = {
  invoke<T = unknown>(channel: IpcChannel, ...args: unknown[]): Promise<T> {
    const bridge = getIpc()
    if (!bridge) {
      return Promise.reject(new Error('IPC not available — run in Electron'))
    }
    if (!ALLOWED_CHANNELS.includes(channel)) {
      return Promise.reject(new Error(`Blocked IPC channel: ${channel}`))
    }
    return bridge.invoke(channel, ...args) as Promise<T>
  },

  on(channel: string, listener: (...args: unknown[]) => void) {
    getIpc()?.on(channel, listener)
  },

  off(channel: string, listener: (...args: unknown[]) => void) {
    getIpc()?.off(channel, listener)
  },

  importMedia: () => ipc.invoke<string[]>('import-media'),
  generateThumbnail: (path: string) => ipc.invoke<string>('generate-thumbnail', path),
  readFileBuffer: (path: string) => ipc.invoke<ArrayBuffer | null>('read-file-buffer', path),
  exportSaveDialog: (opts: { defaultPath?: string; defaultFilename?: string; format: 'mp4' | 'mov' | 'gif' }) =>
    ipc.invoke<string | null>('export-save-dialog', opts),
  exportRenderVideo: (payload: ExportVideoPayload) =>
    ipc.invoke<{ ok: boolean; error?: string; cancelled?: boolean }>('export-render-video', payload),
  exportCancel: () => ipc.invoke<boolean>('export-cancel'),
  writeTextFile: (path: string, contents: string) => ipc.invoke<boolean>('write-text-file', path, contents),
  showItemInFolder: (path: string) => ipc.invoke<boolean>('show-item-in-folder', path),
  saveProjectFile: (path: string, contents: string) => ipc.invoke<boolean>('save-project-file', path, contents),
  openProjectFile: () => ipc.invoke<{ path: string; contents: string } | null>('open-project-file'),
}

declare global {
  interface Window {
    ipcRenderer?: {
      invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
      on: (channel: string, listener: (...args: unknown[]) => void) => void
      off: (channel: string, listener: (...args: unknown[]) => void) => void
      send: (channel: string, ...args: unknown[]) => void
    }
  }
}
