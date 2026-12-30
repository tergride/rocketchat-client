<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { charts, period, reportDays, reports, type Chart, type DataSet, type Report } from '@/domain/support/reports'
import type { Department } from '@/domain/support/staff'
import DepartmentFilter from './DepartmentFilter.vue'
import type { SupportApi } from '@/domain/support/service'
import { ActionButton, Notice, SelectField, SettingRow, Spinner, TextField } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import MetricList from './MetricList.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: SupportApi }>()
const days = reportDays()
const from = ref(days.from)
const to = ref(days.to)
const report = ref<Report>('summary')
const chart = ref<Chart>('Total_conversations')
const department = shallowRef<Department>()
const range = computed(() => period(from.value, to.value, report.value))
const dataset = shallowRef<DataSet>()
const { run, current, busy, error } = useWorkspaceTask(ws)
const series = computed(() => report.value === 'byAgent' || report.value === 'byDepartment')
const options = computed(() => reports.map(value => ({ value, label: t(`support.${value}`) })))
const metrics = computed(() => charts.map(value => ({ value, label: t(`support.${value}`) })))

const interval = ref(0)
const refreshOptions = computed(() => [0, 5, 10, 30, 60].map(value => ({
  value, label: value ? t('support.refreshSeconds', { count: value }) : t('support.refreshManual'),
})))

function today() {
  const { to: day } = reportDays()
  from.value = to.value = day
}

function load() {
  const dates = range.value ?? (report.value === 'status' ? period(days.from, days.to) : undefined)
  if (!dates || busy.value) return
  const next = { report: report.value, chart: chart.value, ...dates, departmentId: department.value?.id }
  void run(async () => {
    const values = await api.reports.query(next)
    if (current()) dataset.value = values
  })
}
watch([from, to, department, report, chart], () => { dataset.value = undefined; error.value = '' })
// Schedule only after the previous report has completed. Failed reports require a manual retry.
watch([interval, dataset, busy, error, () => ws.online], (_, __, cleanup) => {
  if (!interval.value || !dataset.value || busy.value || error.value || !ws.online) return
  const timer = setInterval(() => {
    if (!document.hidden && current() && !busy.value) load()
  }, interval.value * 1000)
  cleanup(() => clearInterval(timer))
})
onMounted(load)
</script>

<template>
  <form class="stack" @submit.prevent="load">
    <SelectField v-model="report" :label="t('support.report')" :options="options" :disabled="busy"/>
    <SelectField v-if="report === 'trends'" v-model="chart" :label="t('support.metric')" :options="metrics" :disabled="busy"/>
    <DepartmentFilter v-if="ws.management.allowed('view-livechat-departments')" v-model="department" :ws="ws" :api="api" :disabled="busy"/>
    <div v-if="report !== 'status'" class="split">
      <TextField v-model="from" type="date" :label="t('rooms.fromDay')" :disabled="busy" required/>
      <TextField v-model="to" type="date" :label="t('rooms.toDay')" :min="from" :disabled="busy" required/>
    </div>
    <div class="toolbar">
      <ActionButton type="submit" :disabled="(!range && report !== 'status') || busy || !ws.online">{{ t('support.calculate') }}</ActionButton>
      <ActionButton v-if="report !== 'status'" :disabled="busy" @click="today">{{ t('support.reportToday') }}</ActionButton>
    </div>
    <SettingRow :label="t('support.refreshEvery')"><SelectField v-model="interval" :options="refreshOptions"/></SettingRow>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <Spinner v-if="busy && !dataset"/>
    <template v-else-if="dataset">
      <h4 v-if="series">{{ t('support.open') }}</h4>
      <MetricList :values="dataset.list" :raw="series || report === 'trends'"/>
      <template v-if="dataset.agents">
        <h4>{{ t(series ? 'support.closed' : 'support.byAgent') }}</h4>
        <MetricList :values="dataset.agents" raw/>
      </template>
      <template v-if="dataset.held">
        <h4>{{ t('support.onHold') }}</h4>
        <MetricList :values="dataset.held" raw/>
      </template>
    </template>
  </form>
</template>
