<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { Check, Clock3, MessageSquarePlus, Pencil, X } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { problem } from '@/domain/errors'
import type { Preset } from '@/domain/admin/statuses'
import type { Presence } from '@/domain/model'
import type { OwnProfile } from '@/domain/profile'
import { ActionButton, ChoiceGroup, IconButton, Notice, Spinner } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'
import { dayLabel, presenceLabel, timeLabel } from '@/ui/shared/format'

const { ws } = defineProps<{ ws: Workspace }>()
const emit = defineEmits<{ close: [] }>()
const app = useClient()
const picker = ref<HTMLElement>()
const current = shallowRef<OwnProfile>()
const presets = shallowRef<Preset[]>([])
const allowed = computed(() => presets.value.filter(item => item.status !== 'offline' || current.value?.can.invisible))
const busy = ref(false)
const error = ref('')
const choices = computed(() => (['online', 'away', 'busy', 'offline'] as const).map(id => ({
  id, label: id === 'offline' ? t('accounts.invisible') : presenceLabel.value[id],
  disabled: !current.value?.can.status || (id === 'offline' && !current.value.can.invisible) || busy.value || !ws.online,
})))

async function load() {
  if (busy.value || !ws.online) return
  busy.value = true
  error.value = ''
  try {
    current.value = await ws.account.statusProfile()
    if (current.value.can.message) void ws.client.presets?.().then(items => { presets.value = items }).catch(() => undefined)
  }
  catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
  await nextTick()
  const overlay = picker.value?.closest('[role="dialog"]')
  if (overlay && document.activeElement === overlay) {
    picker.value?.querySelector<HTMLElement>('[aria-pressed="true"]:not(:disabled)')?.focus({ preventScroll: true })
  }
}
watch(() => ws.online, online => {
  if (online) void load()
}, { immediate: true })

async function change(next: Presence, clear = false, preset?: string) {
  const profile = current.value
  if (!profile || busy.value || !ws.online || !profile.can.status) return
  if ((clear && !profile.can.message) || (next === 'offline' && !profile.can.invisible)) return
  busy.value = true
  error.value = ''
  try {
    const end = profile.expiresAt
    const keep = !preset && end && end > Date.now() && !(clear && next === 'online')
    // Some releases clear the current status message when the field is omitted.
    const message = clear ? '' : profile.can.message && (preset || profile.message) || undefined
    await ws.account.setStatus(next, message, keep ? new Date(end).toISOString() : undefined)
    emit('close')
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}

function edit() {
  emit('close')
  app.dialog('status')
}
</script>

<template>
  <div ref="picker" class="status-picker" :aria-busy="busy">
    <template v-if="current">
      <ChoiceGroup :model-value="current.status" :options="choices" :label="t('accounts.availability')" vertical
        @update:model-value="change">
        <template #default="{ item, selected }">
          <span class="indicator" :class="item.id" aria-hidden="true"/>
          <span class="grow">{{ item.label }}</span>
          <Check v-if="selected" class="sm" aria-hidden="true"/>
        </template>
      </ChoiceGroup>
      <div v-if="allowed.length && current.can.message" class="presets scroll">
        <ActionButton v-for="item in allowed" :key="item.id" variant="plain" class="choice-row edit"
          :disabled="busy || !ws.online || !current.can.status" @click="change(item.status, false, item.name)">
          <span class="indicator" :class="item.status" aria-hidden="true"/>
          <span class="grow clip">{{ item.name }}</span>
          <Check v-if="item.name === current.message" class="sm"/>
        </ActionButton>
      </div>
      <div class="custom flex">
        <ActionButton variant="plain" class="choice-row edit grow" :disabled="busy || !ws.online || !current.can.message"
          :aria-label="current.message ? t('accounts.editMessage') : t('accounts.addMessage')" @click="edit">
          <Pencil v-if="current.message" class="sm"/><MessageSquarePlus v-else class="sm"/>
          <span class="grow">
            <span class="clip">{{ current.message || t('accounts.addMessage') }}</span>
            <span v-if="current.expiresAt" class="deadline flex">
              <Clock3 class="sm"/>{{ dayLabel(current.expiresAt) }} · {{ timeLabel(current.expiresAt) }}
            </span>
          </span>
        </ActionButton>
        <IconButton v-if="current.message" :label="t('accounts.clearMessage')" :disabled="busy || !ws.online || !current.can.message"
          @click="change(current.status, true)"><X class="sm"/></IconButton>
      </div>
      <p v-if="!current.can.message" class="help">{{ t('accounts.lockedField') }}</p>
    </template>
    <div v-else-if="busy" class="empty"><Spinner :label="t('common.loading')"/></div>
    <Notice v-if="error || !ws.online" tone="error" role="alert">{{ error || t('accounts.unavailable') }}</Notice>
    <ActionButton v-if="!current && !busy" :disabled="!ws.online" @click="load">{{ t('common.retry') }}</ActionButton>
  </div>
</template>

<style scoped>
.status-picker { width: min(264px, 85vw); display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-4); }
.presets { max-height: min(30dvh, 174px); border-top: var(--border-line); }
.presets .edit { width: 100%; }
.custom { gap: var(--space-4); padding-top: var(--space-4); border-top: var(--border-line); }
.edit { text-align: left; }
.edit:hover:not(:disabled) { background: var(--hover); }
.deadline { margin-top: var(--space-4); gap: var(--space-4); color: var(--secondary); font-size: var(--text-caption); }
.help { padding: var(--space-8); }
.indicator { width: var(--icon-sm); height: var(--icon-sm); border-radius: var(--radius-circle); position: relative; }
.online { background: var(--online); }
.away { background: var(--presence-away); mask: radial-gradient(circle at 30% 25%, transparent 36%, black 40%); }
.busy { background: var(--presence-busy); }
.busy::after { content: ''; position: absolute; inset: 42% 18%; border-radius: var(--radius-small); background: var(--canvas); }
.offline { border: var(--space-4) solid var(--presence-offline); }
@media (max-width: 760px) {
  .status-picker { width: 100%; }
}
</style>
