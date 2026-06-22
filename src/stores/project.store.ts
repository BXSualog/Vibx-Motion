import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import { useStorage } from '@vueuse/core'
import { useTimelineStore } from './timeline.store'
import { useMediaStore } from './media.store'

export interface Project {
  id: string
  name: string
  resolution: { width: number; height: number }
  fps: number
  createdAt: number
  updatedAt: number
  color?: string // For UI theme
  thumbnailUrl?: string // For project thumbnail
  duration?: number // Total timeline duration
}

export const useProjectStore = defineStore('project', () => {
  // Persistence using useStorage (acts as our local database)
  const currentProject = ref<Project | null>(null)
  const allProjects = useStorage<Project[]>('vibx-projects', [])

  const recentProjects = computed(() => {
    return [...allProjects.value].sort((a, b) => b.updatedAt - a.updatedAt)
  })

  // Automatically sync changes from currentProject back to the allProjects list
  watch(currentProject, (newVal) => {
    if (newVal) {
      const index = allProjects.value.findIndex(p => p.id === newVal.id)
      if (index !== -1) {
        // Only update if there are actual changes to avoid infinite loops if any
        // but simple assignment is usually fine with useStorage
        allProjects.value[index] = { ...newVal, updatedAt: Date.now() }
      }
    }
  }, { deep: true })

  const createProject = (name: string) => {
    const id = crypto.randomUUID()
    const newProject: Project = {
      id,
      name,
      resolution: { width: 1920, height: 1080 },
      fps: 30,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      color: getRandomGradient()
    }
    allProjects.value.push(newProject)
    currentProject.value = newProject
    return newProject
  }

  const deleteProject = (id: string) => {
    allProjects.value = allProjects.value.filter(p => p.id !== id)
    if (currentProject.value?.id === id) {
      currentProject.value = null
    }
    useTimelineStore().deleteClipsByProjectId(id)
    useMediaStore().deleteAssetsByProjectId(id)
  }

  const updateProject = (project: Project) => {
    const index = allProjects.value.findIndex(p => p.id === project.id)
    if (index !== -1) {
      allProjects.value[index] = { ...project, updatedAt: Date.now() }
    }
  }

  const renameProject = (id: string, name: string) => {
    const trimmed = name.trim()
    if (!trimmed) return
    const index = allProjects.value.findIndex(p => p.id === id)
    if (index === -1) return
    allProjects.value[index] = { ...allProjects.value[index], name: trimmed, updatedAt: Date.now() }
    if (currentProject.value?.id === id) {
      currentProject.value = { ...currentProject.value, name: trimmed, updatedAt: Date.now() }
    }
  }

  const openProjectById = (id: string) => {
    const project = allProjects.value.find(p => p.id === id)
    if (project) currentProject.value = project
    return project ?? null
  }

  // Helper for generating UI gradients for new projects
  function getRandomGradient() {
    const gradients = [
      'from-teal-900 to-emerald-900',
      'from-teal-800 to-cyan-900',
      'from-teal-700 to-teal-900',
      'from-cyan-900 to-blue-900'
    ]
    return gradients[Math.floor(Math.random() * gradients.length)]
  }

  const showExportModal = ref(false)
  
  return {
    currentProject,
    allProjects,
    recentProjects,
    createProject,
    deleteProject,
    updateProject,
    renameProject,
    openProjectById,
    showExportModal
  }
})
