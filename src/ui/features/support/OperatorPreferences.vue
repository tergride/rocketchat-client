<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { usePreferenceDraft } from '@/ui/composables/usePreferenceDraft'
import { preferencePatch, type ChatPreferences } from '@/domain/chat-preferences'
import type { SupportApi } from '@/domain/support/service'
import { FormActions, Notice, SettingRow } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'

const { ws } = defineProps<{ ws: Workspace; api?: SupportApi }>()
const { run, busy, error } = useWorkspaceTask(ws)
const draft = usePreferenceDraft(ws)
const saved = ref(false)
const automatic = computed(() => !!ws.server.livechatPolicy?.alwaysEmail)
const mail = computed(() => ws.management.allowed('send-omnichannel-chat-transcript'))
const changes = computed(() => {
  const keys: (keyof ChatPreferences)[] = ['omnichannelHideConversationAfterClosing']
  if (mail.value && !automatic.value) keys.push('omnichannelTranscriptEmail')
  return preferencePatch(ws.account.preferences, draft.value, keys)
})
const changed = computed(() => !!Object.keys(changes.value).length)
function reset() {
  draft.value = { ...ws.account.preferences }
  saved.value = false
  error.value = ''
}
async function save() {
  if (!changed.value || !ws.management.allowed('view-l-room')) return
  if (await run(() => ws.savePreferences(changes.value))) {
    reset()
    saved.value = true
  }
}
</script>

<template>
  <div class="stack">
    <p class="help">{{ t('settings.syncServer', { name: ws.server.name, username: '@' + ws.user.username }) }}</p>
    <div>
      <SettingRow v-model="draft.omnichannelHideConversationAfterClosing" :label="t('support.hideAfterClose')" :disabled="busy"/>
      <SettingRow v-if="automatic" :model-value="true" :label="t('support.transcriptByMail')" disabled/>
      <SettingRow v-else v-model="draft.omnichannelTranscriptEmail" :label="t('support.transcriptByMail')" :disabled="busy || !mail"/>
      <p v-if="automatic" class="help">{{ t('support.notifyAlways') }}</p>
      <p v-else-if="mail" class="help">{{ t('support.mailDefaultHint') }}</p>
      <p v-else class="help">{{ t('admin.noAccess') }}</p>
    </div>
    <Notice v-if="error" tone="warning">{{ error }}</Notice>
    <Notice v-else-if="saved && !changed">{{ t('settings.preferencesSaved') }}</Notice>
    <FormActions v-if="changed" :busy="busy" :disabled="!ws.online" @cancel="reset" @confirm="save">{{ t('common.save') }}</FormActions>
  </div>
</template>
