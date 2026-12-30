<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { RefreshCw, Send } from '@lucide/vue'
import type { Workspace } from '@/app/sessions/workspace'
import type { SupportApi } from '@/domain/support/service'
import { eventNames, endpointOrigin, type Changes, type Delivery, type Events } from '@/domain/support/widget'
import { t } from '@/i18n'
import { ActionButton, CheckField, IconButton, Notice, NumberField, Spinner, TextField } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: SupportApi }>()
const { error, busy, current, run } = useWorkspaceTask(ws)
const initial = shallowRef<Delivery>()
const target = ref('')
const replacing = ref(false)
const token = ref('')
const erase = ref(false)
const timeout = ref(0)
const events = ref<Events>({})
const pending = shallowRef<Changes | 'test'>()
const saved = ref<'tested' | 'changed'>()
const origin = computed(() => replacing.value ? endpointOrigin(target.value.trim()) : initial.value?.origin ?? '')
const invalid = computed(() => replacing.value && !!target.value.trim() && !origin.value)
const changed = computed(() => initial.value && (replacing.value && (initial.value.configured || !!origin.value) ||
  erase.value || token.value.trim() || timeout.value !== initial.value.timeout ||
  eventNames.some(name => initial.value?.events[name] !== events.value[name])))
const choices = computed(() => eventNames.filter(name => typeof initial.value?.events[name] === 'boolean'))
const blocked = computed(() => busy.value || !ws.online)
function load() {
  saved.value = undefined
  initial.value = undefined
  erase.value = false
  token.value = ''
  target.value = ''
  replacing.value = false
  void run(async () => {
    const data = await api.widget.delivery()
    if (!current()) return
    initial.value = data
    timeout.value = data.timeout
    events.value = { ...data.events }
  })
}
function prepare() {
  if (!changed.value || invalid.value || blocked.value) return
  pending.value = {
    timeout: timeout.value, events: { ...events.value },
    url: replacing.value ? target.value.trim() : undefined,
    token: erase.value ? '' : token.value.trim() || undefined,
  }
}
async function apply() {
  if (!initial.value || !pending.value) return
  if (pending.value === 'test') await api.widget.test(initial.value)
  else await api.widget.change(initial.value, pending.value)
}
function done() {
  const operation = pending.value
  pending.value = undefined
  load()
  saved.value = operation === 'test' ? 'tested' : 'changed'
}
onMounted(load)
</script>

<template>
  <ConfirmOperation v-if="pending" :ws="ws" :execute="apply" :target="origin || t('support.webhookUnset')"
    :title="t(pending === 'test' ? 'support.webhookPreview' : 'support.webhookChange')"
    :description="t(pending === 'test' ? 'support.webhookDelivery' : 'support.webhookImpact')"
    @done="done" @cancel="pending = undefined"/>
  <div v-else class="stack">
    <Notice v-if="saved" role="status">{{ t(saved === 'tested' ? 'support.webhookConfirmed' : 'admin.saved') }}</Notice>
    <Spinner v-if="busy"/>
    <template v-if="error">
      <Notice tone="error">{{ error }}</Notice>
      <ActionButton @click="load">{{ t('common.retry') }}</ActionButton>
    </template>
    <form v-if="initial" class="stack" @submit.prevent="prepare">
      <div class="toolbar">
        <h4>{{ t('support.webhookOrigin') }}</h4>
        <IconButton :label="t('admin.refresh')" @click="load"><RefreshCw/></IconButton>
      </div>
      <bdi>{{ initial.origin || t(initial.configured ? 'admin.masked' : 'support.webhookUnset') }}</bdi>
      <template v-if="initial.secret">
        <p class="help">{{ t('support.webhookToken') }}</p>
        <CheckField v-model="erase" :disabled="blocked">{{ t('support.webhookErase') }}</CheckField>
      </template>
      <CheckField v-else v-model="replacing" :disabled="blocked">{{ t('support.webhookUpdate') }}</CheckField>
      <template v-if="replacing">
        <TextField v-model="target" :label="t('support.webhookURL')" autocomplete="off" spellcheck="false" :disabled="blocked"/>
        <p class="help">{{ t('support.webhookEmpty') }}</p>
        <Notice v-if="invalid" tone="error">{{ t('support.webhookInvalid') }}</Notice>
      </template>
      <Notice v-if="origin.startsWith('http:')" tone="warning">{{ t('support.webhookInsecure') }}</Notice>
      <TextField v-if="!erase" type="password" v-model="token" autocomplete="new-password" :label="t('support.webhookReplace')" :disabled="blocked"/>
      <label class="field">{{ t('support.webhookTimeout') }}
        <NumberField v-model="timeout" :label="t('support.webhookTimeout')" :min="0" :disabled="blocked"/>
      </label>
      <h4>{{ t('support.webhookEvent') }}</h4>
      <CheckField v-for="name in choices" :key="name" :model-value="events[name] === true" :disabled="blocked"
        @update:model-value="events[name] = $event">{{ t(`support.webhook${name}`) }}</CheckField>
      <div class="actions">
        <ActionButton v-if="initial.origin" :disabled="blocked || !!changed" @click="pending = 'test'">
          <Send/>{{ t('support.webhookPreview') }}
        </ActionButton>
        <ActionButton type="submit" variant="primary" :disabled="blocked || !changed || invalid">{{ t('common.save') }}</ActionButton>
      </div>
    </form>
  </div>
</template>
