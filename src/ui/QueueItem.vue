<script setup lang="ts">
import { computed, ref } from 'vue'
import { CircleAlert, Clock3, LoaderCircle, Paperclip } from '@lucide/vue'
import type { Outgoing } from '../domain/model'
import type { Workspace } from '../app/workspace'
import { timeLabel } from './format'
import { sizeLabel } from '../domain/settings'
import Avatar from './Avatar.vue'
import MentionHint from './MentionHint.vue'

const props = defineProps<{ ws: Workspace; post: Outgoing; compact?: boolean }>()
const editing = ref(false)
const value = ref('')
const error = computed(() => ['failed', 'uncertain'].includes(props.post.status))
const status = computed(() => {
  const post = props.post
  if (post.status === 'waiting') return post.attempts ? 'Ожидает повтора' : 'В очереди'
  if (post.status === 'sending') return post.progress !== undefined && post.progress < 100 ? `Отправляется · ${post.progress}%` : 'Отправляется'
  return post.status === 'uncertain' ? 'Неизвестный результат' : 'Не отправлено'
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
        <b>{{ compact ? ws.findRoom(post.rid)?.title || 'Недоступная комната' : ws.user.name }}</b>
        <span class="muted">{{ timeLabel(post.created) }}</span>
      </div>
      <template v-if="editing">
        <MentionHint v-if="post.secure && !post.file" :text="value" :policy="ws.server.encryption" />
        <textarea v-model="value" class="input" aria-label="Текст в очереди" rows="2"/>
        <div class="actions">
          <button class="btn small" @click="editing = false">Отмена</button>
          <button class="btn primary small" :disabled="!value.trim() && !post.file" @click="commit">Сохранить</button>
        </div>
      </template>
      <div v-else-if="post.text" class="pending-text">{{ post.text }}</div>
      <div v-if="post.file" class="flex">
        <Paperclip class="sm"/>
        <span class="clip">{{ post.file.name }}</span><span class="muted">{{ sizeLabel(post.file.size) }}</span>
      </div>
      <div class="flex line" :class="{ danger: error }" role="status">
        <CircleAlert v-if="error" class="sm"/><LoaderCircle v-else-if="post.status === 'sending'" class="spinner sm"/><Clock3 v-else class="sm"/>
        {{ status }}
        <button v-if="post.status !== 'sending' && !post.verify && !post.file?.withoutE2EE && !editing" class="link" @click="value = post.text; editing = true">Изменить</button>
        <button v-if="error" class="link" :disabled="!ws.online" @click="ws.run(() => ws.outbox.retryNow(post.id))">{{ post.verify ? 'Сверить' : 'Повторить' }}</button>
        <button v-if="post.status !== 'sending' || post.file && !post.verify" class="link" @click="ws.run(() => ws.outbox.cancel(post.id))">Отменить</button>
      </div>
      <p v-if="post.reason && error" class="help">{{ post.reason }}</p>
    </div>
  </div>
</template>

<style scoped>
.queued { display: flex; padding: 10px var(--gutter); gap: 12px; }
.stack { gap: 4px; }
.compact { padding: 13px 0; border-top: 1px solid var(--line); }
.pending-text { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--secondary); }
.line,.muted { font-size: 12px; }
.line { flex-wrap: wrap; }
.line:not(.danger) { color: var(--secondary); }
</style>
