<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { ClientError } from '@/domain/errors'
import type { Administration } from '@/domain/admin/console'
import type { ReportGroup, ReportType } from '@/domain/admin/moderation'
import { ChoiceGroup, Disclosure, Notice, SearchField, TextField } from '@/ui/components'
import { fullTime } from '@/ui/shared/format'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ReportDetail from './ReportDetail.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const query = ref('')
const from = ref('')
const to = ref('')
const type = ref<ReportType>('posts')
const selected = shallowRef<ReportGroup>()
const done = ref(false)
const options = computed(() => (['posts', 'profiles'] as const).map(id => ({ id, label: t(`admin.${id}`) })))
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => [query.value, type.value, from.value, to.value], offset => {
  if (from.value && to.value && from.value > to.value) throw new ClientError('invalid')
  return api.moderation.list({
    type: type.value, query: query.value,
    oldest: from.value ? new Date(from.value).toISOString() : undefined,
    latest: to.value ? new Date(to.value).toISOString() : undefined,
  }, offset)
})

function finish() {
  done.value = true
  selected.value = undefined
  reset()
}
</script>

<template>
  <ReportDetail v-if="selected" :ws="ws" :api="api.moderation" :group="selected" :type="type" @back="selected = undefined" @done="finish"/>
  <div v-else class="stack">
    <ChoiceGroup v-model="type" :label="t('admin.moderation')" :options="options"/>
    <SearchField v-model="query" :label="t('admin.findReport')" :placeholder="t('admin.findReport')" :clear-label="t('common.clear')"/>
    <Disclosure :label="t('admin.period')">
      <div class="split">
        <TextField v-model="from" type="datetime-local" :label="t('rooms.periodStart')"/>
        <TextField v-model="to" type="datetime-local" :label="t('rooms.periodEnd')"/>
      </div>
    </Disclosure>
    <Notice v-if="done" role="status">{{ t('admin.done') }}</Notice>
    <WorkspaceResults :count="items.length" :total="total" :error="error" :busy="busy" @load="load">
      <WorkspaceRow v-for="group in items" :key="group.userId" :title="group.name || group.username || group.userId"
        :subtitle="[group.username && '@' + group.username, fullTime(group.time)].filter(Boolean).join(' · ')"
        :detail="t('admin.complaints', { count: group.count })" @select="selected = group; done = false"/>
    </WorkspaceResults>
  </div>
</template>
