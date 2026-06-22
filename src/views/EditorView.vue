<script setup lang="ts">
import { ref, onUnmounted } from 'vue'
import { useStorage } from '@vueuse/core'
import TopNav from '@/components/TopNav.vue'
import AssetPanel from '@/components/AssetPanel.vue'
import PreviewPlayer from '@/components/PreviewPlayer.vue'
import Timeline from '@/components/Timeline.vue'
import PropertiesPanel from '@/components/PropertiesPanel.vue'
import ExportModal from '@/components/ExportModal.vue'
import { useProjectStore } from '@/stores/project.store'
import { useTimelineStore } from '@/stores/timeline.store'

const projectStore = useProjectStore()
const timelineStore = useTimelineStore()

// Persistent Layout State
const timelineHeight = useStorage('vibx-layout-timeline-h', window.innerHeight * 0.45)
const assetPanelWidth = useStorage('vibx-layout-asset-w', 400)
const rightPanelWidth = useStorage('vibx-layout-right-w', 320)

const activeResizer = ref<null | 'timeline' | 'asset' | 'right'>(null)

const startResizing = (type: 'timeline' | 'asset' | 'right') => {
  activeResizer.value = type
  document.addEventListener('mousemove', handleResizing)
  document.addEventListener('mouseup', stopResizing)
  document.body.style.cursor = type === 'timeline' ? 'ns-resize' : 'ew-resize'
}

const handleResizing = (e: MouseEvent) => {
  if (!activeResizer.value) return
  
  if (activeResizer.value === 'timeline') {
    const newHeight = window.innerHeight - e.clientY
    timelineHeight.value = Math.max(150, Math.min(newHeight, window.innerHeight * 0.7))
  } else if (activeResizer.value === 'asset') {
    assetPanelWidth.value = Math.max(280, Math.min(e.clientX, window.innerWidth * 0.5))
  } else if (activeResizer.value === 'right') {
    const newWidth = window.innerWidth - e.clientX
    rightPanelWidth.value = Math.max(240, Math.min(newWidth, window.innerWidth * 0.4))
  }
}

const stopResizing = () => {
  activeResizer.value = null
  document.removeEventListener('mousemove', handleResizing)
  document.removeEventListener('mouseup', stopResizing)
  document.body.style.cursor = ''
}

onUnmounted(() => {
  stopResizing()
  window.removeEventListener('keydown', handleGlobalKeydown)
})

const handleGlobalKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && projectStore.showExportModal) {
    projectStore.showExportModal = false
  }
}

window.addEventListener('keydown', handleGlobalKeydown)
</script>

<template>
  <div class="h-screen flex flex-col bg-[#0d1117] text-white overflow-hidden font-['Plus_Jakarta_Sans']">
    <TopNav />
    
    <main class="flex-1 flex overflow-hidden">
      <!-- Left Panel: Assets -->
      <AssetPanel 
        class="min-w-[280px] max-w-[900px]" 
        :style="{ width: assetPanelWidth + 'px' }"
      />

      <!-- Left Vertical Resizer -->
      <div 
        class="w-1 bg-white/5 hover:bg-teal-500/50 cursor-ew-resize transition-all z-40 relative group"
        @mousedown="startResizing('asset')"
      >
        <div class="absolute inset-0 bg-teal-400 opacity-0 group-hover:opacity-20 transition-opacity"></div>
      </div>

      <!-- Center: Preview Player -->
      <PreviewPlayer class="flex-1" />

      <!-- Right Vertical Resizer -->
      <div 
        class="w-1 bg-white/5 hover:bg-teal-500/50 cursor-ew-resize transition-all z-40 relative group"
        @mousedown="startResizing('right')"
      >
        <div class="absolute inset-0 bg-teal-400 opacity-0 group-hover:opacity-20 transition-opacity"></div>
      </div>

      <!-- Right Panel: Details/Adjust -->
      <div 
        class="min-w-[240px] max-w-[500px] bg-[#0d1117] flex flex-col overflow-hidden"
        :style="{ width: rightPanelWidth + 'px' }"
      >
        <!-- Right Panel Content -->
        <template v-if="timelineStore.selectedClipId">
          <PropertiesPanel />
        </template>
        <template v-else>
          <!-- Tabs -->
          <div class="flex px-3 pt-2 gap-4 border-b border-white/5">
            <button class="text-[9px] font-bold uppercase tracking-wider text-teal-400 border-b-2 border-teal-400 pb-1.5">Details</button>
            <button class="text-[9px] font-bold uppercase tracking-wider text-white/30 hover:text-white/60 pb-1.5 transition-colors">Adjust</button>
          </div>

          <!-- Scrollable Content -->
          <div class="flex-1 overflow-y-auto p-3 custom-scrollbar">
            <div class="space-y-4">
              <!-- Metadata Section -->
              <div class="space-y-2">
                <div class="flex justify-between items-start gap-2">
                  <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider shrink-0">Name</span>
                  <span class="text-[10px] text-white/80 font-semibold text-right leading-snug">{{ projectStore.currentProject?.name || 'Untitled Project' }}</span>
                </div>
                <div class="flex justify-between items-start gap-2">
                  <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider shrink-0 pt-0.5">ID</span>
                  <span class="text-[8px] text-white/40 font-mono text-right break-all leading-snug bg-white/5 px-1.5 py-1 rounded-md">{{ projectStore.currentProject?.id || '---' }}</span>
                </div>
                <div class="flex justify-between items-start gap-2">
                  <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider shrink-0">Created</span>
                  <span class="text-[10px] text-white/80 font-semibold text-right tabular-nums">{{ projectStore.currentProject ? new Date(projectStore.currentProject.createdAt).toLocaleDateString() : '---' }}</span>
                </div>
              </div>

              <!-- Toggles Section -->
              <div class="space-y-2.5 pt-3 border-t border-white/5">
                <div class="flex justify-between items-center gap-2">
                  <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider">Arrange layers</span>
                  <div class="w-7 h-3.5 bg-teal-500/20 rounded-full relative border border-teal-500/30 shrink-0">
                    <div class="absolute right-0.5 top-1/2 -translate-y-1/2 w-1.5 h-1.5 bg-teal-400 rounded-full" />
                  </div>
                </div>
                <div class="flex justify-between items-center gap-2">
                  <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider">Proxy</span>
                  <div class="w-7 h-3.5 bg-teal-500/20 rounded-full relative border border-teal-500/30 shrink-0">
                    <div class="absolute right-0.5 top-1/2 -translate-y-1/2 w-1.5 h-1.5 bg-teal-400 rounded-full" />
                  </div>
                </div>
              </div>

              <!-- Specs Section -->
              <div class="space-y-2 pt-3 border-t border-white/5">
                <div class="flex justify-between items-center gap-2">
                  <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider">Resolution</span>
                  <span class="text-[10px] text-white/80 font-semibold tabular-nums">{{ projectStore.currentProject?.resolution.width }} x {{ projectStore.currentProject?.resolution.height }}</span>
                </div>
                <div class="flex justify-between items-center gap-2 text-teal-400/80">
                  <span class="text-[9px] font-bold text-white/20 uppercase tracking-wider">Frame rate</span>
                  <span class="text-[10px] font-bold tabular-nums">{{ projectStore.currentProject?.fps || 30 }}.00 fps</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Footer Action -->
          <div class="p-2.5 border-t border-white/5 bg-white/[0.01]">
            <button
              type="button"
              @click="projectStore.showExportModal = true"
              class="w-full bg-white/5 hover:bg-white/10 text-white/60 hover:text-white text-[9px] font-bold py-2 rounded-lg border border-white/5 transition-all uppercase tracking-wider"
            >
              Modify Settings
            </button>
          </div>
        </template>
      </div>
    </main>

    <!-- Horizontal Resizer Handle -->
    <div 
      class="h-1 bg-white/5 hover:bg-teal-500/50 cursor-ns-resize transition-all z-50 relative group"
      @mousedown="startResizing('timeline')"
    >
      <div class="absolute inset-0 bg-teal-400 opacity-0 group-hover:opacity-20 transition-opacity"></div>
      <div class="absolute left-1/2 -translate-x-1/2 -top-1 w-8 h-1 rounded-full bg-white/10 group-hover:bg-teal-400/50 transition-all"></div>
    </div>

    <Timeline :style="{ height: timelineHeight + 'px' }" />

    <!-- Export Modal -->
    <ExportModal v-if="projectStore.showExportModal" />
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
</style>
