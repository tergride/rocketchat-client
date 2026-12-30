<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { t } from '@/i18n'
import type { Presence } from '@/domain/model'
import type { OwnProfile } from '@/domain/profile'
import { ClientError } from '@/domain/errors'
import { presenceLabel } from '@/ui/shared/format'
import { SelectField, TextField } from '@/ui/components'

defineProps<{ textOnly?: boolean }>()
const draft = defineModel<OwnProfile>('draft', { required: true })
const duration = defineModel<number>('duration', { required: true })
const date = defineModel<string>('date', { required: true })
const { can } = draft.value
const hidden = ref(draft.value.hiddenFrom.join(', '))
const expires = computed(() => can.status && (draft.value.status !== 'online' || !!draft.value.message.trim()))
watch(expires, enabled => { if (!enabled) duration.value = 0 })
watch(hidden, value => {
  draft.value.hiddenFrom = Array.from(new Set(value.split(',').map(name => name.trim().replace(/^@/, '')).filter(Boolean)))
})

function expiration() {
  if (!expires.value || !duration.value) return
  const time = duration.value < 0 ? Date.parse(date.value) : Date.now() + duration.value * 60000
  if (!Number.isFinite(time) || time <= Date.now()) throw new ClientError('invalid', 'accounts.invalidTime')
  return new Date(time).toISOString()
}
defineExpose({ expiration })
</script>

<template>
  <label v-if="!textOnly" class="field">{{ t('accounts.availability') }}
    <SelectField v-model="draft.status" :label="t('accounts.availability')" :disabled="!can.status"
      :options="(Object.keys(presenceLabel) as Presence[]).map(value => ({ value, label: presenceLabel[value], disabled: value === 'offline' && !can.invisible }))"/>
  </label>
  <TextField v-model="draft.message" :label="t('accounts.statusText')" :disabled="!can.message" maxlength="120"
    :hint="can.message ? undefined : t('accounts.lockedField')" :placeholder="t('accounts.statusHint')"/>
  <label class="field">{{ t('accounts.until') }}
    <SelectField v-model="duration" :label="t('accounts.until')" :disabled="!expires"
      :options="[
        { value: 0, label: t('accounts.keep') }, { value: 30, label: t('accounts.halfHour') },
        { value: 60, label: t('accounts.hour') }, { value: 240, label: t('accounts.fourHours') },
        { value: 1440, label: t('accounts.day') }, { value: -1, label: t('accounts.customTime'), disabled: !can.message },
      ]"/>
  </label>
  <TextField v-if="duration < 0" v-model="date" :label="t('accounts.expiresAt')" type="datetime-local" :disabled="!can.message" required/>
  <TextField v-if="!textOnly" v-model="hidden" :label="t('accounts.hiddenFrom')" :disabled="!can.visibility"
    :hint="can.visibility ? t('accounts.namesHint') : t('accounts.lockedField')"/>
</template>
