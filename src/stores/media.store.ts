import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useStorage } from '@vueuse/core'
import { useProjectStore } from './project.store'
import { DEFAULT_IMAGE_DURATION } from '@/constants/media'
import { ipc } from '@/lib/ipc'

export interface MediaAsset {
  id: string
  projectId: string
  path: string
  name: string
  type: 'video' | 'audio' | 'image'
  duration: number
  thumbnail?: string
  waveform?: number[]
}

export const useMediaStore = defineStore('media', () => {
  const allAssets = useStorage<MediaAsset[]>('vibx-media-assets', [])
  
  const assets = computed(() => {
    const projectStore = useProjectStore()
    if (!projectStore.currentProject) return []
    return allAssets.value.filter(a => a.projectId === projectStore.currentProject!.id)
  })
  const selectedAssetId = ref<string | null>(null)
  const isPlaying = ref(false)

  const togglePlay = () => {
    isPlaying.value = !isPlaying.value
  }

  const getMediaDuration = (path: string): Promise<number> => {
    return new Promise((resolve) => {
      const media = document.createElement('video')
      media.src = `vibx-media://${path.replace(/\\/g, '/')}`
      media.preload = 'metadata'
      media.onloadedmetadata = () => {
        resolve(media.duration)
        media.src = ''
        media.load()
        media.remove()
      }
      media.onerror = () => {
        resolve(0)
        media.remove()
      }
    })
  }

  // Use Electron IPC to generate thumbnail natively — avoids CORS/canvas taint issues
  const getMediaThumbnail = async (path: string): Promise<string> => {
    try {
      const dataUrl = await ipc.generateThumbnail(path)
      return dataUrl || ''
    } catch (e) {
      console.error('[Thumbnail] IPC error', e)
      return ''
    }
  }

  // Use IPC to read the file buffer in main process — avoids CORS on custom protocol
  const getMediaWaveform = async (path: string, samples = 100): Promise<number[]> => {
    try {
      const arrayBuffer = await ipc.readFileBuffer(path)
      if (!arrayBuffer) return []

      // @ts-ignore
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)()
      const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer)
      const channelData = audioBuffer.getChannelData(0)
      
      const blockSize = Math.floor(channelData.length / samples)
      if (blockSize === 0) return []
      const waveform: number[] = []
      
      for (let i = 0; i < samples; i++) {
        let blockStart = blockSize * i
        let sum = 0
        for (let j = 0; j < blockSize; j++) {
          sum += Math.abs(channelData[blockStart + j])
        }
        waveform.push(sum / blockSize)
      }
      
      const max = Math.max(...waveform)
      if (max === 0) return []
      const multiplier = 1 / max
      return waveform.map(n => Math.min(100, Math.max(10, n * multiplier * 100)))
    } catch (e) {
      console.error('Waveform generation error', e)
      return []
    }
  }

  const addFilesByPath = async (paths: string[]) => {
    const projectStore = useProjectStore()
    
    for (const path of paths) {
      const name = path.split(/[\\/]/).pop() || 'Untitled'
      const type = path.match(/\.(mp4|mov|avi|mkv|webm)$/i) ? 'video' : 
                   path.match(/\.(mp3|wav|ogg|m4a)$/i) ? 'audio' : 
                   path.match(/\.(jpg|jpeg|png|gif|webp|svg)$/i) ? 'image' : 'image'
      
      // Check if already exists to avoid duplicates
      if (allAssets.value.some(a => a.path === path && a.projectId === projectStore.currentProject?.id)) continue

      let duration = 0
      let thumbnail = ''
      let waveform: number[] = []
      
      if (type === 'video' || type === 'audio') {
        duration = await getMediaDuration(path)
        waveform = await getMediaWaveform(path)
      }
      
      if (type === 'video') {
        thumbnail = await getMediaThumbnail(path)
        
        // Update project thumbnail if it doesn't have one yet
        if (projectStore.currentProject && !projectStore.currentProject.thumbnailUrl && thumbnail) {
          projectStore.currentProject.thumbnailUrl = thumbnail
        }
      } else if (type === 'image') {
        duration = DEFAULT_IMAGE_DURATION
        thumbnail = `vibx-media://${path.replace(/\\/g, '/')}`
        if (projectStore.currentProject && !projectStore.currentProject.thumbnailUrl) {
          projectStore.currentProject.thumbnailUrl = thumbnail
        }
      }

      const newAsset: MediaAsset = {
        id: crypto.randomUUID(),
        projectId: projectStore.currentProject?.id || '',
        path,
        name,
        // @ts-ignore
        type,
        duration,
        thumbnail,
        waveform
      }
      
      allAssets.value.push(newAsset)
    }
  }

  const importFiles = async () => {
    try {
      const paths = await ipc.importMedia()
      if (paths && paths.length > 0) {
        await addFilesByPath(paths)
      }
    } catch {
      console.error('IPC Renderer not available. Are you running in Electron?')
    }
  }

  const deleteAssetsByProjectId = (projectId: string) => {
    allAssets.value = allAssets.value.filter((a) => a.projectId !== projectId)
    if (selectedAssetId.value) {
      const stillExists = allAssets.value.some((a) => a.id === selectedAssetId.value)
      if (!stillExists) selectedAssetId.value = null
    }
  }

  const removeAsset = (id: string) => {
    allAssets.value = allAssets.value.filter(a => a.id !== id)
    if (selectedAssetId.value === id) {
      selectedAssetId.value = null
    }
  }

  // Initialize: Generate missing thumbnails for existing assets
  // Also regenerate thumbnails that are blank (very small data URLs = black frame)
  const initializeThumbnails = async () => {
    for (const asset of allAssets.value) {
      const isBlank = !asset.thumbnail || (asset.thumbnail.startsWith('data:') && asset.thumbnail.length < 5000)
      if (isBlank && asset.type === 'video') {
        // Clear stale blank thumbnail so generateThumbnailForAsset doesn't skip it
        asset.thumbnail = ''
        await generateThumbnailForAsset(asset.id)
      } else if (!asset.thumbnail) {
        await generateThumbnailForAsset(asset.id)
      }
    }
  }

  const generateThumbnailForAsset = async (assetId: string): Promise<string> => {
    const asset = allAssets.value.find(a => a.id === assetId || a.name === assetId)
    if (!asset) return ''
    
    if (asset.thumbnail) return asset.thumbnail

    let thumbnail = ''
    if (asset.type === 'video') {
      thumbnail = await getMediaThumbnail(asset.path)
    } else if (asset.type === 'image') {
      thumbnail = `vibx-media://${asset.path.replace(/\\/g, '/')}`
    }

    if (thumbnail) {
      asset.thumbnail = thumbnail
      // Force refresh of the storage array to ensure persistence
      allAssets.value = [...allAssets.value]
      return thumbnail
    }
    return ''
  }

  const generateWaveformForAsset = async (assetId: string): Promise<number[]> => {
    const asset = allAssets.value.find(a => a.id === assetId || a.name === assetId)
    if (!asset) return []
    
    if (asset.waveform && asset.waveform.length > 0) return asset.waveform

    if (asset.type === 'video' || asset.type === 'audio') {
      const waveform = await getMediaWaveform(asset.path)
      if (waveform.length > 0) {
        asset.waveform = waveform
        allAssets.value = [...allAssets.value]
        return waveform
      }
    }
    return []
  }
  
  initializeThumbnails()
  
  // Initialize missing waveforms
  const initializeWaveforms = async () => {
    for (const asset of allAssets.value) {
      if (!asset.waveform || asset.waveform.length === 0) {
        if (asset.type === 'video' || asset.type === 'audio') {
          await generateWaveformForAsset(asset.id)
        }
      }
    }
  }
  initializeWaveforms()

  return {
    allAssets,
    assets,
    selectedAssetId,
    isPlaying,
    togglePlay,
    importFiles,
    addFilesByPath,
    removeAsset,
    deleteAssetsByProjectId,
    generateThumbnailForAsset,
    generateWaveformForAsset
  }
})
