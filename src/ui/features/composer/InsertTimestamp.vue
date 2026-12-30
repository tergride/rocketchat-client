<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '@/i18n'
import { timestampCode, timestampFormats, type TimestampFormat } from '@/domain/timestamp'
import { DialogFrame, FormActions, Notice, SelectField, TextField } from '@/ui/components'
import ChatTimestamp from '../messages/ChatTimestamp.vue'

const emit = defineEmits<{ insert: [value: string]; close: [] }>()
const now = new Date()
const local = ref(new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16))
const format = ref<TimestampFormat>('f')
const formats = computed(() => timestampFormats.map(value => ({ value, label: t(`chat.timeFormat_${value}`) })))
const time = computed(() => Date.parse(local.value))
const code = computed(() => timestampCode(time.value, format.value))
</script>

<template>
  <DialogFrame :title="t('chat.insertTimestamp')" @close="emit('close')">
    <form class="stack" @submit.prevent="code && emit('insert', code)">
      <TextField v-model="local" data-focus type="datetime-local" :label="t('chat.localTime')" min="1970-01-02T00:00" max="2286-11-19T00:00"/>
      <SelectField v-model="format" :label="t('chat.timeFormat')" :options="formats"/>
      <div v-if="code"><ChatTimestamp :timestamp="{ time, format }"/></div>
      <Notice>{{ t('chat.timeZoneHint') }}</Notice>
      <FormActions :disabled="!code" submit @cancel="emit('close')">{{ t('chat.insert') }}</FormActions>
    </form>
  </DialogFrame>
</template>
