import { computed, ref } from 'vue'
import { problem } from '@/domain/errors'
import type { Verification } from '@/domain/profile'
import type { Workspace } from '@/app/sessions/workspace'
import { t } from '@/i18n'

export function useChallenge(ws: Workspace) {
  const method = ref<Verification['method']>()
  const code = ref('')
  const busy = ref(false)
  const error = ref('')
  const ready = computed(() => !busy.value && (!method.value || !!code.value.trim()))

  function clear() {
    code.value = error.value = ''
    method.value = undefined
  }

  async function run(work: (proof?: Verification) => Promise<void>) {
    if (!ready.value || ws.closedSession) return
    busy.value = true
    error.value = ''
    const verification = method.value ? { method: method.value, code: code.value } : undefined
    code.value = ''
    try {
      await work(verification)
      clear()
    } catch (e) {
      const failure = problem(e)
      if (failure.reason === 'expired') ws.error(e)
      else if (failure.reason === '2fa' || failure.reason === 'bad-code' && (method.value || failure.factor)) {
        method.value = failure.factor ?? method.value ?? 'password'
        if (failure.reason === 'bad-code') error.value = t('errors.badCode')
      } else error.value = t(failure.key)
    } finally { busy.value = false }
  }

  return { method, code, busy, error, ready, clear, run }
}
