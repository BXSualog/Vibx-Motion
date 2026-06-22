const { ipcRenderer, contextBridge } = require('electron')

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
]

const ALLOWED_EVENTS = ['export-progress', 'main-process-message']

contextBridge.exposeInMainWorld('ipcRenderer', {
  on(channel, listener) {
    if (!ALLOWED_EVENTS.includes(channel)) return
    return ipcRenderer.on(channel, (event, ...args) => listener(event, ...args))
  },
  off(channel, ...omit) {
    if (!ALLOWED_EVENTS.includes(channel)) return
    return ipcRenderer.off(channel, ...omit)
  },
  send(channel, ...omit) {
    if (!ALLOWED_CHANNELS.includes(channel)) return
    return ipcRenderer.send(channel, ...omit)
  },
  invoke(channel, ...omit) {
    if (!ALLOWED_CHANNELS.includes(channel)) {
      return Promise.reject(new Error(`Blocked IPC channel: ${channel}`))
    }
    return ipcRenderer.invoke(channel, ...omit)
  },
})
