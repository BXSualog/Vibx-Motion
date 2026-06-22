<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { Folder, ChevronDown, Video, X } from 'lucide-vue-next'
import DarkSelect from '@/components/DarkSelect.vue'
import { useProjectStore } from '@/stores/project.store'
import { useExportStore, RESOLUTION_TO_PX } from '@/stores/export.store'
import type { ExportBitrate, ExportCodec, ExportColorSpace, ExportFormat, ExportFramerate, ExportResolution } from '@/stores/export.store'
import { useTimelineStore, MAIN_TRACK_ID } from '@/stores/timeline.store'
import { useMediaStore } from '@/stores/media.store'
import { useToastStore } from '@/stores/toast.store'
import { ipc, isElectron } from '@/lib/ipc'

const resolutionSelectOptions = [
  { value: '480P', label: '480P' },
  { value: '720P', label: '720P' },
  { value: '1080P', label: '1080P' },
  { value: '2K', label: '2K' },
  { value: '4K', label: '4K' },
]

const bitrateSelectOptions = [
  { value: 'Lower', label: 'Lower' },
  { value: 'Recommended', label: 'Recommended' },
  { value: 'Higher', label: 'Higher' },
  { value: 'Custom', label: 'Custom' },
]

const codecSelectOptions = [
  { value: 'H.264', label: 'H.264' },
  { value: 'HEVC', label: 'HEVC' },
]

const formatSelectOptions = [
  { value: 'mp4', label: 'mp4' },
  { value: 'mov', label: 'mov' },
]

const framerateSelectOptions = [
  { value: '24fps', label: '24fps' },
  { value: '25fps', label: '25fps' },
  { value: '30fps', label: '30fps' },
  { value: '50fps', label: '50fps' },
  { value: '60fps', label: '60fps' },
]

const colorspaceSelectOptions = [
  { value: 'Rec. 709 SDR', label: 'Rec. 709 SDR' },
  { value: 'sRGB', label: 'sRGB' },
  { value: 'Rec. 2020 PQ (HDR)', label: 'Rec. 2020 PQ (HDR)' },
  { value: 'Rec. 2020 HLG (HDR)', label: 'Rec. 2020 HLG (HDR)' },
]

const projectStore = useProjectStore()
const exportStore = useExportStore()
const timelineStore = useTimelineStore()
const mediaStore = useMediaStore()
const toastStore = useToastStore()

const exportName = ref('')
const exportPath = ref('')

const videoEnabled = ref(true)
const audioEnabled = ref(true)
const gifEnabled = ref(false)

const isExporting = ref(false)
const exportProgress = ref(0)
let detachExportProgress: (() => void) | null = null

const resolution = computed({
  get: () => exportStore.resolution,
  set: (v: string) => {
    exportStore.resolution = v as ExportResolution
    syncProjectResolution()
  },
})

const bitrate = computed({
  get: () => exportStore.bitrate,
  set: (v: string) => {
    exportStore.bitrate = v as ExportBitrate
  },
})

const bitrateCustomMbps = computed({
  get: () => exportStore.bitrateCustomMbps,
  set: (v) => {
    exportStore.bitrateCustomMbps = Math.max(1, Math.min(200, Number(v) || 1))
  },
})

const codec = computed({
  get: () => exportStore.codec,
  set: (v: string) => {
    exportStore.codec = v as ExportCodec
  },
})

const format = computed({
  get: () => exportStore.format,
  set: (v: string) => {
    exportStore.format = v as ExportFormat
    syncPathExtension()
    syncPathFilenameFromName()
  },
})

const framerate = computed({
  get: () => exportStore.framerate,
  set: (v: string) => {
    exportStore.framerate = v as ExportFramerate
    syncProjectFps()
  },
})

const colorspace = computed({
  get: () => exportStore.colorspace,
  set: (v: string) => {
    exportStore.colorspace = v as ExportColorSpace
  },
})

const resolutionPx = computed(() => RESOLUTION_TO_PX[exportStore.resolution])

/** Timeline end = max(clip.position + clip.duration) for current project clips */
const timelineEndSec = computed(() => {
  const clips = timelineStore.clips
  if (!clips.length) return 0
  return Math.max(...clips.map((c) => c.position + c.duration), 0)
})

/** Use the larger of stored project duration and measured timeline length */
const durationSec = computed(() => {
  const fromProject = projectStore.currentProject?.duration ?? 0
  return Math.max(0, fromProject, timelineEndSec.value)
})

/** Tier Mbps before resolution / codec adjustments (typical VBR targets) */
const tierVideoMbps = computed(() => {
  switch (exportStore.bitrate) {
    case 'Lower':
      return 8
    case 'Higher':
      return 35
    case 'Custom':
      return Math.max(0.5, exportStore.bitrateCustomMbps)
    default:
      return 16
  }
})

/** Slightly higher bitrate at larger resolutions (same perceptual quality) */
const resolutionBitrateFactor = computed(() => {
  const px = resolutionPx.value.width * resolutionPx.value.height
  const ref = 1920 * 1080
  return Math.min(2.4, Math.sqrt(px / ref))
})

/** HEVC target is typically ~70–75% of H.264 for similar quality */
const codecEfficiencyFactor = computed(() => (exportStore.codec === 'HEVC' ? 0.72 : 1))

const exportFps = computed(() => {
  const m = /^(\d+)/.exec(exportStore.framerate)
  return m ? Math.min(120, Math.max(1, parseInt(m[1], 10))) : 30
})

/** More frames per second → higher bitrate for similar quality (sublinear vs 30fps baseline) */
const fpsBitrateFactor = computed(() => {
  const f = exportFps.value
  return Math.min(1.62, Math.max(0.84, Math.sqrt(f / 30)))
})

/** HDR / wide gamut typically needs a higher video budget than SDR at the same resolution */
const hdrBitrateFactor = computed(() => {
  const c = exportStore.colorspace
  return c.includes('HDR') || c.includes('2020') ? 1.14 : 1
})

/** Unrounded video Mbps — use for byte-size math so MB matches the true bit budget */
const videoBitrateMbpsPrecise = computed(() => {
  return (
    tierVideoMbps.value *
    resolutionBitrateFactor.value *
    codecEfficiencyFactor.value *
    fpsBitrateFactor.value *
    hdrBitrateFactor.value
  )
})

const videoBitrateMbps = computed(() => Math.round(videoBitrateMbpsPrecise.value * 100) / 100)

const videoBitrateForEstimate = computed(() => (videoEnabled.value ? videoBitrateMbpsPrecise.value : 0))

/** AAC stereo ~192 kbps when exporting audio (SI: 192_000 bps) */
const AUDIO_BPS = 192_000
const audioBitrateMbps = computed(() => (audioEnabled.value ? AUDIO_BPS / 1_000_000 : 0))

const totalBitrateMbps = computed(() => {
  const t = videoBitrateForEstimate.value + audioBitrateMbps.value
  return Math.round(t * 100) / 100
})

/** Mux / index / padding — MOV slightly heavier than MP4 on average */
const muxOverheadFactor = computed(() => (exportStore.format === 'mov' ? 1.042 : 1.032))

/**
 * SI megabytes (10⁶ bytes) from SI megabits/s: bytes = Mbps × 10⁶ × s ÷ 8, MB = bytes ÷ 10⁶ = Mbps×s÷8.
 * We sum exact bps, multiply duration once, then apply mux — avoids rounding Mbps before multiply.
 */
const estimatedSizeMb = computed(() => {
  if (durationSec.value <= 0) return 0
  const videoBps = videoBitrateForEstimate.value * 1_000_000
  const audioBps = audioEnabled.value ? AUDIO_BPS : 0
  const bits = (videoBps + audioBps) * durationSec.value
  const streamBytes = bits / 8
  const bytesWithMux = streamBytes * muxOverheadFactor.value
  const decimalMb = bytesWithMux / 1_000_000
  return Math.max(0, Math.round(decimalMb * 10) / 10)
})

const durationHms = computed(() => {
  const total = durationSec.value
  const s = Math.max(0, Math.floor(total + 1e-9))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const hh = h > 99 ? String(h) : h.toString().padStart(2, '0')
  return `${hh}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`
})

const exportPreviewThumb = computed(() => {
  const first =
    timelineStore.clips.find((c) => {
      const a = mediaStore.assets.find((x) => x.id === c.assetId)
      return c.trackId === MAIN_TRACK_ID && c.type === 'video' && a?.type === 'video'
    }) ||
    timelineStore.clips.find((c) => {
      const a = mediaStore.assets.find((x) => x.id === c.assetId)
      return c.type === 'video' && a?.type === 'video'
    })
  if (!first) return ''
  const a = mediaStore.assets.find((x) => x.id === first.assetId)
  return a?.thumbnail ?? ''
})

const clearExportProgressListener = () => {
  if (detachExportProgress) {
    detachExportProgress()
    detachExportProgress = null
  }
}

const attachExportProgressListener = () => {
  clearExportProgressListener()
  const handler = (_e: unknown, pct: number) => {
    exportProgress.value = Math.min(100, Math.max(0, Number(pct) || 0))
  }
  ipc.on('export-progress', handler)
  detachExportProgress = () => ipc.off('export-progress', handler)
}

const syncProjectResolution = () => {
  const p = projectStore.currentProject
  if (!p) return
  const px = RESOLUTION_TO_PX[exportStore.resolution]
  projectStore.currentProject = { ...p, resolution: { width: px.width, height: px.height } }
}

const syncProjectFps = () => {
  const p = projectStore.currentProject
  if (!p) return
  const m = /^(\d+)/.exec(exportStore.framerate)
  const fps = m ? Math.min(120, Math.max(1, parseInt(m[1], 10))) : 30
  projectStore.currentProject = { ...p, fps }
}

const syncPathExtension = () => {
  const p = exportPath.value.trim()
  if (!p) return
  const ext = exportStore.format
  const noExt = p.replace(/\.(mp4|mov)$/i, '')
  exportPath.value = `${noExt}.${ext}`
}

const syncPathFilenameFromName = () => {
  const name = (exportName.value || 'export').trim().replace(/[\\/:*?"<>|]/g, '_')
  if (!name) return

  const ext = exportStore.format
  const p = exportPath.value.trim()

  // Preserve directory (if any), replace filename, keep extension aligned to Format
  const m = /^(.*[\\/])?([^\\/]+)$/.exec(p || '')
  const dir = m?.[1] || ''
  exportPath.value = `${dir}${name}.${ext}`
}

const initFromProject = () => {
  exportName.value = projectStore.currentProject?.name || 'Untitled Project'
  exportPath.value =
    exportStore.lastExportPath ||
    `${exportName.value.replace(/[\\/:*?"<>|]/g, '_')}.${exportStore.format}`

  if (projectStore.currentProject) {
    const r = projectStore.currentProject.resolution
    const match = (Object.entries(RESOLUTION_TO_PX) as [keyof typeof RESOLUTION_TO_PX, { width: number; height: number }][]).find(
      ([, v]) => v.width === r.width && v.height === r.height
    )
    if (match) exportStore.resolution = match[0]

    const fps = projectStore.currentProject.fps
    const order: typeof exportStore.framerate[] = ['24fps', '25fps', '30fps', '50fps', '60fps']
    const closest = order.reduce((best, cur) => {
      const n = parseInt(cur, 10)
      return Math.abs(n - fps) < Math.abs(parseInt(best, 10) - fps) ? cur : best
    }, '30fps')
    exportStore.framerate = closest
  }
}

watch(
  () => projectStore.showExportModal,
  (open) => {
    if (open) initFromProject()
    else {
      isExporting.value = false
      exportProgress.value = 0
      clearExportProgressListener()
    }
  }
)

watch(
  () => exportName.value,
  () => {
    // Keep the actual output filename in sync with the Name field.
    syncPathFilenameFromName()
  }
)

onMounted(() => {
  if (projectStore.showExportModal) initFromProject()
})

onUnmounted(() => {
  clearExportProgressListener()
})

const close = () => {
  projectStore.showExportModal = false
}

const tryClose = async () => {
  if (isExporting.value) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (window as any).ipcRenderer?.invoke('export-cancel')
    isExporting.value = false
    exportProgress.value = 0
    clearExportProgressListener()
    return
  }
  close()
}

const browseExportPath = async () => {
  const baseName = (exportName.value || 'export').replace(/[\\/:*?"<>|]/g, '_')
  const fmt = gifEnabled.value ? 'gif' : exportStore.format
  const defaultFilename = `${baseName}.${fmt}`

  if (isElectron()) {
    const picked = await ipc.exportSaveDialog({
      defaultPath: exportStore.lastExportPath || defaultFilename,
      defaultFilename,
      format: gifEnabled.value ? 'gif' : exportStore.format,
    })
    if (picked) {
      exportPath.value = picked
      exportStore.lastExportPath = picked
      const m = /\.(mp4|mov|gif)$/i.exec(picked)
      if (m) {
        const ext = m[1].toLowerCase()
        if (ext === 'gif') gifEnabled.value = true
        else exportStore.format = ext === 'mov' ? 'mov' : 'mp4'
      }
    }
    return
  }

  const entered = window.prompt('Paste full output file path', exportPath.value || defaultFilename)
  if (entered) {
    exportPath.value = entered.trim()
    exportStore.lastExportPath = exportPath.value
  }
}

const buildExportManifest = () => {
  const project = projectStore.currentProject
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      name: exportName.value,
      outputVideoPath: exportPath.value.trim(),
      video: {
        enabled: videoEnabled.value,
        resolution: exportStore.resolution,
        width: resolutionPx.value.width,
        height: resolutionPx.value.height,
        bitrateMode: exportStore.bitrate,
        bitrateMbps: videoEnabled.value ? videoBitrateMbps.value : 0,
        codec: exportStore.codec,
        format: exportStore.format,
        framerate: exportStore.framerate,
        colorspace: exportStore.colorspace,
      },
      audio: { enabled: audioEnabled.value },
      gif: { enabled: gifEnabled.value },
      project: project
        ? {
            id: project.id,
            duration: project.duration,
            fps: project.fps,
            resolution: project.resolution,
          }
        : null,
      timelineClips: timelineStore.clips.map((c) => ({
        id: c.id,
        assetId: c.assetId,
        type: c.type,
        trackId: c.trackId,
        position: c.position,
        duration: c.duration,
        startTime: c.startTime,
      })),
      note: 'VibX Motion export preset JSON (browser / fallback). Desktop app encodes MP4 directly.',
    },
    null,
    2
  )
}

const handleExport = async () => {
  if (!videoEnabled.value && !gifEnabled.value) {
    toastStore.error('Turn on Video or GIF export.')
    return
  }

  if (!exportPath.value.trim()) {
    await browseExportPath()
    if (!exportPath.value.trim()) return
  }

  if (projectStore.currentProject) {
    projectStore.currentProject = { ...projectStore.currentProject, name: exportName.value }
  }

  syncProjectResolution()
  syncProjectFps()

  const out = exportPath.value.trim()

  if (!isElectron()) {
    const manifest = buildExportManifest()
    toastStore.info('MP4 encoding requires the desktop app. Downloading export preset JSON.')
    const blob = new Blob([manifest], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = (exportName.value || 'export').replace(/[\\/:*?"<>|]/g, '_') + '.vibx-export.json'
    a.click()
    URL.revokeObjectURL(url)
    close()
    return
  }

  const mapClip = (c: typeof timelineStore.clips[0]) => {
    const a = mediaStore.assets.find((x) => x.id === c.assetId)
    return {
      path: a?.path ?? '',
      startTime: c.startTime,
      duration: c.duration,
      position: c.position,
      assetType: (c.type === 'text' ? 'image' : a?.type ?? c.type) as 'video' | 'audio' | 'image',
      trackId: c.trackId,
      transform: c.transform,
      textContent: c.textContent,
    }
  }

  const mainClips = timelineStore.clips
    .filter((c) => c.trackId === MAIN_TRACK_ID && c.type !== 'text')
    .map(mapClip)
    .filter((c) => Boolean(c.path) && (c.assetType === 'video' || c.assetType === 'image'))

  const overlayClips = timelineStore.clips
    .filter((c) => c.trackId !== MAIN_TRACK_ID && c.type !== 'text')
    .map(mapClip)
    .filter((c) => Boolean(c.path))

  if (mainClips.length === 0) {
    toastStore.error('Add at least one video or image clip to the Main story track.')
    return
  }

  attachExportProgressListener()
  isExporting.value = true
  exportProgress.value = 0

  const exportFormat = gifEnabled.value ? 'gif' : exportStore.format

  const payload = {
    outputPath: out,
    width: resolutionPx.value.width,
    height: resolutionPx.value.height,
    fps: exportFps.value,
    codec: exportStore.codec,
    format: exportFormat as 'mp4' | 'mov' | 'gif',
    videoBitrateKbps: Math.round(videoBitrateMbpsPrecise.value * 1000),
    audioEnabled: audioEnabled.value && !gifEnabled.value,
    colorspace: exportStore.colorspace,
    clips: mainClips,
    overlayClips,
  }

  try {
    const res = await ipc.exportRenderVideo(payload)
    if (res?.ok) {
      exportStore.lastExportPath = out
      toastStore.success('Export completed successfully.', {
        actionLabel: 'Reveal in folder',
        actionPath: out,
      })
      close()
    } else if (!res?.cancelled) {
      toastStore.error(res?.error || 'Export failed.')
    }
  } catch (e) {
    toastStore.error(e instanceof Error ? e.message : 'Export failed.')
  } finally {
    isExporting.value = false
    exportProgress.value = 0
    clearExportProgressListener()
  }
}
</script>

<template>
  <div class="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 font-['Plus_Jakarta_Sans']">
    <div
      class="bg-[#161b22] w-full max-w-[540px] max-h-[85vh] rounded-xl shadow-2xl border border-white/10 flex flex-col overflow-hidden animate-in fade-in zoom-in duration-200"
    >
      <template v-if="!isExporting">
      <!-- Header -->
      <div class="px-4 py-2.5 flex items-center justify-between border-b border-white/5 bg-white/[0.01] shrink-0">
        <h2 class="text-xs font-bold text-white/80 truncate pr-2">Export — {{ exportName || 'Untitled' }}</h2>
        <button type="button" class="p-1 hover:bg-white/5 rounded-md transition-colors shrink-0" @click="tryClose">
          <X class="w-3.5 h-3.5 text-white/30" />
        </button>
      </div>

      <!-- Content -->
      <div class="flex-1 flex overflow-hidden min-h-0 p-4 gap-4">
        <!-- Left: Preview -->
        <div class="w-[140px] flex-shrink-0 flex flex-col gap-2">
          <div class="aspect-video bg-black rounded-md overflow-hidden border border-white/10 relative group shadow-md">
            <img
              v-if="projectStore.currentProject?.thumbnailUrl"
              :src="projectStore.currentProject.thumbnailUrl"
              class="w-full h-full object-cover"
            />
            <div v-else class="w-full h-full flex items-center justify-center bg-white/[0.02]">
              <Video class="w-8 h-8 text-white/5" />
            </div>

            <div class="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
              <span class="text-[8px] font-bold text-white/50 uppercase tracking-widest">Preview</span>
            </div>
          </div>
          <p class="text-[8px] text-white/35 leading-snug">
            Desktop app encodes a real <span class="font-mono text-white/45">.mp4</span> / <span class="font-mono text-white/45">.mov</span> with FFmpeg. Browser build downloads a JSON preset only.
          </p>
        </div>

        <!-- Right: Settings -->
        <div class="flex-1 flex flex-col gap-3 overflow-y-auto custom-scrollbar pr-1 min-w-0">
          <!-- Basic Info -->
          <div class="space-y-2.5">
            <div class="flex items-center gap-2">
              <label class="w-[4.5rem] shrink-0 text-[9px] font-bold text-white/25 uppercase tracking-wider">Name</label>
              <input
                v-model="exportName"
                type="text"
                class="flex-1 min-w-0 bg-white/[0.02] border border-white/5 rounded-lg px-2.5 py-1.5 text-[11px] text-white/90 focus:outline-none focus:border-teal-500/50 transition-colors"
                placeholder="Project / file title"
              />
            </div>
            <div class="flex items-start gap-2">
              <label class="w-[4.5rem] shrink-0 text-[9px] font-bold text-white/25 uppercase tracking-wider pt-1.5">Export to</label>
              <div class="flex-1 min-w-0 flex flex-col gap-0.5">
                <div class="flex items-center gap-1.5 bg-white/[0.02] border border-white/5 rounded-lg px-2.5 py-1.5">
                  <input
                    v-model="exportPath"
                    type="text"
                    class="flex-1 min-w-0 bg-transparent text-[10px] text-white/70 focus:outline-none"
                    placeholder="Output .mp4 / .mov path"
                  />
                  <button
                    type="button"
                    title="Choose output file"
                    class="p-1 rounded-md text-teal-300/80 hover:text-teal-200 hover:bg-teal-500/10 transition-colors shrink-0"
                    @click="browseExportPath"
                  >
                    <Folder class="w-3.5 h-3.5" />
                  </button>
                </div>
                <span class="text-[8px] text-white/25 pl-0.5">Browse · extension follows Format</span>
              </div>
            </div>
          </div>

          <div class="h-px bg-white/5" />

          <!-- Video Settings -->
          <div class="space-y-2">
            <button
              type="button"
              class="flex items-center justify-between group w-full text-left py-0.5"
              @click="videoEnabled = !videoEnabled"
            >
              <div class="flex items-center gap-2">
                <div
                  class="w-3.5 h-3.5 rounded border flex items-center justify-center transition-colors"
                  :class="videoEnabled ? 'bg-[#2dd4bf] border-[#2dd4bf]' : 'border-white/10 bg-white/5'"
                >
                  <div v-if="videoEnabled" class="w-1.5 h-1.5 bg-[#0d1117] rounded-sm" />
                </div>
                <span class="text-[11px] font-bold" :class="videoEnabled ? 'text-white' : 'text-white/20'">Video</span>
                <ChevronDown class="w-3 h-3 text-white/10 transition-transform" :class="{ 'rotate-180': videoEnabled }" />
              </div>
            </button>

            <div v-if="videoEnabled" class="space-y-2 pl-5 animate-in slide-in-from-top-2 duration-200">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider shrink-0">Resolution</span>
                <DarkSelect v-model="resolution" :options="resolutionSelectOptions" />
              </div>
              <p class="text-[8px] text-white/25 -mt-0.5 text-right leading-tight">
                {{ resolutionPx.width }}×{{ resolutionPx.height }}
              </p>

              <div class="flex items-center justify-between gap-2">
                <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider shrink-0">Bit rate</span>
                <DarkSelect v-model="bitrate" :options="bitrateSelectOptions" />
              </div>
              <div v-if="bitrate === 'Custom'" class="flex items-center justify-end gap-2">
                <label class="text-[8px] text-white/30">Mbps</label>
                <input
                  v-model.number="bitrateCustomMbps"
                  type="number"
                  min="1"
                  max="200"
                  step="0.5"
                  class="w-20 bg-white/[0.04] border border-white/10 rounded-md px-1.5 py-0.5 text-[11px] text-white/80"
                />
              </div>
              <p class="text-[8px] text-white/25 -mt-0.5 text-right">~{{ videoBitrateMbps }} Mbps video (est.)</p>

              <div class="flex items-center justify-between gap-2">
                <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider shrink-0">Codec</span>
                <DarkSelect v-model="codec" :options="codecSelectOptions" />
              </div>

              <div class="flex items-center justify-between gap-2">
                <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider shrink-0">Format</span>
                <DarkSelect v-model="format" :options="formatSelectOptions" />
              </div>

              <div class="flex items-center justify-between gap-2">
                <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider shrink-0">Frame rate</span>
                <DarkSelect v-model="framerate" :options="framerateSelectOptions" />
              </div>
              <p class="text-[8px] text-white/25 -mt-0.5 text-right">Syncs project FPS</p>

              <div class="flex items-center justify-between gap-2">
                <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider shrink-0">Color space</span>
                <DarkSelect v-model="colorspace" :options="colorspaceSelectOptions" />
              </div>
            </div>
          </div>

          <div class="h-px bg-white/5" />

          <button type="button" class="flex items-center gap-2 cursor-pointer group w-full text-left py-0.5" @click="gifEnabled = !gifEnabled">
            <div
              class="w-3.5 h-3.5 rounded border flex items-center justify-center transition-colors"
              :class="gifEnabled ? 'bg-[#2dd4bf] border-[#2dd4bf]' : 'border-white/10 bg-white/5'"
            >
              <div v-if="gifEnabled" class="w-1.5 h-1.5 bg-[#0d1117] rounded-sm" />
            </div>
            <span class="text-[11px] font-bold" :class="gifEnabled ? 'text-white' : 'text-white/20'">Export GIF</span>
            <span class="text-[8px] text-white/25">(preset)</span>
            <ChevronDown class="w-3 h-3 text-white/10" />
          </button>
        </div>
      </div>

      <!-- Footer -->
      <div class="px-4 py-2.5 bg-white/[0.01] border-t border-white/5 flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div class="flex items-center gap-1.5 text-white/25 min-w-0">
          <Video class="w-3.5 h-3.5 shrink-0" />
          <span class="text-[10px] font-semibold tracking-tight truncate">
            {{ durationHms }} · ~{{ estimatedSizeMb }} MB @ ~{{ totalBitrateMbps }} Mbps
          </span>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button
            type="button"
            class="bg-[#2dd4bf] hover:bg-[#26bba8] text-[#0d1117] text-[11px] font-bold px-5 py-1.5 rounded-lg transition-all shadow-md shadow-teal-500/10 disabled:opacity-40 disabled:pointer-events-none"
            :disabled="isExporting"
            @click="handleExport"
          >
            Export
          </button>
          <button
            type="button"
            class="bg-white/5 hover:bg-white/10 text-white/70 text-[11px] font-bold px-5 py-1.5 rounded-lg transition-all border border-white/5"
            @click="tryClose"
          >
            Cancel
          </button>
        </div>
      </div>
      </template>

      <template v-else>
        <div class="px-4 py-2.5 flex items-center justify-between border-b border-white/5 bg-white/[0.01] shrink-0">
          <h2 class="text-xs font-bold text-white/90 truncate pr-2">Exporting — {{ exportName || 'Untitled' }}</h2>
          <button type="button" class="p-1 hover:bg-white/5 rounded-md transition-colors shrink-0" @click="tryClose">
            <X class="w-3.5 h-3.5 text-white/30" />
          </button>
        </div>

        <div class="flex-1 flex overflow-hidden min-h-0 p-4 gap-4 min-h-[180px]">
          <div class="w-[140px] flex-shrink-0 flex flex-col gap-2">
            <div class="aspect-video bg-black rounded-md overflow-hidden border border-teal-500/20 relative shadow-md">
              <img
                v-if="exportPreviewThumb"
                :src="exportPreviewThumb"
                class="w-full h-full object-cover"
              />
              <img
                v-else-if="projectStore.currentProject?.thumbnailUrl"
                :src="projectStore.currentProject.thumbnailUrl"
                class="w-full h-full object-cover"
              />
              <div v-else class="w-full h-full flex items-center justify-center bg-white/[0.02]">
                <Video class="w-8 h-8 text-white/10" />
              </div>
              <div class="absolute inset-0 rounded-md pointer-events-none export-preview-glow" />
            </div>
          </div>

          <div class="flex-1 min-w-0 flex flex-col gap-2">
            <p class="text-[12px] font-bold text-white tracking-tight">Exporting</p>
            <dl class="text-[10px] space-y-1.5 text-white/40">
              <div class="flex justify-between gap-3">
                <dt class="shrink-0">Video name</dt>
                <dd class="text-white/85 text-right truncate font-medium">{{ exportName || 'Untitled' }}</dd>
              </div>
              <div class="flex justify-between gap-3">
                <dt class="shrink-0">Duration</dt>
                <dd class="text-white/85 tabular-nums">{{ durationHms }}</dd>
              </div>
              <div class="flex justify-between gap-3">
                <dt class="shrink-0">Size</dt>
                <dd class="text-white/85 tabular-nums">~{{ estimatedSizeMb }} MB (est.)</dd>
              </div>
              <div class="flex justify-between gap-3">
                <dt class="shrink-0">Resolution</dt>
                <dd class="text-white/85">{{ exportStore.resolution }}</dd>
              </div>
              <div class="flex justify-between gap-3">
                <dt class="shrink-0">Bitrate</dt>
                <dd class="text-white/85">{{ bitrate }}</dd>
              </div>
              <div class="flex justify-between gap-3">
                <dt class="shrink-0">Codec</dt>
                <dd class="text-white/85">{{ codec }}</dd>
              </div>
              <div class="flex justify-between gap-3">
                <dt class="shrink-0">Format</dt>
                <dd class="text-white/85 uppercase">{{ format }}</dd>
              </div>
              <div class="flex justify-between gap-3">
                <dt class="shrink-0">Color space</dt>
                <dd class="text-white/85 text-right truncate">{{ colorspace }}</dd>
              </div>
              <div class="flex justify-between gap-3">
                <dt class="shrink-0">Frame rate</dt>
                <dd class="text-white/85">{{ framerate }}</dd>
              </div>
            </dl>
          </div>
        </div>

        <div class="px-4 pb-3 space-y-2 shrink-0">
          <div class="flex justify-between items-baseline text-[10px] text-white/50">
            <span class="font-medium text-teal-400/90 tracking-tight">Encoding video…</span>
            <span class="tabular-nums font-bold text-white/90">{{ exportProgress.toFixed(1) }}%</span>
          </div>
          <div class="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
            <div
              class="h-full rounded-full export-progress-bar transition-[width] duration-200 ease-out min-w-[6%]"
              :style="{ width: Math.min(100, Math.max(exportProgress, 2)) + '%' }"
            />
          </div>
        </div>

        <div class="px-4 py-2.5 bg-white/[0.01] border-t border-white/5 flex justify-end shrink-0">
          <button
            type="button"
            class="bg-white/5 hover:bg-white/10 text-white/70 text-[11px] font-bold px-5 py-1.5 rounded-lg transition-all border border-white/5"
            @click="tryClose"
          >
            Cancel
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.custom-scrollbar::-webkit-scrollbar {
  width: 4px;
}
.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}
.custom-scrollbar::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.05);
  border-radius: 10px;
}
.custom-scrollbar::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.1);
}

.export-preview-glow {
  box-shadow: inset 0 0 0 1px rgba(45, 212, 191, 0.25);
  animation: export-preview-pulse 1.6s ease-in-out infinite;
}

@keyframes export-preview-pulse {
  0%,
  100% {
    opacity: 0.35;
  }
  50% {
    opacity: 0.85;
  }
}

.export-progress-bar {
  background: linear-gradient(90deg, #14b8a6, #2dd4bf, #5eead4, #2dd4bf, #14b8a6);
  background-size: 220% 100%;
  animation: export-bar-flow 1.05s linear infinite;
  box-shadow: 0 0 12px rgba(45, 212, 191, 0.35);
}

@keyframes export-bar-flow {
  0% {
    background-position: 0% 50%;
  }
  100% {
    background-position: 100% 50%;
  }
}
</style>
