<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { ArrowLeft } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Decision, ModerationApi, ReportGroup, ReportLine, ReportType } from '@/domain/admin/moderation'
import { ActionButton, TextField } from '@/ui/components'
import { fullTime } from '@/ui/shared/format'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, api, group, type } = defineProps<{ ws: Workspace; api: ModerationApi; group: ReportGroup; type: ReportType }>()
const emit = defineEmits<{ back: []; done: [] }>()
const message = shallowRef<ReportLine>()
const reason = ref('')
const action = ref<Decision>()
const grant = computed(() => ws.management.allowed('manage-moderation-actions') && ws.user.id !== group.userId && ws.online)
const { items, total, busy, error, load } = usePagedResults(ws, () => message.value?.messageId,
  offset => api.details(group, type, offset, message.value?.messageId))
const actions = computed<Decision[]>(() => {
  if (!grant.value || !items.value.length || busy.value || error.value) return []
  if (message.value) return ['dismissPost']
  if (type === 'profiles') return ['dismissProfile', 'deactivate']
  // Rocket.Chat hides the entire group after deleting just its first page (50 reports).
  return ['dismissPosts', ...(group.count <= 50 && total.value <= 50 ? ['removePosts' as const] : []), 'deactivate']
})
const preview = (item: ReportLine) => item.encrypted ? t('common.encrypted') : item.text || t('admin.noText')

function back() {
  if (message.value) message.value = undefined
  else emit('back')
}
</script>

<template>
  <ConfirmOperation v-if="action" :ws="ws" :target="group.username || group.userId" :title="t(`admin.${action}`)"
    :description="action === 'removePosts' ? t('admin.removePostsHint') : action === 'deactivate' ? t('admin.disableHint')
      : action === 'dismissPost' ? t('admin.singleHint') : t('admin.groupHint')"
    :destructive="action === 'removePosts' || action === 'deactivate'" :type-name="action === 'removePosts' || action === 'deactivate'"
    :execute="() => api.act(group, action!, reason, message?.messageId)" @cancel="action = undefined; reason = ''" @done="emit('done')">
    <TextField v-if="action !== 'deactivate'" v-model="reason" :label="t('admin.reason')" maxlength="1000"/>
    <p v-if="message">{{ preview(message) }}</p>
  </ConfirmOperation>
  <div v-else class="stack">
    <ActionButton variant="link" class="back" @click="back"><ArrowLeft class="sm"/>{{ t('admin.back') }}</ActionButton>
    <h4>{{ group.name || group.username }}</h4>
    <p v-if="message">{{ preview(message) }}</p>
    <WorkspaceResults :count="items.length" :total="total" :error="error" :busy="busy" @load="load">
      <template v-for="item in items" :key="item.id">
        <WorkspaceRow v-if="item.messageId" :title="preview(item)" :subtitle="item.room" :detail="fullTime(item.time)" @select="message = item"/>
        <div v-else class="separator">
          <p>{{ item.text }}</p>
          <p class="help">{{ item.author }} · {{ fullTime(item.time) }}</p>
        </div>
      </template>
    </WorkspaceResults>
    <div v-if="actions.length" class="split separator">
      <ActionButton v-for="id in actions" :key="id" :variant="id === 'removePosts' || id === 'deactivate' ? 'danger' : undefined"
        @click="action = id">{{ t(`admin.${id}`) }}</ActionButton>
    </div>
  </div>
</template>
