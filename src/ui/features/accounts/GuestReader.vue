<script setup lang="ts">
import { nextTick, onMounted, ref, shallowRef } from 'vue'
import { t } from '@/i18n'
import { problem } from '@/domain/errors'
import type { Message, Server } from '@/domain/model'
import { ActionButton, Notice, Spinner, TextField } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'
import { fullTime } from '@/ui/shared/format'
import RichText from '../messages/RichText.vue'

const { server, initial } = defineProps<{ server: Server; initial?: string }>()
const api = useClient().access(server)
const channel = ref(initial ?? 'general')
const current = ref('')
const messages = shallowRef<Message[]>([])
const busy = ref(false)
const more = ref(false)
const error = ref('')
const feed = ref<HTMLElement>()
let offset = 0

async function read(earlier = false) {
  if (busy.value) return
  const name = earlier ? current.value : channel.value.trim().replace(/^#/, '')
  if (!name) return
  busy.value = true
  error.value = ''
  try {
    const page = await api.read(name, earlier ? offset : 0)
    const previous = earlier ? messages.value : []
    const seen = new Set(previous.map(message => message.id))
    const height = feed.value?.scrollHeight ?? 0
    messages.value = [...page.messages.filter(message => !seen.has(message.id)), ...previous]
    offset = page.offset
    more.value = page.more
    current.value = name
    await nextTick()
    if (feed.value) feed.value.scrollTop = feed.value.scrollHeight - (earlier ? height : 0)
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}
onMounted(() => { if (initial) void read() })
</script>

<template>
  <form class="stack" @submit.prevent="read()">
    <TextField v-model="channel" :label="t('accounts.publicName')" required :disabled="busy" autocapitalize="off" spellcheck="false" autocomplete="off"/>
    <ActionButton variant="primary" type="submit" :disabled="busy || !channel.trim()">
      <Spinner v-if="busy"/>{{ t('accounts.readChannel') }}
    </ActionButton>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <p class="help">{{ t('accounts.guestHelp') }}</p>
    <strong v-if="current">#{{ current }}</strong>
    <section v-if="current" ref="feed" class="feed" tabindex="0" :aria-label="current">
      <ActionButton v-if="more" small :disabled="busy" @click="read(true)">{{ t('accounts.previousPage') }}</ActionButton>
      <p v-if="!messages.length" class="help">{{ t('accounts.emptyChannel') }}</p>
      <article v-for="message in messages" :key="message.id">
        <strong>{{ message.alias || message.author.name || message.author.username }}</strong>
        <span class="help"> · {{ fullTime(message.time) }}</span>
        <RichText :text="message.encrypted ? t('common.encrypted') : message.system || message.text"/>
        <p v-for="file in message.attachments" :key="file.url" class="help">{{ file.name }}</p>
      </article>
    </section>
  </form>
</template>

<style scoped>
.feed { max-height: min(45dvh, 30rem); padding: var(--space-12); overflow: auto; overflow-anchor: none;
  border: 1px solid var(--border); border-radius: var(--radius-control); }
article { overflow-wrap: anywhere; }
article + article { border-top: 1px solid var(--border); margin-top: var(--space-12); padding-top: var(--space-12); }
</style>
