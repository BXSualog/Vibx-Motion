<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { 
  RotateCcw, ChevronDown, ChevronRight, 
  AlignLeft, AlignCenter, AlignRight,
  AlignStartVertical, AlignCenterVertical, AlignEndVertical,
  Diamond, Sparkles, Info, HelpCircle
} from 'lucide-vue-next'
import { useTimelineStore } from '@/stores/timeline.store'
import { useMediaStore } from '@/stores/media.store'
import type { ClipTransform } from '@/stores/timeline.store'

const timelineStore = useTimelineStore()
const mediaStore = useMediaStore()

const activeTab = ref('Video')
const activeSubTab = ref('Basic')

const tabs = ['Video', 'Audio', 'Speed', 'Animation', 'Adjust']
const subTabs = ['Basic', 'Remove BG', 'Mask', 'Retouch']

const scale = ref(100)
const uniformScale = ref(true)
const positionX = ref(0)
const positionY = ref(0)
const rotate = ref(0)
const blendEnabled = ref(true)
const textContent = ref('')

const selectedClip = computed(() => {
  return timelineStore.clips.find(c => c.id === timelineStore.selectedClipId)
})

watch(selectedClip, (clip) => {
  const t = clip?.transform ?? { scale: 100, positionX: 0, positionY: 0, rotate: 0 }
  scale.value = t.scale
  positionX.value = t.positionX
  positionY.value = t.positionY
  rotate.value = t.rotate
  textContent.value = clip?.textContent ?? ''
}, { immediate: true })

const syncTransform = (patch: Partial<ClipTransform>) => {
  if (!selectedClip.value) return
  timelineStore.updateClipTransform(selectedClip.value.id, patch)
}

watch([scale, positionX, positionY, rotate], () => {
  syncTransform({
    scale: Number(scale.value) || 100,
    positionX: Number(positionX.value) || 0,
    positionY: Number(positionY.value) || 0,
    rotate: Number(rotate.value) || 0,
  })
})

watch(textContent, (val) => {
  if (!selectedClip.value || selectedClip.value.type !== 'text') return
  timelineStore.updateClip(selectedClip.value.id, { textContent: val }, true)
})

const getAssetName = (assetId: string) => {
  const asset = mediaStore.allAssets.find(a => a.id === assetId || a.name === assetId)
  return asset ? asset.name.split('.')[0] : 'Unknown Asset'
}

const resetTransform = () => {
  scale.value = 100
  positionX.value = 0
  positionY.value = 0
  rotate.value = 0
  syncTransform({ scale: 100, positionX: 0, positionY: 0, rotate: 0 })
}

const advancedFeatures = ref([
  { id: 'stabilize', name: 'Stabilize', isPro: true, hasDropdown: true },
  { id: 'enhance', name: 'Enhance quality', isPro: true, hasDropdown: true },
  { id: 'reduceNoise', name: 'Reduce image noise', isPro: true, hasDropdown: true },
  { id: 'opticalFlow', name: 'Optical flow', isPro: true, hasDropdown: true, actionLabel: 'Apply to all' },
  { id: 'aiRemove', name: 'AI remove', isPro: true, hasDropdown: true, hasReset: true },
  { id: 'aiExpand', name: 'AI expand', isFree: true, hasDropdown: true, hasReset: true },
  { id: 'aiRemix', name: 'AI remix', isPro: true, hasDropdown: true, hasReset: true },
  { id: 'eyeContact', name: 'Eye contact', isFree: true, hasInfo: true },
  { id: 'lipSync', name: 'Lip sync', isPro: true, hasDropdown: true },
  { id: 'relight', name: 'Relight', isPro: true, hasDropdown: true, hasKeyframe: true },
  { id: 'autoReframe', name: 'Auto reframe', isPro: true, hasDropdown: true },
  { id: 'removeFlickers', name: 'Remove flickers', isPro: true, hasDropdown: true },
  { id: 'aiMovement', name: 'AI movement', isPro: true, hasDropdown: true, hasReset: true },
  { id: 'cameraTracking', name: 'Camera tracking', isPro: true, hasDropdown: true, hasReset: true },
  { id: 'motionBlur', name: 'Motion blur', isPro: true, hasDropdown: true, hasReset: true, hasInfo: true },
])

const featureStates = ref<Record<string, boolean>>({
  canvas: true
})

</script>

<template>
  <div class="h-full flex flex-col bg-[#0d1117] text-[#e1e1e1] font-['Plus_Jakarta_Sans'] select-none overflow-hidden">
    <!-- Clip Name Header -->
    <div v-if="selectedClip" class="px-4 py-2 border-b border-white/5 flex items-center justify-between">
      <span class="text-[11px] font-bold text-[#2dd4bf] uppercase tracking-widest truncate">
        {{ selectedClip.type === 'text' ? 'Text clip' : getAssetName(selectedClip.assetId) }}
      </span>
      <button type="button" aria-label="Deselect clip" @click="timelineStore.selectedClipId = null" class="text-white/20 hover:text-white/60">
        <RotateCcw class="w-3 h-3" />
      </button>
    </div>
    <div v-if="selectedClip?.type === 'text'" class="px-4 py-3 border-b border-white/5">
      <label class="text-[10px] font-bold text-white/30 uppercase tracking-wider">Text</label>
      <input v-model="textContent" type="text" class="mt-1 w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-teal-500/40" />
    </div>
    <!-- Main Tabs -->
    <div class="flex items-center px-2 pt-2 border-b border-white/5">
      <div class="flex-1 flex overflow-x-auto no-scrollbar">
        <button 
          v-for="tab in tabs" 
          :key="tab"
          @click="activeTab = tab"
          class="px-4 py-2 text-[13px] font-medium transition-colors relative flex-shrink-0"
          :class="activeTab === tab ? 'text-[#2dd4bf]' : 'text-white/50 hover:text-white/80'"
        >
          {{ tab }}
          <div v-if="activeTab === tab" class="absolute bottom-0 left-4 right-4 h-0.5 bg-[#2dd4bf]" />
        </button>
      </div>
      <button class="p-2 text-white/30 hover:text-white/60">
        <ChevronRight class="w-4 h-4" />
      </button>
    </div>

    <!-- Sub Tabs -->
    <div class="p-3">
      <div class="flex bg-white/[0.03] rounded-lg p-1 border border-white/5">
        <button 
          v-for="subTab in subTabs" 
          :key="subTab"
          @click="activeSubTab = subTab"
          class="flex-1 py-1.5 text-[11px] font-bold rounded-md transition-all"
          :class="activeSubTab === subTab ? 'bg-white/10 text-white shadow-sm' : 'text-white/30 hover:text-white/60'"
        >
          {{ subTab }}
        </button>
      </div>
    </div>

    <!-- Scrollable content -->
    <div class="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-6">
      
      <!-- Transform Section -->
      <div class="space-y-4">
        <div class="flex items-center justify-between group">
          <div class="flex items-center gap-2 cursor-pointer">
            <ChevronDown class="w-4 h-4 text-white/40" />
            <span class="text-[13px] font-bold text-white/90">Transform</span>
          </div>
          <div class="flex items-center gap-3 opacity-0 group-hover:opacity-100 transition-opacity">
            <button @click="resetTransform" class="text-white/40 hover:text-white/80">
              <RotateCcw class="w-3.5 h-3.5" />
            </button>
            <button class="text-white/20 hover:text-white/40">
              <Diamond class="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <!-- Scale -->
        <div class="space-y-2">
          <div class="flex justify-between items-center">
            <span class="text-[11px] text-white/40">Scale</span>
            <div class="flex items-center gap-2">
               <div class="bg-white/[0.03] px-2 py-1 rounded flex items-center gap-2 border border-white/5">
                 <input 
                  type="text" 
                  v-model="scale" 
                  class="bg-transparent w-10 text-[11px] text-right focus:outline-none"
                >
                <span class="text-[11px] text-white/20">%</span>
                <div class="flex flex-col">
                  <button class="text-[8px] text-white/20 hover:text-white">▲</button>
                  <button class="text-[8px] text-white/20 hover:text-white">▼</button>
                </div>
               </div>
               <button class="text-white/20 hover:text-white/40">
                <Diamond class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <input 
            type="range" 
            v-model="scale" 
            min="0" max="400" 
            class="w-full accent-[#2dd4bf] h-1 bg-white/10 rounded-full appearance-none cursor-pointer"
          >
        </div>

        <!-- Uniform Scale -->
        <div class="flex justify-between items-center">
          <span class="text-[11px] text-white/40">Uniform scale</span>
          <button 
            @click="uniformScale = !uniformScale"
            class="w-8 h-4 rounded-full relative transition-colors border"
            :class="uniformScale ? 'bg-[#2dd4bf] border-[#2dd4bf]' : 'bg-white/5 border-white/10'"
          >
            <div 
              class="absolute top-0.5 w-2.5 h-2.5 bg-white rounded-full transition-all"
              :style="{ left: uniformScale ? 'calc(100% - 13px)' : '3px' }"
            />
          </button>
        </div>

        <!-- Position -->
        <div class="flex justify-between items-center">
          <span class="text-[11px] text-white/40">Position</span>
          <div class="flex items-center gap-4">
            <!-- X -->
            <div class="flex items-center gap-2">
              <span class="text-[10px] text-white/20 font-mono">X</span>
              <div class="bg-white/[0.03] px-2 py-1 rounded flex items-center gap-2 border border-white/5 min-w-[60px]">
                <input 
                  type="text" 
                  v-model="positionX" 
                  class="bg-transparent w-full text-[11px] text-center focus:outline-none"
                >
                <div class="flex flex-col">
                  <button class="text-[8px] text-white/20 hover:text-white">▲</button>
                  <button class="text-[8px] text-white/20 hover:text-white">▼</button>
                </div>
              </div>
            </div>
            <!-- Y -->
            <div class="flex items-center gap-2">
              <span class="text-[10px] text-white/20 font-mono">Y</span>
              <div class="bg-white/[0.03] px-2 py-1 rounded flex items-center gap-2 border border-white/5 min-w-[60px]">
                <input 
                  type="text" 
                  v-model="positionY" 
                  class="bg-transparent w-full text-[11px] text-center focus:outline-none"
                >
                <div class="flex flex-col">
                  <button class="text-[8px] text-white/20 hover:text-white">▲</button>
                  <button class="text-[8px] text-white/20 hover:text-white">▼</button>
                </div>
              </div>
            </div>
            <button class="text-white/20 hover:text-white/40">
              <Diamond class="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <!-- Rotate -->
        <div class="flex justify-between items-center">
          <span class="text-[11px] text-white/40">Rotate</span>
          <div class="flex items-center gap-3">
             <div class="bg-white/[0.03] px-2 py-1 rounded flex items-center gap-2 border border-white/5 min-w-[80px]">
                <input 
                  type="text" 
                  v-model="rotate" 
                  class="bg-transparent w-full text-[11px] text-center focus:outline-none"
                >
                <span class="text-[11px] text-white/20">°</span>
                <div class="flex flex-col">
                  <button class="text-[8px] text-white/20 hover:text-white">▲</button>
                  <button class="text-[8px] text-white/20 hover:text-white">▼</button>
                </div>
              </div>
              <!-- Mini Dial Mockup -->
              <div class="w-6 h-6 rounded-full border border-white/10 relative bg-white/[0.02]">
                <div 
                  class="absolute top-0 left-1/2 -translate-x-1/2 w-[1px] h-3 bg-[#2dd4bf] origin-bottom"
                  :style="{ transform: `rotate(${rotate}deg)` }"
                ></div>
              </div>
              <button class="text-white/20 hover:text-white/40">
                <Diamond class="w-3.5 h-3.5" />
              </button>
          </div>
        </div>

        <!-- Alignment -->
        <div class="grid grid-cols-6 gap-px bg-white/5 rounded-lg overflow-hidden border border-white/5">
          <button class="p-2 hover:bg-white/5 flex items-center justify-center border-r border-white/5 text-white/40 hover:text-white"><AlignLeft class="w-4 h-4" /></button>
          <button class="p-2 hover:bg-white/5 flex items-center justify-center border-r border-white/5 text-white/40 hover:text-white"><AlignCenter class="w-4 h-4" /></button>
          <button class="p-2 hover:bg-white/5 flex items-center justify-center border-r border-white/5 text-white/40 hover:text-white"><AlignRight class="w-4 h-4" /></button>
          <button class="p-2 hover:bg-white/5 flex items-center justify-center border-r border-white/5 text-white/40 hover:text-white"><AlignStartVertical class="w-4 h-4" /></button>
          <button class="p-2 hover:bg-white/5 flex items-center justify-center border-r border-white/5 text-white/40 hover:text-white"><AlignCenterVertical class="w-4 h-4" /></button>
          <button class="p-2 hover:bg-white/5 flex items-center justify-center text-white/40 hover:text-white"><AlignEndVertical class="w-4 h-4" /></button>
        </div>

      </div>

      <div class="h-px bg-white/5 w-full" />

      <!-- Blend Section -->
      <div class="space-y-4">
        <div class="flex items-center justify-between group">
          <div class="flex items-center gap-2">
            <input 
              type="checkbox" 
              v-model="blendEnabled"
              class="w-3.5 h-3.5 accent-[#2dd4bf] bg-transparent border-white/20 rounded"
            >
            <span class="text-[13px] font-bold text-white/90">Blend</span>
            <ChevronDown class="w-4 h-4 text-white/40" />
          </div>
          <div class="flex items-center gap-3 opacity-0 group-hover:opacity-100 transition-opacity">
            <button class="text-white/40 hover:text-white/80">
              <RotateCcw class="w-3.5 h-3.5" />
            </button>
            <button class="text-white/20 hover:text-white/40">
              <Diamond class="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div class="h-px bg-white/5 w-full" />

      <!-- Advanced Features -->
      <div class="space-y-6">
        <div 
          v-for="feature in advancedFeatures" 
          :key="feature.id"
          class="flex items-center justify-between group h-6"
        >
          <div class="flex items-center gap-2">
            <input 
              type="checkbox" 
              v-model="featureStates[feature.id]"
              class="w-3.5 h-3.5 accent-[#2dd4bf] bg-transparent border-white/20 rounded cursor-pointer"
            >
            <span class="text-[13px] text-white/80 font-medium group-hover:text-white transition-colors cursor-pointer">{{ feature.name }}</span>
            <div v-if="feature.isPro" class="flex items-center gap-0.5 ml-1">
              <Sparkles class="w-3 h-3 text-purple-400 fill-purple-400" />
            </div>
            <div v-if="feature.isFree" class="px-1.5 py-0.5 bg-purple-500/20 rounded-md ml-1 border border-purple-500/30">
              <span class="text-[8px] font-bold text-purple-300 uppercase tracking-tighter">Free</span>
            </div>
            <Info v-if="feature.hasInfo" class="w-3 h-3 text-white/20" />
            <ChevronDown v-if="feature.hasDropdown" class="w-3.5 h-3.5 text-white/20" />
          </div>

          <div class="flex items-center gap-3">
             <button v-if="feature.actionLabel" class="text-[9px] font-bold text-white/20 hover:text-white/40 px-2 py-1 rounded bg-white/5 transition-all">
               {{ feature.actionLabel }}
             </button>
             <button v-if="feature.hasReset" class="text-white/20 hover:text-white/40 opacity-0 group-hover:opacity-100 transition-opacity">
               <RotateCcw class="w-3 h-3" />
             </button>
             <button v-if="feature.hasKeyframe" class="text-white/20 hover:text-white/40 opacity-0 group-hover:opacity-100 transition-opacity">
               <Diamond class="w-3 h-3" />
             </button>
          </div>
        </div>

        <!-- Canvas -->
        <div class="flex items-center justify-between group h-6">
          <div class="flex items-center gap-2">
            <input 
              type="checkbox" 
              v-model="featureStates.canvas"
              class="w-3.5 h-3.5 accent-[#2dd4bf] bg-transparent border-white/20 rounded cursor-pointer"
            >
            <span class="text-[13px] text-white/80 font-medium group-hover:text-white transition-colors cursor-pointer">Canvas</span>
            <ChevronDown class="w-3.5 h-3.5 text-white/20" />
          </div>
          <button class="text-[9px] font-bold text-white/40 hover:text-white/60 px-2 py-1 rounded bg-white/5 transition-all">
            Apply to all
          </button>
        </div>
      </div>

    </div>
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

.no-scrollbar::-webkit-scrollbar {
  display: none;
}
.no-scrollbar {
  -ms-overflow-style: none;
  scrollbar-width: none;
}
</style>
