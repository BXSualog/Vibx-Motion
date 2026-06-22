import { defineStore } from 'pinia'
import { ref, watch, computed } from 'vue'
import { useStorage } from '@vueuse/core'
import { useProjectStore } from './project.store'
import { useMediaStore } from './media.store'

/** Primary storyline — gap-closed edits apply only on this track. */
export const MAIN_TRACK_ID = 'main' as const

const LEGACY_VIDEO_TRACK = 'v1'
const LEGACY_AUDIO_TRACK = 'a1'

export interface ClipTransform {
  scale: number
  positionX: number
  positionY: number
  rotate: number
}

export interface Clip {
  id: string
  projectId: string
  assetId: string
  type: 'video' | 'audio' | 'image' | 'text'
  startTime: number // in seconds
  duration: number // in seconds
  trackId: string
  position: number // position in the track in seconds
  transform?: ClipTransform
  textContent?: string
}

export interface Track {
  id: string
  type: 'video' | 'audio'
  name: string
  order: number
}

export const useTimelineStore = defineStore('timeline', () => {
  const tracks = useStorage<Track[]>('vibx-timeline-tracks', [
    { id: MAIN_TRACK_ID, type: 'video', name: 'Main', order: 0 },
    { id: 'el1', type: 'video', name: 'Elements', order: 1 },
    { id: 'el2', type: 'video', name: 'Elements', order: 2 },
    { id: 'el3', type: 'video', name: 'Elements', order: 3 },
  ])
  const allClips = useStorage<Clip[]>('vibx-timeline-clips', [])
  
  const clips = computed(() => {
    const projectStore = useProjectStore()
    if (!projectStore.currentProject) return []
    return allClips.value.filter(c => c.projectId === projectStore.currentProject!.id)
  })

  /** Tracks top-to-bottom: Main first, then overlay / element rows. */
  const orderedTracks = computed(() => [...tracks.value].sort((a, b) => a.order - b.order))

  /** One-time migration from legacy v1 / a1 layout. Call after `closeGaps` exists. */
  const migrateTimelineLayout = () => {
    allClips.value = allClips.value.map((c) => {
      if (c.trackId === LEGACY_VIDEO_TRACK) return { ...c, trackId: MAIN_TRACK_ID }
      if (c.trackId === LEGACY_AUDIO_TRACK) return { ...c, trackId: 'el1' }
      return c
    })

    if (tracks.value.some((t) => t.id === MAIN_TRACK_ID)) return

    tracks.value = [
      { id: MAIN_TRACK_ID, type: 'video', name: 'Main', order: 0 },
      { id: 'el1', type: 'video', name: 'Elements', order: 1 },
      { id: 'el2', type: 'video', name: 'Elements', order: 2 },
      { id: 'el3', type: 'video', name: 'Elements', order: 3 },
    ]
  }
  const isPlaying = ref(false)
  const currentTime = ref(0)
  const seekRequestToken = ref(0)
  const zoomLevel = ref(10) // pixels per second
  const selectedClipId = ref<string | null>(null)
  const isMagnetic = useStorage('vibx-timeline-magnetic', true)
  const undoStack = ref<Clip[][]>([])
  const redoStack = ref<Clip[][]>([])
  const MAX_HISTORY = 100

  const requestSeekSync = () => {
    seekRequestToken.value += 1
  }

  let playTicker: number | null = null
  let lastTickTime = 0

  const cloneClips = (arr: Clip[]) => arr.map(c => ({ ...c }))
  const pushUndoSnapshot = () => {
    undoStack.value.push(cloneClips(allClips.value))
    if (undoStack.value.length > MAX_HISTORY) undoStack.value.shift()
    // Once a new edit happens, redo history is no longer valid.
    redoStack.value = []
  }

  const restoreClipsSnapshot = (snapshot: Clip[]) => {
    allClips.value = cloneClips(snapshot)
    const stillExists = allClips.value.some(c => c.id === selectedClipId.value)
    if (!stillExists) selectedClipId.value = null
    if (isMagnetic.value) closeGaps()
    requestSeekSync()
  }

  const canUndo = computed(() => undoStack.value.length > 0)
  const canRedo = computed(() => redoStack.value.length > 0)

  const undo = () => {
    if (!canUndo.value) return
    const prev = undoStack.value.pop()
    if (!prev) return
    redoStack.value.push(cloneClips(allClips.value))
    restoreClipsSnapshot(prev)
  }

  const redo = () => {
    if (!canRedo.value) return
    const next = redoStack.value.pop()
    if (!next) return
    undoStack.value.push(cloneClips(allClips.value))
    restoreClipsSnapshot(next)
  }

  const togglePlay = () => {
    // Prevent playing if there are no clips in the timeline
    if (!isPlaying.value && clips.value.length === 0) return
    isPlaying.value = !isPlaying.value
  }

  watch(isPlaying, (playing) => {
    if (playing) {
      if (playTicker === null) {
        lastTickTime = performance.now()
        startTicker()
      }
    } else {
      stopTicker()
    }
  })

  const startTicker = () => {
    const tick = (now: number) => {
      if (!isPlaying.value) return
      const delta = (now - lastTickTime) / 1000
      lastTickTime = now
      
      currentTime.value += delta
      
      // Stop playback if we reach the end (simple heuristic: 10 mins for now or max clip position)
      const maxTime = Math.max(...clips.value.map(c => c.position + c.duration), 0)
      if (currentTime.value > maxTime + 1) { // small buffer
        isPlaying.value = false
        stopTicker()
      } else {
        playTicker = requestAnimationFrame(tick)
      }
    }
    playTicker = requestAnimationFrame(tick)
  }

  const stopTicker = () => {
    if (playTicker !== null) {
      cancelAnimationFrame(playTicker)
      playTicker = null
    }
  }

  const addClip = (clip: Omit<Clip, 'projectId'>) => {
    const projectStore = useProjectStore()
    if (!projectStore.currentProject) return
    pushUndoSnapshot()
    allClips.value.push({ ...clip, projectId: projectStore.currentProject.id } as Clip)
    if (isMagnetic.value) closeGaps()
    else updateProjectMeta()
  }

  const deleteClipsByProjectId = (projectId: string) => {
    allClips.value = allClips.value.filter((c) => c.projectId !== projectId)
    if (selectedClipId.value) {
      const stillExists = allClips.value.some((c) => c.id === selectedClipId.value)
      if (!stillExists) selectedClipId.value = null
    }
  }

  const updateClip = (id: string, patch: Partial<Clip>, skipUndo = false) => {
    const idx = allClips.value.findIndex((c) => c.id === id)
    if (idx === -1) return
    if (!skipUndo) pushUndoSnapshot()
    allClips.value[idx] = { ...allClips.value[idx], ...patch }
    if (isMagnetic.value) closeGaps()
    else updateProjectMeta()
  }

  const moveClip = (id: string, position: number, trackId?: string, skipUndo = false) => {
    const clip = allClips.value.find((c) => c.id === id)
    if (!clip) return
    if (!skipUndo) pushUndoSnapshot()
    const patch: Partial<Clip> = { position: Math.max(0, position) }
    if (trackId) patch.trackId = trackId
    const idx = allClips.value.findIndex((c) => c.id === id)
    allClips.value[idx] = { ...allClips.value[idx], ...patch }
    if (!skipUndo) {
      if (isMagnetic.value) closeGaps()
      else updateProjectMeta()
      requestSeekSync()
    }
  }

  const trimClipEdge = (id: string, edge: 'left' | 'right', deltaSeconds: number, skipUndo = false) => {
    const clip = allClips.value.find((c) => c.id === id)
    if (!clip || Math.abs(deltaSeconds) < 1e-6) return

    const mediaStore = useMediaStore()
    const asset = mediaStore.allAssets.find((a) => a.id === clip.assetId)
    const maxSource = asset?.duration || clip.duration + clip.startTime

    if (!skipUndo) pushUndoSnapshot()
    const idx = allClips.value.findIndex((c) => c.id === id)
    let next = { ...clip }

    if (edge === 'left') {
      const newStart = Math.max(0, clip.startTime + deltaSeconds)
      const newDuration = clip.duration - deltaSeconds
      const newPosition = clip.position + deltaSeconds
      if (newDuration < MIN_SPLIT_SEGMENT || newStart < 0) return
      next = { ...clip, startTime: newStart, duration: newDuration, position: newPosition }
    } else {
      const newDuration = clip.duration + deltaSeconds
      if (newDuration < MIN_SPLIT_SEGMENT) return
      if (clip.startTime + newDuration > maxSource + 0.01 && asset?.type === 'video') return
      next = { ...clip, duration: newDuration }
    }

    allClips.value[idx] = next
    if (!skipUndo) {
      if (isMagnetic.value) closeGaps()
      else updateProjectMeta()
      requestSeekSync()
    }
  }

  const finalizeClipEdit = () => {
    if (isMagnetic.value) closeGaps()
    else updateProjectMeta()
    requestSeekSync()
  }

  const beginClipEdit = () => {
    pushUndoSnapshot()
  }

  const updateClipTransform = (id: string, transform: Partial<ClipTransform>) => {
    const clip = allClips.value.find((c) => c.id === id)
    if (!clip) return
    const current = clip.transform ?? { scale: 100, positionX: 0, positionY: 0, rotate: 0 }
    updateClip(id, { transform: { ...current, ...transform } }, true)
  }

  const addTextClip = (text: string, trackId: string, position: number, duration = 5) => {
    const projectStore = useProjectStore()
    if (!projectStore.currentProject) return
    pushUndoSnapshot()
    allClips.value.push({
      id: crypto.randomUUID(),
      projectId: projectStore.currentProject.id,
      assetId: '',
      type: 'text',
      startTime: 0,
      duration,
      trackId,
      position,
      textContent: text,
      transform: { scale: 100, positionX: 0, positionY: 0, rotate: 0 },
    })
    if (isMagnetic.value) closeGaps()
    else updateProjectMeta()
  }

  const updateProjectMeta = () => {
    const projectStore = useProjectStore()
    const currentProjectId = projectStore.currentProject?.id
    if (!currentProjectId) return

    const projectClips = allClips.value.filter((c) => c.projectId === currentProjectId)
    let maxDuration = 0
    for (const c of projectClips) {
      const end = c.position + c.duration
      if (end > maxDuration) maxDuration = end
    }

    if (projectStore.currentProject) {
      projectStore.currentProject.duration = maxDuration
    }
  }

  const removeClip = (id: string) => {
    pushUndoSnapshot()
    allClips.value = allClips.value.filter(c => c.id !== id)
    if (selectedClipId.value === id) {
      selectedClipId.value = null
    }
    if (isMagnetic.value) closeGaps()
    else updateProjectMeta()
  }

  /** Min length of each part after split (seconds). */
  const MIN_SPLIT_SEGMENT = 0.05

  /**
   * Split the clip under the playhead into two clips at `currentTime`.
   * Prefer the selected clip if the playhead lies inside it; otherwise uses any clip under the head.
   * Second segment keeps `startTime` offset so preview maps to correct media frames.
   */
  const splitAtPlayhead = () => {
    const projectStore = useProjectStore()
    const projectId = projectStore.currentProject?.id
    if (!projectId) return

    const T = currentTime.value
    const eps = MIN_SPLIT_SEGMENT
    const projectClips = allClips.value.filter(c => c.projectId === projectId)

    let clip: Clip | undefined
    const selected = selectedClipId.value
      ? projectClips.find(c => c.id === selectedClipId.value)
      : undefined

    const containsSplitPoint = (c: Clip) =>
      T > c.position + eps && T < c.position + c.duration - eps

    if (selected && containsSplitPoint(selected)) clip = selected
    if (!clip) clip = projectClips.find(c => containsSplitPoint(c))

    if (!clip) return

    const idx = allClips.value.findIndex(c => c.id === clip!.id)
    if (idx === -1) return

    const leftDuration = T - clip.position
    const rightDuration = clip.duration - leftDuration
    if (leftDuration < eps || rightDuration < eps) return

    pushUndoSnapshot()

    const leftClip: Clip = {
      ...clip,
      duration: leftDuration,
    }
    const rightClip: Clip = {
      ...clip,
      id: crypto.randomUUID(),
      position: T,
      duration: rightDuration,
      startTime: clip.startTime + leftDuration,
    }

    const next = [...allClips.value]
    next[idx] = leftClip
    next.splice(idx + 1, 0, rightClip)
    allClips.value = next

    selectedClipId.value = rightClip.id
    if (isMagnetic.value) closeGaps()
    else updateProjectMeta()
    requestSeekSync()
  }

  const maybeCloseGaps = () => {
    if (isMagnetic.value) closeGaps()
    else updateProjectMeta()
  }

  /** True if split would succeed at the current playhead (for toolbar affordance). */
  const canSplitAtPlayhead = computed(() => {
    const projectStore = useProjectStore()
    const projectId = projectStore.currentProject?.id
    if (!projectId || clips.value.length === 0) return false

    const T = currentTime.value
    const eps = MIN_SPLIT_SEGMENT

    const selected = selectedClipId.value
      ? clips.value.find(c => c.id === selectedClipId.value)
      : undefined
    const contains = (c: Clip) =>
      T > c.position + eps && T < c.position + c.duration - eps

    if (selected && contains(selected)) return true
    return clips.value.some(c => contains(c))
  })

  const trimLeftAtPlayhead = () => {
    const projectStore = useProjectStore()
    const projectId = projectStore.currentProject?.id
    if (!projectId) return

    const T = currentTime.value
    const eps = MIN_SPLIT_SEGMENT
    const projectClips = allClips.value.filter(c => c.projectId === projectId)

    let clip: Clip | undefined
    const selected = selectedClipId.value
      ? projectClips.find(c => c.id === selectedClipId.value)
      : undefined

    const containsSplitPoint = (c: Clip) =>
      T > c.position + eps && T < c.position + c.duration - eps

    if (selected && containsSplitPoint(selected)) clip = selected
    if (!clip) clip = projectClips.find(c => containsSplitPoint(c))

    if (!clip) return

    const idx = allClips.value.findIndex(c => c.id === clip!.id)
    if (idx === -1) return

    const leftDuration = T - clip.position
    const rightDuration = clip.duration - leftDuration
    if (leftDuration < eps || rightDuration < eps) return

    pushUndoSnapshot()

    const newClip: Clip = {
      ...clip,
      position: T,
      duration: rightDuration,
      startTime: clip.startTime + leftDuration,
    }

    const next = [...allClips.value]
    next[idx] = newClip
    allClips.value = next

    selectedClipId.value = newClip.id
    maybeCloseGaps()
    requestSeekSync()
  }

  const trimRightAtPlayhead = () => {
    const projectStore = useProjectStore()
    const projectId = projectStore.currentProject?.id
    if (!projectId) return

    const T = currentTime.value
    const eps = MIN_SPLIT_SEGMENT
    const projectClips = allClips.value.filter(c => c.projectId === projectId)

    let clip: Clip | undefined
    const selected = selectedClipId.value
      ? projectClips.find(c => c.id === selectedClipId.value)
      : undefined

    const containsSplitPoint = (c: Clip) =>
      T > c.position + eps && T < c.position + c.duration - eps

    if (selected && containsSplitPoint(selected)) clip = selected
    if (!clip) clip = projectClips.find(c => containsSplitPoint(c))

    if (!clip) return

    const idx = allClips.value.findIndex(c => c.id === clip!.id)
    if (idx === -1) return

    const leftDuration = T - clip.position
    const rightDuration = clip.duration - leftDuration
    if (leftDuration < eps || rightDuration < eps) return

    pushUndoSnapshot()

    const newClip: Clip = {
      ...clip,
      duration: leftDuration,
    }

    const next = [...allClips.value]
    next[idx] = newClip
    allClips.value = next

    selectedClipId.value = newClip.id
    maybeCloseGaps()
    requestSeekSync()
  }

  const closeGaps = () => {
    const projectStore = useProjectStore()
    const currentProjectId = projectStore.currentProject?.id
    if (!currentProjectId) return

    const projectClips = allClips.value.filter(c => c.projectId === currentProjectId)
    const otherClips = allClips.value.filter(c => c.projectId !== currentProjectId)

    // Main track: pack clips sequentially (magnetic storyline).
    const mainClips = projectClips
      .filter((c) => c.trackId === MAIN_TRACK_ID)
      .sort((a, b) => a.position - b.position)

    let pos = 0
    const updatedMain = mainClips.map((clip) => {
      const updated = { ...clip, position: pos }
      pos += clip.duration
      return updated
    })

    // Element / overlay tracks: keep user positions (any frame, gaps allowed).
    const elementClips = projectClips.filter((c) => c.trackId !== MAIN_TRACK_ID)
    const updatedProjectClips = [...updatedMain, ...elementClips]

    let maxDuration = 0
    for (const c of updatedProjectClips) {
      const end = c.position + c.duration
      if (end > maxDuration) maxDuration = end
    }

    allClips.value = [...otherClips, ...updatedProjectClips]

    // Update project duration and thumbnail
    if (projectStore.currentProject) {
      projectStore.currentProject.duration = maxDuration

      const firstVisualClip = updatedProjectClips.find((c) => c.type === 'video' || c.type === 'image')
      if (firstVisualClip) {
        const mediaStore = useMediaStore()
        // Try to find the asset and set the thumbnail
        const asset = mediaStore.allAssets.find(a => a.id === firstVisualClip.assetId || a.name === firstVisualClip.assetId)

        if (asset) {
          if (asset.thumbnail) {
            projectStore.currentProject = { ...projectStore.currentProject, thumbnailUrl: asset.thumbnail }
          } else {
            // If asset has no thumbnail, trigger generation and update project once ready
            mediaStore.generateThumbnailForAsset(asset.id).then((thumb: string) => {
              if (thumb && projectStore.currentProject) {
                projectStore.currentProject = { ...projectStore.currentProject, thumbnailUrl: thumb }
              }
            })
          }
        }
      } else if (projectClips.length === 0 && projectStore.currentProject.thumbnailUrl) {
        // Only clear if the project actually has no clips at all
        projectStore.currentProject = { ...projectStore.currentProject, thumbnailUrl: '' }
      }
    }
  }

  migrateTimelineLayout()
  closeGaps()

  return {
    tracks,
    orderedTracks,
    MAIN_TRACK_ID,
    allClips,
    clips,
    isPlaying,
    currentTime,
    seekRequestToken,
    zoomLevel,
    selectedClipId,
    requestSeekSync,
    canUndo,
    canRedo,
    undo,
    redo,
    togglePlay,
    addClip,
    removeClip,
    splitAtPlayhead,
    canSplitAtPlayhead,
    trimLeftAtPlayhead,
    trimRightAtPlayhead,
    closeGaps,
    isMagnetic,
    deleteClipsByProjectId,
    updateClip,
    moveClip,
    trimClipEdge,
    updateClipTransform,
    addTextClip,
    maybeCloseGaps,
    finalizeClipEdit,
    beginClipEdit,
  }
})
