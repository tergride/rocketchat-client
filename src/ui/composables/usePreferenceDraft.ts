import { ref, watch } from 'vue'
import type { Workspace } from '@/app/sessions/workspace'
import { preferenceNames, preferencePatch } from '@/domain/chat-preferences'

export function usePreferenceDraft(ws: Workspace) {
  const draft = ref({ ...ws.account.preferences })
  watch(() => ws.account.preferences, (next, previous) => {
    draft.value = { ...next, ...preferencePatch(previous, draft.value, preferenceNames) }
  })
  return draft
}
