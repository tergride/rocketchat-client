<script setup lang="ts">
import ComposerActivity from './ComposerActivity.vue'
import { t } from '@/i18n'
import { ActionButton, CheckField, DialogFrame, FilePicker, FormActions, IconButton, Notice, Spinner, TextArea, TextField } from '@/ui/components'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import {
  AtSign, Bold, CalendarClock, MapPin, Check, Code, CodeXml, Italic, LetterText, Link, List, ListOrdered, Mic, Paperclip, Quote,
  SendHorizontal, Square, Strikethrough, Trash2, Video, X,
} from '@lucide/vue'
import type { Workspace } from '@/app/sessions/workspace'
import { useRecording } from '@/ui/composables/useRecording'
import { useClient } from '@/ui/composables/useClient'
import { builtInCommands, commandTarget, localCommands, parseCommand, suggestionPrefix } from '@/domain/commands'
import { fileAllowed, uploadsAllowed } from '@/domain/permissions'
import { applySkinTone, asEmoji, findEmoji } from '@/domain/markup'
import { attachmentMode, canWrite, draftKey, preview } from '@/domain/history'
import type { Message, User } from '@/domain/model'
import { externalLink, messageUrl } from '@/domain/urls'
import { listSelection } from '@/domain/formatting'
import { previewLabel } from '@/ui/shared/format'
import type { ComposedFile } from '@/domain/upload'
import EmojiCode from '@/ui/shared/EmojiCode.vue'
import EmojiMenu from '@/ui/shared/EmojiMenu.vue'
import ShareLocation from './ShareLocation.vue'
import InsertTimestamp from './InsertTimestamp.vue'
import SelectedFile from './SelectedFile.vue'
import MentionHint from './MentionHint.vue'

const app = useClient()

const props = defineProps<{ ws: Workspace; thread?: string }>()
const emit = defineEmits<{ sent: []; editLast: [] }>()
const initial = props.ws.composition.draft(props.thread)
const text = ref(initial?.text ?? '')
const quoteIds = ref(initial?.quoteIds?.slice() ?? (initial?.replyTo ? [initial.replyTo] : []))
const quoteRooms = initial?.quoteRooms?.slice() ?? []
const quoted = computed(() => quoteIds.value.map(id => {
  const rid = quoteRooms.find(quote => quote.id === id)?.rid
  const source = rid ? props.ws.findRoom(rid) : room.value
  const message = source ? props.ws.feeds.get(source.id).find(message => message.id === id) : undefined
  return { id, source, message, external: !!rid }
}))
const mirror = ref(initial?.mirror ?? props.ws.composition.mirror(props.thread))
const recipient = ref('')
const command = ref<{ name: string; params: string; run: boolean }>()
const extraCommands = ref<string[]>([])
const emojiSuggestions = ref<string[]>([])
const shortcuts = computed(() => [...new Set([...localCommands, ...room.value?.encrypted ? [] : [...builtInCommands, ...extraCommands.value]])])
const files = ref<ComposedFile[]>([])
const asFile = ref(false)
const formatting = ref(false)
const dateSelection = ref<{ from: number; to: number }>()
const location = ref(false)
function stamp(value: string) {
  if (!dateSelection.value) return
  const { from, to } = dateSelection.value
  dateSelection.value = undefined
  void replace(from, to, value)
}
const link = ref<{ from: number; to: number; caption: string; url: string }>()
const href = computed(() => externalLink(link.value?.url.trim() ?? ''))
const invalidCaption = computed(() => /[\[\]\r\n]/.test(link.value?.caption ?? '') || (link.value?.caption.length ?? 0) > 256)
const fence = String.fromCharCode(96).repeat(3)
const busy = ref(false)
const editor = ref<InstanceType<typeof TextArea>>()
const input = computed(() => editor.value?.element)
const picker = ref<InstanceType<typeof FilePicker>>()
const mentions = ref<string>()
const mentionPrefix = ref('@')
const suggestionId = useId()
const activeSuggestion = ref(-1)
const members = shallowRef<Map<string, User>>()
const loadingMembers = ref(false)
const moreMembers = ref(false)
let memberOffset = 0
let disposed = false
const room = computed(() => props.ws.room)
const rules = computed(() => props.ws.server.messageRules)
const uploads = computed(() => uploadsAllowed(room.value, rules.value))
const audio = computed(() => !!room.value && rules.value?.audio !== false && fileAllowed(room.value, 'audio/webm', rules.value))
const video = computed(() => !!room.value && rules.value?.video !== false && fileAllowed(room.value, 'video/webm', rules.value))
const fileMode = computed(() => props.ws.usingPlain || !uploads.value ? 'blocked' : attachmentMode(!!room.value?.encrypted, props.ws.server.encryption))
const selectedMode = ref(fileMode.value)
const modeChanged = computed(() => files.value.length > 0 && selectedMode.value !== fileMode.value)
const disabled = computed(() => room.value ? canWrite(room.value, props.ws.server.readOnly, props.ws.usingPlain) : '')
const placeholder = computed(() => {
  if (props.thread) return t('chat.reply')
  const r = room.value
  return r?.type === 'd' || r?.type === 'l' ? t('chat.write') : t('chat.writeIn', { room: r?.title ?? '' })
})
const rid = props.ws.state.current
const participants = computed(() => props.ws.state.activity.get(draftKey(rid, props.thread)))
const ready = computed(() => text.value.trim() || files.value.length)
const suggestionsPanel = ref<HTMLElement>()
const possible = computed(() => {
  const pattern = mentions.value?.toLowerCase()
  if (pattern === undefined) return []
  if (mentionPrefix.value === '/') {
    return shortcuts.value.filter(name => name.startsWith(pattern)).slice(0, 6)
      .map(name => ({ id: name, name: '/' + name, username: name }))
  }
  if (mentionPrefix.value.endsWith(':')) {
    const codes = pattern ? [...emojiSuggestions.value, ...findEmoji(pattern)] : props.ws.emojis.recent
    return [...new Set(codes.map(code => applySkinTone(code, props.ws.settings.emojiTone)))].slice(0, 6)
      .map(code => ({ id: code, name: code, username: code }))
  }
  if (mentionPrefix.value === '#') {
    return props.ws.state.rooms.filter(r => r.type === 'c' && (r.name.toLowerCase().includes(pattern)
      || r.title.toLowerCase().includes(pattern))).slice(0, 5).map(r => ({ id: r.id, name: r.title, username: r.name }))
  }
  const people = [...(members.value ?? props.ws.state.profiles).values()]
  if (room.value?.type !== 'd' && room.value?.type !== 'l') {
    people.push({ id: 'group-all', username: 'all', name: t('chat.groupAll') },
      { id: 'group-here', username: 'here', name: t('chat.groupHere') })
  }
  return people.filter(p => p.id !== props.ws.user.id &&
    (p.username.toLowerCase().includes(pattern) || p.name.toLowerCase().includes(pattern))).slice(0, 5)
})

const offerMore = computed(() => mentions.value !== undefined && mentionPrefix.value === '@' &&
  props.ws.online && moreMembers.value && possible.value.length < 5)

watch(() => room.value?.members, () => {
  members.value = undefined
  memberOffset = 0
  moreMembers.value = false
})

async function suggestMembers(next = false) {
  const current = room.value
  if (!current || current.type === 'd' || current.type === 'l' || !props.ws.online || loadingMembers.value || !next && members.value) return
  loadingMembers.value = true
  try {
    // Never use an E2EE draft as a remote search query.
    const result = await props.ws.rooms.members(current, memberOffset)
    if (disposed || room.value?.id !== current.id || room.value.members !== current.members) return
    const known = new Map(members.value)
    for (const person of result.members) known.set(person.id, person)
    moreMembers.value = result.more && known.size > (members.value?.size ?? 0)
    memberOffset += result.members.length
    members.value = known
    if (next && mentions.value !== undefined) input.value?.focus()
  } catch (error) { props.ws.error(error, !next) }
  finally { loadingMembers.value = false }
}

function resize() {
  const field = input.value
  if (!field) return
  field.style.height = 'auto'
  field.style.height = Math.min(154, field.scrollHeight) + 'px'
}
function changed() {
  props.ws.composition.updateDraft({
    text: text.value, quoteIds: quoteIds.value.length ? quoteIds.value.slice() : undefined,
    quoteRooms: quoteRooms.filter(source => quoteIds.value.includes(source.id)),
    mirror: props.thread ? mirror.value : undefined,
  }, props.thread)
  const before = text.value.slice(0, input.value?.selectionStart ?? 0)
  const match = suggestionPrefix(before)
  mentionPrefix.value = match?.prefix ?? '@'
  mentions.value = match?.value
  activeSuggestion.value = -1
  if (mentions.value !== undefined && mentionPrefix.value === '@') void suggestMembers()
  resize()
}
watch([mentions, mentionPrefix], async ([term, prefix], _, cleanup) => {
  let active = true
  cleanup(() => { active = false })
  emojiSuggestions.value = []
  if (term === undefined) return
  if (prefix === '/') {
    const commands = await props.ws.composition.commands()
    if (active) extraCommands.value = commands
  } else if (term && prefix.endsWith(':') && props.ws.online) {
    const codes = await props.ws.emojis.search(term)
    if (active) emojiSuggestions.value = codes
  }
})
async function insert(prefix: string, suffix = '', replacing = 0) {
  const field = input.value
  if (!field || busy.value) return
  const from = Math.max(0, field.selectionStart - replacing)
  const to = field.selectionEnd
  const selected = replacing ? '' : text.value.slice(from, to)
  await replace(from, to, prefix + selected + suffix, from + prefix.length + selected.length)
}
async function replace(from: number, to: number, content: string, start = from + content.length, end = start) {
  const field = input.value
  if (!field || busy.value || disabled.value) return
  text.value = text.value.slice(0, from) + content + text.value.slice(to)
  await nextTick()
  field.focus()
  field.setSelectionRange(start, end)
  changed()
}
function list(ordered: boolean) {
  const field = input.value
  if (!field) return
  const { from, to, content } = listSelection(text.value, field.selectionStart, field.selectionEnd, ordered)
  const end = from + content.length
  void replace(from, to, content, field.selectionStart === field.selectionEnd ? end : from, end)
}
function editLink() {
  const field = input.value
  if (!field || busy.value) return
  const { selectionStart: from, selectionEnd: to } = field
  const selected = text.value.slice(from, to)
  const url = externalLink(selected)
  link.value = { from, to, caption: url ? '' : selected, url }
}
function addLink() {
  if (!link.value || !href.value || invalidCaption.value) return
  const { from, to, caption } = link.value
  const url = href.value.replaceAll('(', '%28').replaceAll(')', '%29')
  link.value = undefined
  void replace(from, to, caption.trim() ? '[' + caption.trim() + '](' + url + ')' : url)
}
function quote(message?: Message) {
  if (busy.value || disabled.value || message && message.rid !== room.value?.id) return
  if (!message) quoteIds.value = []
  else if (!quoteIds.value.includes(message.id)) {
    if (quoteIds.value.length >= 10) { app.notice('chat.quoteLimit'); return }
    quoteIds.value.push(message.id)
  }
  changed()
  input.value?.focus()
}
function addFiles(incoming: File[], mode = fileMode.value) {
  if (disabled.value || busy.value || !incoming.length) return
  if (mode === 'blocked') { app.notice('chat.attachmentsBlocked'); return }
  const current = room.value
  if (!current || incoming.some(file => !fileAllowed(current, file.type, rules.value))) {
    app.notice('chat.filePolicy')
    return
  }
  const limit = props.ws.server.maxFile
  if (incoming.some(file => !file.size || limit > 0 && file.size > limit)) {
    app.notice(incoming.some(f => !f.size) ? 'errors.emptyFile' : 'errors.fileSize')
    return
  }
  if (!files.value.length) selectedMode.value = mode
  files.value.push(...incoming)
  input.value?.focus()
}
function paste(event: ClipboardEvent) {
  const items = Array.from(event.clipboardData?.files ?? [])
  if (items.length) { event.preventDefault(); addFiles(items) }
}
async function openByName(params: string, confirmed = false) {
  if (busy.value || disabled.value || disposed || app.active !== props.ws) return
  const ws = props.ws
  if (files.value.length || quoteIds.value.length) { app.notice('chat.openWithExtras'); return }
  const target = commandTarget(params, ws.state.rooms)
  if (!target) { app.notice('chat.openUsage'); return }
  if ('username' in target && (!confirmed || target.username !== recipient.value)) {
    if (!ws.online || !ws.management.allowed('create-d', undefined, true)) {
      app.notice(ws.online ? 'errors.roomDenied' : 'errors.offline')
      return
    }
    recipient.value = target.username
    return
  }
  recipient.value = ''
  busy.value = true
  const opened = await ws.run(() => ws.composition.open(target, props.thread, () => !disposed && app.active === ws))
  busy.value = false
  if (opened && !disposed) {
    text.value = ''
    mentions.value = undefined
    resize()
  }
}

async function submit(action?: 'literal' | 'run' | 'file') {
  if (busy.value || !ready.value || disabled.value || recording.value || modeChanged.value) return
  const ws = props.ws
  const submitted = text.value
  const parsed = parseCommand(submitted)
  if (parsed && !parsed.expanded && !action) {
    if (parsed.name === 'open') return openByName(parsed.params)
    if (parsed.name === 'help' && !parsed.params) { app.dialog('shortcuts'); return }
    if (!room.value?.encrypted && ws.online) extraCommands.value = await ws.composition.commands()
    if (disposed || busy.value || disabled.value || submitted !== text.value) return
    command.value = { ...parsed, run: !room.value?.encrypted && shortcuts.value.includes(parsed.name) &&
      !localCommands.includes(parsed.name) && !files.value.length && !quoteIds.value.length && ws.online }
    return
  }
  if (action === 'run' && (!command.value?.run || command.value.name !== parsed?.name || command.value.params !== parsed.params)) return
  command.value = undefined
  if (quoted.value.some(item => !item.source || item.external && (item.source.abac || item.message?.encrypted || item.message?.private))) {
    app.notice('chat.quoteUnavailable')
    return
  }
  busy.value = true
  const quoteText = quoted.value.map(({ source, id }) => '[ ](' + messageUrl(ws.server.url, source!, id) + ')\n').join('')
  const content = parsed?.expanded ?? text.value
  const limit = ws.server.maxMessage
  const long = limit > 0 && content.length + quoteText.length > limit
  const allowed = ws.server.convertLongText && room.value && fileAllowed(room.value, 'text/plain', rules.value) &&
    fileMode.value !== 'blocked' && (!room.value.encrypted || fileMode.value === 'encrypted')
  if (long && action !== 'run' && (action !== 'file' || !allowed)) {
    busy.value = false
    if (allowed && content && quoteText.length <= limit) asFile.value = true
    else app.notice('errors.textLength')
    return
  }
  asFile.value = false
  const selected = [...files.value]
  if (long && action === 'file') selected.unshift(new File([content], t('chat.textFileName'), { type: 'text/plain' }))
  const value = quoteText + (long && action === 'file' ? '' : content)
  const quickReaction = !quoteText && !files.value.length && /^\+(:[\p{L}\p{M}\p{N}_.+-]+:)$/u.exec(value.trim())?.[1]
  await ws.run(async () => {
    if (parsed && action === 'run') {
      await ws.composition.execute(parsed.name, parsed.params, props.thread)
    } else if (quickReaction) {
      const target = ws.messages.findLast(message => !message.system && (props.thread ? message.thread === props.thread : ws.feeds.includes(message)))
      if (!target || !ws.online) { app.notice('chat.noReactionTarget'); return }
      if (!target.reactions.some(r => r.code === quickReaction && r.usernames.includes(ws.user.username))) {
        await ws.actions.react(target, quickReaction)
      }
      if (disposed) return
      ws.composition.updateDraft({ text: '' }, props.thread)
    } else {
      await ws.composition.send(value, selected, props.thread, props.thread ? mirror.value : undefined)
      if (props.thread) mirror.value = ws.identity.preference === 'always'
    }
    text.value = ''
    quoteIds.value = []
    files.value = []
    mentions.value = undefined
    emit('sent')
  })
  busy.value = false
  await nextTick()
  resize()
  if (!app.ui.compact) input.value?.focus()
}

function keydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape' && mentions.value !== undefined) { event.stopPropagation(); mentions.value = undefined; return }
  const plainKey = !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey
  if (plainKey && possible.value.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault()
    void nextTick(() => suggestionsPanel.value?.querySelector('.active')?.scrollIntoView({ block: 'nearest' }))
    const size = possible.value.length
    activeSuggestion.value = event.key === 'ArrowDown' ? (activeSuggestion.value + 1) % size
      : (activeSuggestion.value < 0 ? size - 1 : (activeSuggestion.value + size - 1) % size)
    return
  }
  const selected = possible.value[Math.max(0, activeSuggestion.value)]
  if (plainKey && selected && (event.key === 'Tab' || event.key === 'Enter' && activeSuggestion.value >= 0)) {
    event.preventDefault()
    mention(selected.username)
    return
  }
  if ((event.altKey || event.metaKey && /Macintosh|Mac OS X/.test(navigator.userAgent)) && !event.shiftKey &&
    ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) {
    event.preventDefault()
    const caret = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? 0 : text.value.length
    input.value?.setSelectionRange(caret, caret)
    return
  }
  if (plainKey && event.key === 'ArrowUp' && !text.value && !props.thread) { event.preventDefault(); emit('editLast'); return }
  const bold = event.code === 'KeyB' || event.key === 'b'
  const italic = event.code === 'KeyI' || event.key === 'i'
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && (bold || italic)) {
    event.preventDefault()
    const symbol = bold ? '*' : '_'
    void insert(symbol, symbol)
  }
  if (event.key === 'Enter' && !event.shiftKey && (app.preferences.enterToSend || event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    void submit()
  }
}
function mention(name: string) {
  const prefix = mentionPrefix.value
  const before = text.value.slice(0, input.value?.selectionStart ?? 0)
  if (mentions.value === undefined || !before.endsWith(prefix + mentions.value)) return
  if (prefix.endsWith(':')) props.ws.emojis.remember(name)
  const replacement = prefix === ':' ? asEmoji(name) : prefix === '+:' ? '+' + name : prefix + name
  void insert(replacement + ' ', '', (mentions.value?.length ?? 0) + prefix.length)
}

const { recording, starting, camera, time, record, endRecord } = useRecording(
  busy, () => disabled.value ? 'blocked' : fileMode.value, () => props.ws.server.maxFile, addFiles, key => app.notice(key),
)
watch(() => recording.value && !starting.value, (active, _, cleanup) => {
  if (!active) return
  const stop = props.ws.activity.start(rid, 'recording', props.thread)
  if (stop) cleanup(stop)
})
onMounted(resize)
onBeforeUnmount(() => {
  disposed = true
  props.ws.activity.typing(rid, false, props.thread)
})
defineExpose({ quote, addFiles, focus: () => input.value?.focus() })
</script>

<template>
  <div class="composer" :class="{ nested: thread }">
    <Notice v-if="modeChanged" role="alert" tone="warning" class="file-policy">{{ t('chat.reattach') }}</Notice>
    <Notice v-else-if="room?.encryptionDisabled" role="status" tone="warning" class="file-policy">{{ t('chat.encryptionDisabled') }}</Notice>
    <Notice v-else-if="ws.canChoosePlain" tone="warning" class="file-policy">
      {{ t(ws.usingPlain ? 'chat.plainActive' : 'chat.plainOption') }}
      <ActionButton variant="link" :disabled="busy" @click="ws.togglePlainText()">
        {{ t(ws.usingPlain ? 'chat.cancelPlain' : 'chat.enablePlain') }}
      </ActionButton>
    </Notice>
    <Notice v-else-if="room?.encrypted && room.keyState === 'ready' && fileMode === 'plain'" role="status" tone="warning" class="file-policy">
      {{ t('chat.plainFiles') }}
    </Notice>
    <Notice v-else-if="uploads && fileMode === 'blocked' && room?.keyState === 'ready'" role="status" tone="warning" class="file-policy">
      {{ t('chat.forbiddenFiles') }}
    </Notice>
    <template v-if="disabled">
      <Notice v-if="!ws.canChoosePlain" class="readonly">{{ t(disabled) }}</Notice>
    </template>
    <template v-else>
      <div v-if="possible.length || offerMore" ref="suggestionsPanel" class="mentions popover scroll">
        <div v-if="possible.length" :id="suggestionId" role="listbox" :aria-label="t('chat.suggestions')">
          <ActionButton variant="plain" v-for="(person, index) in possible" :key="person.id" role="option"
            :id="suggestionId + '-' + index" :aria-selected="index === activeSuggestion" tabindex="-1"
            :class="{ active: index === activeSuggestion }" @mousedown.prevent @click="mention(person.username)">
            <EmojiCode v-if="mentionPrefix.endsWith(':')" :ws="ws" :code="person.username"/>
            <b class="clip">{{ person.name }}</b>
            <span v-if="mentionPrefix === '@' || mentionPrefix === '#'" class="muted clip">{{ mentionPrefix }}{{ person.username }}</span>
          </ActionButton>
        </div>
        <ActionButton variant="link" v-if="offerMore" :disabled="loadingMembers" @mousedown.prevent @click="suggestMembers(true)">
          <Spinner v-if="loadingMembers" class="sm"/> {{ t('chat.loadMembers') }}
        </ActionButton>
      </div>
      <MentionHint v-if="room?.encrypted && !ws.usingPlain" :text="text" :policy="ws.server.encryption" />
      <div v-if="thread && files.length" class="typing">{{ t('chat.threadOnly') }}</div>
      <CheckField v-if="thread && (!files.length || text.trim())" v-model="mirror" class="mirror" @update:model-value="changed">
        {{ files.length ? t('chat.alsoText') : t('chat.alsoSend') }}
      </CheckField>
      <div v-if="quoted.length" class="quotes scroll">
        <div v-for="{ id, message } in quoted" :key="id" class="quoted flex">
          <Quote class="sm"/>
          <div class="grow">
            <b class="clip">{{ message ? message.author.name : t('common.quote') }}</b>
            <div class="clip">{{ message ? previewLabel(preview(message)) : t('chat.openOriginal') }}</div>
          </div>
          <IconButton :label="t('chat.removeQuote')" :disabled="busy" @click="quoteIds = quoteIds.filter(q => q !== id); changed()"><X/></IconButton>
        </div>
      </div>
      <DialogFrame v-if="recipient" :title="t('chat.commandTitle', { name: 'open' })" @close="recipient = ''">
        <div class="stack">
          <p class="command-preview">{{ t('chat.openDirectCommand', { user: '@' + recipient }) }}</p>
          <FormActions :disabled="busy" @cancel="recipient = ''" @confirm="openByName('@' + recipient, true)">
            {{ t('common.open') }}
          </FormActions>
        </div>
      </DialogFrame>
      <DialogFrame v-if="command" :title="t('chat.commandTitle', { name: command.name })" @close="command = undefined">
        <div class="stack">
          <Notice tone="warning">{{ command.run ? t('chat.commandRun') : t('chat.commandUnknown') }}</Notice>
          <p class="command-preview">{{ text }}</p>
          <FormActions :disabled="busy" @cancel="command = undefined" @confirm="submit(command?.run ? 'run' : 'literal')">
            {{ command.run ? t('chat.commandExecute') : t('chat.commandSend') }}
          </FormActions>
        </div>
      </DialogFrame>
      <div class="write">
        <div v-if="files.length" class="selected scroll">
          <SelectedFile v-for="(file, i) of files" :key="i" :file="file" :disabled="busy" :limit="ws.server.maxMessage"
            :plain="!!room?.encrypted && selectedMode === 'plain'" @update="files[i] = $event" @remove="files.splice(i, 1)"/>
        </div>
        <div v-if="formatting && !recording" class="format-tools">
          <IconButton :label="t('chat.bold')" @click="insert('*', '*')"><Bold/></IconButton>
          <IconButton :label="t('chat.italic')" @click="insert('_', '_')"><Italic/></IconButton>
          <IconButton :label="t('chat.strike')" @click="insert('~', '~')"><Strikethrough/></IconButton>
          <IconButton :label="t('chat.code')" @click="insert(String.fromCharCode(96),String.fromCharCode(96))"><Code/></IconButton>
          <IconButton :label="t('chat.codeBlock')" @click="insert(fence + '\n', '\n' + fence)"><CodeXml/></IconButton>
          <IconButton :label="t('chat.bulletList')" @click="list(false)"><List/></IconButton>
          <IconButton :label="t('chat.numberList')" @click="list(true)"><ListOrdered/></IconButton>
          <IconButton :label="t('chat.insertTimestamp')" @click="dateSelection = { from: input?.selectionStart ?? 0, to: input?.selectionEnd ?? 0 }"><CalendarClock/></IconButton>
          <IconButton v-if="ws.server.shareLocation && !room?.encrypted && !room?.federated" :label="t('chat.location')"
            :disabled="!ws.online || busy" @click="location = true"><MapPin/></IconButton>
          <IconButton :label="t('chat.insertLink')" @click="editLink"><Link/></IconButton>
          <IconButton :label="t('common.quote')" @click="insert('> ')"><Quote/></IconButton>
          <IconButton :label="t('chat.mention')" @click="insert('@')"><AtSign/></IconButton>
        </div>
        <video v-if="camera" class="camera" :srcObject="camera" :aria-label="t('chat.cameraPreview')" muted autoplay playsinline/>
        <div v-if="recording" class="record flex">
          <IconButton class="danger" :label="t('chat.discardRecording')" @click="endRecord(true)"><Trash2/></IconButton>
          <span class="recording-dot"/>
          <span class="grow">{{ starting ? t('chat.startingRecording') : t('chat.recording', { time }) }}</span>
          <IconButton class="send" primary :disabled="starting" :label="t('chat.stopRecording')" @click="endRecord()">
            <Spinner v-if="starting"/><Square v-else fill="currentColor"/>
          </IconButton>
        </div>
        <div v-else class="editor">
          <FilePicker v-if="uploads" ref="picker" multiple @pick="addFiles"/>
          <IconButton v-if="uploads" :label="t('chat.attach')" :disabled="busy || fileMode === 'blocked' || modeChanged" @click="picker?.open()"><Paperclip class="lg"/></IconButton>
          <TextArea ref="editor" v-model="text" embedded :rows="1" :label="thread ? t('chat.threadReply') : t('chat.message')" :placeholder="placeholder"
            aria-autocomplete="list" :aria-controls="possible.length ? suggestionId : undefined"
            :aria-activedescendant="possible[activeSuggestion] ? suggestionId + '-' + activeSuggestion : undefined"
            :disabled="busy" @input="changed" @paste="paste" @keydown="keydown" />
          <IconButton class="format-button" :aria-pressed="formatting" :label="t('chat.formatting')" @click="formatting = !formatting"><LetterText class="lg"/></IconButton>
          <EmojiMenu :ws="ws" mode="insert" @pick="insert"/>
          <template v-if="!ready">
            <IconButton v-if="video" :label="t('chat.recordVideo')" :disabled="busy || fileMode === 'blocked'" @click="record(true)"><Video class="lg"/></IconButton>
            <IconButton v-if="audio" class="mic" :label="t('chat.record')" :disabled="busy || fileMode === 'blocked'" @click="record()"><Mic class="lg"/></IconButton>
          </template>
          <IconButton v-else class="send" primary :label="t('common.send')" :disabled="busy || modeChanged" @click="submit()"><Spinner v-if="busy"/><SendHorizontal v-else/></IconButton>
        </div>
      </div>
      <InsertTimestamp v-if="dateSelection" @close="dateSelection = undefined" @insert="stamp"/>
      <ShareLocation v-if="location" :ws="ws" :thread="thread" @close="location = false" @sent="location = false; emit('sent')"/>
      <DialogFrame v-if="asFile" :title="t('chat.sendTextFile')" @close="asFile = false">
        <p>{{ t('chat.sendTextDetail', { limit: ws.server.maxMessage }) }}</p>
        <FormActions :disabled="!!disabled || modeChanged" :busy="busy" @cancel="asFile = false" @confirm="submit('file')">{{ t('chat.sendTextFile') }}</FormActions>
      </DialogFrame>
      <DialogFrame v-if="link" :title="t('chat.insertLink')" @close="link = undefined">
        <form class="stack" @submit.prevent="addLink">
          <TextField v-model="link.url" :label="t('chat.linkAddress')" data-focus placeholder="https://" inputmode="url"
            :hint="link.url && !href ? t('chat.linkInvalid') : ''"/>
          <TextField v-model="link.caption" :label="t('chat.linkText')" maxlength="256" :hint="invalidCaption ? t('chat.linkCaptionInvalid') : ''"/>
          <FormActions submit :disabled="!href || invalidCaption" @cancel="link = undefined">{{ t('chat.insert') }}</FormActions>
        </form>
      </DialogFrame>
      <div v-if="files.length" class="help attached"><Check class="sm"/> {{ t('chat.ready') }}</div>
    </template>
    <ComposerActivity :people="participants"/>
  </div>
</template>

<style scoped>
.quotes { max-height: min(25dvh, 156px); }
.command-preview { overflow-wrap: anywhere; max-height: 36dvh; overflow: auto; white-space: pre-wrap; }
.quoted { padding: var(--space-6) var(--space-10); gap: var(--space-8); color: var(--secondary);
  font-size: var(--text-small); border-left: 3px solid var(--accent-line); background: var(--fill); }
.composer { position: relative; margin: 0 var(--gutter);
  padding: var(--space-8) 0 calc(var(--space-24) + var(--safe-bottom)); flex: none; }
.readonly { text-align: center; }
.file-policy { margin-bottom: var(--space-8); padding: var(--space-8) var(--space-12); font-size: var(--text-caption);
  line-height: var(--line-helper); }
.write { background: var(--canvas); transition: var(--control-transition); border: 1px solid var(--field-edge); border-radius: var(--radius-surface);
  box-shadow: var(--shadow-floating); }
.write:focus-within { border-color: var(--accent-text); box-shadow: var(--focus-ring); }
.editor,.record { padding: var(--space-10) var(--space-12); display: flex; align-items: flex-end; gap: var(--space-2); }
.editor textarea { flex: 1; align-self: center; }
.editor :deep(.icon) { height: var(--editor-control); }
.editor :deep(.send) { margin-left: var(--space-6); }
.nested .editor { flex-wrap: wrap; }
.nested .editor textarea { width: 100%; flex-basis: 100%; order: -1; }
.nested .editor button:last-child { margin-left: auto; }
.record { align-items: center; gap: var(--space-8); color: var(--secondary); font-size: var(--text-small); }
.camera { display: block; margin-inline: auto; max-width: 100%; max-height: min(28dvh, 240px);
  border-radius: var(--radius-control); transform: scaleX(-1); }
.recording-dot { width: 10px; height: 10px; border-radius: var(--radius-circle); background: var(--danger); }
.format-tools,.selected { border-bottom: var(--border-line); padding: var(--space-6) var(--space-10); display: flex;
  align-items: center; flex-wrap: wrap; gap: var(--space-4); }
.selected { padding: var(--space-10); max-height: 108px; }
.typing { font-size: var(--text-caption); color: var(--secondary); margin-bottom: var(--space-6); }
.mentions { position: absolute; max-height: 36dvh; overflow-y: auto; bottom: 100%; width: min(345px, 100%); z-index: 4; }
.mentions button { display: flex; width: 100%; padding: var(--space-10); text-align: left; justify-content: flex-start;
  font-size: var(--text-small); }
.mentions button:hover,.mentions button.active { background: var(--hover); }
.mirror { font-size: var(--text-caption); align-items: center; margin-bottom: var(--space-8); }
.attached { display: flex; gap: var(--space-6); align-items: center; margin-top: var(--space-6);
  font-size: var(--text-caption); }
@media (max-width: 760px) {
  .composer { margin: 0 var(--space-10); padding-top: var(--space-6); }
  .editor { padding: var(--space-6); gap: 0; }
  .editor :deep(.icon) { width: var(--control-sm); }
}
@media (max-width: 440px) {
  .editor { flex-wrap: wrap; }
  .editor textarea { width: 100%; flex-basis: 100%; order: -1; }
  .editor button:last-child { margin-left: auto; }
}
</style>
