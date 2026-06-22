<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { Play, ChevronDown, Download, ChevronRight } from 'lucide-vue-next'
import { useProjectStore } from '@/stores/project.store'
import { useTimelineStore } from '@/stores/timeline.store'
import { useMediaStore } from '@/stores/media.store'
import { useToastStore } from '@/stores/toast.store'
import { useRouter } from 'vue-router'
import { ipc, isElectron } from '@/lib/ipc'
import { serializeProject } from '@/lib/project-file'

const projectStore = useProjectStore()
const timelineStore = useTimelineStore()
const mediaStore = useMediaStore()
const toastStore = useToastStore()
const router = useRouter()

const isMenuOpen = ref(false)
const showFileSubmenu = ref(false)

const closeMenu = (e: Event) => {
  if (!(e.target as HTMLElement).closest('.menu-container')) {
    isMenuOpen.value = false
    showFileSubmenu.value = false
  }
}

onMounted(() => document.addEventListener('click', closeMenu))
onUnmounted(() => document.removeEventListener('click', closeMenu))

const goHome = () => {
  router.push('/')
  isMenuOpen.value = false
}

const saveProject = async () => {
  const project = projectStore.currentProject
  if (!project) return
  if (!isElectron()) {
    toastStore.info('Save project file requires the desktop app.')
    return
  }
  const contents = serializeProject(project, timelineStore.clips, mediaStore.assets)
  const defaultName = `${project.name.replace(/[\\/:*?"<>|]/g, '_')}.vibx`
  const path = await ipc.exportSaveDialog({ defaultFilename: defaultName, format: 'mp4' })
  if (!path) return
  const savePath = path.replace(/\.(mp4|mov|gif)$/i, '.vibx')
  const ok = await ipc.saveProjectFile(savePath, contents)
  if (ok) toastStore.success('Project saved.', { actionLabel: 'Reveal in folder', actionPath: savePath })
  else toastStore.error('Failed to save project.')
  isMenuOpen.value = false
}

const renameProject = () => {
  const project = projectStore.currentProject
  if (!project) return
  const name = window.prompt('Project name', project.name)
  if (name) projectStore.renameProject(project.id, name)
  isMenuOpen.value = false
}
</script>

<template>
  <nav class="h-12 border-b border-white/5 flex items-center justify-between px-6 bg-[#0d1117] text-white sticky top-0 z-50 flex-shrink-0 pr-[150px]">
    <div class="flex items-center gap-4 relative menu-container">
      <div class="flex items-center gap-2 cursor-pointer" @click="goHome">
        <div class="w-7 h-7 bg-teal-500 rounded-lg flex items-center justify-center">
          <Play class="w-4 h-4 text-white fill-current" />
        </div>
        <span class="font-bold text-base tracking-tight">VibX <span class="text-teal-400">Motion</span></span>
      </div>

      <div class="h-4 w-[1px] bg-white/10" />

      <div class="relative">
        <button
          type="button"
          aria-label="Open application menu"
          @click="isMenuOpen = !isMenuOpen"
          class="flex items-center gap-2 bg-white/5 hover:bg-white/10 px-3 py-1.5 rounded-lg text-xs font-semibold text-white/70 transition-all border border-white/5"
          :class="{ 'bg-white/10 text-white': isMenuOpen }"
        >
          Menu
          <ChevronDown class="w-3 h-3" />
        </button>

        <div v-if="isMenuOpen" class="absolute top-full left-0 mt-2 w-56 bg-[#161b22] border border-white/10 rounded-xl shadow-2xl py-2 flex flex-col z-50 text-sm font-medium">
          <div class="relative" @mouseenter="showFileSubmenu = true" @mouseleave="showFileSubmenu = false">
            <button type="button" class="w-full flex items-center justify-between px-4 py-2 text-white/80 hover:bg-teal-500/10 hover:text-teal-400 transition-colors">
              File <ChevronRight class="w-4 h-4 text-white/30" />
            </button>
            <div v-if="showFileSubmenu" class="absolute left-full top-0 ml-1 w-44 bg-[#161b22] border border-white/10 rounded-xl shadow-2xl py-2">
              <button type="button" @click="saveProject" class="w-full text-left px-4 py-2 text-white/80 hover:bg-teal-500/10 hover:text-teal-400">Save project (.vibx)</button>
              <button type="button" @click="renameProject" class="w-full text-left px-4 py-2 text-white/80 hover:bg-teal-500/10 hover:text-teal-400">Rename project</button>
            </div>
          </div>
          <button type="button" disabled title="Coming soon" class="w-full flex items-center justify-between px-4 py-2 text-white/25 cursor-not-allowed">
            Edit <ChevronRight class="w-4 h-4 text-white/15" />
          </button>
          <button type="button" disabled title="Coming soon" class="w-full flex items-center justify-between px-4 py-2 text-white/25 cursor-not-allowed">
            Layout <ChevronRight class="w-4 h-4 text-white/15" />
          </button>
          <div class="h-[1px] bg-white/10 my-2" />
          <button type="button" @click="goHome" class="w-full text-left px-4 py-2 text-white/80 hover:bg-teal-500/10 hover:text-teal-400 transition-colors">
            Back to home page
          </button>
        </div>
      </div>
    </div>

    <button
      type="button"
      @dblclick="renameProject"
      class="absolute left-1/2 -translate-x-1/2 text-sm font-semibold text-white/40 hover:text-white/70 cursor-pointer transition-colors"
      title="Double-click to rename"
    >
      {{ projectStore.currentProject?.name || 'Untitled Project' }}
    </button>

    <div class="flex items-center gap-3">
      <button
        type="button"
        aria-label="Export video"
        @click="projectStore.showExportModal = true"
        class="flex items-center gap-2 bg-[#2dd4bf] hover:bg-[#26bba8] text-[#0d1117] text-xs font-bold px-4 py-1.5 rounded-lg transition-all shadow-lg shadow-teal-500/20 group"
      >
        <Download class="w-3.5 h-3.5 group-hover:translate-y-0.5 transition-transform" />
        Export
      </button>
    </div>
  </nav>
</template>
