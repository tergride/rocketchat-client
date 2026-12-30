<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import type { Organization, SetupParameters, SetupChoice } from '@/domain/admin/setup'
import type { Verification } from '@/domain/profile'
import { ActionButton, Notice, SelectField, Spinner, TextField } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import CloudRegistration from './CloudRegistration.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import { countryOptions, industryOptions, sizeOptions } from './organizationOptions'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const app = useClient()
const { error, busy, current, run } = useWorkspaceTask(ws)
const info = shallowRef<SetupParameters>()
const form = ref<Organization>()
const step = ref<'save' | 'finish'>()
const saved = ref(false)
const registration = ref(false)
const options = (values: SetupChoice[]) => [{ value: '-', label: t('organization.choose'), disabled: true }, ...values]
const countries = computed(() => options(countryOptions(info.value?.countries ?? [])))
const industries = computed(() => options(industryOptions(info.value?.industries ?? [])))
const sizes = computed(() => options(sizeOptions(info.value?.sizes ?? [])))
const complete = computed(() => form.value && form.value.name.trim() && form.value.email.trim() &&
  [form.value.country, form.value.industry, form.value.size].every(value => value && value !== '-'))
const disabled = computed(() => busy.value || !ws.online || ws.server.setup !== 'in_progress')

function load() {
  void run(async () => {
    const data = await api.setup.read()
    const { name, email, country, size, industry } = data.organization
    const contact = email || (await ws.account.statusProfile()).details.email
    if (!current()) return
    info.value = data
    form.value = {
      name, email: contact,
      country: data.countries.some(row => row.value === country) ? country : '-',
      size: data.sizes.some(row => row.value === size) ? size : '-',
      industry: data.industries.some(row => row.value === industry) ? industry : '-',
    }
    saved.value = !!email && !!complete.value
  })
}
async function apply(proof?: Verification) {
  if (!form.value || !current() || !complete.value) return
  if (step.value === 'finish') await api.setup.finish(proof)
  else await api.setup.save(form.value, proof)
}
function done() {
  if (step.value === 'finish') {
    app.notice('organization.finished')
    void ws.refreshPolicy().catch(issue => ws.error(issue))
  } else saved.value = true
  step.value = undefined
}
onMounted(load)
</script>

<template>
  <div class="stack">
    <Spinner v-if="busy"/>
    <template v-else-if="error">
      <Notice tone="error">{{ error }}</Notice>
      <ActionButton @click="load">{{ t('common.retry') }}</ActionButton>
    </template>
    <template v-else-if="form && info">
      <CloudRegistration v-if="registration" :ws="ws" :setup="api.setup" :details="form" @back="registration = false"
        @registered="registration = false; load()"/>
      <ConfirmOperation v-else-if="step" :ws="ws" :target="form.name" :title="t(step === 'finish' ? 'organization.finish' : 'organization.confirm')"
        :execute="apply" @done="done" @cancel="step = undefined">
        <p v-if="step === 'save'">{{ form.email }}</p>
      </ConfirmOperation>
      <form v-else class="stack" @submit.prevent="complete && (step = 'save')">
        <p class="help">{{ t('organization.initial') }}</p>
        <TextField v-model="form.name" :label="t('organization.name')" required :disabled="disabled" @update:model-value="saved = false"/>
        <TextField v-model="form.email" type="email" :label="t('organization.email')" required :disabled="disabled" @update:model-value="saved = false"/>
        <div class="split">
          <label class="field">{{ t('organization.country') }}
            <SelectField v-model="form.country" :label="t('organization.country')" :options="countries" :disabled="disabled" @change="saved = false"/>
          </label>
          <label class="field">{{ t('organization.size') }}
            <SelectField v-model="form.size" :label="t('organization.size')" :options="sizes" :disabled="disabled" @change="saved = false"/>
          </label>
        </div>
        <label class="field">{{ t('organization.industry') }}
          <SelectField v-model="form.industry" :label="t('organization.industry')" :options="industries" :disabled="disabled" @change="saved = false"/>
        </label>
        <ActionButton variant="primary" type="submit" :disabled="!complete || disabled || saved">{{ t('organization.local') }}</ActionButton>
        <template v-if="saved">
          <Notice role="status">{{ t(info.registered ? 'organization.registered' : 'organization.incomplete') }}</Notice>
          <ActionButton v-if="info.registered" :disabled="disabled" @click="step = 'finish'">{{ t('organization.finish') }}</ActionButton>
          <div v-else class="flex wrap">
            <ActionButton v-if="ws.management.allowed('manage-cloud')" variant="primary" :disabled="disabled" @click="registration = true">
              {{ t('organization.registration') }}
            </ActionButton>
            <ActionButton :disabled="disabled" @click="load">{{ t('organization.checkStatus') }}</ActionButton>
          </div>
        </template>
      </form>
    </template>
  </div>
</template>
