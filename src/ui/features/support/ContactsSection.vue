<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import { ArrowLeft, Plus } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { newContact, type Contact, type ContactChannel } from '@/domain/support/contacts'
import type { SupportApi } from '@/domain/support/service'
import { ActionButton, ChoiceGroup, Notice, SearchField, Spinner } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import { fullTime } from '@/ui/shared/format'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import ConversationHistory from './ConversationHistory.vue'
import ContactForm from './ContactForm.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: SupportApi }>()
const contacts = api.contacts
const query = ref('')
const mode = ref<'known' | 'unknown'>('known')
const selected = shallowRef<Contact>()
const editing = ref(false)
const removing = ref(false)
const history = ref('')
const rid = ref('')
const channels = shallowRef<ContactChannel[]>([])
const resolve = ref<{ field: string; value: string }>()
const allowed = (right: string) => ws.management.allowed(right)
const { run, current, busy, error } = useWorkspaceTask(ws)
const list = usePagedResults(ws, () => [query.value, mode.value], offset =>
  contacts.search(query.value, mode.value === 'unknown', offset))
const records = usePagedResults(ws, () => history.value, offset => history.value
  ? contacts.history(history.value, offset) : Promise.resolve({ items: [], total: 0 }))

function select(item: Contact) {
  selected.value = item
  channels.value = []
  void run(async () => {
    const data = await contacts.channels(item.id)
    if (current() && selected.value?.id === item.id) channels.value = data
  })
}
function back(changed = false) {
  selected.value = undefined
  removing.value = false
  resolve.value = undefined
  history.value = rid.value = error.value = ''
  editing.value = false
  if (changed) list.reset()
}
</script>

<template>
  <ContactForm v-if="selected && editing" :item="selected" :ws="ws" :api="api" @done="back(true)" @cancel="selected.id ? editing = false : back()"/>
  <ConfirmOperation v-else-if="selected && removing" :ws="ws" :title="t('support.removeContact')" :target="selected.name.trim() || selected.id"
    :description="t('support.removeContactHint')" destructive type-name
    :execute="() => contacts.remove(selected!.id)" @done="back(true)" @cancel="removing = false">
    <p v-if="selected.emails.length || selected.phones.length" class="help">{{ [...selected.emails, ...selected.phones].join(' · ') }}</p>
  </ConfirmOperation>
  <ConfirmOperation v-else-if="selected && resolve" :ws="ws" :title="t('support.useConflict')" :target="resolve.value"
    :description="t('support.conflictHint', { name: resolve.field })"
    :execute="() => contacts.resolve(selected!.id, resolve!.field, resolve!.value)" @done="back(true)" @cancel="resolve = undefined"/>
  <div v-else-if="selected" class="stack">
    <ActionButton variant="link" class="back" @click="rid ? rid = '' : history ? history = '' : back()"><ArrowLeft class="sm"/>
      {{ t(history ? 'common.back' : 'admin.back') }}
    </ActionButton>
    <h3>{{ selected.name }}</h3>
    <ConversationHistory v-if="rid" :ws="ws" :api="api" :rid="rid" :transfers="false"/>
    <WorkspaceResults v-else-if="history" :count="records.items.value.length" :total="records.total.value" :busy="records.busy.value"
      :error="records.error.value" @load="records.load">
      <WorkspaceRow v-for="room in records.items.value" :key="room.rid" :title="room.title || room.source" :disabled="!allowed('view-l-room')"
        :detail="t(room.closed ? 'support.closed' : 'support.open')" :subtitle="[room.source, room.agent, fullTime(room.time)].filter(Boolean).join(' · ')"
        @select="rid = room.rid"/>
    </WorkspaceResults>
    <template v-else>
      <div>
        <p v-for="address in selected.emails" :key="address">{{ address }}</p>
        <p v-for="phone in selected.phones" :key="phone">{{ phone }}</p>
        <p v-if="selected.managerName">{{ t('support.owner') }} · {{ selected.managerName }}</p>
        <p v-for="(value, key) in selected.fields" :key="key"><b>{{ key }}</b> · {{ value }}</p>
      </div>
      <Spinner v-if="busy"/>
      <Notice v-if="error" tone="error">{{ error }}</Notice>
      <div v-for="channel in channels" :key="channel.name" class="field">
        <p>{{ channel.name }} · {{ t(channel.blocked ? 'support.blocked' : channel.verified ? 'support.verified' : 'support.notVerified') }}
          <span class="help">{{ channel.last ? fullTime(channel.last) : '' }}</span>
        </p>
      </div>
      <div v-if="selected.conflicts.length">
        <h4>{{ t('support.conflicts') }}</h4>
        <WorkspaceRow v-for="item in selected.conflicts" :key="item.field + item.value" :title="item.field" :subtitle="item.value"
          :disabled="!ws.online || !allowed('update-livechat-contact')" @select="resolve = item"/>
      </div>
      <div class="split">
        <ActionButton v-if="allowed('view-livechat-contact-history')" @click="history = selected.id">{{ t('support.history') }}</ActionButton>
        <ActionButton v-if="allowed('update-livechat-contact')" :disabled="!ws.online" @click="editing = true">{{ t('common.edit') }}</ActionButton>
      </div>
      <ActionButton v-if="allowed('delete-livechat-contact')" variant="danger" :disabled="busy || !ws.online" @click="removing = true">
        {{ t('support.removeContact') }}
      </ActionButton>
    </template>
  </div>
  <div v-else class="stack">
    <ChoiceGroup v-model="mode" :label="t('support.contacts')" :options="[
      { id: 'known', label: t('support.known') }, { id: 'unknown', label: t('support.unknown') },
    ]"/>
    <div class="toolbar">
      <SearchField v-model="query" :label="t('support.find')" :placeholder="t('support.find')" :clear-label="t('common.clear')"/>
      <ActionButton v-if="allowed('create-livechat-contact')" :disabled="!ws.online" @click="selected = newContact(); editing = true"><Plus/>{{ t('admin.add') }}</ActionButton>
    </div>
    <WorkspaceResults :count="list.items.value.length" :total="list.total.value" :busy="list.busy.value" :error="list.error.value" @load="list.load">
      <WorkspaceRow v-for="item in list.items.value" :key="item.id" :title="item.name || t('support.unknown')" :subtitle="item.emails[0] || item.phones[0]"
        :detail="item.lastChat ? fullTime(item.lastChat) : ''" @select="select(item)"/>
    </WorkspaceResults>
  </div>
</template>
