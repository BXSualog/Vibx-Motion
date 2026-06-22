import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from '@/views/HomeView.vue'
import EditorView from '@/views/EditorView.vue'
import { useProjectStore } from '@/stores/project.store'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: '/',
      name: 'home',
      component: HomeView
    },
    {
      path: '/editor',
      name: 'editor',
      component: EditorView,
      beforeEnter: () => {
        const projectStore = useProjectStore()
        if (!projectStore.currentProject) {
          return { name: 'home', query: { needProject: '1' } }
        }
        return true
      }
    }
  ]
})

export default router
