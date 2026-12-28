<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import {
  AtSign, Bold, Check, Code, Italic, LetterText, Mic, Paperclip, Quote,
  SendHorizontal, Square, Strikethrough, Trash2, X,
} from '@lucide/vue'
import type { Workspace } from '../app/workspace'
import { app } from '../app/store'
import { attachmentMode, canWrite, draftKey } from '../domain/history'
import type { Message, User } from '../domain/model'
import { outgoingFilename } from '../domain/outbox'
import CheckField from './CheckField.vue'
import EmojiMenu from './EmojiMenu.vue'
import FileSummary from './FileSummary.vue'
import IconButton from './IconButton.vue'
import MentionHint from './MentionHint.vue'
import Notice from './Notice.vue'
import Spinner from './Spinner.vue'

const props = defineProps<{ ws: Workspace; thread?: string }>()
const emit = defineEmits<{ sent: []; editLast: [] }>()
const initial = props.ws.draft(props.thread)
const text = ref(initial?.text ?? '')
const mirror = ref(initial?.mirror ?? props.ws.mirror())
const files = ref<File[]>([])
const formatting = ref(false)
const busy = ref(false)
const input = ref<HTMLTextAreaElement>()
const picker = ref<HTMLInputElement>()
const recording = ref(false)
const seconds = ref(0)
const mentions = ref<string>()
const mentionPrefix = ref('@')
const activeSuggestion = ref(-1)
const members = shallowRef<Map<string, User>>()
const loadingMembers = ref(false)
const moreMembers = ref(false)
let memberOffset = 0
let recorder: MediaRecorder | undefined
let timer: ReturnType<typeof setInterval> | undefined
let discard = false
let disposed = false
const time = computed(() => `${Math.floor(seconds.value / 60)}:${String(seconds.value % 60).padStart(2, '0')}`)
const room = computed(() => props.ws.room)
const fileMode = computed(() => attachmentMode(!!room.value?.encrypted, props.ws.server.encryption))
const selectedMode = ref(fileMode.value)
const modeChanged = computed(() => files.value.length > 0 && selectedMode.value !== fileMode.value)
const disabled = computed(() => room.value ? canWrite(room.value, props.ws.server.readOnly) : '')
const placeholder = computed(() => {
  if (props.thread) return 'Ответить в треде'
  const r = room.value
  return r?.type === 'd' ? 'Написать сообщение' : 'Написать в #' + r?.title
})
const typing = computed(() => props.ws.state.typing.get(draftKey(props.ws.state.current, props.thread))?.join(', '))
const ready = computed(() => text.value.trim() || files.value.length)
const possible = computed(() => {
  const pattern = mentions.value?.toLowerCase()
  if (pattern === undefined) return []
  if (mentionPrefix.value === '#') {
    return props.ws.state.rooms.filter(r => r.type === 'c' && (r.name.toLowerCase().includes(pattern)
      || r.title.toLowerCase().includes(pattern))).slice(0, 5).map(r => ({ id: r.id, name: r.title, username: r.name }))
  }
  const people = [...(members.value ?? props.ws.state.profiles).values()]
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
  if (!current || current.type === 'd' || !props.ws.online || loadingMembers.value || !next && members.value) return
  loadingMembers.value = true
  try {
    // Never use an E2EE draft as a remote search query.
    const result = await props.ws.client.members(current, memberOffset)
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
  props.ws.updateDraft({ text: text.value, mirror: props.thread ? mirror.value : undefined }, props.thread)
  const before = text.value.slice(0, input.value?.selectionStart ?? 0)
  const match = before.match(/(?:^|[\s>])([@#])([\p{Letter}\p{Number}_.-]*)$/u)
  mentionPrefix.value = match?.[1] ?? '@'
  mentions.value = match?.[2]
  activeSuggestion.value = -1
  if (mentions.value !== undefined && mentionPrefix.value === '@') void suggestMembers()
  resize()
}
async function insert(prefix: string, suffix = '', replacing = 0) {
  const field = input.value
  if (!field || busy.value) return
  const from = Math.max(0, field.selectionStart - replacing)
  const to = field.selectionEnd
  const selected = replacing ? '' : text.value.slice(from, to)
  text.value = text.value.slice(0, from) + prefix + selected + suffix + text.value.slice(to)
  await nextTick()
  field.focus()
  const position = from + prefix.length + selected.length
  field.setSelectionRange(position, position)
  changed()
}
function quote(message: Message) {
  void insert('> ' + message.author.name + ' — ' + message.text.replace(/\s+/g, ' ').slice(0, 400) + '\n')
}
function addFiles(incoming: File[], mode = fileMode.value) {
  if (disabled.value || busy.value || !incoming.length) return
  if (mode === 'blocked') { app.notice('Вложения в этой комнате недоступны.'); return }
  if (!files.value.length) selectedMode.value = mode
  files.value.push(...incoming)
  input.value?.focus()
}
function selectFiles(event: Event) {
  const el = event.target as HTMLInputElement
  addFiles(Array.from(el.files ?? []))
  el.value = ''
}
function paste(event: ClipboardEvent) {
  const items = Array.from(event.clipboardData?.files ?? [])
  if (items.length) { event.preventDefault(); addFiles(items) }
}
async function submit() {
  if (busy.value || !ready.value || disabled.value || recording.value || modeChanged.value) return
  busy.value = true
  const value = text.value
  await props.ws.run(async () => {
    await props.ws.send(value, [...files.value], props.thread, mirror.value)
    text.value = ''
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
  if (possible.value.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault()
    const size = possible.value.length
    activeSuggestion.value = event.key === 'ArrowDown' ? (activeSuggestion.value + 1) % size
      : (activeSuggestion.value < 0 ? size - 1 : (activeSuggestion.value + size - 1) % size)
    return
  }
  const selected = possible.value[Math.max(0, activeSuggestion.value)]
  if (selected && (event.key === 'Tab' || event.key === 'Enter' && activeSuggestion.value >= 0)) {
    event.preventDefault()
    mention(selected.username)
    return
  }
  if (event.key === 'ArrowUp' && !text.value && !props.thread) { event.preventDefault(); emit('editLast'); return }
  if ((event.ctrlKey || event.metaKey) && (event.key === 'b' || event.key === 'i')) {
    event.preventDefault()
    const symbol = event.key === 'b' ? '*' : '_'
    void insert(symbol, symbol)
  }
  if (event.key === 'Enter' && !event.shiftKey && (app.preferences.enterToSend || event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    void submit()
  }
}
function mention(name: string) { void insert(mentionPrefix.value + name + ' ', '', (mentions.value?.length ?? 0) + 1) }

function endRecord(cancel = false) {
  discard = cancel
  recording.value = false
  clearInterval(timer)
  if (recorder?.state === 'recording') recorder.stop()
  recorder?.stream.getTracks().forEach(track => track.stop())
}
async function record() {
  const mode = fileMode.value
  if (busy.value || recording.value || mode === 'blocked') return
  busy.value = true
  let stream: MediaStream | undefined
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    if (disposed) { stream.getTracks().forEach(track => track.stop()); return }
    const chunks: Blob[] = []
    const audio = new MediaRecorder(stream)
    recorder = audio
    discard = false
    audio.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
    audio.onstop = () => {
      if (discard || disposed || !chunks.length) return
      const type = (audio.mimeType || chunks[0]?.type || 'audio/webm').split(';')[0]!
      const ext = type.includes('mp4') ? 'm4a' : type.split('/')[1] || 'webm'
      addFiles([new File(chunks, `Аудио-${Date.now()}.${ext}`, { type })], mode)
    }
    audio.onerror = () => { endRecord(true); app.notice('Не удалось записать звук.') }
    audio.start(1000)
    seconds.value = 0
    recording.value = true
    timer = setInterval(() => { seconds.value++ }, 1000)
  } catch {
    stream?.getTracks().forEach(track => track.stop())
    app.notice('Для записи разрешите доступ к микрофону в настройках устройства.')
  } finally { busy.value = false }
}
onMounted(resize)
onBeforeUnmount(() => { disposed = true; endRecord(true) })
defineExpose({ quote, addFiles, focus: () => input.value?.focus() })
</script>

<template>
  <div class="composer" :class="{ nested: thread }">
    <Notice v-if="modeChanged" role="alert" tone="warning" class="file-policy">Режим шифрования изменился. Уберите файлы и прикрепите их заново.</Notice>
    <Notice v-else-if="room?.encrypted && fileMode === 'plain'" role="status" tone="warning" class="file-policy">
      Сервер отключил шифрование файлов и голосовых сообщений. Текст отправляется отдельно с шифрованием.
    </Notice>
    <Notice v-else-if="fileMode === 'blocked'" role="status" tone="warning" class="file-policy">
      Сервер отключил шифрование файлов и запретил открытые вложения.
    </Notice>
    <Notice v-if="disabled" class="readonly">{{ disabled }}</Notice>
    <template v-else>
      <div v-if="typing" class="typing">{{ typing }} {{ typing.includes(',') ? 'печатают' : 'печатает' }}…</div>
      <div v-if="possible.length || offerMore" class="mentions popover">
        <button v-for="(person, index) in possible" :key="person.id" :class="{ active: index === activeSuggestion }" @click="mention(person.username)">
          <b class="clip">{{ person.name }}</b><span class="muted clip">{{ mentionPrefix }}{{ person.username }}</span>
        </button>
        <button v-if="offerMore" class="link" :disabled="loadingMembers" @mousedown.prevent @click="suggestMembers(true)">
          <Spinner v-if="loadingMembers" class="sm"/> Загрузить ещё участников
        </button>
      </div>
      <MentionHint v-if="room?.encrypted" :text="text" :policy="ws.server.encryption" />
      <div v-if="thread && files.length" class="typing">Вложения будут видны только в треде.</div>
      <CheckField v-if="thread && (!files.length || text.trim())" v-model="mirror" class="mirror" @change="changed">
        {{ files.length ? 'Также отправить текст в комнату' : 'Также отправить в комнату' }}
      </CheckField>
      <div class="write">
        <div v-if="files.length" class="selected scroll">
          <FileSummary v-for="(file, i) of files" :key="i" class="selected-file" :name="outgoingFilename(file)" :size="file.size">
            <IconButton label="Убрать файл" :disabled="busy" @click="files.splice(i, 1)"><X class="sm"/></IconButton>
          </FileSummary>
        </div>
        <div v-if="formatting" class="format-tools">
          <IconButton label="Жирный" @click="insert('*', '*')"><Bold/></IconButton>
          <IconButton label="Курсив" @click="insert('_', '_')"><Italic/></IconButton>
          <IconButton label="Зачёркнутый" @click="insert('~', '~')"><Strikethrough/></IconButton>
          <IconButton label="Код" @click="insert(String.fromCharCode(96),String.fromCharCode(96))"><Code/></IconButton>
          <IconButton label="Цитата" @click="insert('> ')"><Quote/></IconButton>
          <IconButton label="Упомянуть" @click="insert('@')"><AtSign/></IconButton>
        </div>
        <div v-if="recording" class="record flex">
          <IconButton class="danger" label="Удалить запись" @click="endRecord(true)"><Trash2/></IconButton>
          <span class="recording-dot"/><span class="grow">Идёт запись · {{ time }}</span>
          <IconButton class="send" label="Завершить запись" @click="endRecord()"><Square fill="currentColor"/></IconButton>
        </div>
        <div v-else class="editor">
          <input ref="picker" hidden type="file" multiple @change="selectFiles" />
          <IconButton label="Прикрепить файл" :disabled="busy || fileMode === 'blocked' || modeChanged" @click="picker?.click()"><Paperclip class="lg"/></IconButton>
          <textarea ref="input" v-model="text" rows="1" :aria-label="thread ? 'Ответ в треде' : 'Сообщение'" :placeholder="placeholder"
            :disabled="busy" @input="changed" @paste="paste" @keydown="keydown" />
          <IconButton class="format-button" :aria-pressed="formatting" label="Форматирование" @click="formatting = !formatting"><LetterText class="lg"/></IconButton>
          <EmojiMenu mode="insert" @pick="insert"/>
          <IconButton v-if="!ready" class="mic" label="Записать голосовое сообщение" :disabled="busy || fileMode === 'blocked'" @click="record"><Mic class="lg"/></IconButton>
          <IconButton v-else class="send" label="Отправить" :disabled="busy || modeChanged" @click="submit"><Spinner v-if="busy"/><SendHorizontal v-else/></IconButton>
        </div>
      </div>
      <div v-if="files.length" class="help attached"><Check class="sm"/> Файлы подготовлены. Нажмите «Отправить».</div>
    </template>
  </div>
</template>

<style scoped>
.composer { position: relative; margin: 0 var(--gutter);
  padding: var(--space-8) 0 calc(var(--space-24) + var(--safe-bottom)); flex: none; }
.readonly { text-align: center; }
.file-policy { margin-bottom: var(--space-8); padding: var(--space-8) var(--space-12); font-size: var(--text-caption);
  line-height: 1.45; }
.write { background: var(--canvas); border: var(--border-control); border-radius: var(--radius-surface);
  box-shadow: var(--shadow-floating); }
.write:focus-within { border-color: var(--accent-line); box-shadow: var(--focus-ring); }
.editor,.record { padding: var(--space-10) var(--space-12); display: flex; align-items: flex-end; gap: var(--space-2); }
.editor textarea { padding: 7px var(--space-8); flex: 1; align-self: center; min-height: var(--editor-control);
  line-height: 22px; font-size: var(--text-message); outline: none; overflow-y: auto; }
.editor .icon { height: var(--editor-control); }
.icon.send { border-radius: var(--radius-control); background: var(--accent); color: var(--on-solid);
  height: var(--editor-control); width: var(--editor-control); margin-left: var(--space-6); }
.icon.send:hover:not(:disabled) { background: var(--accent-strong); color: var(--on-solid); }
.nested .editor { flex-wrap: wrap; }
.nested .editor textarea { width: 100%; flex-basis: 100%; order: -1; }
.nested .editor button:last-child { margin-left: auto; }
.record { align-items: center; gap: var(--space-8); color: var(--secondary); font-size: var(--text-small); }
.recording-dot { width: 10px; height: 10px; border-radius: var(--radius-circle); background: var(--danger); }
.format-tools,.selected { border-bottom: var(--border-line); padding: var(--space-6) var(--space-10); display: flex;
  align-items: center; flex-wrap: wrap; gap: var(--space-4); }
.selected { padding: var(--space-10); max-height: 108px; }
.selected-file { background: var(--fill); font-size: var(--text-caption); border-radius: var(--radius-control);
  padding: var(--space-4) var(--space-4) var(--space-4) var(--space-10); }
.selected-file .icon { height: 22px; width: 22px; }
.typing { font-size: var(--text-caption); color: var(--secondary); margin-bottom: var(--space-6); }
.mentions { position: absolute; bottom: 100%; width: min(345px, 100%); z-index: 4; }
.mentions button { display: flex; width: 100%; padding: var(--space-10); text-align: left; justify-content: flex-start;
  font-size: var(--text-small); }
.mentions button:hover,.mentions button.active { background: var(--hover); }
.mirror { font-size: var(--text-caption); align-items: center; margin-bottom: var(--space-8); }
.mirror :deep(input) { margin-top: 0; }
.attached { display: flex; gap: var(--space-6); align-items: center; margin-top: var(--space-6);
  font-size: var(--text-caption); }
@media (max-width: 760px) {
  .composer { margin: 0 var(--space-10); padding-block: var(--space-6) calc(var(--space-10) + var(--safe-bottom)); }
  .editor { padding: var(--space-6); gap: 0; }
  .editor textarea { padding-inline: var(--space-4); font-size: var(--text-large); }
  .editor .icon { width: var(--control-sm); }
}
@media (max-width: 400px) { .format-button { display: none; } }
</style>
