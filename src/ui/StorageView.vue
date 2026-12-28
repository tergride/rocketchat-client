<script setup lang="ts">
import { computed, ref } from 'vue'
import { app } from '../app/store'
import { mediaNames, mediaTypes, sizeLabel, type Preferences } from '../domain/settings'
import type { MediaKind } from '../domain/model'
import { problem } from '../rocket/errors'
import ActionButton from './ActionButton.vue'
import FormActions from './FormActions.vue'
import Notice from './Notice.vue'
import SettingRow from './SettingRow.vue'

const prefs = app.preferences
const usage = computed(() => app.ui.usage)
const kind = ref<'history' | 'media' | MediaKind>('history')
const key = ref('')
const confirming = ref(false)
const error = ref('')
const limits: { key: keyof Pick<Preferences, 'historyMB' | 'historyDays' | 'mediaMB' | 'mediaDays' | 'outboxMB'>; label: string }[] = [
  { key: 'historyMB', label: 'История, МБ' }, { key: 'historyDays', label: 'Без просмотра истории, дней' },
  { key: 'mediaMB', label: 'Вложения, МБ' }, { key: 'mediaDays', label: 'Без просмотра файлов, дней' },
  { key: 'outboxMB', label: 'Исходящие файлы, МБ' },
]
const categories = { history: 'История сообщений', media: 'Все вложения', ...mediaNames }
async function clear() {
  confirming.value = false
  try { await app.clear(kind.value, key.value || undefined) } catch (e) { error.value = problem(e).message }
}
function label(account: string) {
  const p = app.profile(account)
  return p ? `${p.identity.server.name} · @${p.identity.user.username}` : 'Сохранённый аккаунт'
}
</script>

<template>
  <h3>На этом устройстве</h3>
  <div class="usage">
    <span>История<b>{{ sizeLabel(usage.reduce((n, v) => n + v.history, 0)) }}</b></span>
    <span>Вложения<b>{{ sizeLabel(usage.reduce((n, v) => n + v.media, 0)) }}</b></span>
    <span>Исходящие<b>{{ sizeLabel(usage.reduce((n, v) => n + v.outbox, 0)) }}</b></span>
  </div>
  <details v-for="u of usage" :key="u.account">
    <summary>{{ label(u.account) }} · {{ sizeLabel(u.history + u.media + u.outbox) }}</summary>
    <SettingRow display label="История сообщений"><b>{{ sizeLabel(u.history) }}</b></SettingRow>
    <SettingRow v-for="type in mediaTypes" :key="type" display :label="mediaNames[type]">
      <b>{{ sizeLabel(u.byType[type]) }}</b>
    </SettingRow>
    <SettingRow display label="Исходящие файлы"><b>{{ sizeLabel(u.outbox) }}</b></SettingRow>
  </details>
  <h3>Очистка кэша</h3>
  <SettingRow label="Аккаунт">
    <select v-model="key" @change="confirming = false"><option value="">Все аккаунты</option><option v-for="u of usage" :key="u.account" :value="u.account">{{ label(u.account) }}</option></select>
  </SettingRow>
  <SettingRow label="Данные">
    <select v-model="kind" @change="confirming = false"><option v-for="(labelText, value) in categories" :key="value" :value="value">{{ labelText }}</option></select>
  </SettingRow>
  <p class="help">На сервере ничего не изменится. Черновики, исходящие сообщения и сохранённые вручную файлы останутся на устройстве.</p>
  <FormActions v-if="confirming" small destructive @cancel="confirming = false" @confirm="clear">Подтвердить очистку</FormActions>
  <div v-else class="actions">
    <ActionButton small variant="danger" @click="confirming = true">Очистить кэш</ActionButton>
  </div>
  <Notice v-if="error" tone="error">{{ error }}</Notice>
  <h3>Общие лимиты</h3>
  <p class="help">Укажите 0, чтобы отключить отдельный лимит.</p>
  <SettingRow v-for="limit of limits" :key="limit.key" :label="limit.label">
    <input class="input" type="number" min="0" step="1" :value="prefs[limit.key]"
      @change="prefs[limit.key] = Math.max(0, Math.round(($event.target as HTMLInputElement).valueAsNumber || 0))" />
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
