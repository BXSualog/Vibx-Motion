<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { 
  Play, Pause, Maximize2, 
  Settings2, LayoutGrid, MonitorPlay, Music
} from 'lucide-vue-next'
import { useTimelineStore, MAIN_TRACK_ID } from '@/stores/timeline.store'
import { useMediaStore } from '@/stores/media.store'

const timelineStore = useTimelineStore()
const mediaStore = useMediaStore()
const videoRef = ref<HTMLVideoElement | null>(null)

/** Custom protocol streams often ignore or mishandle seeks; use real file URLs in Electron. */
const isElectronRenderer = () =>
  typeof window !== 'undefined' &&
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Boolean((window as any).ipcRenderer)

/** `file:///C:/...` with encoded path segments (spaces etc.) */
const absPathToFileUrl = (absPath: string): string => {
  const normalized = absPath.replace(/\\/g, '/')
  const m = /^([A-Za-z]:)(\/.*)?$/.exec(normalized)
  if (m) {
    const drive = m[1]
    const tail = (m[2] || '')
      .split('/')
      .filter(Boolean)
      .map(encodeURIComponent)
      .join('/')
    return tail ? `file:///${drive}/${tail}` : `file:///${drive}/`
  }
  const encoded = normalized
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/')
  return `file:///${encoded}`
}

// Holds the time we need to seek to after the next 'loadedmetadata' fires
const pendingSeek = ref<number | null>(null)
const lastTimelineTime = ref<number | null>(null)

// Independent play state for library preview mode
const libraryCurrentTime = ref(0)
const libraryDuration = ref(0)

const TIME_EPS = 1e-4

/**
 * Clips whose range contains this timeline time.
 * Uses an inclusive end (with epsilon) so the playhead can sit at
 * `position + duration` — matching Timeline max time — without falling through
 * to “no clip” (which used to make every seek target 0).
 */
const clipsAtTimelineTime = (timelineSeconds: number) => {
  const t = timelineSeconds
  return timelineStore.clips.filter(
    clip =>
      t + TIME_EPS >= clip.position &&
      t <= clip.position + clip.duration + TIME_EPS
  )
}

/** At boundaries, prefer the rightmost clip on the timeline (cut point belongs to the later clip). */
const pickPreviewClip = (
  candidates: ReturnType<typeof clipsAtTimelineTime>
) => {
  if (candidates.length === 0) return null
  const visual = candidates.filter(c => c.type === 'video' || c.type === 'image')
  if (visual.length) {
    const onMain = visual.filter(c => c.trackId === MAIN_TRACK_ID)
    const pool = onMain.length ? onMain : visual
    return pool.reduce((a, b) => (a.position >= b.position ? a : b))
  }
  return candidates.reduce((a, b) => (a.position >= b.position ? a : b))
}

// Find clips currently under the playhead
const clipsAtPlayhead = computed(() => clipsAtTimelineTime(timelineStore.currentTime))

const activeClip = computed(() => pickPreviewClip(clipsAtPlayhead.value))

const clipTransformStyle = computed(() => {
  const clip = activeClip.value
  if (!clip?.transform || isLibraryMode.value) return {}
  const t = clip.transform
  return {
    transform: `translate(${t.positionX}%, ${t.positionY}%) scale(${t.scale / 100}) rotate(${t.rotate}deg)`,
    transformOrigin: 'center center',
  }
})

// Library preview mode: when user has selected an asset from the panel
const isLibraryMode = computed(() => !!mediaStore.selectedAssetId)

// Determine which asset to show (allAssets matches Timeline / drag-drop ids)
const activeAsset = computed(() => {
  if (mediaStore.selectedAssetId) {
    return mediaStore.allAssets.find(a => a.id === mediaStore.selectedAssetId)
  }
  if (activeClip.value) {
    return mediaStore.allAssets.find(
      a => a.id === activeClip.value?.assetId || a.name === activeClip.value?.assetId
    )
  }
  return null
})

/** URL used by the preview <video> — file:// in Electron for reliable seeking */
const videoElementSrc = computed(() => {
  if (!activeAsset.value?.path) return ''
  if (isElectronRenderer()) {
    return absPathToFileUrl(activeAsset.value.path)
  }
  return `vibx-media://${activeAsset.value.path.replace(/\\/g, '/')}`
})

const previewUrl = computed(() => {
  if (!activeAsset.value) return ''
  return `vibx-media://${activeAsset.value.path.replace(/\\/g, '/')}`
})

/** Media-file seconds for a timeline time, using the clip at that instant (avoids stale activeClip). */
const getTimelineTargetTime = (timelineSeconds: number) => {
  const clip = pickPreviewClip(clipsAtTimelineTime(timelineSeconds))
  if (!clip) return 0
  const inFile = timelineSeconds - clip.position + (clip.startTime ?? 0)
  return Math.max(0, inFile)
}

const clampMediaTime = (video: HTMLVideoElement, t: number) => {
  const d = video.duration
  let hi = t
  if (Number.isFinite(d) && d > 0) {
    hi = Math.max(0, d - 1e-3)
  } else {
    const assetDur = activeAsset.value?.duration
    if (typeof assetDur === 'number' && assetDur > 0) {
      hi = Math.max(0, assetDur - 1e-3)
    }
  }
  return Math.max(0, Math.min(t, hi))
}

/** Invalidates in-flight async seeks (play / load) when superseded. */
let mediaSeekJob = 0

/**
 * Single seek in media time, then optional play on `seeked`.
 * No extra “nudge” seeks — those caused a brief wrong frame (looked like a video overlay).
 */
const applyMediaSeek = (video: HTMLVideoElement, mediaSeconds: number, resumePlay: boolean) => {
  const job = ++mediaSeekJob
  const target = clampMediaTime(video, mediaSeconds)

  const finish = () => {
    if (job !== mediaSeekJob) return
    if (resumePlay) video.play().catch(() => {})
  }

  if (Math.abs(video.currentTime - target) < 0.001) {
    finish()
    return
  }

  video.addEventListener(
    'seeked',
    () => {
      if (job !== mediaSeekJob) return
      finish()
    },
    { once: true }
  )
  video.currentTime = target
}

const canSeekVideo = (video: HTMLVideoElement) => {
  if (video.readyState < HTMLMediaElement.HAVE_METADATA) return false
  const d = video.duration
  if (Number.isFinite(d) && d > 0) return true
  return video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
}

// ── Play/Pause ────────────────────────────────────────────────────────────────
const togglePlay = () => {
  if (isLibraryMode.value) {
    if (!videoRef.value) return
    if (mediaStore.isPlaying) {
      videoRef.value.pause()
      mediaStore.isPlaying = false
    } else {
      videoRef.value.play().catch(() => {})
      mediaStore.isPlaying = true
    }
  } else {
    timelineStore.togglePlay()
  }
}

// ── Library mode: reset state when a new asset is selected ───────────────────
watch(() => mediaStore.selectedAssetId, (newId) => {
  if (newId) {
    if (timelineStore.isPlaying) timelineStore.togglePlay()
    mediaStore.isPlaying = false
    libraryCurrentTime.value = 0
    libraryDuration.value = 0
  } else {
    if (mediaStore.isPlaying) {
      videoRef.value?.pause()
      mediaStore.isPlaying = false
    }
  }
})

watch(() => mediaStore.isPlaying, (playing) => {
  if (!isLibraryMode.value || !videoRef.value) return
  if (playing) {
    videoRef.value.play().catch(() => {})
  } else {
    videoRef.value.pause()
  }
})

// ── Timeline mode: sync video with store ─────────────────────────────────────
watch(() => timelineStore.isPlaying, (playing) => {
  if (isLibraryMode.value) return
  if (playing) {
    const targetTime = getTimelineTargetTime(timelineStore.currentTime)
    if (!videoRef.value || !canSeekVideo(videoRef.value)) {
      pendingSeek.value = targetTime
    } else {
      applyMediaSeek(videoRef.value, targetTime, true)
    }
  } else {
    videoRef.value?.pause()
  }
})

watch(() => timelineStore.currentTime, (newTime) => {
  if (isLibraryMode.value) return

  const targetTime = getTimelineTargetTime(newTime)
  if (!videoRef.value || !canSeekVideo(videoRef.value)) {
    pendingSeek.value = targetTime
    lastTimelineTime.value = newTime
    return
  }

  if (timelineStore.isPlaying) {
    const prev = lastTimelineTime.value
    lastTimelineTime.value = newTime
    const timelineJumped = prev === null ? true : Math.abs(newTime - prev) > 0.35
    if (timelineJumped && Math.abs(videoRef.value.currentTime - targetTime) > 0.05) {
      applyMediaSeek(videoRef.value, targetTime, true)
    }
    return
  }

  lastTimelineTime.value = newTime
  // Paused scrub: direct seek; tiny threshold so small moves still update the frame
  videoRef.value.pause()
  const clamped = clampMediaTime(videoRef.value, targetTime)
  if (Math.abs(videoRef.value.currentTime - clamped) > 1 / 120) {
    videoRef.value.currentTime = clamped
  }
})

// When the active clip changes (src will reload), remember where we need to seek
watch(() => activeClip.value?.id, () => {
  if (isLibraryMode.value) return
  pendingSeek.value = getTimelineTargetTime(timelineStore.currentTime)
})

watch(videoElementSrc, () => {
  if (isLibraryMode.value) return
  if (!videoElementSrc.value) return
  pendingSeek.value = getTimelineTargetTime(timelineStore.currentTime)
})

watch(() => timelineStore.seekRequestToken, () => {
  if (isLibraryMode.value) return
  const targetTime = getTimelineTargetTime(timelineStore.currentTime)
  if (!videoRef.value || !canSeekVideo(videoRef.value)) {
    pendingSeek.value = targetTime
    return
  }
  applyMediaSeek(videoRef.value, targetTime, timelineStore.isPlaying)
})

// ── Video element events ─────────────────────────────────────────────────────
const onVideoLoaded = () => {
  if (!videoRef.value) return
  libraryDuration.value = videoRef.value.duration || 0

  if (isLibraryMode.value) {
    return
  }

  const targetTime =
    pendingSeek.value !== null
      ? pendingSeek.value
      : getTimelineTargetTime(timelineStore.currentTime)

  if (!canSeekVideo(videoRef.value)) {
    pendingSeek.value = targetTime
    return
  }

  pendingSeek.value = null
  applyMediaSeek(videoRef.value, targetTime, timelineStore.isPlaying)
}

/** When duration/buffer becomes valid, apply a seek that was deferred from loadedmetadata */
const onVideoCanPlay = () => {
  if (!videoRef.value || isLibraryMode.value) return
  if (pendingSeek.value === null) return
  if (!canSeekVideo(videoRef.value)) return
  const targetTime = pendingSeek.value
  pendingSeek.value = null
  applyMediaSeek(videoRef.value, targetTime, timelineStore.isPlaying)
}

const onTimeUpdate = () => {
  if (!videoRef.value) return
  libraryCurrentTime.value = videoRef.value.currentTime
}

const onEnded = () => {
  if (isLibraryMode.value) {
    mediaStore.isPlaying = false
  } else {
    timelineStore.isPlaying = false
  }
}

// ── Display helpers ───────────────────────────────────────────────────────────
const displayCurrentTime = computed(() =>
  isLibraryMode.value ? libraryCurrentTime.value : timelineStore.currentTime
)
const displayDuration = computed(() =>
  isLibraryMode.value
    ? (activeAsset.value?.duration || libraryDuration.value)
    : (activeAsset.value?.duration || 0)
)
const displayIsPlaying = computed(() =>
  isLibraryMode.value ? mediaStore.isPlaying : timelineStore.isPlaying
)

const formatTime = (seconds: number) => {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  const f = Math.floor((seconds % 1) * 30)
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}:${f.toString().padStart(2, '0')}`
}
</script>

<template>
  <div class="flex-1 bg-[#0d1117] flex flex-col border-r border-white/5 overflow-hidden">
    <!-- Player Header -->
    <div class="h-10 px-4 flex items-center justify-between border-b border-white/5 bg-white/[0.02]">
      <div class="flex items-center gap-2">
        <div class="text-[10px] font-bold text-white/40 uppercase tracking-widest">Player</div>
        <!-- Mode pill -->
        <div
          v-if="isLibraryMode"
          class="px-2 py-0.5 rounded-full bg-teal-500/10 border border-teal-500/20 text-[9px] font-bold text-teal-400 uppercase tracking-widest transition-all"
        >
          Preview
        </div>
        <div
          v-else-if="activeClip"
          class="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[9px] font-bold text-white/30 uppercase tracking-widest"
        >
          Timeline
        </div>
      </div>
      <div class="flex items-center gap-2">
        <button class="p-1.5 text-white/30 hover:text-white/60">
          <Settings2 class="w-4 h-4" />
        </button>
        <button class="p-1.5 text-white/30 hover:text-white/60">
          <LayoutGrid class="w-4 h-4" />
        </button>
      </div>
    </div>

    <!-- Main Preview Area -->
    <div class="flex-1 flex overflow-hidden relative">
      <!-- Video Canvas Container -->
      <div class="flex-1 bg-[#090b0e] flex items-center justify-center p-8 relative overflow-hidden group">
        <!-- 16:9 Video Canvas -->
        <div class="aspect-video w-full h-auto max-h-full bg-black shadow-[0_0_50px_rgba(0,0,0,0.5)] border border-white/5 relative flex items-center justify-center overflow-hidden">

          <!-- Media Content -->
          <template v-if="activeAsset">
            <video
              v-if="activeAsset.type === 'video'"
              :key="videoElementSrc"
              ref="videoRef"
              :src="videoElementSrc"
              preload="auto"
              class="w-full h-full object-contain"
              :style="clipTransformStyle"
              @loadedmetadata="onVideoLoaded"
              @canplay="onVideoCanPlay"
              @timeupdate="onTimeUpdate"
              @ended="onEnded"
            ></video>
            <img
              v-else-if="activeAsset.type === 'image'"
              :src="previewUrl"
              class="w-full h-full object-contain"
              :style="clipTransformStyle"
            />
            <div v-else-if="activeAsset.type === 'audio'" class="flex flex-col items-center gap-4 text-teal-500/40">
              <Music class="w-16 h-16" />
              <span class="text-[9px] font-bold uppercase tracking-[0.3em]">{{ activeAsset.name }}</span>
            </div>
          </template>

          <div v-else-if="activeClip?.type === 'text'" class="flex items-center justify-center w-full h-full p-8" :style="clipTransformStyle">
            <p class="text-white text-2xl font-bold text-center drop-shadow-lg">{{ activeClip.textContent || 'Text' }}</p>
          </div>

          <div v-else class="flex flex-col items-center gap-4 text-white/5 select-none transition-opacity group-hover:opacity-10">
            <MonitorPlay class="w-16 h-16" />
            <span class="text-[9px] font-bold uppercase tracking-[0.3em]">No preview available</span>
          </div>

          <!-- Click-to-play overlay (library mode only) -->
          <button
            v-if="activeAsset?.type === 'video'"
            class="absolute inset-0 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity bg-black/20 group/play"
            @click.stop="togglePlay"
          >
            <div class="w-14 h-14 rounded-full bg-black/60 backdrop-blur-sm border border-white/20 flex items-center justify-center group-hover/play:scale-110 transition-transform shadow-xl">
              <component :is="displayIsPlaying ? Pause : Play" class="w-6 h-6 text-white fill-white ml-0.5" />
            </div>
          </button>

          <!-- Safe Area Guides -->
          <div class="absolute inset-4 border border-white/[0.03] pointer-events-none" />
          <div class="absolute inset-10 border border-white/[0.02] pointer-events-none border-dashed" />

          <!-- Decorative Corners -->
          <div class="absolute top-2 left-2 w-2 h-2 border-t border-l border-white/10" />
          <div class="absolute top-2 right-2 w-2 h-2 border-t border-r border-white/10" />
          <div class="absolute bottom-2 left-2 w-2 h-2 border-b border-l border-white/10" />
          <div class="absolute bottom-2 right-2 w-2 h-2 border-b border-r border-white/10" />
        </div>
      </div>
    </div>

    <!-- Player Bottom Bar -->
    <div class="h-10 border-t border-white/5 bg-white/[0.02] flex items-center justify-between px-6">
      <div class="text-[11px] font-mono text-white/60 tracking-wider">
        {{ formatTime(displayCurrentTime) }} <span class="text-white/20 mx-1">/</span> {{ formatTime(displayDuration) }}
      </div>

      <div class="flex items-center gap-6">
        <button
          @click="togglePlay"
          class="w-8 h-8 rounded-full flex items-center justify-center text-white/60 hover:text-white transition-all"
        >
          <component :is="displayIsPlaying ? Pause : Play" class="w-5 h-5 fill-current" />
        </button>
      </div>

      <div class="flex items-center gap-4">
        <button
          type="button"
          disabled
          title="Coming soon"
          class="flex items-center gap-1.5 px-2 py-1 rounded bg-white/5 text-[9px] font-bold text-white/20 uppercase cursor-not-allowed"
        >
          Full
        </button>
        <button
          type="button"
          disabled
          title="Coming soon"
          class="flex items-center gap-1.5 px-2 py-1 rounded bg-white/5 text-[9px] font-bold text-white/20 uppercase cursor-not-allowed"
        >
          Ratio
        </button>
        <button type="button" disabled title="Coming soon" class="p-1.5 text-white/15 cursor-not-allowed">
          <Maximize2 class="w-4 h-4" />
        </button>
      </div>
    </div>
  </div>
</template>
