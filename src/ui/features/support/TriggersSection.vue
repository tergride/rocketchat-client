<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus, X } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { SupportApi } from '@/domain/support/service'
import { conditionTypes, newBehavior, newTrigger, validTrigger, type Trigger } from '@/domain/support/operations'
import { ActionButton, CheckField, FormActions, IconButton, Notice, NumberField, SelectField, TextArea, TextField } from '@/ui/components'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: SupportApi }>()
const operations = api.operations
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => true, offset => operations.triggers(offset))
const rule = ref<Trigger>()
const pending = ref<'save' | 'remove'>()
const conditions = computed(() => conditionTypes.map(value => ({ value, label: t(`support.${value}`) })))
const external = computed(() => rule.value?.actions.some(action => action.kind === 'use-external-service'))
function select(item?: Trigger) {
  rule.value = item ? structuredClone(item) : newTrigger()
}
function back(changed = false) {
  rule.value = pending.value = undefined
  if (changed) reset()
}
</script>

<template>
  <ConfirmOperation v-if="rule && pending" :ws="ws" :title="t(pending === 'save' ? 'common.save' : 'common.remove')" :target="rule.name"
    :destructive="pending === 'remove'" :description="pending === 'save' ? t(external ? 'support.triggerExternal' : 'admin.affectsAll') : undefined"
    :execute="() => pending === 'remove' ? operations.removeTrigger(rule!.id) : operations.saveTrigger(rule!)" @cancel="pending = undefined" @done="back(true)"/>
  <form v-else-if="rule" class="stack" @submit.prevent="validTrigger(rule) && (pending = 'save')">
    <TextField v-model="rule.name" :label="t('admin.resourceName')" required/>
    <TextField v-model="rule.description" :label="t('support.description')"/>
    <CheckField v-model="rule.enabled">{{ t('admin.enabled') }}</CheckField>
    <CheckField v-model="rule.runOnce">{{ t('support.runOnce') }}</CheckField>
    <h4 class="separator">{{ t('support.conditions') }}</h4>
    <div class="stack" v-for="(condition, index) in rule.conditions" :key="index">
      <div class="toolbar">
        <SelectField v-model="condition.name" :label="t('support.when')" :options="conditions" @update:model-value="condition.value = ''"/>
        <IconButton v-if="rule.conditions.length > 1" :label="t('support.dropCondition')" @click="rule.conditions.splice(index, 1)"><X/></IconButton>
      </div>
      <TextField v-if="condition.name === 'page-url'" v-model="condition.value" :label="t('support.pageExpression')" required/>
      <TextField v-if="condition.name === 'time-on-site'" v-model="condition.value" inputmode="numeric" :label="t('support.seconds')" required/>
    </div>
    <ActionButton @click="rule.conditions.push({ name: 'page-url', value: '' })"><Plus/>{{ t('support.addCondition') }}</ActionButton>
    <h4 class="separator">{{ t('support.actions') }}</h4>
    <div class="stack" v-for="(action, index) in rule.actions" :key="index">
      <div class="toolbar">
        <SelectField v-model="action.kind" :label="t('support.then')" :options="[
          { value: 'send-message', label: t('support.send') }, { value: 'use-external-service', label: t('support.external') },
        ]"/>
        <IconButton v-if="rule.actions.length > 1" :label="t('support.dropAction')" @click="rule.actions.splice(index, 1)"><X/></IconButton>
      </div>
      <SelectField v-model="action.sender" :label="t('support.sender')" :options="[
        { value: 'queue', label: t('support.queue') }, { value: 'custom', label: t('support.custom') },
      ]"/>
      <TextField v-if="action.sender === 'custom'" v-model="action.name" :label="t('support.senderName')" required/>
      <label v-if="action.kind === 'send-message'" class="field">{{ t('support.message') }}
        <TextArea v-model="action.text" :rows="3" :label="t('support.message')"/>
      </label>
      <template v-else>
        <Notice tone="warning">{{ t('support.triggerExternal') }}</Notice>
        <TextField v-model="action.target" type="url" autocomplete="off" :label="t('support.url')" required/>
        <label class="field">{{ t('support.timeout') }}
          <NumberField v-model="action.timeout" :min="0" :label="t('support.timeout')"/>
        </label>
        <TextField v-model="action.fallback" :label="t('support.fallbackMessage')"/>
      </template>
    </div>
    <ActionButton @click="rule.actions.push(newBehavior())"><Plus/>{{ t('support.addAction') }}</ActionButton>
    <ActionButton v-if="rule.id && ws.online" variant="danger" @click="pending = 'remove'">{{ t('common.remove') }}</ActionButton>
    <FormActions submit :disabled="!validTrigger(rule) || !ws.online" @cancel="back()">{{ t('common.save') }}</FormActions>
  </form>
  <div v-else class="stack">
    <ActionButton v-if="ws.online" @click="select()"><Plus/>{{ t('admin.add') }}</ActionButton>
    <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
      <WorkspaceRow v-for="item in items" :key="item.id" :title="item.name" :subtitle="item.description"
        :detail="t(item.enabled ? 'admin.enabled' : 'admin.disabled')" @select="select(item)"/>
    </WorkspaceResults>
  </div>
</template>
