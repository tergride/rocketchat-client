<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ArrowDown, ArrowUp, CloudOff, Hash, LockKeyhole, RefreshCw, UploadCloud } from '@lucide/vue'
import type { Message } from '../domain/model'
import { inTimeline } from '../domain/history'
import { threadCount } from '../domain/threads'
import type { Workspace } from '../app/workspace'
import { app } from '../app/store'
import { dayLabel, sameDay } from './format'
import ActionButton from './ActionButton.vue'
import Composer from './Composer.vue'
import IconButton from './IconButton.vue'
import MessageRow from './MessageRow.vue'
import QueueItem from './QueueItem.vue'
import Spinner from './Spinner.vue'
import TextDivider from './TextDivider.vue'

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
const sync = computed(() => ws.feeds.sync.get(rid))
const range = shallowRef(ws.feeds.position(rid, thread)?.range)
const isolated = ref('')
const messages = computed(() => {
  const view = range.value
  const cursor = sync.value
  return ws.feeds.get(rid).filter(m => {
    if (thread ? m.thread !== thread : !inTimeline(m)) return false
    if (view) return m.time >= view.from && (!view.next || m.time <= view.to)
    if (thread) return !ws.online || !ws.state.threadMore || m.time >= ws.state.threadOldest || m.id === isolated.value
    return !ws.online || !cursor?.more || !cursor.oldest || m.time >= cursor.oldest || m.id === isolated.value
  })
})
const capacity = 130
const firstId = ref('')
const start = computed(() => {
  const pos = firstId.value ? messages.value.findIndex(message => message.id === firstId.value) : -1
  return pos >= 0 ? pos : Math.max(0, messages.value.length - capacity)
})
const rendered = computed(() => messages.value.slice(start.value, start.value + capacity))
const localNewer = computed(() => start.value + capacity < messages.value.length)
const newer = computed(() => localNewer.value || !!range.value?.next)
const pending = computed(() => ws.state.queue.filter(item => item.rid === rid && (thread ? item.thread === thread : !item.thread || item.mirror)))
const seeking = ref(false)
const loading = computed(() => seeking.value || (thread ? ws.state.threadLoading : ws.feeds.loading.has(rid)))
const localMore = computed(() => start.value > 0)
const canLoadOlder = computed(() => range.value ? !!range.value.previous : thread ? ws.state.threadMore : sync.value?.more)
const more = computed(() => localMore.value || ws.online && canLoadOlder.value)
const unreadSince = computed(() => {
  const current = room.value
  if (!current) return 0
  if (thread) return threadCount(current, thread)?.since ?? 0
  return current.unread || current.mentions || current.alert ? current.lastRead : 0
})
const unseen = ref(unreadSince.value)
const visited = ref(false)
const boundaryMissing = computed(() => {
  if (range.value?.unreadSince === unseen.value) return false
  if (range.value?.next && range.value.to <= unseen.value) return true
  const oldest = range.value?.from ?? (thread ? ws.state.threadOldest : sync.value?.oldest)
  return !!canLoadOlder.value && !!oldest && oldest > unseen.value
})
const firstUnread = computed(() => unseen.value && !boundaryMissing.value &&
  messages.value.find(m => m.time > unseen.value && !m.system && m.author.id !== ws.user.id)?.id)
const offerUnread = computed(() => !!unreadSince.value && !visited.value && !locked.value &&
  (!!firstUnread.value || boundaryMissing.value && ws.online))
let observer: ResizeObserver | undefined
let initialized = false
let scrolling = false
let userMoved = false
let recovered = ''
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
      || !bottom.value || !initialized || loading.value || !ws.online || app.ui.dialog || locked.value || scrolling
      || app.ui.compact && (!app.ui.mobileRoom || !thread && ws.state.panel) || !messages.value.length) return
    if (offerUnread.value && !userMoved) {
      const first = firstUnread.value
      const target = first && rows.get(first)?.$el as HTMLElement | undefined
      if (!target || !scroller.value || target.getBoundingClientRect().top < scroller.value.getBoundingClientRect().top) return
    }
    if (thread) { void ws.readThread(thread); return }
    if (current.unread || current.alert || current.mentions) void ws.read(current, true, 'visible')
  }, 450)
}

function atEnd() {
  const el = scroller.value
  return !!el && !newer.value && el.scrollHeight - el.scrollTop - el.clientHeight < 72
}
function firstVisible() {
  const el = scroller.value
  if (!el) return
  const top = el.getBoundingClientRect().top
  for (const row of el.querySelectorAll<HTMLElement>('[data-mid]')) {
    if (!row.dataset.mid || !rows.has(row.dataset.mid)) continue
    const rect = row.getBoundingClientRect()
    if (rect.bottom >= top) return { mid: row.dataset.mid, top: rect.top - top }
  }
}

function remember() {
  if (!scroller.value || !initialized || scrolling || seeking.value || !userMoved || thread && ws.state.threadLoading) return
  bottom.value = atEnd()
  if (bottom.value) {
    firstId.value = ''
    ws.feeds.remember(rid, thread)
    markRead()
    return
  }
  const first = firstVisible()
  if (!first) return
  if (!firstId.value && rendered.value.length === capacity) firstId.value = rendered.value[0]!.id
  ws.feeds.remember(rid, thread, { ...first, range: range.value })
}

function toBottom(explicit = false) {
  if (explicit) visited.value = true
  firstId.value = ''
  range.value = undefined
  isolated.value = ''
  ws.feeds.remember(rid, thread)
  bottom.value = true
  userMoved = false
  void nextTick(() => {
    const el = scroller.value
    if (el && bottom.value) el.scrollTop = el.scrollHeight
    markRead()
  })
}

function include(pos: number) {
  if (pos >= start.value && pos < start.value + capacity) return
  const first = Math.max(0, Math.min(pos - 40, messages.value.length - capacity))
  firstId.value = messages.value[first]?.id ?? ''
}

function scrollOffset(el: HTMLElement, anchor: { mid: string; top: number }) {
  const row = rows.get(anchor.mid)?.$el as HTMLElement | undefined
  if (row) return el.scrollTop + row.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.top
}

async function extendRange(direction: 'older' | 'newer') {
  const view = range.value
  if (!view) return false
  const query = direction === 'older' && view.previous ? { previous: view.previous }
    : direction === 'newer' && view.next ? { next: view.next } : undefined
  if (!query) return false
  const extended = await ws.run(() => ws.feeds.context(rid, query, view, thread))
  if (!extended || !scroller.value || range.value !== view) return false
  range.value = extended
  return true
}

async function recoverPosition(mid: string) {
  recovered = mid
  seeking.value = true
  try {
    const view = await ws.run(() => ws.feeds.context(rid, { aroundId: mid }, undefined, thread))
    const saved = ws.feeds.position(rid, thread)
    if (!view || !scroller.value || ws.state.jumpTo || saved?.mid !== mid) return
    range.value = view
    // A centered page can end less than one viewport below the first visible reply.
    // Load enough rows before the browser clamps scrollTop and replaces the saved offset.
    for (let page = 0; page < 3 && range.value?.next; page++) {
      await nextTick()
      const el = scroller.value
      if (!el || ws.state.jumpTo || rendered.value.length >= capacity) return
      const top = scrollOffset(el, saved)
      if (top === undefined || Math.round(top) <= el.scrollHeight - el.clientHeight) return
      if (!await extendRange('newer')) return
    }
  } finally { seeking.value = false }
}

function restore() {
  const el = scroller.value
  const saved = ws.feeds.position(rid, thread)
  if (!el || scrolling || seeking.value || thread && ws.state.threadLoading) return
  if (saved) {
    const top = scrollOffset(el, saved)
    if (top !== undefined) {
      userMoved = true
      bottom.value = false
      el.scrollTop = top
      return
    }
    const pos = messages.value.findIndex(m => m.id === saved.mid)
    if (pos >= 0) {
      include(pos)
      void nextTick(() => { if (rows.has(saved.mid)) restore() })
      return
    }
    if (loading.value || ws.state.jumpTo) return
    // Reopening a thread starts with its latest page, even if the previous visit reached much further back.
    if (thread && ws.state.threadReady && ws.state.threadMore && ws.online && recovered !== saved.mid) {
      void recoverPosition(saved.mid)
      return
    }
    if (!messages.value.length) return
    ws.feeds.remember(rid, thread)
    bottom.value = true
  }
  if (bottom.value) toBottom()
}

async function shift(direction: 'older' | 'newer') {
  if (loading.value || scrolling || !scroller.value || !room.value) return
  const el = scroller.value
  const anchor = firstVisible()
  const first = rendered.value[0]?.id
  scrolling = true
  try {
    const view = range.value
    if (view && (direction === 'older' ? !localMore.value : !localNewer.value)) {
      seeking.value = true
      if (!await extendRange(direction)) return
    } else if (direction === 'older' && !localMore.value) {
      if (thread) await ws.moreThread()
      else await ws.run(() => ws.feeds.older(room.value!))
    }
    const index = messages.value.findIndex(m => m.id === first)
    const next = Math.max(0, index + (direction === 'older' ? -60 : 60))
    firstId.value = next + capacity >= messages.value.length ? '' : messages.value[next]?.id ?? ''
    await nextTick()
    const top = anchor && scrollOffset(el, anchor)
    if (top !== undefined) el.scrollTop = top
    userMoved = true
  } finally { scrolling = false; seeking.value = false }
  remember()
}
async function reveal(id: string) {
  const pos = messages.value.findIndex(m => m.id === id)
  if (pos < 0) return false
  bottom.value = false
  include(pos)
  await nextTick()
  const target = rows.get(id)?.$el as HTMLElement | undefined
  if (!target) return false
  target.scrollIntoView({ block: 'center' })
  userMoved = true
  focused.value = id
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => { focused.value = '' }, 2000)
  return true
}

async function showMessage(id: string) {
  if (seeking.value || scrolling || !thread && ws.state.thread || !scroller.value) return
  const message = ws.feeds.get(rid).find(m => m.id === id)
  if (!message || !(thread ? message.thread === thread : inTimeline(message))) return
  seeking.value = true
  try {
    if (!messages.value.some(m => m.id === id)) {
      const view = await ws.feeds.context(rid, { aroundId: id }, undefined, thread)
      if (!scroller.value || ws.state.jumpTo !== id) return
      range.value = view
      isolated.value = view ? '' : id
    }
    await reveal(id)
  } catch (error) { ws.error(error) }
  finally {
    if (scroller.value && ws.state.jumpTo === id) ws.state.jumpTo = ''
    seeking.value = false
  }
  remember()
}

async function goToUnread() {
  if (loading.value || scrolling || !room.value) return
  seeking.value = true
  try {
    if (thread && boundaryMissing.value) range.value = undefined
    if (boundaryMissing.value && !thread) {
      const view = await ws.feeds.context(rid, { lastSeen: unseen.value })
      if (!scroller.value) return
      range.value = view
    }
    // Older servers and thread APIs have no cursor around the unread boundary.
    for (let page = 0; boundaryMissing.value && page < 5; page++) {
      if (!ws.online || !scroller.value || !room.value || ws.state.current !== rid) return
      const before = thread ? ws.state.threadOffset : sync.value
      if (thread) await ws.moreThread()
      else await ws.run(() => ws.feeds.older(room.value!))
      if (before === (thread ? ws.state.threadOffset : sync.value)) return
    }
    if (!scroller.value) return
    const id = firstUnread.value
    if (id) visited.value = await reveal(id)
    else if (boundaryMissing.value) app.notice('Загрузили часть истории. Нажмите ещё раз, чтобы продолжить.')
    else app.notice('Первое непрочитанное сообщение больше недоступно.')
  } catch (error) { ws.error(error) }
  finally { seeking.value = false }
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
watch(unreadSince, next => {
  if (next && next !== unseen.value && (!initialized || !bottom.value || !ws.online || loading.value || document.hidden || !document.hasFocus())) {
    unseen.value = next
    visited.value = false
  }
  if (next) markRead()
})
watch(() => room.value?.unread, (next, prev) => { if ((next ?? 0) > (prev ?? 0) && document.hasFocus()) markRead() })
watch(() => [app.ui.dialog, ws.state.panel, thread && room.value?.threadUnread.includes(thread)], markRead)

onMounted(async () => {
  await nextTick()
  if (!body.value || !scroller.value) return
  const saved = ws.feeds.position(rid, thread)
  if (saved) {
    const pos = messages.value.findIndex(m => m.id === saved.mid)
    if (pos >= 0) include(pos)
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
  ws.feeds.savePosition(rid)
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
    <div v-if="offerUnread" class="unread-actions">
      <button class="link" :disabled="loading" @click="goToUnread"><Spinner v-if="seeking" class="sm"/><ArrowUp v-else class="sm"/> К первому непрочитанному</button>
      <button class="link" :disabled="loading" @click="toBottom(true)">К последним</button>
    </div>
    <div class="timeline-wrap grow">
      <div ref="scroller" class="timeline scroll" role="log" :aria-label="thread ? 'Ответы' : 'Лента сообщений'" @scroll.passive="remember"
        @wheel.passive="userMoved = true" @pointerdown="userMoved = true" @touchstart.passive="userMoved = true" @keydown="userMoved = true">
        <div ref="body" class="messages">
          <template v-if="thread && ws.root">
            <MessageRow :ws="ws" :message="ws.root" root @quote="quote"/>
            <TextDivider class="separator thread-split">{{ rendered.length ? 'Ответы · ' + dayLabel(rendered[0]!.time) : 'Ответы' }}</TextDivider>
          </template>
          <div v-if="loading && !rendered.length || more && !locked" class="history-control">
            <button v-if="more" class="link" :disabled="loading" @click="shift('older')"><Spinner v-if="loading" class="sm"/> Загрузить предыдущие</button>
            <Spinner v-else label="Загрузка сообщений"/>
          </div>
          <div v-if="!rendered.length && !loading && (!pending.length || locked)" class="empty">
            <div v-if="!thread" class="pictogram"><LockKeyhole v-if="room?.encrypted"/><Hash v-else/></div>
            <template v-if="locked">
              <h3>Зашифрованная комната</h3>
              <p v-if="room?.keyState === 'waiting'">Нужен ключ этой комнаты.</p>
              <p v-else>Чтобы прочитать сообщения, откройте ключи аккаунта.</p>
              <ActionButton v-if="ws.client.encryption" variant="primary" :disabled="!ws.online" @click="app.dialog('encryption')">
                {{ room?.keyState === 'waiting' ? 'Ключ комнаты' : 'Открыть ключи' }}
              </ActionButton>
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
            <TextDivider v-if="dateChanged(message, index) && (!thread || index > 0)" class="separator">{{ dayLabel(message.time) }}</TextDivider>
            <TextDivider v-if="firstUnread === message.id" class="separator unread">Новые сообщения</TextDivider>
            <MessageRow :ref="component => bindRow(message, component)" :ws="ws" :message="message" :thread="!!thread"
              :grouped="grouped(message, rendered[index - 1])" :class="{ focused: message.id === focused }" @quote="quote"/>
          </template>
          <div v-if="localNewer || ws.online && range?.next" class="history-control">
            <button class="link" :disabled="loading" @click="shift('newer')">Показать следующие</button>
          </div>
          <QueueItem v-for="post of newer ? [] : pending" :key="post.id" :ws="ws" :post="post"/>
        </div>
      </div>
      <IconButton v-if="!bottom" class="down" label="К последним сообщениям" :disabled="seeking" @click="toBottom(true)"><ArrowDown/></IconButton>
    </div>
    <Composer ref="composer" :ws="ws" :thread="thread" @sent="nextTick(() => toBottom(true))" @edit-last="editLast" />
  </div>
</template>

<style scoped>
.conversation,.timeline-wrap,.timeline,.messages { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.conversation { height: 100%; flex: 1; position: relative; }
.timeline-wrap { position: relative; }
.timeline { flex: 1; overflow-anchor: none; }
.messages { min-height: 100%; flex-shrink: 0; padding: var(--space-8) 0 var(--space-6); }
.history-control { display: flex; justify-content: center; padding: var(--space-6) 0; color: var(--secondary);
  font-size: var(--text-caption); }
.separator { padding: var(--space-12) var(--gutter) var(--space-4); min-height: 29px;
  color: var(--secondary); font-weight: var(--weight-medium); }
.separator.unread { color: var(--accent-text); }
.unread-actions { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap;
  gap: var(--space-4) var(--space-10);
  padding: var(--space-8) var(--gutter); background: var(--accent-bg); font-size: var(--text-caption); }
.unread-actions button { min-height: 24px; }
.unread::before,.unread::after { background: var(--accent-line); }
.banner { font-size: var(--text-caption); display: flex; padding: var(--space-8) var(--space-12); align-items: center;
  justify-content: center; gap: var(--space-8); background: var(--warn-bg); color: var(--warn); flex-wrap: wrap; }
.down { z-index: 3; position: absolute; right: var(--gutter); bottom: 8px; background: var(--canvas);
  border: var(--border-line); box-shadow: var(--shadow);
  color: var(--accent-text); width: 39px; height: 39px; border-radius: var(--radius-surface); }
.drop { position: absolute; z-index: 6; inset: var(--space-10);
  background: color-mix(in srgb,var(--accent-bg) 92%, transparent); display: flex; align-items: center;
  justify-content: center; gap: var(--space-10); color: var(--accent-text); border: 2px dashed var(--accent-line);
  border-radius: var(--radius-surface); }
.drop svg { pointer-events: none; }
.thread { --gutter: var(--space-16); }
</style>
