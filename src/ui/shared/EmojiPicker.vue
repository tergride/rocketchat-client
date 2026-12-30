<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { Eraser } from '@lucide/vue'
import { language, t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { ActionButton, IconButton, SearchField, SelectField } from '@/ui/components'
import { applySkinTone, asEmoji, commonReactions, emoji, emojiCode, findEmoji } from '@/domain/markup'
import { emojiGroups, emojiIndex, type EmojiOption } from '@/domain/emoji-options'
import EmojiCode from './EmojiCode.vue'

const { ws, insert, disabled } = defineProps<{ ws: Workspace; insert: boolean; disabled?: boolean }>()
const emit = defineEmits<{ pick: [value: string] }>()
const query = ref('')
const category = ref(-1)
const catalogue = shallowRef<EmojiOption[]>([])
const custom = ref<string[]>([])
const max = ref(48)
const grid = ref<HTMLElement>()
const settings = ws.settings
const search = computed(() => query.value.trim().toLowerCase().replace(/^:|:$/g, ''))
const groups = computed(() => [
  { value: -1, label: t('chat.recentEmoji') }, { value: -2, label: t('chat.serverEmoji') },
  ...emojiGroups.flatMap((id, value) => id === 'body' ? [] : [{ value, label: t(`chat.emojiGroup_${id}`) }]),
])
const tones = computed(() => ['👋', '👋🏻', '👋🏼', '👋🏽', '👋🏾', '👋🏿'].map((value, i) => ({ value: i, label: value })))

watch(language, async (locale, _, cleanup) => {
  let active = true
  cleanup(() => { active = false })
  const data = await emojiIndex(locale)
  if (active) catalogue.value = data
}, { immediate: true })
watch([search, category, () => ws.online, () => ws.emojis.revision], async ([value, group, online], _, cleanup) => {
  custom.value = []
  max.value = group === -2 ? 18 : 48
  if (grid.value) grid.value.scrollTop = 0
  if (!online || !value && group !== -2) return
  let active = true
  cleanup(() => { active = false })
  const results = value ? await ws.emojis.search(value) : await ws.emojis.list()
  if (active) custom.value = results
}, { immediate: true })

const choices = computed(() => {
  let codes: string[]
  if (search.value) codes = [...custom.value, ...findEmoji(search.value),
    ...catalogue.value.filter(item => item.keywords.includes(search.value)).map(item => item.code)]
  else if (category.value === -2) codes = custom.value
  else if (category.value === -1) codes = [...ws.emojis.recent, ...commonReactions, ...Object.keys(emoji)]
  else codes = catalogue.value.filter(item => item.group === category.value).map(item => item.code)
  const unique = new Map<string, string>()
  for (const raw of codes) {
    const code = applySkinTone(raw, settings.emojiTone)
    const value = asEmoji(code)
    if (!unique.has(value)) unique.set(value, code)
  }
  return [...unique.values()]
})

function pick(value: string) {
  ws.emojis.remember(emojiCode(asEmoji(value)) ?? value)
  emit('pick', insert ? asEmoji(value) : value)
}
</script>

<template>
  <div class="picker">
    <SearchField v-model="query" filter :label="t('common.search')" :placeholder="t('chat.emoji')" :clear-label="t('common.clear')"/>
    <div class="options">
      <SelectField v-model="category" :label="t('chat.emojiCategory')" :options="groups" @change="query = ''"/>
      <SelectField v-model="settings.emojiTone" :label="t('chat.emojiTone')" :options="tones"/>
      <IconButton v-if="ws.emojis.recent.length && category === -1" :label="t('chat.clearRecentEmoji')" @click="ws.emojis.clearRecent()"><Eraser class="sm"/></IconButton>
    </div>
    <div ref="grid" class="emoji-grid scroll">
      <ActionButton variant="plain" v-for="value in choices.slice(0, max)" :key="value" :title="value"
        :aria-label="insert && !search ? asEmoji(value) : value" :disabled="disabled" @click="pick(value)"><EmojiCode :ws="ws" :code="value"/></ActionButton>
      <ActionButton v-if="choices.length > max" variant="link" class="extra" @click="max += category === -2 ? 18 : 48">{{ t('chat.moreEmoji') }}</ActionButton>
      <span class="extra help" v-if="!choices.length">{{ t('chat.noEmoji') }}</span>
    </div>
  </div>
</template>

<style scoped>
.picker { width: min(292px, 76vw); display: grid; gap: var(--space-8); }
.options { display: flex; align-items: center; gap: var(--space-4); --field-width: 100%; --field-height: var(--control-sm); }
.options > :first-child { flex: 1; min-width: 0; }
.options > :nth-child(2) { width: 66px; }
.emoji-grid { max-height: min(268px, 38dvh); display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: var(--space-2); }
.emoji-grid button:not(.extra) { min-width: 0; min-height: var(--control-md); font-size: var(--text-symbol); }
.emoji-grid button:hover:not(:disabled) { background: var(--hover); }
.extra { grid-column: 1 / -1; padding-block: var(--space-8); font-size: var(--text-small); }
</style>
