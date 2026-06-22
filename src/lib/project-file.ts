import type { Project } from '@/stores/project.store'
import type { Clip } from '@/stores/timeline.store'
import type { MediaAsset } from '@/stores/media.store'

export interface VibxProjectFile {
  version: 1
  savedAt: string
  project: Project
  clips: Clip[]
  assets: MediaAsset[]
}

export function serializeProject(
  project: Project,
  clips: Clip[],
  assets: MediaAsset[]
): string {
  const payload: VibxProjectFile = {
    version: 1,
    savedAt: new Date().toISOString(),
    project,
    clips: clips.filter((c) => c.projectId === project.id),
    assets: assets.filter((a) => a.projectId === project.id),
  }
  return JSON.stringify(payload, null, 2)
}

export function parseProjectFile(contents: string): VibxProjectFile {
  const data = JSON.parse(contents) as VibxProjectFile
  if (!data.project?.id) throw new Error('Invalid VibX project file')
  return data
}
