<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Verification } from '@/domain/profile'
import { FormActions, Notice, TextField } from '@/ui/components'
import { useChallenge } from '@/ui/composables/useChallenge'
import VerificationField from './VerificationField.vue'

const props = defineProps<{
  ws: Workspace
  title: string
  target: string
  description?: string
  destructive?: boolean
  typeName?: boolean
  execute: (proof?: Verification) => Promise<void>
}>()
const emit = defineEmits<{ cancel: []; done: [] }>()
const { code, method, busy, error, ready, run } = useChallenge(props.ws)
const confirmation = ref('')
const blocked = computed(() => !props.ws.online)

function apply() {
  if (blocked.value || props.typeName && confirmation.value !== props.target) return
  void run(async proof => {
    await props.execute(proof)
    if (!props.ws.closedSession) emit('done')
  })
}
</script>

<template>
  <form class="stack" @submit.prevent="apply">
    <h4>{{ title }}</h4>
    <strong><bdi>{{ target }}</bdi></strong>
    <Notice v-if="description || destructive" tone="warning">{{ description || t('admin.irreversible') }}</Notice>
    <slot/>
    <TextField v-if="typeName" v-model="confirmation" :disabled="busy" autocomplete="off" spellcheck="false"
      :label="t('admin.confirmName', { name: target })" required/>
    <VerificationField v-if="method" :ws="ws" :method="method" v-model="code"/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <FormActions submit :destructive="destructive" :busy="busy" :disabled="!ready || blocked || typeName && confirmation !== target"
      @cancel="emit('cancel')">{{ t('admin.confirm') }}</FormActions>
  </form>
</template>
