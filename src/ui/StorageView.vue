<script setup lang="ts">
import { computed, ref } from 'vue'
import { app } from '../app/store'
import { mediaNames, mediaTypes, sizeLabel, type Preferences } from '../domain/settings'
import type { MediaKind } from '../domain/model'
import { problem } from '../rocket/errors'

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
    <div class="setting">История сообщений <b>{{ sizeLabel(u.history) }}</b></div>
    <div v-for="type in mediaTypes" :key="type" class="setting">{{ mediaNames[type] }}<b>{{ sizeLabel(u.byType[type]) }}</b></div>
    <div class="setting">Исходящие файлы <b>{{ sizeLabel(u.outbox) }}</b></div>
  </details>
  <h3>Очистка кэша</h3>
  <label class="setting">Аккаунт
    <select v-model="key" @change="confirming = false"><option value="">Все аккаунты</option><option v-for="u of usage" :key="u.account" :value="u.account">{{ label(u.account) }}</option></select>
  </label>
  <label class="setting">Данные
    <select v-model="kind" @change="confirming = false"><option v-for="(labelText, value) in categories" :key="value" :value="value">{{ labelText }}</option></select>
  </label>
  <p class="help">На сервере ничего не изменится. Черновики, исходящие сообщения и сохранённые вручную файлы останутся на устройстве.</p>
  <div class="actions">
    <button v-if="confirming" class="btn small" @click="confirming = false">Отмена</button>
    <button v-if="confirming" class="btn negative small" @click="clear">Подтвердить очистку</button>
    <button v-else class="btn small danger" @click="confirming = true">Очистить кэш</button>
  </div>
  <p v-if="error" class="note error">{{ error }}</p>
  <h3>Общие лимиты</h3>
  <p class="help">Укажите 0, чтобы отключить отдельный лимит.</p>
  <label v-for="limit of limits" :key="limit.key" class="setting">
    {{ limit.label }}
    <input class="input" type="number" min="0" step="1" :value="prefs[limit.key]"
      @change="prefs[limit.key] = Math.max(0, Math.round(($event.target as HTMLInputElement).valueAsNumber || 0))" />
  </label>
</template>

<style scoped>
.usage { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; border-radius: 11px; background: var(--fill); padding: 14px 10px; margin-bottom: 13px; }
.usage span { font-size: 12px; color: var(--secondary); text-align: center; }
.usage b { display: block; font-size: 15px; color: var(--ink); margin-top: 3px; }
.input { width: 106px; min-height: 35px; padding: 6px 10px; font-size: 13px; }
details { padding: 7px 0; font-size: 13px; }
summary { cursor: pointer; font-weight: 550; overflow-wrap: anywhere; }
</style>
