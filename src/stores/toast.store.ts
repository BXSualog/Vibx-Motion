import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface Toast {
  id: string
  message: string
  type: 'success' | 'error' | 'info'
  actionLabel?: string
  actionPath?: string
  duration?: number
}

export const useToastStore = defineStore('toast', () => {
  const toasts = ref<Toast[]>([])

  const push = (toast: Omit<Toast, 'id'>) => {
    const id = crypto.randomUUID()
    toasts.value.push({ ...toast, id })
    const duration = toast.duration ?? (toast.type === 'error' ? 8000 : 5000)
    window.setTimeout(() => dismiss(id), duration)
    return id
  }

  const dismiss = (id: string) => {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }

  const success = (message: string, opts?: Partial<Omit<Toast, 'id' | 'message' | 'type'>>) =>
    push({ message, type: 'success', ...opts })

  const error = (message: string, opts?: Partial<Omit<Toast, 'id' | 'message' | 'type'>>) =>
    push({ message, type: 'error', ...opts })

  const info = (message: string, opts?: Partial<Omit<Toast, 'id' | 'message' | 'type'>>) =>
    push({ message, type: 'info', ...opts })

  return { toasts, push, dismiss, success, error, info }
})
