<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { 
  Plus, Video, Music, Type, Sticker,
  Sparkles, Layers, Wand2,
  ChevronDown, Camera, User,
  Quote, Sliders, LayoutTemplate,
  Search, LayoutGrid, List, Filter
} from 'lucide-vue-next'
import { useMediaStore } from '@/stores/media.store'
import { useTimelineStore } from '@/stores/timeline.store'

const mediaStore = useMediaStore()
const timelineStore = useTimelineStore()
const activeCategory = ref('media')
const activeSubItem = ref('media')
const searchQuery = ref('')
const isOverImportZone = ref(false)

const categories = [
  { id: 'media', icon: Video, label: 'Media' },
  { id: 'audio', icon: Music, label: 'Audio' },
  { id: 'text', icon: Type, label: 'Text' },
  { id: 'stickers', icon: Sticker, label: 'Stickers' },
  { id: 'effects', icon: Sparkles, label: 'Effects' },
  { id: 'transitions', icon: Layers, label: 'Transitions' },
  { id: 'captions', icon: Quote, label: 'Captions' },
  { id: 'filters', icon: Wand2, label: 'Filters' },
  { id: 'adjustment', icon: Sliders, label: 'Adjustment' },
  { id: 'templates', icon: LayoutTemplate, label: 'Templates' },
  { id: 'ai_avatar', icon: User, label: 'AI avatar' },
]

const subNavItems = [
  { id: 'import', label: 'Import', icon: Plus, isButton: true },
  { id: 'media', label: 'Media', color: 'text-teal-400' },
  { id: 'subprojects', label: 'Subprojects' },
  { id: 'yours', label: 'Yours', hasDropdown: true },
  { id: 'ai_media', label: 'AI media', hasToggle: true },
  { id: 'spaces', label: 'Spaces', hasDropdown: true },
  { id: 'library', label: 'Library', hasDropdown: true },
  { id: 'dreamina', label: 'Dreamina' },
]

// Drag-to-scroll logic for top header
const scrollContainer = ref<HTMLElement | null>(null)
let isDragging = false
let startX = 0
let scrollLeft = 0

const startDragging = (e: MouseEvent) => {
  if (!scrollContainer.value) return
  isDragging = true
  startX = e.pageX - scrollContainer.value.offsetLeft
  scrollLeft = scrollContainer.value.scrollLeft
}

const stopDragging = () => {
  isDragging = false
}

const handleDragging = (e: MouseEvent) => {
  if (!isDragging || !scrollContainer.value) return
  e.preventDefault()
  const x = e.pageX - scrollContainer.value.offsetLeft
  const walk = (x - startX) * 2
  scrollContainer.value.scrollLeft = scrollLeft - walk
}

// OS Drag and Drop
const handleOSDrop = async (e: DragEvent) => {
  isOverImportZone.value = false
  const files = e.dataTransfer?.files
  if (!files || files.length === 0) return

  const paths = Array.from(files).map(f => (f as any).path)
  if (paths.length > 0) {
    await mediaStore.addFilesByPath(paths)
  }
}

const handleKeydown = (e: KeyboardEvent) => {
  if (
    (e.key === 'Backspace' || e.key === 'Delete') &&
    mediaStore.selectedAssetId &&
    !timelineStore.selectedClipId && // don't delete asset if a timeline clip is focused
    !(e.target instanceof HTMLInputElement) &&
    !(e.target instanceof HTMLTextAreaElement)
  ) {
    mediaStore.removeAsset(mediaStore.selectedAssetId)
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown)
})

const formatDuration = (seconds: number) => {
  if (!seconds || seconds <= 0) return '00:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}
</script>

<template>
  <div class="h-full bg-[#0d1117] flex flex-col border-r border-white/5 select-none overflow-hidden font-['Plus_Jakarta_Sans']">
    
    <!-- 1. Top Categories Header (Swipable) -->
    <div 
      ref="scrollContainer"
      class="flex items-center px-2 py-1 border-b border-white/5 bg-[#161b22]/50 overflow-x-auto horizontal-scrollbar gap-1 cursor-grab active:cursor-grabbing"
      @mousedown="startDragging"
      @mouseleave="stopDragging"
      @mouseup="stopDragging"
      @mousemove="handleDragging"
    >
      <button 
        v-for="cat in categories" 
        :key="cat.id"
        @click="!isDragging && (activeCategory = cat.id)"
        class="flex flex-col items-center justify-center min-w-[56px] py-1 rounded-lg transition-all group relative"
        :class="activeCategory === cat.id ? 'text-teal-400 bg-white/5' : 'text-white/30 hover:text-white/60 hover:bg-white/[0.02]'"
      >
        <component :is="cat.icon" class="w-3.5 h-3.5 mb-1" :class="activeCategory === cat.id ? 'text-teal-400' : 'group-hover:scale-105 transition-transform'" />
        <span class="text-[8px] font-bold tracking-tight whitespace-nowrap">{{ cat.label }}</span>
        <div v-if="activeCategory === cat.id" class="absolute -bottom-[5px] w-6 h-0.5 bg-teal-400 rounded-full" />
      </button>
    </div>

    <!-- 2. Main Content Area -->
    <div class="flex-1 flex overflow-hidden">
      
      <!-- Left Sub-Sidebar -->
      <aside class="w-32 border-r border-white/5 bg-[#0d1117] flex flex-col py-3 px-2 gap-0.5 overflow-y-auto custom-scrollbar flex-shrink-0">
        <template v-for="item in subNavItems" :key="item.id">
          <button 
            v-if="item.isButton"
            @click="mediaStore.importFiles"
            class="w-full flex items-center justify-between px-2 py-1.5 mb-2 rounded-lg bg-white/5 hover:bg-white/10 text-white/80 text-[10px] font-bold transition-all border border-white/5"
          >
            {{ item.label }}
            <ChevronDown class="w-2.5 h-2.5 text-white/30" />
          </button>

          <button 
            v-else
            @click="activeSubItem = item.id"
            class="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[10px] font-bold transition-all group"
            :class="[
              activeSubItem === item.id ? 'bg-white/5 text-white' : 'text-white/30 hover:text-white/60 hover:bg-white/[0.02]',
              item.color || ''
            ]"
          >
            <div class="flex items-center gap-1.5">
              {{ item.label }}
              <div v-if="item.hasToggle" class="w-1 h-1 rounded-full bg-teal-400 shadow-[0_0_8px_rgba(45,212,191,0.5)]" />
            </div>
            <ChevronDown v-if="item.hasDropdown" class="w-2.5 h-2.5 text-white/5 group-hover:text-white/20 transition-colors" />
          </button>
        </template>
      </aside>

      <!-- Right Main Panel -->
      <main 
        class="flex-1 flex flex-col bg-[#090b0e] overflow-hidden relative"
        @dragover.prevent="isOverImportZone = true"
        @dragleave.prevent="isOverImportZone = false"
        @drop.prevent="handleOSDrop"
        @mousedown.self="mediaStore.selectedAssetId = null"
      >
        <!-- Drop Overlay -->
        <div v-if="isOverImportZone" class="absolute inset-0 z-50 bg-teal-500/10 border-2 border-dashed border-teal-500 flex items-center justify-center backdrop-blur-sm pointer-events-none transition-all">
          <div class="flex flex-col items-center gap-4 animate-bounce">
            <div class="w-16 h-16 rounded-full bg-teal-500 flex items-center justify-center shadow-[0_0_30px_rgba(45,212,191,0.4)]">
              <Plus class="w-8 h-8 text-[#0d1117]" />
            </div>
            <span class="text-xs font-bold text-teal-400 uppercase tracking-widest">Release to import</span>
          </div>
        </div>
        
        <!-- Search & Filter Bar -->
        <div class="p-3 border-b border-white/5 flex items-center gap-2 bg-[#0d1117] flex-shrink-0">
          <button 
            @click="mediaStore.importFiles"
            class="flex items-center gap-2 bg-[#2d3139] hover:bg-[#3d424d] px-3 py-1.5 rounded-lg border border-dashed border-white/10 transition-all group shrink-0"
          >
            <div class="w-4 h-4 rounded-full bg-teal-500 flex items-center justify-center group-hover:scale-110 transition-transform">
              <Plus class="w-3 h-3 text-[#0d1117]" />
            </div>
            <span class="text-[11px] font-bold text-white/80">Import</span>
          </button>

          <button
            type="button"
            disabled
            title="Coming soon"
            class="flex items-center gap-2 bg-[#2d3139] px-3 py-1.5 rounded-lg transition-all shrink-0 opacity-40 cursor-not-allowed"
          >
            <Camera class="w-4 h-4 text-white/40" />
            <span class="text-[11px] font-bold text-white/50">Record</span>
          </button>

          <div class="flex-1 relative group">
            <Search class="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-white/20 group-focus-within:text-teal-400 transition-colors" />
            <input 
              v-model="searchQuery"
              type="text" 
              placeholder="Search media" 
              class="w-full bg-[#1c1f26] border border-white/5 rounded-lg pl-9 pr-3 py-1.5 text-[11px] font-medium text-white placeholder:text-white/20 focus:outline-none focus:border-teal-500/30 transition-all"
            >
          </div>

          <div class="flex items-center gap-0.5 border-l border-white/5 pl-2 shrink-0">
            <button class="p-1.5 text-white/30 hover:text-white/60">
              <LayoutGrid class="w-4 h-4" />
            </button>
            <div class="w-[1px] h-3 bg-white/5 mx-1" />
            <button class="p-1.5 text-white/30 hover:text-white/60 flex items-center">
              <List class="w-4 h-4" />
              <ChevronDown class="w-3 h-3 ml-0.5" />
            </button>
            <div class="w-[1px] h-3 bg-white/5 mx-1" />
            <button class="p-1.5 text-white/30 hover:text-white/60 flex items-center">
              <Filter class="w-4 h-4" />
              <ChevronDown class="w-3 h-3 ml-0.5" />
            </button>
          </div>
        </div>

        <div 
          class="flex-1 overflow-y-auto p-4 custom-scrollbar flex flex-col"
          @mousedown.self="mediaStore.selectedAssetId = null"
        >
          <div v-if="mediaStore.assets.length > 0" class="mb-4">
            <h2 class="text-[11px] font-bold text-white/40 uppercase tracking-widest mb-4">All</h2>
          </div>
          <!-- Empty State -->
          <div v-if="mediaStore.assets.length === 0" class="h-full flex flex-col items-center justify-center">
            <div 
              @click="mediaStore.importFiles"
              class="w-full max-w-[280px] h-52 border-2 border-dashed border-white/5 rounded-3xl bg-white/[0.01] hover:bg-white/[0.03] hover:border-teal-500/20 transition-all flex flex-col items-center justify-center gap-4 group cursor-pointer"
            >
              <div class="w-12 h-12 rounded-full bg-teal-500 flex items-center justify-center shadow-[0_0_20px_rgba(45,212,191,0.2)] group-hover:scale-105 transition-transform">
                <Plus class="w-6 h-6 text-[#0d1117]" />
              </div>
              <div class="text-center space-y-1">
                <h3 class="text-base font-bold text-white/80">Import</h3>
                <p class="text-[9px] text-white/20 font-medium max-w-[160px] leading-relaxed">
                  Drag and drop videos, photos, and audio files here
                </p>
              </div>
            </div>
          </div>

          <!-- Asset Grid -->
          <div v-else class="grid grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-8 pb-10">
            <div 
              v-for="asset in mediaStore.assets.filter(a => a.name.toLowerCase().includes(searchQuery.toLowerCase()))" 
              :key="asset.id"
              draggable="true"
              @dragstart="e => e.dataTransfer?.setData('asset', JSON.stringify(asset))"
              class="group cursor-pointer"
            >
              <!-- Thumbnail Wrapper (Film Reel Design) -->
              <div 
                class="relative aspect-video bg-[#1c1f26] rounded-lg border overflow-hidden transition-all duration-300 group/reel shadow-xl"
                :class="mediaStore.selectedAssetId === asset.id ? 'border-teal-400 ring-2 ring-teal-400/20' : 'border-white/5 hover:border-white/20'"
                @mousedown.stop="mediaStore.selectedAssetId = asset.id"
              >
                <!-- Film Reel Sides -->
                <div v-if="asset.type === 'video'" class="absolute inset-y-0 left-0 w-2.5 flex flex-col justify-between py-1 px-[2px] bg-black/40 z-10 border-r border-white/5">
                  <div v-for="i in 5" :key="i" class="w-full h-1.5 bg-white/60 rounded-[1px]" />
                </div>
                <div v-if="asset.type === 'video'" class="absolute inset-y-0 right-0 w-2.5 flex flex-col justify-between py-1 px-[2px] bg-black/40 z-10 border-l border-white/5">
                  <div v-for="i in 5" :key="i" class="w-full h-1.5 bg-white/60 rounded-[1px]" />
                </div>

                <!-- Thumbnail Content -->
                <div class="absolute inset-0 flex items-center justify-center overflow-hidden" :class="asset.type === 'video' ? 'mx-2.5 bg-black/40' : ''">
                  <img 
                    v-if="(asset.type === 'video' || asset.type === 'image') && asset.thumbnail"
                    :src="asset.thumbnail"
                    class="w-full h-full object-cover"
                  />
                  <video 
                    v-else-if="asset.type === 'video'"
                    :src="`vibx-media://${asset.path.replace(/\\/g, '/')}#t=1`"
                    class="w-full h-full object-cover opacity-30 animate-pulse"
                    preload="auto"
                  ></video>
                  <div v-else class="flex flex-col items-center gap-2">
                    <Music class="w-6 h-6 text-white/10 group-hover:text-teal-500/40 transition-colors" />
                  </div>
                </div>

                <!-- Duration Badge -->
                <div v-if="asset.type === 'video' || asset.type === 'audio'" class="absolute bottom-1.5 right-4 bg-black/80 backdrop-blur-md rounded px-1.5 py-0.5 text-[9px] font-mono font-bold text-white/90 z-20">
                  {{ formatDuration(asset.duration) }}
                </div>
                
                <!-- Selection indicator (Teal dot) -->
                <div 
                  v-if="mediaStore.selectedAssetId === asset.id"
                  class="absolute top-2 left-4 w-2 h-2 rounded-full bg-teal-500 shadow-[0_0_10px_rgba(45,212,191,1)] z-20" 
                />
              </div>

              <!-- Name below -->
              <div class="mt-3 text-center">
                <div class="text-[11px] font-medium text-white/80 group-hover:text-white transition-colors truncate px-2">
                  {{ asset.name.split('.')[0] }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

    </div>
  </div>
</template>

<style scoped>
.horizontal-scrollbar::-webkit-scrollbar {
  height: 3px;
}
.horizontal-scrollbar::-webkit-scrollbar-track {
  background: rgba(255, 255, 255, 0.02);
}
.horizontal-scrollbar::-webkit-scrollbar-thumb {
  background: rgba(45, 212, 191, 0.1);
  border-radius: 10px;
}
.horizontal-scrollbar::-webkit-scrollbar-thumb:hover {
  background: rgba(45, 212, 191, 0.3);
}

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
</style>
