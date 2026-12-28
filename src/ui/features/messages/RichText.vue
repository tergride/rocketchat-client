<script setup lang="ts">
import { t } from '@/i18n'
import { computed } from 'vue'
import { useClient } from '@/ui/composables/useClient'
import type { Workspace } from '@/app/sessions/workspace'
import { spans } from '@/domain/markup'

const app = useClient()

const props = defineProps<{ text: string; ws: Workspace }>()
const parts = computed(() => spans(props.text, t('common.quote')))
</script>

<template>
  <div class="rich"><template v-for="(part, index) in parts" :key="index"><a v-if="part.type === 'link'" :href="part.href" :title="part.href"
    rel="noopener noreferrer" @auxclick.prevent @click.prevent="app.attempt(() => app.follow(ws, part.href!))">{{ part.value }}</a><strong v-else-if="part.type === 'strong'">{{ part.value }}</strong><em v-else-if="part.type === 'em'">{{ part.value }}</em><del v-else-if="part.type === 'del'">{{ part.value }}</del><code v-else-if="part.type === 'code'">{{ part.value }}</code><pre v-else-if="part.type === 'pre'"><code>{{ part.value }}</code></pre><blockquote v-else-if="part.type === 'quote'">{{ part.value }}</blockquote><span v-else-if="part.type === 'mention'" class="mention">{{ part.value }}</span><template v-else>{{ part.value }}</template></template></div>
</template>

<style scoped>
.rich { white-space: pre-wrap; overflow-wrap: anywhere; min-width: 0; color: var(--text); line-height: var(--line-message); }
.mention { border-radius: var(--radius-inline); background: var(--accent-bg); color: var(--accent-text);
  padding-inline: var(--space-4); font-weight: var(--weight-medium); }
code { font: .9em/1.5 var(--font-mono); background: var(--fill); padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-inline); }
pre { margin: var(--space-6) 0; background: var(--fill); border: var(--border-line); padding: var(--space-12);
  border-radius: var(--radius-control); overflow-x: auto; }
pre code { padding: 0; }
blockquote { border-left: 3px solid var(--accent-line); color: var(--secondary);
  padding: var(--space-2) var(--space-10); white-space: pre-wrap; }
</style>
