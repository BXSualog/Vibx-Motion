<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useProjectStore } from '@/stores/project.store'
import { useTimelineStore } from '@/stores/timeline.store'
import { useMediaStore } from '@/stores/media.store'
import { useToastStore } from '@/stores/toast.store'
import { ipc, isElectron } from '@/lib/ipc'
import { serializeProject, parseProjectFile } from '@/lib/project-file'
import {
  Plus, Folder, Layout, Cpu, Download, Settings,
  Bell, User, Play, FilmIcon, Search, Clock, ArrowRight,
  Trash2, Type
} from 'lucide-vue-next'

const router = useRouter()
const route = useRoute()
const projectStore = useProjectStore()
const timelineStore = useTimelineStore()
const mediaStore = useMediaStore()
const toastStore = useToastStore()

const searchQuery = ref('')
const renamingId = ref<string | null>(null)
const renameValue = ref('')

const formatRelativeTime = (timestamp: number) => {
  const diff = Date.now() - timestamp
  if (diff < 60000) return 'Just now'
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`
  return `${Math.floor(diff / 86400000)}d ago`
}

const formatDuration = (seconds?: number) => {
  if (!seconds || seconds <= 0) return '00:00:00'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

const navItems = [
  { id: 'home', label: 'Home', icon: Layout },
  { id: 'projects', label: 'Projects', icon: Folder },
  { id: 'templates', label: 'Templates', icon: FilmIcon, comingSoon: true },
  { id: 'ai', label: 'AI Tools', icon: Cpu, comingSoon: true },
  { id: 'exports', label: 'Exports', icon: Download, comingSoon: true },
]

const activeNav = ref('home')

const filteredProjects = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const list = projectStore.recentProjects
  if (!q) return list
  return list.filter((p) => p.name.toLowerCase().includes(q))
})

const createNewProject = () => {
  projectStore.createProject('Untitled Project')
  router.push('/editor')
}

const openProject = (id: string) => {
  if (projectStore.openProjectById(id)) {
    router.push('/editor')
  }
}

const importMediaAndEdit = async () => {
  createNewProject()
  await mediaStore.importFiles()
}

const addTextClipDemo = () => {
  createNewProject()
  timelineStore.addTextClip('Hello VibX', timelineStore.MAIN_TRACK_ID, 0, 5)
  router.push('/editor')
}

const startRename = (projectId: string, name: string) => {
  renamingId.value = projectId
  renameValue.value = name
}

const commitRename = () => {
  if (renamingId.value) {
    projectStore.renameProject(renamingId.value, renameValue.value)
    renamingId.value = null
  }
}

const openProjectFile = async () => {
  if (!isElectron()) {
    toastStore.info('Open project file requires the desktop app.')
    return
  }
  const result = await ipc.openProjectFile()
  if (!result) return
  try {
    const data = parseProjectFile(result.contents)
    const existing = projectStore.allProjects.findIndex((p) => p.id === data.project.id)
    if (existing === -1) projectStore.allProjects.push(data.project)
    else projectStore.allProjects[existing] = data.project

    mediaStore.allAssets = [
      ...mediaStore.allAssets.filter((a) => a.projectId !== data.project.id),
      ...data.assets,
    ]
    timelineStore.allClips = [
      ...timelineStore.allClips.filter((c) => c.projectId !== data.project.id),
      ...data.clips,
    ]
    projectStore.currentProject = data.project
    router.push('/editor')
    toastStore.success('Project opened.')
  } catch (e) {
    toastStore.error(e instanceof Error ? e.message : 'Failed to open project.')
  }
}

const contextMenu = ref({
  visible: false,
  x: 0,
  y: 0,
  projectId: null as string | null
})

const openContextMenu = (event: MouseEvent, projectId: string) => {
  event.preventDefault()
  contextMenu.value = { visible: true, x: event.clientX, y: event.clientY, projectId }
}

const handleDeleteProject = () => {
  if (contextMenu.value.projectId) {
    projectStore.deleteProject(contextMenu.value.projectId)
    contextMenu.value.visible = false
    contextMenu.value.projectId = null
  }
}

const closeContextMenu = () => {
  if (contextMenu.value.visible) contextMenu.value.visible = false
}

onMounted(() => {
  document.addEventListener('click', closeContextMenu)
  document.addEventListener('contextmenu', closeContextMenu)
  if (route.query.needProject === '1') {
    toastStore.info('Create or open a project to enter the editor.')
  }
})

onUnmounted(() => {
  document.removeEventListener('click', closeContextMenu)
  document.removeEventListener('contextmenu', closeContextMenu)
})
</script>

<template>
  <div class="h-screen flex bg-[#0d1117] text-white overflow-hidden font-['Plus_Jakarta_Sans']">
    <aside class="w-56 flex-shrink-0 flex flex-col border-r border-white/10 bg-[#0d1117]">
      <div class="px-5 pt-6 pb-5">
        <div class="flex items-center gap-2 mb-1">
          <div class="w-7 h-7 rounded-lg bg-teal-500 flex items-center justify-center">
            <Play class="w-4 h-4 text-white fill-current" />
          </div>
          <div>
            <div class="text-sm font-bold leading-none">VibX</div>
            <div class="text-[9px] text-teal-400/70 font-semibold tracking-widest uppercase">Motion</div>
          </div>
        </div>
      </div>

      <div class="px-4 mb-6">
        <button
          @click="createNewProject"
          class="w-full flex items-center justify-center gap-2 bg-teal-500 hover:bg-teal-400 text-white text-sm font-semibold py-2.5 rounded-xl transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] shadow-lg shadow-teal-500/20"
        >
          <Plus class="w-4 h-4" />
          Create New Project
        </button>
      </div>

      <nav class="flex-1 px-3 space-y-0.5">
        <button
          v-for="item in navItems"
          :key="item.id"
          @click="item.comingSoon ? toastStore.info(`${item.label} — coming soon.`) : (activeNav = item.id)"
          class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all"
          :class="activeNav === item.id
            ? 'bg-white/10 text-white'
            : 'text-white/40 hover:text-white/70 hover:bg-white/5'"
        >
          <component :is="item.icon" class="w-4 h-4" />
          {{ item.label }}
          <span v-if="item.comingSoon" class="ml-auto text-[8px] uppercase text-white/20">Soon</span>
        </button>
      </nav>

      <div class="px-3 pb-6">
        <div class="h-[1px] bg-white/5 mb-4" />
        <button
          type="button"
          disabled
          title="Coming soon"
          class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-white/20 cursor-not-allowed"
        >
          <Settings class="w-4 h-4" />
          Settings
        </button>
      </div>
    </aside>

    <div class="flex-1 flex flex-col overflow-hidden">
      <header class="h-14 flex-shrink-0 border-b border-white/5 pt-2">
        <div class="max-w-7xl mx-auto h-full flex items-center justify-between px-8 pr-[150px]">
          <div class="relative w-72">
            <Search class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
            <input
              v-model="searchQuery"
              type="text"
              placeholder="Search projects..."
              class="w-full bg-white/5 border border-white/5 rounded-xl py-2 pl-9 pr-4 text-sm text-white/70 placeholder-white/25 outline-none focus:border-teal-500/40 focus:bg-white/8 transition-all"
            />
          </div>
          <div class="flex items-center gap-3">
            <button type="button" disabled title="Coming soon" class="p-2 text-white/15 rounded-lg cursor-not-allowed relative">
              <Bell class="w-5 h-5" />
            </button>
            <div class="w-[1px] h-6 bg-white/10 mx-1" />
            <button type="button" disabled class="flex items-center gap-2 py-1.5 px-3 rounded-xl text-white/20 cursor-not-allowed">
              <div class="w-7 h-7 rounded-full bg-gradient-to-br from-teal-500 to-teal-600 flex items-center justify-center">
                <User class="w-4 h-4 text-white" />
              </div>
              <span class="text-sm font-medium">You</span>
            </button>
          </div>
        </div>
      </header>

      <main class="flex-1 overflow-y-auto">
        <div class="p-8 space-y-10 max-w-7xl mx-auto">
          <div v-if="activeNav === 'home'" class="space-y-10">
            <div
              class="relative rounded-2xl overflow-hidden h-64 bg-gradient-to-br from-teal-900 via-[#0d2824] to-[#0d1117]"
            >
              <div class="absolute inset-0 bg-gradient-to-r from-[#0d1117]/90 via-[#0d1117]/50 to-transparent" />
              <div class="absolute inset-0 flex flex-col justify-end p-8">
                <div class="mb-4">
                  <div class="inline-flex items-center gap-1.5 bg-teal-500/20 border border-teal-500/30 rounded-full px-3 py-1">
                    <div class="w-1.5 h-1.5 bg-teal-400 rounded-full animate-pulse" />
                    <span class="text-[10px] font-bold text-teal-300 tracking-widest uppercase">VibX AI Enhanced</span>
                  </div>
                </div>
                <h1 class="text-3xl font-bold text-white mb-2 leading-tight">Your Canvas Awaits.</h1>
                <p class="text-sm text-white/50 mb-5 max-w-sm">
                  Start a new masterpiece or pick up right where you left off. The studio is ready.
                </p>
                <div class="flex items-center gap-3 flex-wrap">
                  <button @click="createNewProject" class="flex items-center gap-2 bg-teal-500 hover:bg-teal-400 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-all hover:scale-105 active:scale-95 shadow-lg shadow-teal-500/30">
                    <Play class="w-4 h-4 fill-current" />
                    Start Creating
                  </button>
                  <button @click="importMediaAndEdit" class="flex items-center gap-2 bg-white/10 hover:bg-white/15 backdrop-blur-md text-white text-sm font-semibold px-5 py-2.5 rounded-xl border border-white/10 transition-all hover:scale-105 active:scale-95">
                    <FilmIcon class="w-4 h-4" />
                    Import Media
                  </button>
                  <button v-if="isElectron()" @click="openProjectFile" class="flex items-center gap-2 bg-white/5 hover:bg-white/10 text-white/70 text-sm font-semibold px-5 py-2.5 rounded-xl border border-white/10 transition-all">
                    <Folder class="w-4 h-4" />
                    Open Project
                  </button>
                </div>
              </div>
            </div>

            <div>
              <div class="flex items-center justify-between mb-5">
                <div class="flex items-center gap-2">
                  <Clock class="w-4 h-4 text-teal-400" />
                  <h2 class="text-sm font-bold text-white">Recent Projects</h2>
                </div>
              </div>
              <div class="grid grid-cols-4 gap-4">
                <div v-for="project in filteredProjects" :key="project.id" @click="openProject(project.id)" @contextmenu.stop="openContextMenu($event, project.id)" class="group cursor-pointer">
                  <div class="aspect-video rounded-xl overflow-hidden mb-3 relative border border-white/5 group-hover:border-teal-500/40 transition-all duration-300" :class="!project.thumbnailUrl ? `bg-gradient-to-br ${project.color || 'from-teal-900 to-emerald-900'}` : 'bg-[#0a0d14]'">
                    <img v-if="project.thumbnailUrl" :src="project.thumbnailUrl" class="w-full h-full object-cover" alt="Project Thumbnail" />
                    <div class="absolute bottom-2 right-2 bg-black/60 backdrop-blur-sm rounded-md px-1.5 py-0.5 text-[10px] font-mono text-white/80">{{ formatDuration(project.duration) }}</div>
                  </div>
                  <div @dblclick.stop="startRename(project.id, project.name)">
                    <input v-if="renamingId === project.id" v-model="renameValue" @blur="commitRename" @keydown.enter="commitRename" class="text-sm font-semibold bg-white/10 rounded px-1 w-full" />
                    <div v-else class="text-sm font-semibold text-white/80 group-hover:text-white transition-colors truncate">{{ project.name }}</div>
                    <div class="text-[11px] text-white/30 font-medium mt-0.5">{{ project.resolution.width }}x{{ project.resolution.height }} · {{ formatRelativeTime(project.updatedAt) }}</div>
                  </div>
                </div>
                <div @click="createNewProject" class="group cursor-pointer">
                  <div class="aspect-video rounded-xl border-2 border-dashed border-white/10 group-hover:border-teal-500/50 transition-all duration-300 flex flex-col items-center justify-center gap-2 mb-3 bg-white/[0.02] group-hover:bg-teal-500/5">
                    <Plus class="w-5 h-5 text-white/30 group-hover:text-teal-400 transition-colors" />
                  </div>
                  <div class="text-sm font-semibold text-white/30 group-hover:text-white/60 transition-colors">New Blank Project</div>
                </div>
              </div>
              <p v-if="filteredProjects.length === 0" class="text-sm text-white/30 mt-4">No projects match your search.</p>
            </div>

            <div>
              <h2 class="text-sm font-bold text-white mb-4">Quick Actions</h2>
              <div class="grid grid-cols-3 gap-4">
                <button type="button" disabled class="flex items-center gap-4 p-4 rounded-xl bg-white/[0.02] border border-white/5 text-left opacity-50 cursor-not-allowed">
                  <FilmIcon class="w-5 h-5 text-teal-400" />
                  <div>
                    <div class="text-sm font-semibold text-white/50">Browse Templates</div>
                    <div class="text-[11px] text-white/25 mt-0.5">Coming soon</div>
                  </div>
                </button>
                <button type="button" disabled class="flex items-center gap-4 p-4 rounded-xl bg-white/[0.02] border border-white/5 text-left opacity-50 cursor-not-allowed">
                  <Cpu class="w-5 h-5 text-teal-400" />
                  <div>
                    <div class="text-sm font-semibold text-white/50">AI Auto-Edit</div>
                    <div class="text-[11px] text-white/25 mt-0.5">Coming soon</div>
                  </div>
                </button>
                <button @click="addTextClipDemo" class="flex items-center gap-4 p-4 rounded-xl bg-white/[0.03] border border-white/5 hover:bg-white/[0.06] text-left group">
                  <Type class="w-5 h-5 text-sky-400" />
                  <div>
                    <div class="text-sm font-semibold text-white/70 group-hover:text-white">Add Text Clip</div>
                    <div class="text-[11px] text-white/30 mt-0.5">Try text on timeline</div>
                  </div>
                </button>
              </div>
            </div>
          </div>

          <div v-else-if="activeNav === 'projects'" class="space-y-4">
            <h2 class="text-lg font-bold">All Projects</h2>
            <div class="grid grid-cols-3 gap-4">
              <div v-for="project in filteredProjects" :key="project.id" @click="openProject(project.id)" class="p-4 rounded-xl bg-white/5 border border-white/10 hover:border-teal-500/30 cursor-pointer">
                <div class="font-semibold">{{ project.name }}</div>
                <div class="text-xs text-white/40 mt-1">{{ formatRelativeTime(project.updatedAt) }}</div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>

    <div v-if="contextMenu.visible" :style="{ top: contextMenu.y + 'px', left: contextMenu.x + 'px' }" class="fixed z-50 w-48 bg-[#1a1f26] border border-white/10 rounded-xl shadow-2xl overflow-hidden">
      <div class="p-1">
        <button @click="handleDeleteProject" class="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg transition-colors">
          <Trash2 class="w-4 h-4" />
          Delete Project
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
::-webkit-scrollbar { width: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 10px; }
</style>
