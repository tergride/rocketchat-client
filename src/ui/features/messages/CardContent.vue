<script setup lang="ts">
import { computed } from 'vue'
import { ExternalLink } from '@lucide/vue'
import type { CardAction, MessageCard } from '@/domain/cards'
import { translated } from '@/domain/message-tools'
import type { Workspace } from '@/app/sessions/workspace'
import { t } from '@/i18n'
import { ActionButton, Notice } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'
import RichText from './RichText.vue'

const { card, ws, locale, blocked } = defineProps<{ card: MessageCard; ws: Workspace; locale?: string; blocked: boolean }>()
const emit = defineEmits<{ action: [button: CardAction] }>()
const app = useClient()
const peak = computed(() => Math.max(...(card.series?.flatMap(group => group.points.map(point => Math.abs(point.value))) ?? [])) || 1)
</script>

<template>
  <span v-if="card.status" class="help">{{ t(`chat.task_${card.status}`) }}</span>
  <span class="help" v-if="card.caption">{{ card.caption }}</span>
  <strong v-if="card.title">{{ card.title }}</strong>
  <p v-if="card.kind === 'preview' && card.body" class="summary">{{ card.body }}</p>
  <Notice v-else-if="card.tone && card.body" :tone="card.tone"><RichText :text="card.body" :ws="ws"/></Notice>
  <RichText v-else-if="card.body" :text="translated(card, locale) || card.body" :ws="ws"/>
  <dl v-if="card.fields?.length">
    <div v-for="(field, j) in card.fields" :key="j" :class="{ wide: !field.short }">
      <dt v-if="field.title">{{ field.title }}</dt>
      <dd><RichText :ws="ws" :text="field.value"/></dd>
    </div>
  </dl>
  <ActionButton v-if="card.url" class="external" variant="link" @click="app.attempt(() => app.follow(ws, card.url!))">
    <ExternalLink class="sm"/><span class="clip">{{ card.url }}</span>
  </ActionButton>

  <div v-if="card.grid" class="grid-wrap scroll" tabindex="0" role="region" :aria-label="card.grid.caption || card.title || t('chat.dataTable')">
    <table>
      <caption v-if="card.grid.caption">{{ card.grid.caption }}</caption>
      <tbody>
        <tr v-for="(row, r) in card.grid.rows" :key="r">
          <component v-for="(cell, c) in row" :is="r === 0 || c === card.grid.header ? 'th' : 'td'" :key="c"
            :scope="r === 0 ? 'col' : c === card.grid.header ? 'row' : undefined">
            <ActionButton v-if="cell.action && (cell.action.url || cell.action.app === 'mention-core' && cell.action.recipients)" small :variant="cell.action.danger ? 'danger' : 'plain'"
              :disabled="blocked && !cell.action.url" @click="emit('action', cell.action)">{{ cell.action.label }}</ActionButton>
            <span v-else-if="cell.action">{{ cell.action.label }}</span>
            <RichText v-else-if="cell.text" :text="cell.text" :ws="ws"/>
          </component>
        </tr>
      </tbody>
    </table>
  </div>
  <div v-if="card.series" class="series scroll">
    <div v-for="(group, i) of card.series" :key="i">
      <strong v-if="group.name">{{ group.name }}</strong>
      <dl class="bars">
        <div v-for="(point, j) of group.points" :key="j">
          <dt>{{ point.label }}</dt>
          <dd><span aria-hidden="true" :class="{ negative: point.value < 0 }"
            :style="{ width: Math.abs(point.value) / peak * 100 + '%' }"/>{{ point.value }}</dd>
        </div>
      </dl>
    </div>
  </div>
  <span v-if="card.grid?.truncated || card.truncated" class="help">{{ t('chat.dataTruncated') }}</span>
</template>

<style scoped>
.external { max-width: 100%; justify-self: start; font-size: var(--text-small); }
.summary { color: var(--secondary); display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
dl, dd { margin: 0; }
dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: var(--space-10); }
.wide { grid-column: 1 / -1; }
dt { color: var(--secondary); font-size: var(--text-small); font-weight: var(--weight-heading); }
.grid-wrap, .series { min-width: 0; max-width: 100%; max-height: 16rem; }
table { border-collapse: collapse; min-width: 100%; font-size: var(--text-small); }
th, td, caption { text-align: start; padding: var(--space-6) var(--space-8); border-bottom: var(--border-line); min-width: 6rem; }
th, caption { font-weight: var(--weight-heading); }
th { background: var(--fill); }
th[scope="col"] { position: sticky; top: 0; }
.bars { grid-template-columns: minmax(0, 1fr); gap: var(--space-6); }
.bars div { display: grid; grid-template-columns: minmax(0, 1fr) 55%; gap: var(--space-10); align-items: center; }
.bars dd { position: relative; text-align: end; padding-inline: var(--space-6); font-variant-numeric: tabular-nums; }
.bars span { position: absolute; inset: 0 auto 0 0; background: var(--accent); opacity: .24; border-radius: var(--radius-control); }
.bars .negative { background: var(--danger); }
</style>
