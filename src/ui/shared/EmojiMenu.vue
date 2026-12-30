<script lang="ts">
const labels = { insert: 'chat.emoji', quick: 'chat.reaction', add: 'chat.addReaction' } as const
const triggers = { insert: 'icon', quick: 'icon quick', add: 'react-add' }
</script>

<script setup lang="ts">
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { Popover } from '@/ui/components'
import { Smile, SmilePlus } from '@lucide/vue'
import EmojiPicker from './EmojiPicker.vue'

defineProps<{ ws: Workspace; mode: 'insert' | 'quick' | 'add'; disabled?: boolean }>()
const emit = defineEmits<{ pick: [value: string] }>()
</script>

<template>
  <Popover :label="t(labels[mode])" :trigger-class="triggers[mode]" :align="mode === 'add' ? 'left' : 'right'" :above="mode === 'insert'">
    <template #trigger>
      <Smile v-if="mode === 'insert'" class="lg"/>
      <SmilePlus v-else :class="{ sm: mode === 'add' }"/>
    </template>
    <template #default="{ close }">
      <EmojiPicker :ws="ws" :insert="mode === 'insert'" :disabled="disabled" @pick="value => { emit('pick', value); close() }"/>
    </template>
  </Popover>
</template>
