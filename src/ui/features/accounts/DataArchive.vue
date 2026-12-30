<script setup lang="ts">
import { ref } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { DataArchive } from '@/domain/security'
import { MB } from '@/domain/settings'
import { isTauri } from '@/platform/device'
import { saveFile } from '@/platform/files'
import { useChallenge } from '@/ui/composables/useChallenge'
import { ActionButton, CheckField, Notice } from '@/ui/components'

const { ws } = defineProps<{ ws: Workspace }>()
const full = ref(false)
const result = ref<DataArchive>()
const saved = ref(false)
const { run, busy, error, clear } = useChallenge(ws)

function request() {
  void run(async () => { result.value = await ws.client.security!.archive(full.value) })
}
function download() {
  const path = result.value?.path
  if (!path) return
  void run(async () => {
    const name = 'rocket-chat-data.zip'
    if (isTauri() && ws.client.saveAsset) saved.value = await ws.client.saveAsset(path, 1024 * MB, name)
    else {
      const file = await ws.client.asset(path, 128 * MB)
      if (!ws.closedSession) saved.value = await saveFile(file, name)
    }
  })
}
</script>

<template>
  <div class="stack">
    <p class="help">{{ t('security.archiveNotice') }}</p>
    <CheckField v-model="full" :disabled="busy" @update:model-value="result = undefined; saved = false; clear()">{{ t('security.exportAll') }}</CheckField>
    <Notice v-if="error" tone="warning">{{ error }}</Notice>
    <Notice v-if="result?.failed" tone="warning">{{ t('security.archiveFailed') }}</Notice>
    <Notice v-else-if="result && !result.path">{{ t('security.archiveQueued', { count: result.queued }) }}</Notice>
    <Notice v-else-if="saved">{{ t('rooms.downloaded') }}</Notice>
    <ActionButton v-if="result?.path" :disabled="busy" @click="download">{{ t('security.archiveSave') }}</ActionButton>
    <ActionButton v-else :disabled="busy" @click="request">{{ t(result ? 'security.archiveRefresh' : 'security.prepareArchive') }}</ActionButton>
  </div>
</template>
