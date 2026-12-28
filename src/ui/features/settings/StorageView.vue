<script setup lang="ts">
import { t } from '@/i18n'
import { ActionButton, FormActions, Notice, NumberField, SelectField, SettingRow } from '@/ui/components'
import { computed, ref } from 'vue'
import { useClient } from '@/ui/composables/useClient'
import { mediaNames, sizeLabel } from '@/ui/shared/format'
import { mediaTypes, type Preferences } from '@/domain/settings'
import type { MediaKind } from '@/domain/model'
import { problem } from '@/domain/errors'

const app = useClient()

const prefs = app.preferences
const usage = computed(() => app.ui.usage)
const kind = ref<'history' | 'media' | MediaKind>('history')
const key = ref('')
const confirming = ref(false)
const error = ref('')
const limits = computed<{ key: keyof Pick<Preferences, 'historyMB' | 'historyDays' | 'mediaMB' | 'mediaDays' | 'outboxMB'>; label: string }[]>(() => [
  { key: 'historyMB', label: t('storage.historyMB') }, { key: 'historyDays', label: t('storage.historyDays') },
  { key: 'mediaMB', label: t('storage.mediaMB') }, { key: 'mediaDays', label: t('storage.mediaDays') },
  { key: 'outboxMB', label: t('storage.outboxMB') },
])
const categories = computed(() => ({ history: t('storage.messageHistory'), media: t('storage.allFiles'), ...mediaNames.value }))
async function clear() {
  confirming.value = false
  try { await app.clear(kind.value, key.value || undefined) } catch (e) { error.value = t(problem(e).key) }
}
function label(account: string) {
  const p = app.profile(account)
  return p ? `${p.identity.server.name} · @${p.identity.user.username}` : t('storage.savedAccount')
}
</script>

<template>
  <h3>{{ t('storage.device') }}</h3>
  <div class="usage">
    <span>{{ t('storage.history') }}<b>{{ sizeLabel(usage.reduce((n, v) => n + v.history, 0)) }}</b></span>
    <span>{{ t('storage.media') }}<b>{{ sizeLabel(usage.reduce((n, v) => n + v.media, 0)) }}</b></span>
    <span>{{ t('settings.outbox') }}<b>{{ sizeLabel(usage.reduce((n, v) => n + v.outbox, 0)) }}</b></span>
  </div>
  <details v-for="u of usage" :key="u.account">
    <summary>{{ label(u.account) }} · {{ sizeLabel(u.history + u.media + u.outbox) }}</summary>
    <SettingRow display :label="t('storage.messageHistory')"><b>{{ sizeLabel(u.history) }}</b></SettingRow>
    <SettingRow v-for="type in mediaTypes" :key="type" display :label="mediaNames[type]">
      <b>{{ sizeLabel(u.byType[type]) }}</b>
    </SettingRow>
    <SettingRow display :label="t('storage.outbox')"><b>{{ sizeLabel(u.outbox) }}</b></SettingRow>
  </details>
  <h3>{{ t('storage.cleanup') }}</h3>
  <SettingRow :label="t('storage.account')">
    <SelectField v-model="key" @change="confirming = false"><option value="">{{ t('storage.allAccounts') }}</option><option v-for="u of usage" :key="u.account" :value="u.account">{{ label(u.account) }}</option></SelectField>
  </SettingRow>
  <SettingRow :label="t('storage.data')">
    <SelectField v-model="kind" @change="confirming = false"><option v-for="(labelText, value) in categories" :key="value" :value="value">{{ labelText }}</option></SelectField>
  </SettingRow>
  <p class="help">{{ t('storage.localOnly') }}</p>
  <FormActions v-if="confirming" small destructive @cancel="confirming = false" @confirm="clear">{{ t('storage.confirm') }}</FormActions>
  <div v-else class="actions">
    <ActionButton small variant="danger" @click="confirming = true">{{ t('storage.clear') }}</ActionButton>
  </div>
  <Notice v-if="error" tone="error">{{ error }}</Notice>
  <h3>{{ t('storage.limits') }}</h3>
  <p class="help">{{ t('storage.zero') }}</p>
  <SettingRow v-for="limit of limits" :key="limit.key" :label="limit.label">
    <NumberField v-model="prefs[limit.key]"/>
  </SettingRow>
</template>

<style scoped>
.usage { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-8);
  border-radius: var(--radius-surface); background: var(--fill); padding: var(--space-14) var(--space-10);
  margin-bottom: var(--space-12); }
.usage span { overflow-wrap: anywhere; font-size: var(--text-caption); color: var(--secondary); text-align: center; }
.usage b { display: block; font-size: var(--text-large); color: var(--ink); margin-top: var(--space-4); }
.input { width: 106px; }
details { padding: var(--space-8) 0; font-size: var(--text-small); }
summary { cursor: pointer; font-weight: var(--weight-medium); overflow-wrap: anywhere; }
</style>
