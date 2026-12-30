<script setup lang="ts">
import { t } from '@/i18n'
import { FormActions, TextArea } from '@/ui/components'
import { onMounted, ref } from 'vue'
import { Check } from '@lucide/vue'
import type { Server } from '@/domain/model'
import MentionHint from '../composer/MentionHint.vue'

const props = defineProps<{
  label: string
  policy?: Server['encryption']
  allowEmpty?: boolean
  busy?: boolean
  compact?: boolean
}>()
const text = defineModel<string>({ required: true })
const emit = defineEmits<{ cancel: []; save: [] }>()
const field = ref<InstanceType<typeof TextArea>>()

function save() {
  if (!props.busy && (text.value.trim() || props.allowEmpty)) emit('save')
}
onMounted(() => field.value?.focus())
</script>

<template>
  <div class="inline-editor">
    <MentionHint v-if="policy" :text="text" :policy="policy"/>
    <TextArea ref="field" v-model="text" :label="label" :rows="compact ? 2 : 3"
      @keydown.esc.stop="emit('cancel')" @keydown.ctrl.enter.prevent="save"/>
    <FormActions small :disabled="busy || !text.trim() && !allowEmpty" @cancel="emit('cancel')" @confirm="save">
      <Check class="sm"/> {{ t('common.save') }}
    </FormActions>
  </div>
</template>

<style scoped>
.inline-editor { display: flex; flex-direction: column; gap: var(--space-8); padding-top: var(--space-4); }
</style>
