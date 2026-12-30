import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { Workspace } from '@/app/sessions/workspace'
import { ClientError, problem } from '@/domain/errors'
import { t } from '@/i18n'
import { useClient } from './useClient'

export function usePagedResults<T>(
  ws: Workspace, inputs: () => unknown,
  read: (offset: number) => Promise<{ items: T[]; total: number; scanned?: number }>,
) {
  const app = useClient()
  const items = shallowRef<T[]>([])
  const total = ref(0)
  const busy = ref(false)
  const error = ref('')
  let offset = 0
  let generation = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const current = (id: number) => generation === id && !ws.closedSession && app.active === ws

  async function load() {
    if (busy.value || !current(generation)) return
    const id = generation
    busy.value = true
    error.value = ''
    try {
      if (!ws.online) throw new ClientError('offline')
      const data = await read(offset)
      if (!current(id)) return
      items.value = [...items.value, ...data.items]
      offset += data.scanned ?? data.items.length
      total.value = data.items.length ? items.value.length + Math.max(0, data.total - offset) : items.value.length
    } catch (issue) {
      if (current(id)) {
        if (problem(issue).reason === 'expired') ws.error(issue)
        else error.value = t(problem(issue).key)
      }
    } finally { if (current(id)) busy.value = false }
  }

  function reset(delay = false) {
    generation++
    clearTimeout(timer)
    offset = 0
    items.value = []
    error.value = ''
    total.value = 0
    busy.value = delay
    if (delay) timer = setTimeout(() => { busy.value = false; void load() }, 300)
    else void load()
  }

  watch(inputs, (_, last) => reset(last !== undefined), { immediate: true })
  onScopeDispose(() => { generation++; clearTimeout(timer) })
  return { items, total, busy, error, load, reset }
}
