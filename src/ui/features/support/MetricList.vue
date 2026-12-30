<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import type { Metric } from '@/domain/support/reports'

const { values, raw } = defineProps<{ values: Metric[]; raw?: boolean }>()
const high = computed(() => values.reduce((max, value) => Math.max(max, value.amount ?? 0), 1))
const aliases = {
  available: 'receiving', away: 'agentAway', busy: 'agentBusy', offline: 'agentOffline', queued: 'queue', onhold: 'onHold',
  open: 'open', closed: 'closed', response: 'response', responseMax: 'responseMax', reaction: 'reaction',
  reactionMax: 'reactionMax', chatDuration: 'duration', chatDurationMax: 'durationMax',
  Total_conversations: 'Total_conversations', Open_conversations: 'open', On_Hold_conversations: 'onHold',
  Total_messages: 'Total_messages', Total_visitors: 'visitors', Avg_of_waiting_time: 'waitingTime',
  Avg_first_response_time: 'Avg_first_response_time', Best_first_response_time: 'Best_first_response_time',
  Avg_response_time: 'Avg_response_time', Avg_reaction_time: 'Avg_reaction_time', Busiest_time: 'busiest',
  Avg_of_available_service_time: 'availableTime', Avg_of_service_time: 'serviceTime', Total_abandoned_chats: 'abandoned',
  Avg_of_abandoned_chats: 'lostRatio', Avg_of_chat_duration_time: 'Avg_chat_duration',
} as const
function label(key: string) {
  if (raw) return key
  return Object.hasOwn(aliases, key) ? t(`support.${aliases[key as keyof typeof aliases]}`) : key.replaceAll('_', ' ')
}
</script>

<template>
  <p v-if="!values.length" class="help">{{ t('admin.noResults') }}</p>
  <dl v-else>
    <div v-for="(row, index) in values" :key="index">
      <dt>{{ label(row.label) }}</dt>
      <dd>{{ row.value }}</dd>
      <span aria-hidden="true" v-if="row.amount !== undefined"><i :style="{ width: Math.min(100, Math.max(0, row.amount / high * 100)) + '%' }"/></span>
    </div>
  </dl>
</template>

<style scoped>
dl { margin: 0; }
dl div { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-8); padding-block: var(--space-10); border-top: var(--border-line); }
dd { font-weight: var(--weight-action); font-variant-numeric: tabular-nums; margin: 0; }
span { grid-column: 1 / -1; height: 5px; background: var(--fill); border-radius: var(--radius-control); overflow: hidden; }
i { display: block; height: 100%; background: var(--accent); }
</style>
