<script setup lang="ts">
import { computed } from 'vue'
import type { ParticipantActivity } from '@/domain/model'
import { t } from '@/i18n'

const props = defineProps<{ people?: ParticipantActivity[] }>()
const description = computed(() => {
  const people = props.people ?? []
  const labels = []
  let shown = 0
  for (const kind of ['recording', 'uploading', 'typing', 'playing'] as const) {
    const group = people.filter(user => user.activity === kind).slice(0, 3 - shown)
    if (!group.length) continue
    shown += group.length
    const names = group.map(person => person.name).join(', ')
    const key = kind === 'typing' ? 'typing' : kind === 'recording' ? 'userRecording'
      : kind === 'playing' ? 'userPlaying' : 'userUploading'
    labels.push(t(group.length > 1 ? `chat.${key}Many` : `chat.${key}`, { names }))
    if (shown >= 3) break
  }
  if (shown < people.length) labels.push('+' + (people.length - shown))
  return labels.join(' · ')
})
</script>

<template>
  <div class="activity" role="status" aria-atomic="true" :title="description || undefined">{{ description }}</div>
</template>

<style scoped>
.activity { position: absolute; inset-inline: var(--space-2); bottom: calc(var(--safe-bottom) + var(--space-2));
  color: var(--secondary); font-size: var(--text-caption); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
</style>
