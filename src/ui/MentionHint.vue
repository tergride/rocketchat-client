<script setup lang="ts">
import { computed } from 'vue'
import { sharedMentions } from '../domain/mentions'
import type { Server } from '../domain/model'

const props = defineProps<{ text: string; policy: Server['encryption'] }>()
const names = computed(() => {
  const targets = sharedMentions(props.text, props.policy)
  return targets ? [...targets.users, ...targets.channels] : []
})
</script>

<template>
  <div v-if="names.length" class="mention-hint" role="status">
    Для уведомлений сервер увидит
    <b>{{ names.slice(0, 3).join(', ') }}</b><template v-if="names.length > 3"> и ещё {{ names.length - 3 }}</template>.
    Текст останется зашифрованным.
  </div>
</template>

<style scoped>
.mention-hint { font-size: 12px; color: var(--secondary); line-height: 1.45; padding: 5px 0; overflow-wrap: anywhere; }
</style>
