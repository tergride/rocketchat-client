import { computed, shallowRef, watch } from 'vue'
import type { RoomParent } from '@/domain/model'
import type { Workspace } from '@/app/sessions/workspace'
import { useClient } from '@/ui/composables/useClient'
import { t } from '@/i18n'

export function useRoomParent(ws: Workspace) {
  const app = useClient()
  const extra = shallowRef<RoomParent>()
  const local = computed<RoomParent | undefined>(() => {
    const room = ws.room
    if (!room) return undefined
    const source = room.parentId ? ws.findRoom(room.parentId) : !room.teamMain && room.teamId
      ? ws.state.rooms.find(row => row.teamMain && row.teamId === room.teamId) : undefined
    return source && source.id !== room.id ? { id: source.id, title: source.title, name: source.name, access: 'open' } : undefined
  })
  const parent = computed(() => local.value ?? extra.value)
  const parentLabel = computed(() => {
    const item = parent.value
    if (!item) return ''
    if (item.access === 'public') return t('rooms.previewTeam', { name: item.title })
    if (item.access === 'hidden') return t('rooms.reopenParent', { name: item.title })
    return ws.room?.parentId ? t('rooms.backToSource', { name: item.title }) : t('rooms.goToTeam', { team: item.title })
  })
  watch([() => ws.room?.id, () => ws.room?.parentId, () => ws.room?.teamId, () => ws.room?.teamMain,
    local, () => ws.online], (_, __, cleanup) => {
    extra.value = undefined
    const room = ws.room
    if (!room || local.value || !ws.online || !ws.client.roomParent || !room.parentId && (!room.teamId || room.teamMain)) return
    let current = true
    const timer = setTimeout(() => {
      void ws.client.roomParent?.(room).then(result => {
        if (current && !ws.closedSession) extra.value = result
      }).catch(() => undefined)
    }, 500)
    cleanup(() => { current = false; clearTimeout(timer) })
  }, { immediate: true })

  function openParent() {
    const from = ws.room
    const target = parent.value
    if (!from || app.active !== ws) return
    if (target?.access === 'public') return app.browseChannel(target.name)
    const id = target?.id || from.parentId
    if (!id) return
    void ws.run(async () => {
      if (target?.access === 'hidden' && !ws.findRoom(id)) await ws.client.hideRoom?.(id, false)
      if (app.active === ws && ws.room?.id === from.id) await ws.navigate(id)
    })
  }
  return { parent, parentLabel, openParent }
}
