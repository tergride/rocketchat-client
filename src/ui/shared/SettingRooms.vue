<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Setting } from '@/domain/admin/settings'
import { problem } from '@/domain/errors'
import { CheckField, Notice, SearchField, Spinner } from '@/ui/components'

const { ws, disabled } = defineProps<{ ws: Workspace; disabled: boolean }>()
const selected = defineModel<(string | number)[]>({ required: true })
const options = defineModel<Setting['options']>('options', { required: true })
const query = ref('')
const loading = ref(false)
const error = ref('')
const results = ref<string[]>([])
const named = computed(() => new Map(options.value.map(item => [item.value, item.label])))
const choices = computed(() => results.value.filter(id => !selected.value.includes(id)))
const label = (id: string | number) => named.value.get(id) ?? String(id)

watch([query, () => disabled], ([term, locked], _, cleanup) => {
  let active = true
  loading.value = false
  error.value = ''
  results.value = []
  if (locked) return
  const local = ws.state.rooms.filter(room => (room.type === 'c' || room.type === 'p') &&
    !room.parentId && !room.federated && !room.archived)
  function show(rooms: { id: string; title: string }[]) {
    const names = new Map(named.value)
    for (const room of rooms) names.set(room.id, room.title)
    options.value = [...names].map(([value, label]) => ({ value, label }))
    results.value = rooms.slice(0, 20).map(room => room.id)
  }
  const prefix = term.trim().replace(/^#/, '').toLowerCase()
  show(local.filter(room => !prefix || room.name.toLowerCase().startsWith(prefix) || room.title.toLowerCase().startsWith(prefix)))
  if (!ws.client.settingRooms || !prefix) return
  const timer = setTimeout(async () => {
    loading.value = true
    try {
      const rooms = await ws.client.settingRooms!(prefix)
      if (active) show(rooms)
    } catch (issue) {
      if (active) error.value = t(problem(issue).key)
    } finally { if (active) loading.value = false }
  }, 300)
  cleanup(() => { active = false; clearTimeout(timer) })
}, { immediate: true })
</script>

<template>
  <div class="stack">
    <SearchField v-if="!disabled" v-model="query" :label="t('admin.findRoomOption')" :placeholder="t('admin.findRoomOption')"
      :clear-label="t('common.clear')" :maxlength="200" @keydown.enter.prevent/>
    <div class="choices scroll" role="group" :aria-label="t('admin.selectedRooms')">
      <CheckField v-for="id in [...selected, ...choices]" :key="id" :disabled="disabled" :model-value="selected.includes(id)"
        @update:model-value="selected = $event ? [...selected, id] : selected.filter(value => value !== id)">{{ label(id) }}</CheckField>
      <p v-if="disabled && !selected.length" class="help">{{ t('admin.noSelectedRooms') }}</p>
      <p v-if="!disabled && !loading && !results.length && !error" class="help">{{ t('admin.noResults') }}</p>
      <Spinner v-if="loading"/>
    </div>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
  </div>
</template>

<style scoped>
.choices { display: grid; gap: var(--space-12); max-height: 36dvh; padding: var(--space-6); overflow-wrap: anywhere; }
</style>
