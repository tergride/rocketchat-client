<script setup lang="ts">
import { ref } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { problem } from '@/domain/errors'
import { ActionButton, Disclosure, FormActions, Notice } from '@/ui/components'
import TwoFactor from '../accounts/TwoFactor.vue'
import PersonalTokens from '../accounts/PersonalTokens.vue'
import DataArchive from '../accounts/DataArchive.vue'
import DeleteAccount from '../accounts/DeleteAccount.vue'

const { ws } = defineProps<{ ws: Workspace }>()
const confirm = ref(false)
const busy = ref(false)
const done = ref(false)
const error = ref('')
async function endOthers() {
  if (!ws.client.security || !ws.online || !confirm.value || busy.value) return
  busy.value = true
  done.value = false
  error.value = ''
  try {
    await ws.client.security.logoutOthers()
    done.value = true
    confirm.value = false
  } catch (e) { error.value = t(problem(e).key); ws.error(e, true) }
  finally { busy.value = false }
}
</script>

<template>
  <h3>{{ t('security.title') }}</h3>
  <p class="help">{{ ws.server.name }} · @{{ ws.user.username }}</p>
  <Notice v-if="!ws.online">{{ t('errors.offline') }}</Notice>
  <template v-else-if="ws.client.security">
    <Disclosure :label="t('security.twoFactor')"><TwoFactor :ws="ws"/></Disclosure>
    <Disclosure :label="t('security.sessions')">
      <div class="stack">
        <Notice v-if="error" tone="warning">{{ error }}</Notice>
        <Notice v-if="done">{{ t('security.othersEnded') }}</Notice>
        <template v-if="confirm">
          <Notice tone="warning">{{ t('security.endOthersHint') }}</Notice>
          <FormActions :busy="busy" @confirm="endOthers" @cancel="confirm = false">{{ t('security.endOthers') }}</FormActions>
        </template>
        <ActionButton v-else @click="done = false; confirm = true">{{ t('security.endOthers') }}</ActionButton>
      </div>
    </Disclosure>
    <Disclosure v-if="ws.management.allowed('create-personal-access-tokens')" :label="t('security.personalTokens')">
      <PersonalTokens :ws="ws"/>
    </Disclosure>
    <Disclosure v-if="ws.server.accountRules?.allowExport" :label="t('security.myArchive')"><DataArchive :ws="ws"/></Disclosure>
    <Disclosure v-if="ws.server.accountRules?.allowDelete" :label="t('security.deleteAccount')"><DeleteAccount :ws="ws"/></Disclosure>
  </template>
</template>
