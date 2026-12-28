<script setup lang="ts">
import { t } from '@/i18n'
import { CountBadge } from '@/ui/components'
import { computed, watch } from 'vue'
import type { Workspace } from '@/app/sessions/workspace'
import type { Message } from '@/domain/model'
import { threadCount, threadLabel } from '@/domain/threads'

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
  <CountBadge v-if="label" class="thread-badge" :count="label"
    :aria-label="t(mention ? 'chat.unreadMention' : 'chat.unreadReplies', { count: label })">
    <template v-if="mention">@ </template>
  </CountBadge>
</template>
