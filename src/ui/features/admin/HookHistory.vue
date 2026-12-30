<script setup lang="ts">
import { ref } from 'vue'
import { ArrowLeft, RefreshCw } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { HookApi, HookRecord, HookSummary } from '@/domain/admin/hooks'
import { ActionButton, IconButton } from '@/ui/components'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import { fullTime } from '@/ui/shared/format'
import { usePagedResults } from '@/ui/composables/usePagedResults'

const { ws, api, item } = defineProps<{ ws: Workspace; api: HookApi; item: HookSummary }>()
defineEmits<{ back: [] }>()
const details = ref<HookRecord>()
const replay = ref<HookRecord>()
const clear = ref(false)
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => item.id, offset => api.history(item.id, offset))
function cancel() {
  clear.value = false
  replay.value = undefined
}
</script>

<template>
  <ConfirmOperation v-if="clear || replay" :ws="ws" :target="item.name" :destructive="clear"
    :title="t(clear ? 'admin.historyClear' : 'admin.replayHook')" :description="clear ? undefined : t('admin.replayHint')"
    :execute="() => clear ? api.clear(item.id) : api.replay(item.id, replay!.id)"
    @cancel="cancel" @done="cancel(); details = undefined; reset()"/>
  <div v-else-if="details" class="stack">
    <ActionButton variant="link" @click="details = undefined"><ArrowLeft/>{{ t('common.back') }}</ActionButton>
    <strong>{{ fullTime(details.time) }} · {{ details.step }} · {{ t(`admin.hook_${details.status}`) }}</strong>
    <p class="help">{{ t('admin.hookPrivacy') }}</p>
    <pre>{{ details.details }}</pre>
    <ActionButton :disabled="!ws.online" @click="replay = details">{{ t('admin.replayHook') }}</ActionButton>
  </div>
  <div v-else class="stack">
    <div class="toolbar">
      <ActionButton variant="link" @click="$emit('back')"><ArrowLeft/>{{ t('common.back') }}</ActionButton>
      <IconButton :label="t('common.retry')" :disabled="busy" @click="reset()"><RefreshCw/></IconButton>
      <ActionButton variant="danger" :disabled="!items.length || !ws.online" @click="clear = true">{{ t('admin.historyClear') }}</ActionButton>
    </div>
    <h4>{{ item.name }}</h4>
    <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
      <WorkspaceRow v-for="row in items" :key="row.id" :title="fullTime(row.time)" :subtitle="row.step" :detail="t(`admin.hook_${row.status}`)"
        @select="details = row"/>
    </WorkspaceResults>
  </div>
</template>

<style scoped>
pre { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
