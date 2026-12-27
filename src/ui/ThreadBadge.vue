<script setup lang="ts">
import { computed, watch } from 'vue'
import type { Workspace } from '../app/workspace'
import type { Message } from '../domain/model'
import { threadCount, threadLabel } from '../domain/threads'

const props = defineProps<{ ws: Workspace; root: Message }>()
const room = computed(() => props.ws.room)
const badge = computed(() => room.value && threadCount(room.value, props.root.id))
const label = computed(() => badge.value && threadLabel(badge.value, props.root))
const mention = computed(() => room.value?.threadMentions?.includes(props.root.id))
watch(() => [props.ws.online, room.value?.threadsCheckedAt, props.root.updated, props.root.replies], () => {
  if (badge.value && props.ws.online) props.ws.threadCounts.request(props.root)
}, { immediate: true })
</script>

<template>
  <b v-if="label" class="thread-badge" :aria-label="'Непрочитанных ответов ' + label + (mention ? ', есть упоминание' : '')">
    {{ mention ? '@ ' : '' }}{{ label }}
  </b>
</template>

<style scoped>
.thread-badge { display: inline-flex; align-items: center; justify-content: center; background: var(--accent); color: white; font-size: 11px; font-weight: 650; line-height: 18px; min-width: 18px; border-radius: 12px; padding: 0 5px; white-space: nowrap; vertical-align: middle; }
</style>
