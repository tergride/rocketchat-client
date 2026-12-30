<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, History } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { delays, hookEvents, usesChannel, validHook, type Hook, type HookApi } from '@/domain/admin/hooks'
import { ActionButton, CheckField, Disclosure, FormActions, Notice, NumberField, SelectField, TextArea, TextField } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import HookHistory from './HookHistory.vue'

const { ws, api, initial } = defineProps<{ ws: Workspace; api: HookApi; initial: Hook }>()
const emit = defineEmits<{ done: []; back: [] }>()
const app = useClient()
const { run, busy, error } = useWorkspaceTask(ws)
const item = ref({ ...initial })
const outgoing = initial.kind === 'outgoing'
const showHistory = ref(false)
const confirm = ref<'save' | 'remove'>()
const options = computed(() => hookEvents.map(value => ({
  value, label: t(`admin.event_${value}`),
  disabled: ['roomCreated', 'roomArchived', 'userCreated'].includes(value) && !ws.management.allowed('manage-outgoing-integrations'),
})))
const retries = computed(() => delays.map(value => ({ value, label: t(`admin.delay_${value}`) })))
const valid = computed(() => ws.online && validHook(item.value))
const copy = async () => {
  const text = outgoing ? item.value.token : ws.server.url + '/hooks/' + encodeURIComponent(initial.id) + '/' + encodeURIComponent(initial.token)
  try { await navigator.clipboard.writeText(text); app.notice('chat.copiedText') }
  catch { app.notice('chat.clipboard') }
}

async function save() {
  if (!valid.value) return
  const next = { ...item.value }
  if (next.enabled || next.scriptEnabled) {
    confirm.value = 'save'
    return
  }
  if (await run(() => api.save(next))) emit('done')
}
</script>

<template>
  <HookHistory v-if="showHistory" :ws="ws" :api="api" :item="initial" @back="showHistory = false"/>
  <ConfirmOperation v-else-if="confirm" :ws="ws" :target="confirm === 'remove' ? initial.name : item.name"
    :destructive="confirm === 'remove'" :title="t(confirm === 'remove' ? 'common.remove' : 'common.save')"
    :description="confirm === 'remove' ? undefined : t(outgoing ? 'admin.outboundWarning' : 'admin.inboundWarning')"
    :execute="() => confirm === 'remove' ? api.remove(initial) : api.save({ ...item })" @cancel="confirm = undefined" @done="emit('done')"/>
  <form v-else class="stack" @submit.prevent="save">
    <h4>{{ t(outgoing ? 'admin.outgoingHook' : 'admin.incomingHook') }}</h4>
    <div class="split">
      <TextField v-model="item.name" :label="t('admin.resourceName')" required/>
      <TextField v-model="item.username" :label="t('admin.hookUser')" :hint="outgoing ? undefined : t('admin.hookBot')" required autocomplete="off"/>
    </div>
    <CheckField v-model="item.enabled">{{ t('admin.enableHook') }}</CheckField>
    <SelectField v-if="outgoing" v-model="item.event" :label="t('admin.event')" :options="options"/>
    <TextField v-if="usesChannel(item)" v-model="item.channel" :label="t('admin.hookChannel')" :hint="t('admin.hookChannelHint')" required/>
    <template v-if="outgoing">
      <TextField v-if="item.event === 'userCreated'" v-model="item.target" :label="t('admin.hookTarget')" required/>
      <label class="field">{{ t('admin.destinations') }}
        <TextArea v-model="item.urls" :label="t('admin.destinations')" :rows="3" spellcheck="false" required/>
      </label>
      <template v-if="item.event === 'sendMessage'">
        <TextField v-model="item.words" :label="t('admin.hookWords')"/>
        <CheckField v-model="item.anywhere">{{ t('admin.matchAnywhere') }}</CheckField>
        <CheckField v-model="item.edits">{{ t('admin.hookEdits') }}</CheckField>
      </template>
      <TextField v-model="item.token" :label="t('admin.token')" type="password" autocomplete="new-password" required/>
      <ActionButton @click="copy"><Copy/>{{ t('admin.copyToken') }}</ActionButton>
      <CheckField v-model="item.impersonate">{{ t('admin.impersonate') }}</CheckField>
      <CheckField v-model="item.retry">{{ t('admin.resend') }}</CheckField>
      <div v-if="item.retry" class="split">
        <label class="field">{{ t('admin.retries') }}<NumberField v-model="item.retryCount" :label="t('admin.retries')" :min="1"/></label>
        <SelectField v-model="item.delay" :label="t('admin.delays')" :options="retries"/>
      </div>
    </template>
    <template v-else>
      <CheckField v-model="item.overrideDestination">{{ t('admin.overrideDestination') }}</CheckField>
      <ActionButton v-if="initial.id && initial.token" @click="copy"><Copy/>{{ t('admin.copyHook') }}</ActionButton>
    </template>
    <Disclosure :label="t('admin.hookAppearance')">
      <TextField v-model="item.alias" :label="t('admin.hookAlias')"/>
      <TextField v-model="item.avatar" :label="t('admin.hookAvatar')"/>
      <TextField v-model="item.emoji" :label="t('admin.emoji')"/>
    </Disclosure>
    <CheckField v-model="item.scriptEnabled">{{ t('admin.hookScript') }}</CheckField>
    <TextArea v-if="item.scriptEnabled || item.script" v-model="item.script" :label="t('admin.hookScript')" :rows="9" spellcheck="false" dir="ltr"/>
    <Notice v-if="item.scriptError" tone="warning">{{ t('admin.scriptError') }}</Notice>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <div v-if="initial.id" class="toolbar">
      <ActionButton v-if="outgoing" :disabled="busy" @click="showHistory = true"><History/>{{ t('admin.hookHistory') }}</ActionButton>
      <ActionButton :disabled="busy || !ws.online" variant="danger" @click="confirm = 'remove'">{{ t('common.remove') }}</ActionButton>
    </div>
    <FormActions :disabled="!valid" :busy="busy" submit @cancel="emit('back')">{{ t('common.save') }}</FormActions>
  </form>
</template>
