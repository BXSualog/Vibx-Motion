<script setup lang="ts">
import { useToastStore } from '@/stores/toast.store'
import { X, FolderOpen } from 'lucide-vue-next'
import { ipc } from '@/lib/ipc'

const toastStore = useToastStore()

const revealInFolder = async (filePath: string) => {
  await ipc.showItemInFolder(filePath)
}
</script>

<template>
  <div class="fixed bottom-4 right-4 z-[200] flex flex-col gap-2 pointer-events-none max-w-sm">
    <div
      v-for="toast in toastStore.toasts"
      :key="toast.id"
      class="pointer-events-auto rounded-xl border px-4 py-3 shadow-2xl backdrop-blur-md animate-in slide-in-from-right duration-200"
      :class="{
        'bg-emerald-950/90 border-emerald-500/30 text-emerald-100': toast.type === 'success',
        'bg-red-950/90 border-red-500/30 text-red-100': toast.type === 'error',
        'bg-[#161b22]/95 border-white/10 text-white/90': toast.type === 'info',
      }"
    >
      <div class="flex items-start gap-3">
        <p class="text-sm flex-1 leading-snug">{{ toast.message }}</p>
        <button
          type="button"
          class="p-0.5 rounded hover:bg-white/10 shrink-0 opacity-60 hover:opacity-100"
          @click="toastStore.dismiss(toast.id)"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
      <button
        v-if="toast.actionLabel && toast.actionPath"
        type="button"
        class="mt-2 flex items-center gap-1.5 text-xs font-semibold text-teal-300 hover:text-teal-200"
        @click="revealInFolder(toast.actionPath!)"
      >
        <FolderOpen class="w-3.5 h-3.5" />
        {{ toast.actionLabel }}
      </button>
    </div>
  </div>
</template>
