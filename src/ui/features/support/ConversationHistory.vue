<script setup lang="ts">
import { ref } from 'vue'
import type { SupportApi } from '@/domain/support/service'
import type { Workspace } from '@/app/sessions/workspace'
import { t, storedText } from '@/i18n'
import { SearchField } from '@/ui/components'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import { fullTime } from '@/ui/shared/format'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import MessageBody from '../messages/MessageBody.vue'

const { ws, api, rid, transfers } = defineProps<{ ws: Workspace; api: SupportApi; rid: string; transfers: boolean }>()
const query = ref('')
async function read(offset: number) {
  if (transfers) {
    const page = await api.transfers(rid, offset)
    return { ...page, items: page.items.map(transfer => ({ transfer })) }
  }
  const page = await api.history(rid, query.value, offset)
  return { ...page, items: page.items.map(message => ({ message })) }
}
const { items, busy, total, error, load } = usePagedResults<Awaited<ReturnType<typeof read>>['items'][number]>(ws, () => query.value, read)
</script>

<template>
  <SearchField v-if="!transfers" v-model="query" :label="t('rooms.search')" :placeholder="t('rooms.search')" :clear-label="t('common.clear')"/>
  <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
    <article v-for="(row, index) in items" :key="index">
      <template v-if="'transfer' in row">
        <p>{{ row.transfer.from }} → {{ row.transfer.queued ? t('support.queue') : row.transfer.to || t('support.department') }}</p>
        <p>{{ row.transfer.comment }}</p>
        <small class="help">{{ fullTime(row.transfer.time) }}</small>
      </template>
      <template v-else>
        <strong>{{ row.message.author.name }}</strong> <small class="help">{{ fullTime(row.message.time) }}</small>
        <p v-if="row.message.system">{{ storedText(row.message.system) }}</p>
        <MessageBody v-else :ws="ws" :message="row.message"/>
        <p class="help" v-for="file in row.message.attachments" :key="file.name">{{ file.name }}</p>
      </template>
    </article>
  </WorkspaceResults>
</template>

<style scoped>
article { padding-block: var(--space-12); border-bottom: var(--border-line); font-size: var(--text-small); }
</style>
