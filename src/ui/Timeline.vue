<script lang="ts">
const positions = new WeakMap<Workspace, Map<string, { mid: string; top: number }>>()
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowDown, CloudOff, Hash, LoaderCircle, LockKeyhole, RefreshCw, UploadCloud } from '@lucide/vue'
import type { Message } from '../domain/model'
import { draftKey, inTimeline } from '../domain/history'
import { threadCount } from '../domain/threads'
import type { Workspace } from '../app/workspace'
import { app } from '../app/store'
import { dayLabel, sameDay } from './format'
import Composer from './Composer.vue'
import MessageRow from './MessageRow.vue'
import QueueItem from './QueueItem.vue'

const props = defineProps<{ ws: Workspace; thread?: string }>()
const scroller = ref<HTMLElement>()
const body = ref<HTMLElement>()
const composer = ref<InstanceType<typeof Composer>>()
const rows = new Map<string, InstanceType<typeof MessageRow>>()
const bottom = ref(true)
const dragging = ref(false)
const focused = ref('')
const { ws, thread } = props
const rid = ws.state.current
const room = computed(() => ws.findRoom(rid))
const locked = computed(() => room.value?.encrypted && room.value.keyState !== 'ready')
const area = draftKey(rid, thread)
const positionsForAccount = positions.get(ws) ?? new Map<string, { mid: string; top: number }>()
positions.set(ws, positionsForAccount)
const messages = computed(() => ws.feeds.get(rid).filter(m => thread ? m.thread === thread : inTimeline(m)))
const visible = ref(100)
const rendered = computed(() => messages.value.slice(-visible.value))
const pending = computed(() => ws.state.queue.filter(item => item.rid === rid && (thread ? item.thread === thread : !item.thread || item.mirror)))
const loading = computed(() => thread ? ws.state.threadLoading : ws.feeds.loading.has(rid))
const localMore = computed(() => messages.value.length > visible.value)
const more = computed(() => localMore.value || ws.online && (thread ? ws.state.threadMore : ws.feeds.sync.get(rid)?.more))
const unseen = ref(thread && room.value ? threadCount(room.value, thread)?.since ?? 0 : room.value?.unread && room.value.lastRead ? room.value.lastRead : 0)
const firstUnread = computed(() => unseen.value && messages.value.find(m => m.time > unseen.value && m.author.id !== ws.user.id)?.id)
let observer: ResizeObserver | undefined
let initialized = false
let scrolling = false
let userMoved = false
let flashTimer: ReturnType<typeof setTimeout> | undefined
let reader: ReturnType<typeof setTimeout> | undefined

function bindRow(message: Message, component: unknown) {
  if (component) rows.set(message.id, component as InstanceType<typeof MessageRow>)
  else rows.delete(message.id)
}
function grouped(message: Message, previous?: Message) {
  return previous && previous.author.id === message.author.id && !message.system && !previous.system &&
    message.id !== firstUnread.value && message.time - previous.time < 240000 && sameDay(message.time, previous.time)
    && !message.pinned && !message.starred && message.thread === previous.thread
}
function dateChanged(message: Message, i: number) {
  const previous = rendered.value[i - 1]
  return !previous || !sameDay(previous.time, message.time)
}

function markRead() {
  clearTimeout(reader)
  reader = setTimeout(() => {
    const current = room.value
    if (!current || app.active !== ws || ws.state.current !== rid || document.hidden || !document.hasFocus()
      || !bottom.value || !initialized || loading.value || !ws.online || app.ui.dialog || locked.value
      || app.ui.compact && (!app.ui.mobileRoom || !thread && ws.state.panel) || !messages.value.length) return
    if (thread) { void ws.readThread(thread); return }
    if (current.unread || current.alert || current.mentions) void ws.read(current, true)
  }, 450)
}

function atEnd() {
  const el = scroller.value
  return !!el && el.scrollHeight - el.scrollTop - el.clientHeight < 72
}
function remember() {
  const el = scroller.value
  if (!el || !initialized || scrolling || !userMoved) return
  bottom.value = atEnd()
  if (bottom.value) {
    positionsForAccount.delete(area)
    markRead()
    return
  }
  const top = el.getBoundingClientRect().top
  const first = [...el.querySelectorAll<HTMLElement>('[data-mid]')].find(row => row.getBoundingClientRect().bottom >= top)
  if (first?.dataset.mid) positionsForAccount.set(area, { mid: first.dataset.mid, top: first.getBoundingClientRect().top - top })
}

function toBottom() {
  const el = scroller.value
  if (el) el.scrollTop = el.scrollHeight
  positionsForAccount.delete(area)
  bottom.value = true
  userMoved = false
  markRead()
}
function restore() {
  const el = scroller.value
  const saved = positionsForAccount.get(area)
  if (!el || scrolling) return
  if (saved) {
    const target = rows.get(saved.mid)?.$el as HTMLElement | undefined
    if (target) {
      el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - saved.top
      bottom.value = false
      return
    }
    if (!rendered.value.length) return
  }
  if (bottom.value) toBottom()
}
async function older() {
  if (loading.value || !scroller.value || !room.value) return
  const el = scroller.value
  const before = el.scrollHeight
  const y = el.scrollTop
  scrolling = true
  if (localMore.value) visible.value += 70
  else {
    visible.value += 50
    if (thread) await ws.moreThread()
    else await ws.run(() => ws.feeds.older(room.value!))
  }
  await nextTick()
  el.scrollTop = y + el.scrollHeight - before
  scrolling = false
  remember()
}
async function showMessage(id: string) {
  if (!thread && ws.state.thread) return
  const pos = messages.value.findIndex(m => m.id === id)
  if (pos < 0) return
  visible.value = Math.max(visible.value, messages.value.length - pos + 15)
  await nextTick()
  const target = rows.get(id)?.$el as HTMLElement | undefined
  if (!target) return
  target.scrollIntoView({ block: 'center' })
  userMoved = true
  focused.value = id
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => { focused.value = '' }, 2000)
  ws.state.jumpTo = ''
  remember()
}

function editLast() {
  const last = messages.value.findLast(m => m.author.id === ws.user.id && m.text && !m.system && (!m.encrypted || m.unlocked && !m.attachments.length))
  if (ws.online && last) void rows.get(last.id)?.edit()
}
function drop(event: DragEvent) {
  dragging.value = false
  composer.value?.addFiles(Array.from(event.dataTransfer?.files ?? []))
}
function quote(message: Message) { composer.value?.quote(message) }

watch(() => [messages.value.at(-1)?.id, pending.value.length, loading.value, ws.state.connection], async () => {
  await nextTick()
  if (ws.state.jumpTo) await showMessage(ws.state.jumpTo)
  else restore()
  markRead()
})
watch(() => ws.state.jumpTo, id => { if (id) void showMessage(id) })
watch(() => room.value?.unread, (next, prev) => { if ((next ?? 0) > (prev ?? 0) && document.hasFocus()) markRead() })
watch(() => [app.ui.dialog, ws.state.panel, thread && room.value?.threadUnread.includes(thread)], markRead)

onMounted(async () => {
  await nextTick()
  if (!body.value || !scroller.value) return
  const saved = positionsForAccount.get(area)
  if (saved) {
    userMoved = true
    const pos = messages.value.findIndex(m => m.id === saved.mid)
    if (pos >= 0) visible.value = Math.max(visible.value, messages.value.length - pos + 15)
    await nextTick()
  }
  initialized = true
  observer = new ResizeObserver(restore)
  if (body.value) observer.observe(body.value)
  if (scroller.value) observer.observe(scroller.value)
  if (ws.state.jumpTo) await showMessage(ws.state.jumpTo)
  else restore()
  window.addEventListener('focus', markRead)
  document.addEventListener('visibilitychange', markRead)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  clearTimeout(reader)
  clearTimeout(flashTimer)
  window.removeEventListener('focus', markRead)
  document.removeEventListener('visibilitychange', markRead)
})
defineExpose({ quote, focus: () => composer.value?.focus() })
</script>

<template>
  <div class="conversation" :class="{ thread, dragging }" @dragover.prevent="dragging = true" @dragleave.self="dragging = false" @drop.prevent="drop">
    <div v-if="dragging" class="drop" @dragleave="dragging = false"><UploadCloud class="lg"/> Отпустите файлы, чтобы прикрепить</div>
    <div v-if="!ws.online && !ws.state.busy" class="banner">
      <CloudOff class="sm"/> Нет связи. Доступна локальная копия.
      <button class="link" @click="ws.reconnect()">Повторить</button>
    </div>
    <div v-else-if="ws.feeds.stale.has(rid)" class="banner">История не сверена <button class="link" @click="ws.feeds.refresh(rid)"><RefreshCw class="sm"/> Обновить</button></div>
    <div class="timeline-wrap grow">
      <div ref="scroller" class="timeline scroll" role="log" :aria-label="thread ? 'Ответы' : 'Лента сообщений'" @scroll.passive="remember"
        @wheel.passive="userMoved = true" @pointerdown="userMoved = true" @touchstart.passive="userMoved = true" @keydown="userMoved = true">
        <div ref="body" class="messages">
          <template v-if="thread && ws.root">
            <MessageRow :ws="ws" :message="ws.root" root @quote="quote"/>
            <div class="separator thread-split">{{ rendered.length ? 'Ответы · ' + dayLabel(rendered[0]!.time) : 'Ответы' }}</div>
          </template>
          <div v-if="loading && !rendered.length || more && !locked" class="history-control">
            <button v-if="more" class="link" :disabled="loading" @click="older"><LoaderCircle v-if="loading" class="spinner sm"/> Загрузить предыдущие</button>
            <LoaderCircle v-else class="spinner" />
          </div>
          <div v-if="!rendered.length && !loading && (!pending.length || locked)" class="empty">
            <div v-if="!thread" class="pictogram"><LockKeyhole v-if="room?.encrypted"/><Hash v-else/></div>
            <template v-if="locked">
              <h3>Зашифрованная комната</h3>
              <p v-if="room?.keyState === 'waiting'">Нужен ключ этой комнаты.</p>
              <p v-else>Чтобы прочитать сообщения, откройте ключи аккаунта.</p>
              <button v-if="ws.client.encryption" class="btn primary" :disabled="!ws.online" @click="app.dialog('encryption')">
                {{ room?.keyState === 'waiting' ? 'Ключ комнаты' : 'Открыть ключи' }}
              </button>
            </template>
            <template v-else-if="!ws.online"><h3>Нет сохранённых сообщений</h3><p>История загрузится при подключении к серверу.</p></template>
            <template v-else-if="ws.feeds.stale.has(rid)"><h3>Не удалось загрузить историю</h3></template>
            <template v-else>
              <h3>{{ thread ? 'Начните обсуждение' : 'Здесь ещё нет сообщений' }}</h3>
              <p v-if="!thread && !room?.readOnly">Напишите первым.</p>
              <button v-if="!thread" class="link" @click="ws.feeds.refresh(rid)">Обновить</button>
            </template>
          </div>
          <template v-for="(message, index) in rendered" :key="message.id">
            <div v-if="dateChanged(message, index) && (!thread || index > 0)" class="separator">{{ dayLabel(message.time) }}</div>
            <div v-if="firstUnread === message.id" class="separator unread">Новые сообщения</div>
            <MessageRow :ref="component => bindRow(message, component)" :ws="ws" :message="message" :thread="!!thread"
              :grouped="grouped(message, rendered[index - 1])" :class="{ focused: message.id === focused }" @quote="quote"/>
          </template>
          <QueueItem v-for="post of pending" :key="post.id" :ws="ws" :post="post"/>
        </div>
      </div>
      <button v-if="!bottom" class="down icon" aria-label="К последним сообщениям" @click="toBottom"><ArrowDown/></button>
    </div>
    <Composer ref="composer" :ws="ws" :thread="thread" @sent="nextTick(toBottom)" @edit-last="editLast" />
  </div>
</template>

<style scoped>
.conversation,.timeline-wrap,.timeline,.messages { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.conversation { height: 100%; flex: 1; position: relative; }
.timeline-wrap { position: relative; }
.timeline { flex: 1; overflow-anchor: none; }
.messages { min-height: 100%; flex-shrink: 0; padding: 9px 0 6px; }
.history-control { display: flex; justify-content: center; padding: 5px 0; color: var(--secondary); font-size: 12px; }
.separator { display: flex; align-items: center; gap: 14px; padding: 12px var(--gutter) 3px; min-height: 29px; font-size: 12px; color: var(--secondary); font-weight: 525; }
.separator::before,.separator::after { content: ''; height: 1px; min-width: 0; flex: 1; background: var(--line); }
.separator.unread { color: var(--accent-text); }
.unread::before,.unread::after { background: var(--accent-line); }
.banner { font-size: 12px; display: flex; padding: 8px 13px; align-items: center; justify-content: center; gap: 8px; background: var(--warn-bg); color: var(--warn); flex-wrap: wrap; }
.down { z-index: 3; position: absolute; right: var(--gutter); bottom: 8px; background: var(--canvas); border: 1px solid var(--line); box-shadow: var(--shadow);
  color: var(--accent-text); width: 39px; height: 39px; border-radius: 50%; }
.drop { position: absolute; z-index: 6; inset: 10px; background: color-mix(in srgb,var(--accent-bg) 92%, transparent); display: flex; align-items: center;
  justify-content: center; gap: 10px; color: var(--accent-text); border: 2px dashed var(--accent-line); border-radius: 12px; }
.drop svg { pointer-events: none; }
.thread { --gutter: 17px; }
.thread :deep(.message) { font-size: 14px; gap: 10px; }
.thread :deep(.message .author),.thread :deep(.message .author .avatar) { width: 32px; height: 32px; flex-basis: 32px; }
.thread :deep(.editor) { flex-wrap: wrap; }
.thread :deep(.editor textarea) { width: 100%; flex-basis: 100%; order: -1; }
.thread :deep(.editor button:last-child) { margin-left: auto; }
</style>
