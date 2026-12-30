<script setup lang="ts">
import { onMounted, shallowRef, ref } from 'vue'
import { t, storedText } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Message, RoomResult } from '@/domain/model'
import { ActionButton, Notice, Spinner } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import AttachmentView from '@/ui/shared/AttachmentView.vue'
import { fullTime } from '@/ui/shared/format'
import MessageBody from '../messages/MessageBody.vue'

const { room, ws } = defineProps<{ room: RoomResult; ws: Workspace }>()
defineEmits<{ back: [] }>()
const messages = shallowRef<Message[]>([])
const more = ref(true)
const { current, busy, error, run } = useWorkspaceTask(ws)
let offset = 0

function load() {
  void run(async () => {
    if (!room.archived || !room.type || !more.value) return
    const page = await ws.client.history({ id: room.id, type: room.type }, undefined, offset)
    if (!current()) return
    offset += page.count ?? page.messages.length
    const items = new Map([...messages.value, ...page.messages].map(m => [m.id, m]))
    more.value = page.more && items.size > messages.value.length
    messages.value = [...items.values()].sort((a, b) => b.time - a.time)
  })
}
onMounted(load)
</script>

<template>
  <div class="stack">
    <ActionButton variant="link" @click="$emit('back')">{{ t('rooms.backToList') }}</ActionButton>
    <h3>{{ room.title }}</h3>
    <Notice>{{ t('rooms.archived') }}</Notice>
    <article v-for="message in messages" :key="message.id" class="stack">
      <div class="flex wrap"><bdi>{{ message.author.name }}</bdi><time class="help">{{ fullTime(message.time) }}</time></div>
      <span v-if="message.system">{{ storedText(message.system) }} {{ message.eventTarget }}</span>
      <span v-if="message.encrypted && !message.unlocked">{{ t('chat.missingKey') }}</span>
      <MessageBody v-else :ws="ws" :message="message"/>
      <AttachmentView v-for="file in message.attachments" :key="file.url" :ws="ws" :file="file" :rid="room.id" compact/>
    </article>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <Spinner v-if="busy"/>
    <ActionButton v-else-if="more" @click="load">{{ t(error ? 'common.retry' : 'admin.showMore') }}</ActionButton>
    <p v-else-if="!messages.length" class="help">{{ t('admin.noResults') }}</p>
  </div>
</template>
