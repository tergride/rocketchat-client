import { onScopeDispose, ref } from 'vue'
import type { Workspace } from '@/app/sessions/workspace'
import { ClientError, problem } from '@/domain/errors'
import { t } from '@/i18n'
import { useClient } from './useClient'

export function useWorkspaceTask(ws: Workspace) {
  const app = useClient()
  const busy = ref(false)
  const error = ref('')
  let disposed = false
  onScopeDispose(() => { disposed = true })
  const current = () => !disposed && app.active === ws && !ws.closedSession

  async function run(task: () => Promise<void>) {
    if (busy.value || !current()) return false
    error.value = ''
    busy.value = true
    try {
      if (!ws.online) throw new ClientError('offline')
      await task()
      return current()
    } catch (e) {
      if (current()) error.value = t(problem(e).key)
      return false
    } finally { busy.value = false }
  }

  return { busy, error, current, run }
}
