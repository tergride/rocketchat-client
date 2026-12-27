<script setup lang="ts">
import { computed } from 'vue'
import { app } from '../app/store'
import type { Workspace } from '../app/workspace'
import { spans } from '../domain/markup'

const props = defineProps<{ text: string; ws: Workspace }>()
const parts = computed(() => spans(props.text))
</script>

<template>
  <div class="rich"><template v-for="(part, index) in parts" :key="index"><a v-if="part.type === 'link'" :href="part.href" :title="part.href"
    rel="noopener noreferrer" @auxclick.prevent @click.prevent="app.attempt(() => app.follow(ws, part.href!))">{{ part.value }}</a><strong v-else-if="part.type === 'strong'">{{ part.value }}</strong><em v-else-if="part.type === 'em'">{{ part.value }}</em><del v-else-if="part.type === 'del'">{{ part.value }}</del><code v-else-if="part.type === 'code'">{{ part.value }}</code><pre v-else-if="part.type === 'pre'"><code>{{ part.value }}</code></pre><blockquote v-else-if="part.type === 'quote'">{{ part.value }}</blockquote><span v-else-if="part.type === 'mention'" class="mention">{{ part.value }}</span><template v-else>{{ part.value }}</template></template></div>
</template>

<style scoped>
.rich { white-space: pre-wrap; overflow-wrap: anywhere; min-width: 0; color: var(--text); line-height: 1.52; }
.mention { border-radius: 4px; background: var(--accent-bg); color: var(--accent-text); padding-inline: 3px; font-weight: 530; }
code { font: .9em/1.5 'Cascadia Code', 'SFMono-Regular', Consolas, monospace; background: var(--fill); padding: 2px 4px; border-radius: 5px; }
pre { margin: 6px 0; background: var(--fill); border: 1px solid var(--line); padding: 12px; border-radius: 8px; overflow-x: auto; }
pre code { padding: 0; }
blockquote { border-left: 3px solid var(--accent-line); color: var(--secondary); padding: 2px 10px; white-space: pre-wrap; }
</style>
