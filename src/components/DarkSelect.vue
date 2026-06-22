<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { ChevronDown } from 'lucide-vue-next'
import { onClickOutside } from '@vueuse/core'

const props = defineProps<{
  modelValue: string
  options: { value: string; label: string }[]
}>()

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const menu = ref<HTMLElement | null>(null)
const trigger = ref<HTMLElement | null>(null)
const menuStyle = ref({ top: '0px', left: '0px', width: '176px' })

const currentLabel = computed(
  () => props.options.find((o) => o.value === props.modelValue)?.label ?? props.modelValue
)

const updateMenuPosition = () => {
  const el = trigger.value
  if (!el) return
  const r = el.getBoundingClientRect()
  const pad = 4
  menuStyle.value = {
    top: `${r.bottom + pad}px`,
    left: `${r.left}px`,
    width: `${r.width}px`,
  }
}

watch(open, (v) => {
  if (v) {
    nextTick(() => {
      updateMenuPosition()
    })
  }
})

const onWin = () => {
  if (open.value) updateMenuPosition()
}

onMounted(() => {
  window.addEventListener('resize', onWin)
  window.addEventListener('scroll', onWin, true)
})

onUnmounted(() => {
  window.removeEventListener('resize', onWin)
  window.removeEventListener('scroll', onWin, true)
})

onClickOutside(
  root,
  () => {
    open.value = false
  },
  { ignore: [menu] }
)

const pick = (value: string) => {
  emit('update:modelValue', value)
  open.value = false
}
</script>

<template>
  <div ref="root" class="relative w-44 shrink-0">
    <button
      ref="trigger"
      type="button"
      class="w-full flex items-center justify-between gap-1.5 bg-[#1c2128] border border-white/10 rounded-lg px-2.5 py-1.5 text-left text-[11px] text-white/90 hover:border-teal-500/40 focus:outline-none focus:border-teal-500/50 transition-colors"
      :aria-expanded="open"
      @click="open = !open"
    >
      <span class="truncate">{{ currentLabel }}</span>
      <ChevronDown class="w-3 h-3 text-white/40 shrink-0 transition-transform" :class="{ 'rotate-180': open }" />
    </button>

    <Teleport to="body">
      <ul
        ref="menu"
        v-show="open"
        class="fixed z-[200] max-h-52 overflow-y-auto rounded-lg border border-white/15 bg-[#161b22] py-0.5 shadow-xl shadow-black/50"
        :style="menuStyle"
        role="listbox"
      >
        <li v-for="opt in options" :key="opt.value">
          <button
            type="button"
            role="option"
            class="w-full px-2.5 py-2 text-left text-[11px] transition-colors"
            :class="
              opt.value === modelValue
                ? 'bg-teal-500/20 text-teal-200 font-semibold'
                : 'text-white/85 hover:bg-white/10'
            "
            @click="pick(opt.value)"
          >
            {{ opt.label }}
          </button>
        </li>
      </ul>
    </Teleport>
  </div>
</template>
