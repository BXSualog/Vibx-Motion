import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useTimelineStore, MAIN_TRACK_ID } from '../stores/timeline.store'
import { useProjectStore } from '../stores/project.store'

describe('timeline store', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    const projectStore = useProjectStore()
    projectStore.createProject('Test')
  })

  it('packs main track clips when magnetic', () => {
    const timeline = useTimelineStore()
    timeline.isMagnetic = true
    timeline.addClip({
      id: 'a',
      assetId: 'asset-1',
      type: 'video',
      startTime: 0,
      duration: 2,
      trackId: MAIN_TRACK_ID,
      position: 5,
    })
    timeline.addClip({
      id: 'b',
      assetId: 'asset-2',
      type: 'video',
      startTime: 0,
      duration: 3,
      trackId: MAIN_TRACK_ID,
      position: 10,
    })
    const main = timeline.clips.filter((c) => c.trackId === MAIN_TRACK_ID).sort((a, b) => a.position - b.position)
    expect(main[0].position).toBe(0)
    expect(main[1].position).toBe(2)
  })

  it('splits clip at playhead', () => {
    const timeline = useTimelineStore()
    timeline.addClip({
      id: 'c1',
      assetId: 'asset-1',
      type: 'video',
      startTime: 0,
      duration: 4,
      trackId: MAIN_TRACK_ID,
      position: 0,
    })
    timeline.currentTime = 2
    timeline.splitAtPlayhead()
    expect(timeline.clips.length).toBe(2)
    expect(timeline.clips[0].duration).toBeCloseTo(2)
    expect(timeline.clips[1].duration).toBeCloseTo(2)
  })

  it('supports undo after add', () => {
    const timeline = useTimelineStore()
    timeline.addClip({
      id: 'x',
      assetId: 'a',
      type: 'video',
      startTime: 0,
      duration: 1,
      trackId: MAIN_TRACK_ID,
      position: 0,
    })
    expect(timeline.clips.length).toBe(1)
    timeline.undo()
    expect(timeline.clips.length).toBe(0)
  })
})
