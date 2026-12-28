<script setup lang="ts">
import { t } from '@/i18n'
import { computed } from 'vue'
import { sharedMentions } from '@/domain/mentions'
import type { Server } from '@/domain/model'

const props = defineProps<{ text: string; policy: Server['encryption'] }>()
const names = computed(() => {
  const targets = sharedMentions(props.text, props.policy)
  return targets ? [...targets.users, ...targets.channels] : []
})
</script>

<template>
  <div v-if="names.length" class="mention-hint" role="status">
    {{ t('chat.mentions', { names: names.length > 3
      ? t('chat.moreMentions', { names: names.slice(0, 3).join(', '), count: names.length - 3 })
      : names.join(', ') }) }}
  </div>
</template>

<style scoped>
.mention-hint { font-size: var(--text-caption); color: var(--secondary); line-height: var(--line-helper); padding: var(--space-6) 0;
  overflow-wrap: anywhere; }
</style>
