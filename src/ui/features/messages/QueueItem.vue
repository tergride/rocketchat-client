<script setup lang="ts">
import { t, storedText } from '@/i18n'
import { ActionButton, ProgressBar, Spinner } from '@/ui/components'
import { computed, ref } from 'vue'
import { CircleAlert, Clock3 } from '@lucide/vue'
import type { Outgoing } from '@/domain/model'
import type { Workspace } from '@/app/sessions/workspace'
import { timeLabel } from '@/ui/shared/format'
import Avatar from '@/ui/shared/Avatar.vue'
import FileSummary from '@/ui/shared/FileSummary.vue'
import MessageEditor from './MessageEditor.vue'

const props = defineProps<{ ws: Workspace; post: Outgoing; compact?: boolean }>()
const editing = ref(false)
const value = ref('')
const error = computed(() => ['failed', 'uncertain'].includes(props.post.status))
const status = computed(() => {
  const post = props.post
  if (post.status === 'waiting') return post.attempts ? t('chat.retryPending') : t('chat.queued')
  if (post.status === 'sending') return post.progress !== undefined && post.progress < 100 ? t('chat.progress', { progress: post.progress }) : t('chat.sending')
  return post.status === 'uncertain' ? t('chat.uncertain') : t('chat.failed')
})
async function commit() {
  await props.ws.run(async () => {
    await props.ws.outbox.edit(props.post.id, value.value)
    editing.value = false
  })
}
</script>

<template>
  <div class="queued" :class="{ compact }">
    <Avatar v-if="!compact" :ws="ws" :name="ws.user.name" :username="ws.user.username"/>
    <div class="grow stack">
      <div class="flex">
        <b>{{ compact ? ws.findRoom(post.rid)?.title || t('chat.unavailable') : ws.user.name }}</b>
        <span class="muted">{{ timeLabel(post.created) }}</span>
      </div>
      <MessageEditor v-if="editing" v-model="value" compact :label="t('chat.queuedText')" :allow-empty="!!post.file"
        :policy="post.secure && !post.file ? ws.server.encryption : undefined" @cancel="editing = false" @save="commit"/>
      <div v-else-if="post.text" class="pending-text">{{ post.text }}</div>
      <FileSummary v-if="post.file" :name="post.file.name" :size="post.file.size"/>
      <ProgressBar v-if="post.file && post.status === 'sending' && !post.verify" :label="t('chat.uploading', { name: post.file.name })"
        :value="post.progress === 100 ? null : post.progress"/>
      <div class="flex line" :class="{ danger: error }" role="status">
        <CircleAlert v-if="error" class="sm"/><Spinner v-else-if="post.status === 'sending'" class="sm"/><Clock3 v-else class="sm"/>
        {{ status }}
        <ActionButton variant="link" v-if="post.status !== 'sending' && !post.verify && !post.file?.withoutE2EE && !editing" @click="value = post.text; editing = true">{{ t('common.edit') }}</ActionButton>
        <ActionButton variant="link" v-if="error" :disabled="!ws.online" @click="ws.run(() => ws.outbox.retryNow(post.id))">{{ post.verify ? t('chat.verify') : t('common.retry') }}</ActionButton>
        <ActionButton variant="link" v-if="post.status !== 'sending' || post.file && !post.verify" @click="ws.run(() => ws.outbox.cancel(post.id))">{{ t('chat.cancelSend') }}</ActionButton>
      </div>
      <p v-if="post.reason && error" class="help">{{ storedText(post.reason) }}</p>
    </div>
  </div>
</template>

<style scoped>
.queued { display: flex; padding: var(--space-10) var(--gutter); gap: var(--space-12); }
.stack { gap: var(--space-4); }
.compact { padding: var(--space-12) 0; border-top: var(--border-line); }
.pending-text { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--secondary); }
.line,.muted { font-size: var(--text-caption); }
.line { flex-wrap: wrap; }
.line:not(.danger) { color: var(--secondary); }
</style>
