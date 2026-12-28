<script lang="ts">
import { emoji } from '@/domain/markup'

const symbols = [...new Set(Object.values(emoji))]
const labels = { insert: 'chat.emoji', quick: 'chat.reaction', add: 'chat.addReaction' } as const
const triggers = { insert: 'icon', quick: 'icon quick', add: 'react-add' }
</script>

<script setup lang="ts">
import { t } from '@/i18n'
import { Popover } from '@/ui/components'
import { Smile, SmilePlus } from '@lucide/vue'
import { asEmoji, commonReactions } from '@/domain/markup'

defineProps<{ mode: 'insert' | 'quick' | 'add'; disabled?: boolean }>()
const emit = defineEmits<{ pick: [value: string] }>()
</script>

<template>
  <Popover :label="t(labels[mode])" :trigger-class="triggers[mode]" :align="mode === 'add' ? 'left' : 'right'" :above="mode === 'insert'">
    <template #trigger>
      <Smile v-if="mode === 'insert'" class="lg"/>
      <SmilePlus v-else :class="{ sm: mode === 'add' }"/>
    </template>
    <template #default="{ close }">
      <div class="emoji-grid" :class="{ reactions: mode !== 'insert' }">
        <button v-for="value in mode === 'insert' ? symbols : commonReactions" :key="value" type="button"
          :aria-label="value" :disabled="disabled" @click="emit('pick', value); close()">{{ asEmoji(value) }}</button>
      </div>
    </template>
  </Popover>
</template>

<style scoped>
.emoji-grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: var(--space-2); }
.reactions { grid-template-columns: repeat(4, 1fr); }
.emoji-grid button { min-width: 35px; min-height: var(--control-sm); font-size: var(--text-symbol); }
.emoji-grid button:hover:not(:disabled) { background: var(--hover); }
</style>
