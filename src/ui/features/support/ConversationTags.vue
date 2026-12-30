<script setup lang="ts">
import { ref } from 'vue'
import { X } from '@lucide/vue'
import { t } from '@/i18n'
import { splitList } from '@/domain/support/staff'
import { ActionButton, TextField } from '@/ui/components'

const { options, required } = defineProps<{
  options?: string[]; required?: boolean
}>()
const tags = defineModel<string[]>({ required: true })
const selected = ref([...tags.value])
const more = ref('')
function change(items: string[], text = more.value) {
  selected.value = items
  more.value = text
  tags.value = [...new Set([...items, ...splitList(text)])]
}
</script>

<template>
  <div class="field">
    <div v-if="selected.length" class="actions">
      <ActionButton v-for="name in selected" :key="name" small :aria-label="t('common.remove') + ' · ' + name"
        @click="change(selected.filter(item => item !== name))">{{ name }}<X/></ActionButton>
    </div>
    <TextField :model-value="more" :label="t('support.tags')" :required="required && !selected.length"
      @update:model-value="change(selected, $event)"/>
    <div v-if="options?.length" class="actions">
      <ActionButton v-for="name in options" :key="name" small :disabled="tags.includes(name)"
        @click="change([...selected, name])">{{ name }}</ActionButton>
    </div>
  </div>
</template>
