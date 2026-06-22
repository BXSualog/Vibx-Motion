<script setup lang="ts">
import { ref, onUnmounted, onMounted } from 'vue'
import { 
  MousePointer2, Scissors, Undo2, Redo2, 
  Magnet, ZoomIn, ZoomOut, Settings2,
  Volume2, Video, Layers, Trash2, Shield
} from 'lucide-vue-next'
import { useTimelineStore } from '@/stores/timeline.store'
import { useMediaStore } from '@/stores/media.store'
import { DEFAULT_IMAGE_DURATION } from '@/constants/media'

const timelineStore = useTimelineStore()
const mediaStore = useMediaStore()
const isDraggingPlayhead = ref(false)
const timelineTracksRef = ref<HTMLElement | null>(null)

const waveformPlaceholders = new Map<string, number[]>()

const getPlaceholderWaveform = (clipId: string) => {
  if (!waveformPlaceholders.has(clipId)) {
    const seed = clipId.split('').reduce((a, c) => a + c.charCodeAt(0), 0)
    const bars = Array.from({ length: 100 }, (_, i) => {
      const v = Math.sin((i + seed) * 0.7) * 0.5 + 0.5
      return 10 + v * 20
    })
    waveformPlaceholders.set(clipId, bars)
  }
  return waveformPlaceholders.get(clipId)!
}

type DragMode = 'move' | 'trim-left' | 'trim-right' | null
const dragState = ref<{
  mode: DragMode
  clipId: string
  startX: number
  startPosition: number
  startDuration: number
  startTime: number
  trackId: string
  trackHeight: number
} | null>(null)

onMounted(() => {
  if (timelineStore.isMagnetic) timelineStore.closeGaps()
  window.addEventListener('keydown', handleKeydown)
})

const handleKeydown = (e: KeyboardEvent) => {
  const isTextInput =
    e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
  const hasUndoModifier = e.ctrlKey || e.metaKey

  // Undo / Redo
  if (hasUndoModifier && !isTextInput) {
    const key = e.key.toLowerCase()
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault()
      timelineStore.undo()
      return
    }
    if ((key === 'z' && e.shiftKey) || key === 'y') {
      e.preventDefault()
      timelineStore.redo()
      return
    }
  }

  // Toggle Play/Pause on Space — timeline takes priority in editor
  if (e.code === 'Space' && !isTextInput) {
    e.preventDefault()
    mediaStore.selectedAssetId = null
    timelineStore.togglePlay()
    return
  }

  // Split at playhead (S) — like many NLEs
  if (
    (e.key === 's' || e.key === 'S') &&
    !isTextInput
  ) {
    e.preventDefault()
    timelineStore.splitAtPlayhead()
    return
  }

  // Only delete if something is selected and not in an input
  if (
    (e.key === 'Backspace' || e.key === 'Delete') && 
    timelineStore.selectedClipId && 
    !isTextInput
  ) {
    timelineStore.removeClip(timelineStore.selectedClipId)
  }
}

const formatTime = (seconds: number): string => {
  const mins: number = Math.floor(seconds / 60)
  const secs: number = Math.floor(seconds % 60)
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

const getAssetName = (assetId: string) => {
  const asset = mediaStore.allAssets.find(a => a.id === assetId || a.name === assetId)
  return asset ? asset.name.split('.')[0] : assetId
}

const getAssetWaveform = (assetId: string) => {
  const asset = mediaStore.allAssets.find(a => a.id === assetId || a.name === assetId)
  return asset?.waveform || []
}

const getAssetThumbnail = (assetId: string) => {
  const asset = mediaStore.allAssets.find(a => a.id === assetId || a.name === assetId)
  return asset?.thumbnail || ''
}

const updatePlayhead = (e: MouseEvent) => {
  // Keep the current playhead position if timeline is not ready.
  // Resetting to 0 here causes preview to jump back to 00:00 while scrubbing.
  if (!timelineTracksRef.value || timelineStore.clips.length === 0) {
    return
  }
  const rect = timelineTracksRef.value.getBoundingClientRect()
  const x = e.clientX - rect.left + timelineTracksRef.value.scrollLeft
  const nextTime = Math.max(0, x / timelineStore.zoomLevel)
  const maxTimelineTime = Math.max(
    ...timelineStore.clips.map((clip: any) => clip.position + clip.duration),
    0
  )
  timelineStore.currentTime = Math.min(nextTime, maxTimelineTime)
}

let wasPlayingBeforeDrag = false

const onMouseDown = (e: MouseEvent) => {
  // Deselect media asset when clicking timeline (cancels asset preview)
  mediaStore.selectedAssetId = null
  
  // Deselect if clicking the empty background of the tracks
  if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('min-w-[5000px]')) {
    timelineStore.selectedClipId = null
  }
  
  if (timelineStore.isPlaying) {
    wasPlayingBeforeDrag = true
    timelineStore.togglePlay()
  } else {
    wasPlayingBeforeDrag = false
  }
  
  isDraggingPlayhead.value = true
  updatePlayhead(e)
  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('mouseup', onMouseUp)
}

const onMouseMove = (e: MouseEvent) => {
  if (isDraggingPlayhead.value) {
    const container = timelineTracksRef.value
    if (container) {
      const rect = container.getBoundingClientRect()
      const edgeThreshold = 48
      const maxStep = 20

      if (e.clientX > rect.right - edgeThreshold) {
        const distanceIntoEdge = e.clientX - (rect.right - edgeThreshold)
        const step = Math.min(maxStep, Math.max(1, (distanceIntoEdge / edgeThreshold) * maxStep))
        container.scrollLeft += step
      } else if (e.clientX < rect.left + edgeThreshold) {
        const distanceIntoEdge = rect.left + edgeThreshold - e.clientX
        const step = Math.min(maxStep, Math.max(1, (distanceIntoEdge / edgeThreshold) * maxStep))
        container.scrollLeft -= step
      }
    }

    updatePlayhead(e)
  }
}

const onMouseUp = () => {
  isDraggingPlayhead.value = false
  window.removeEventListener('mousemove', onMouseMove)
  window.removeEventListener('mouseup', onMouseUp)

  // Force preview to align with final scrubbed frame before any resume-play.
  timelineStore.requestSeekSync()
  
  if (wasPlayingBeforeDrag) {
    timelineStore.togglePlay()
    wasPlayingBeforeDrag = false
  }
}

const handleDrop = (e: DragEvent, trackId: string) => {
  const assetData = e.dataTransfer?.getData('asset')
  if (!assetData) return
  
  const asset = JSON.parse(assetData)
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const x = e.clientX - rect.left
  const dropPosition = x / timelineStore.zoomLevel
  
  const duration =
    asset.duration ||
    (asset.type === 'image' ? DEFAULT_IMAGE_DURATION : asset.type === 'video' ? 5 : 2)

  timelineStore.addClip({
    id: crypto.randomUUID(),
    assetId: asset.id,
    type: asset.type,
    startTime: 0,
    duration,
    trackId,
    position: dropPosition,
  })
}

const getTrackIdAtY = (clientY: number): string | undefined => {
  const tracks = timelineStore.orderedTracks
  const container = timelineTracksRef.value
  if (!container) return undefined
  const trackEls = container.querySelectorAll('[data-track-id]')
  for (const el of trackEls) {
    const rect = el.getBoundingClientRect()
    if (clientY >= rect.top && clientY <= rect.bottom) {
      return (el as HTMLElement).dataset.trackId
    }
  }
  return tracks[0]?.id
}

const onClipMouseDown = (e: MouseEvent, clipId: string, mode: DragMode) => {
  e.stopPropagation()
  mediaStore.selectedAssetId = null
  timelineStore.selectedClipId = clipId
  const clip = timelineStore.clips.find((c) => c.id === clipId)
  if (!clip) return

  dragState.value = {
    mode,
    clipId,
    startX: e.clientX,
    startPosition: clip.position,
    startDuration: clip.duration,
    startTime: clip.startTime,
    trackId: clip.trackId,
    trackHeight: 0,
  }
  timelineStore.beginClipEdit()
  window.addEventListener('mousemove', onClipDragMove)
  window.addEventListener('mouseup', onClipDragEnd)
}

const onClipDragMove = (e: MouseEvent) => {
  if (!dragState.value) return
  const ds = dragState.value
  const deltaPx = e.clientX - ds.startX
  const deltaSec = deltaPx / timelineStore.zoomLevel

  if (ds.mode === 'move') {
    const trackId = getTrackIdAtY(e.clientY) ?? ds.trackId
    timelineStore.moveClip(ds.clipId, ds.startPosition + deltaSec, trackId, true)
  } else if (ds.mode === 'trim-left') {
    const clip = timelineStore.clips.find((c) => c.id === ds.clipId)
    if (!clip) return
    const newPosition = ds.startPosition + deltaSec
    const newDuration = ds.startDuration - deltaSec
    const newStart = ds.startTime + deltaSec
    if (newDuration < 0.05 || newStart < 0) return
    timelineStore.updateClip(ds.clipId, { position: newPosition, duration: newDuration, startTime: newStart }, true)
  } else if (ds.mode === 'trim-right') {
    const newDuration = ds.startDuration + deltaSec
    if (newDuration < 0.05) return
    timelineStore.updateClip(ds.clipId, { duration: newDuration }, true)
  }
}

const onClipDragEnd = () => {
  dragState.value = null
  window.removeEventListener('mousemove', onClipDragMove)
  window.removeEventListener('mouseup', onClipDragEnd)
  timelineStore.finalizeClipEdit()
}

const toggleMagnetic = () => {
  timelineStore.isMagnetic = !timelineStore.isMagnetic
  if (timelineStore.isMagnetic) timelineStore.closeGaps()
}

const handleWheel = (e: WheelEvent) => {
  if (e.ctrlKey) {
    e.preventDefault()
    const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1
    const newZoom = timelineStore.zoomLevel * zoomFactor
    timelineStore.zoomLevel = Math.max(10, Math.min(newZoom, 1000))
  }
}

onUnmounted(() => {
  window.removeEventListener('mousemove', onMouseMove)
  window.removeEventListener('mouseup', onMouseUp)
  window.removeEventListener('mousemove', onClipDragMove)
  window.removeEventListener('mouseup', onClipDragEnd)
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <div class="h-full bg-[#0d1117] border-t border-white/5 flex flex-col overflow-hidden select-none font-['Plus_Jakarta_Sans']">
    
    <!-- Timeline Toolbar -->
    <div class="h-10 border-b border-white/5 flex items-center justify-between px-4 bg-white/[0.02]">
      <div class="flex items-center gap-1">
        <div class="flex items-center gap-0.5 mr-2">
          <button
            type="button"
            title="Undo (Ctrl/Cmd + Z)"
            :disabled="!timelineStore.canUndo"
            class="p-1.5 rounded-lg transition-all"
            :class="timelineStore.canUndo
              ? 'text-white/40 hover:text-white/80 hover:bg-white/5'
              : 'text-white/15 cursor-not-allowed opacity-50'"
            @click="timelineStore.undo()"
          >
            <Undo2 class="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Redo (Ctrl/Cmd + Shift + Z or Ctrl/Cmd + Y)"
            :disabled="!timelineStore.canRedo"
            class="p-1.5 rounded-lg transition-all"
            :class="timelineStore.canRedo
              ? 'text-white/40 hover:text-white/80 hover:bg-white/5'
              : 'text-white/15 cursor-not-allowed opacity-50'"
            @click="timelineStore.redo()"
          >
            <Redo2 class="w-4 h-4" />
          </button>
        </div>

        <div class="w-[1px] h-4 bg-white/10 mx-1" />

        <div class="flex items-center gap-0.5 mx-2">
          <button
            type="button"
            title="Trim left to playhead"
            :disabled="!timelineStore.canSplitAtPlayhead"
            class="p-1.5 rounded-lg transition-all"
            :class="timelineStore.canSplitAtPlayhead
              ? 'text-teal-200/55 hover:text-teal-300 hover:bg-teal-500/10'
              : 'text-white/20 cursor-not-allowed opacity-60'"
            @click="timelineStore.trimLeftAtPlayhead()"
          >
             <div class="flex items-center text-[10px] font-mono tracking-tighter">]<span class="opacity-70">[</span></div>
          </button>
          <button
            type="button"
            title="Split clip at playhead (S)"
            :disabled="!timelineStore.canSplitAtPlayhead"
            class="p-1.5 rounded-lg transition-all min-w-[2rem] flex items-center justify-center border shadow-sm"
            :class="timelineStore.canSplitAtPlayhead
              ? 'text-teal-300 bg-teal-500/15 border-teal-500/35 hover:bg-teal-500/25 hover:border-teal-400/50 hover:text-teal-100'
              : 'text-white/20 bg-white/[0.02] border-white/10 cursor-not-allowed opacity-60'"
            @click="timelineStore.splitAtPlayhead()"
          >
             <Scissors class="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Trim right to playhead"
            :disabled="!timelineStore.canSplitAtPlayhead"
            class="p-1.5 rounded-lg transition-all"
            :class="timelineStore.canSplitAtPlayhead
              ? 'text-teal-200/55 hover:text-teal-300 hover:bg-teal-500/10'
              : 'text-white/20 cursor-not-allowed opacity-60'"
            @click="timelineStore.trimRightAtPlayhead()"
          >
             <div class="flex items-center text-[10px] font-mono tracking-tighter"><span class="opacity-70">]</span>[</div>
          </button>
        </div>

        <div class="w-[1px] h-4 bg-white/10 mx-1" />

        <div class="flex items-center gap-1 mx-2">
          <button 
            @click="timelineStore.selectedClipId && timelineStore.removeClip(timelineStore.selectedClipId)"
            class="p-1.5 transition-all"
            :class="timelineStore.selectedClipId ? 'text-red-400 hover:text-red-300' : 'text-white/20 hover:text-white/40 cursor-not-allowed'"
          >
            <Trash2 class="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Lock track (coming soon)"
            disabled
            class="p-1.5 text-white/15 cursor-not-allowed"
          >
            <Shield class="w-4 h-4" />
          </button>
        </div>

        <div class="w-[1px] h-4 bg-white/10 mx-1" />

        <div class="flex items-center gap-1 ml-2">
          <button class="p-1.5 text-teal-400 bg-teal-400/10 rounded-lg transition-all shadow-[0_0_10px_rgba(45,212,191,0.1)]">
            <MousePointer2 class="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div class="flex items-center gap-4">
        <div class="flex items-center gap-1 bg-white/5 p-1 rounded-lg">
          <button class="p-1 text-white/30 hover:text-white/60">
            <Volume2 class="w-3.5 h-3.5" />
          </button>
          <button 
            type="button"
            title="Toggle magnetic timeline"
            @click="toggleMagnetic"
            class="p-1 rounded transition-all"
            :class="timelineStore.isMagnetic ? 'text-teal-400 bg-teal-400/10' : 'text-white/30'"
          >
            <Magnet class="w-3.5 h-3.5" />
          </button>
        </div>

        <div class="flex items-center gap-3 bg-white/5 px-3 py-1 rounded-lg">
          <ZoomOut class="w-3 h-3 text-white/30" />
          <input 
            v-model="timelineStore.zoomLevel" 
            type="range" min="10" max="500" 
            class="w-24 accent-teal-400 h-1 bg-white/10 rounded-full appearance-none cursor-pointer"
          >
          <ZoomIn class="w-3 h-3 text-white/30" />
        </div>
      </div>
    </div>

    <!-- Timeline Content -->
    <div class="flex-1 flex overflow-hidden">
      
      <!-- Track Headers (Main pinned under ruler; element tracks below) -->
      <div class="w-14 border-r border-white/5 flex flex-col bg-white/[0.01] flex-shrink-0">
        <div class="h-6 border-b border-white/5 flex items-center justify-center shrink-0">
          <Settings2 class="w-3 h-3 text-white/10" />
        </div>
        <div
          v-for="track in timelineStore.orderedTracks"
          :key="track.id"
          class="border-b border-white/5 flex flex-col items-center justify-center gap-0.5 group relative shrink-0"
          :class="track.id === timelineStore.MAIN_TRACK_ID ? 'h-28' : 'h-24'"
        >
          <div
            class="rounded-md bg-white/5 group-hover:bg-white/10 flex items-center justify-center transition-all"
            :class="track.id === timelineStore.MAIN_TRACK_ID ? 'w-7 h-7' : 'w-6 h-6'"
          >
            <component
              :is="track.id === timelineStore.MAIN_TRACK_ID ? Video : Layers"
              class="text-white/25"
              :class="track.id === timelineStore.MAIN_TRACK_ID ? 'w-3.5 h-3.5' : 'w-3 h-3'"
            />
          </div>
          <span
            class="font-bold uppercase tracking-wider text-center leading-none px-0.5"
            :class="track.id === timelineStore.MAIN_TRACK_ID
              ? 'text-[7px] text-teal-500/70'
              : 'text-[6px] text-white/15'"
          >
            {{ track.id === timelineStore.MAIN_TRACK_ID ? 'Main' : track.id.toUpperCase() }}
          </span>
        </div>
      </div>

      <!-- Tracks Content -->
      <div 
        ref="timelineTracksRef"
        class="flex-1 overflow-x-auto relative bg-black/20 custom-scrollbar"
        @mousedown="onMouseDown"
        @wheel="handleWheel"
      >
        <div class="relative min-w-[5000px]">
          <!-- Ruler — flush above Main track -->
          <div class="h-6 border-b border-white/5 relative select-none bg-white/[0.02] sticky top-0 z-20 overflow-hidden shrink-0">
            <div 
              v-for="i in 100" :key="i" 
              class="absolute bottom-0 flex flex-col items-start"
              :style="{ left: (i-1) * 5 * timelineStore.zoomLevel + 'px' }"
            >
              <div class="h-1.5 w-[1px] bg-white/10 mb-0.5" />
              <span 
                class="text-[9px] text-white/10 font-mono transition-transform"
                :class="i === 1 ? 'translate-x-0' : '-translate-x-1/2'"
              >
                {{ formatTime((i-1) * 5) }}
              </span>
            </div>
          </div>

          <!-- Stacked tracks -->
          <div class="flex flex-col">
            <div
              v-for="track in timelineStore.orderedTracks"
              :key="track.id"
              :data-track-id="track.id"
              class="border-b border-white/[0.04] relative group shrink-0"
              :class="[
                track.id === timelineStore.MAIN_TRACK_ID ? 'h-28 ring-1 ring-inset ring-teal-500/[0.08]' : 'h-24',
              ]"
              @dragover.prevent
              @drop="handleDrop($event, track.id)"
            >
              <div
                class="absolute inset-0 transition-colors pointer-events-none"
                :class="track.id === timelineStore.MAIN_TRACK_ID
                  ? 'bg-teal-500/[0.02] group-hover:bg-teal-500/[0.04]'
                  : 'bg-white/[0.01] group-hover:bg-white/[0.02]'"
              />

              <div
                v-if="timelineStore.clips.filter((c: any) => c.trackId === track.id).length === 0"
                class="absolute inset-0 flex items-center justify-center opacity-[0.07] pointer-events-none px-2"
              >
                <div class="border border-dashed border-white/40 w-full h-[calc(100%-8px)] rounded-md flex items-center justify-center">
                  <span class="text-[8px] font-bold uppercase tracking-widest text-center px-1">
                    {{ track.id === timelineStore.MAIN_TRACK_ID ? 'Main story' : 'Elements' }}
                  </span>
                </div>
              </div>

              <div 
                v-for="clip in timelineStore.clips.filter((c: any) => c.trackId === track.id)" 
                :key="clip.id"
                class="absolute top-1 bottom-1 rounded border flex flex-col transition-all cursor-move group/clip shadow-2xl overflow-hidden bg-[#0A1A18]"
                :class="timelineStore.selectedClipId === clip.id ? 'border-teal-400 z-30 ring-1 ring-teal-400' : 'border-[#143E38] hover:border-teal-500/50'"
                :style="{ left: clip.position * timelineStore.zoomLevel + 'px', width: clip.duration * timelineStore.zoomLevel + 'px' }"
                @mousedown.stop="onClipMouseDown($event, clip.id, 'move')"
              >
                <!-- Top Info Bar -->
                <div class="h-4 flex items-center px-1.5 bg-[#0F2824] border-b border-[#143E38] text-[10px] text-teal-100/90 font-medium z-10 shrink-0 gap-2">
                   <span class="truncate">{{ clip.type === 'text' ? (clip.textContent || 'Text') : getAssetName(clip.assetId) }}</span>
                   <span class="opacity-50 font-mono text-[9px]">{{ formatTime(clip.duration) }}</span>
                </div>

                <!-- Background: Filmstrip -->
                <div class="flex-1 relative overflow-hidden bg-black/60">
                  <div v-if="clip.type === 'video'" class="absolute inset-0 flex opacity-90 pointer-events-none">
                    <div v-for="i in 12" :key="i" class="h-full aspect-video border-r border-black/80 relative overflow-hidden flex-shrink-0 bg-cover bg-center" :style="{ backgroundImage: 'url(' + getAssetThumbnail(clip.assetId) + ')' }">
                    </div>
                  </div>
                </div>

                <!-- Audio Waveform Visualization -->
                <div class="h-[22px] bg-[#0A1D1A] border-t border-[#143E38] flex items-end gap-[1px] px-0.5 pointer-events-none z-10 shrink-0">
                  <div v-if="getAssetWaveform(clip.assetId).length > 0" class="flex-1 h-full flex items-end gap-[1px]">
                     <div v-for="(val, i) in getAssetWaveform(clip.assetId)" :key="i" class="flex-1 bg-[#00A896] rounded-t-[1px] transition-all duration-300" :style="{ height: val + '%' }"></div>
                  </div>
                  <div v-else class="flex-1 h-full flex items-end gap-[1px] opacity-50">
                     <div v-for="(val, i) in getPlaceholderWaveform(clip.id)" :key="i" class="flex-1 bg-[#00A896]/30 rounded-t-[1px]" :style="{ height: val + '%' }"></div>
                  </div>
                </div>

                <!-- Selection/Hover Overlay -->
                <div class="absolute inset-0 bg-teal-500/0 group-hover:bg-teal-500/10 transition-colors pointer-events-none z-20" />
                
                <!-- Resize Handles -->
                <div
                  class="absolute inset-y-0 left-0 w-1.5 bg-white/0 group-hover:bg-white/20 hover:!bg-white/60 cursor-ew-resize transition-all z-30"
                  @mousedown.stop="onClipMouseDown($event, clip.id, 'trim-left')"
                />
                <div
                  class="absolute inset-y-0 right-0 w-1.5 bg-white/0 group-hover:bg-white/20 hover:!bg-white/60 cursor-ew-resize transition-all z-30"
                  @mousedown.stop="onClipMouseDown($event, clip.id, 'trim-right')"
                />
              </div>
            </div>
          </div>

          <!-- Playhead: spans ruler + all tracks -->
          <div 
            v-if="timelineStore.clips.length > 0"
            class="absolute top-0 bottom-0 w-0.5 bg-teal-400 z-30 shadow-[0_0_10px_rgba(45,212,191,0.5)] pointer-events-none"
            :style="{ left: timelineStore.currentTime * timelineStore.zoomLevel + 'px' }"
          >
            <div 
              class="absolute top-0 left-1/2 -translate-x-1/2 w-3 h-3 bg-teal-400 rotate-45 shadow-lg cursor-ew-resize pointer-events-auto"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.custom-scrollbar::-webkit-scrollbar {
  width: 4px;
  height: 4px;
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
</style>
