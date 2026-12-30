<script setup lang="ts">
import { computed, ref } from 'vue'
import { CalendarDays, ArrowDownWideNarrow, ArrowUpWideNarrow } from '@lucide/vue'
import { t } from '@/i18n'
import { formatSearch, parseSearch, validSearch } from '@/domain/search'
import { ActionButton, CheckField, DialogFrame, FormActions, Notice, SelectField, TextField } from '@/ui/components'

const query = defineModel<string>({ required: true })
const emit = defineEmits<{ close: [] }>()
const draft = ref(parseSearch(query.value))
const order = ref(draft.value.ascending ? 'asc' : 'desc')
const period = ref(draft.value.on ? 'on' : draft.value.after || draft.value.before ? 'range' : 'any')
const values = computed(() => ({
  ...draft.value, ascending: order.value === 'asc',
  on: period.value === 'on' ? draft.value.on : '',
  before: period.value === 'range' ? draft.value.before : '',
  after: period.value === 'range' ? draft.value.after : '',
}))
const valid = computed(() => validSearch(values.value))
function apply(reset = false) {
  if (!reset && !valid.value) return
  query.value = reset ? draft.value.text.trim() : formatSearch(values.value)
  emit('close')
}
</script>

<template>
  <DialogFrame :title="t('rooms.searchFilters')" @close="emit('close')">
    <form class="stack" @submit.prevent="apply()">
      <TextField v-model="draft.text" :label="t('rooms.searchText')" data-focus/>
      <div class="grid">
        <TextField v-model="draft.from" :label="t('rooms.searchFrom')" :hint="t('rooms.fromHint')" autocapitalize="off" spellcheck="false"/>
        <TextField v-model="draft.mention" :label="t('rooms.searchMention')" :hint="t('rooms.mentionHint')" autocapitalize="off" spellcheck="false"/>
        <SelectField v-model="period" :icon="CalendarDays" :label="t('rooms.searchPeriod')" :options="[
          { value: 'any', label: t('rooms.anyDay') }, { value: 'on', label: t('rooms.oneDay') }, { value: 'range', label: t('rooms.dateRange') },
        ]"/>
        <SelectField v-model="order" :icon="order === 'desc' ? ArrowDownWideNarrow : ArrowUpWideNarrow" :label="t('rooms.searchOrder')" :options="[
          { value: 'desc', label: t('rooms.newestFirst') }, { value: 'asc', label: t('rooms.oldestFirst') },
        ]"/>
        <TextField v-if="period === 'on'" v-model="draft.on" type="date" :label="t('rooms.searchDay')" required/>
        <template v-if="period === 'range'">
          <TextField v-model="draft.after" type="date" :label="t('rooms.searchAfter')" :required="!draft.before"/>
          <TextField v-model="draft.before" type="date" :label="t('rooms.searchBefore')" :required="!draft.after"/>
        </template>
      </div>
      <div class="grid">
        <CheckField v-model="draft.pinned">{{ t('rooms.pinned') }}</CheckField>
        <CheckField v-model="draft.starred">{{ t('rooms.starred') }}</CheckField>
        <CheckField v-model="draft.link">{{ t('rooms.searchLinks') }}</CheckField>
        <CheckField v-model="draft.location">{{ t('rooms.searchLocations') }}</CheckField>
      </div>
      <div class="grid">
        <TextField v-model="draft.title" :label="t('rooms.searchFiles')"/>
        <TextField v-model="draft.description" :label="t('rooms.searchFileText')"/>
      </div>
      <TextField v-model="draft.label" :label="t('rooms.searchLabel')"/>
      <Notice v-if="!valid" tone="warning">{{ t('rooms.searchInvalid') }}</Notice>
      <div class="actions">
        <ActionButton variant="link" @click="apply(true)">{{ t('rooms.resetFilters') }}</ActionButton>
        <FormActions :disabled="!valid" submit @cancel="emit('close')">{{ t('rooms.applyFilters') }}</FormActions>
      </div>
    </form>
  </DialogFrame>
</template>

<style scoped>
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(188px, 100%), 1fr));
  align-items: start; gap: var(--space-12); }
</style>
