<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { ArrowLeft } from '@lucide/vue'
import { t } from '@/i18n'
import { changeFeature, featureDefaults, featureSetting, previewFlags } from '@/domain/admin/features'
import type { Workspace } from '@/app/sessions/workspace'
import { durationLabel, settingAlert } from './setting-format'
import { durationUnit, durationValue, timeFactors, timeUnits, validSettingNumber, type Setting, type SettingsApi, type Value } from '@/domain/admin/settings'
import { ActionButton, CheckField, Notice, SelectField, TextArea, TextField } from '@/ui/components'
import SettingRooms from './SettingRooms.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, api, item, editable } = defineProps<{ ws: Workspace; api: Pick<SettingsApi, 'save'>; item: Setting; editable: boolean }>()
const emit = defineEmits<{ back: []; saved: [] }>()
const enabled = ref(item.value === true)
const warning = computed(() => settingAlert(item))
const timespan = item.kind === 'timespan'
const unit = ref(durationUnit(timespan ? Number(item.value) : 0))
const text = ref(timespan ? String(Number(item.value) / timeFactors[unit.value]) : String(item.value ?? ''))
const choice = ref(typeof item.value === 'string' || typeof item.value === 'number' ? item.value : '')
const multi = ref<(number | string)[]>(Array.isArray(item.value) ? item.value : [])
const roomOptions = shallowRef(item.options)
const target = computed(() => item.roomPick ? { ...item, options: roomOptions.value } : item)
const multiple = item.roomPick || item.kind === 'multiSelect' || item.kind === 'multiLookup'
const numeric = item.kind === 'int' || item.kind === 'range'
const pending = shallowRef<Value>()
watch(() => editable, value => {
  if (!value) pending.value = undefined
})
const features = computed(() => item.id === featureSetting ? featureDefaults(text.value) : undefined)

const draft = computed<Value | undefined>(() => {
  if (!editable) return
  if (item.confidential) return text.value.length ? text.value : undefined
  if (item.kind === 'boolean') return enabled.value
  if (item.kind === 'select') return choice.value
  if (multiple) return multi.value
  if (timespan) return durationValue(text.value, unit.value)
  if (numeric) return /^-?\d+$/.test(text.value.trim()) && validSettingNumber(item, Number(text.value)) ? Number(text.value) : undefined
  return text.value
})
const changed = computed(() => draft.value !== undefined && JSON.stringify(draft.value) !== JSON.stringify(item.value))
const resettable = computed(() => editable && !item.confidential && item.original !== undefined &&
  JSON.stringify(item.original) !== JSON.stringify(item.value))
</script>

<template>
  <ConfirmOperation v-if="editable && pending !== undefined" :ws="ws" :target="item.id" :title="t('admin.applySetting')"
    :description="t('admin.affectsAll')" :execute="proof => api.save(target, pending!, proof)"
    @cancel="pending = undefined" @done="emit('saved')">
    <Notice v-if="warning" tone="warning">{{ warning }}</Notice>
    <p v-if="item.roomPick && Array.isArray(pending)" class="preview">{{ pending.map(id =>
      roomOptions.find(option => option.value === id)?.label ?? id).join(', ') || t('admin.noSelectedRooms') }}</p>
    <p v-else-if="!item.confidential" class="preview">{{ timespan && typeof pending === 'number' ? durationLabel(pending) : pending }}</p>
  </ConfirmOperation>
  <form v-else class="stack" @submit.prevent="changed && (pending = draft)">
    <ActionButton variant="link" class="back" @click="emit('back')"><ArrowLeft class="sm"/>{{ t('admin.back') }}</ActionButton>
    <div>
      <h4>{{ item.label }}</h4>
      <span class="help">{{ [item.group, item.section, item.id].filter(Boolean).join(' · ') }}</span>
    </div>
    <Notice v-if="warning" tone="warning">{{ warning }}</Notice>
    <Notice v-if="!editable">{{ t('admin.locked') }}</Notice>
    <template v-if="item.confidential">
      <TextField v-if="editable" v-model="text" type="password" :label="t('admin.replaceSecret')" autocomplete="new-password"/>
      <p class="help">{{ t('admin.secretHint') }}</p>
    </template>
    <template v-else-if="features">
      <Notice>{{ t('admin.previewHint') }}</Notice>
      <CheckField v-for="name in previewFlags" :key="name" :model-value="features.get(name) === true" :disabled="!editable"
        @update:model-value="text = changeFeature(text, name, $event)">{{ t(`admin.${name}`) }}</CheckField>
    </template>
    <CheckField v-else-if="item.kind === 'boolean'" v-model="enabled" :disabled="!editable">{{ t('admin.enabled') }}</CheckField>
    <SelectField v-else-if="item.kind === 'select' && item.options.length" v-model="choice" :options="item.options" :label="t('admin.value')" :disabled="!editable"/>
    <SettingRooms v-else-if="item.roomPick" v-model="multi" v-model:options="roomOptions" :ws="ws" :disabled="!editable"/>
    <template v-else-if="multiple && item.options.length">
      <CheckField v-for="option in item.options" :key="option.value" :model-value="multi.includes(option.value)" :disabled="!editable"
        @update:model-value="multi = $event ? [...multi, option.value] : multi.filter(key => key !== option.value)">{{ option.label }}</CheckField>
    </template>
    <template v-else-if="timespan">
      <TextField v-model="text" :readonly="!editable" :label="t('admin.value')" inputmode="numeric"/>
      <SelectField v-model="unit" :disabled="!editable" :label="t('admin.timeUnit')"
        :options="timeUnits.map(value => ({ value, label: t(`admin.${value}`) }))"/>
      <p v-if="editable && draft === undefined" class="help">{{ t('admin.invalidDuration') }}</p>
    </template>
    <TextArea v-else-if="item.multiline" v-model="text" :label="t('admin.value')" :rows="9" :readonly="!editable" spellcheck="false"/>
    <TextField v-else-if="item.value !== undefined" v-model="text" :readonly="!editable || multiple" :label="t('admin.value')" :inputmode="numeric ? 'numeric' : 'text'"/>
    <div v-if="numeric && editable" class="help">
      <p v-if="item.minimum !== undefined">{{ t('admin.minValue', { min: item.minimum }) }}</p>
      <p v-if="item.maximum !== undefined">{{ t('admin.maxValue', { max: item.maximum }) }}</p>
      <p v-if="draft === undefined">{{ t('admin.invalidRange') }}</p>
    </div>
    <div v-if="editable" class="actions">
      <ActionButton v-if="resettable" @click="pending = item.original">{{ t('admin.restore') }}</ActionButton>
      <ActionButton type="submit" variant="primary" :disabled="!changed">{{ t('common.save') }}</ActionButton>
    </div>
  </form>
</template>

<style scoped>
.preview { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 28dvh; overflow-y: auto; }
</style>
