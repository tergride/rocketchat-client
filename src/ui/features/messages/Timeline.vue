<script setup lang="ts">
import { quantity, t } from '@/i18n'
import { ActionButton, CountBadge, IconButton, Spinner, TextDivider } from '@/ui/components'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ArrowDown, ArrowUp, CloudOff, LockKeyhole, RefreshCw, UploadCloud } from '@lucide/vue'
import type { Message } from '@/domain/model'

import { hiddenEvent } from '@/domain/events'
import { threadCount } from '@/domain/threads'
import type { Workspace } from '@/app/sessions/workspace'
import { useTimelineScroll } from '@/ui/composables/useTimelineScroll'
import { useClient } from '@/ui/composables/useClient'
import { dayLabel, sameDay } from '@/ui/shared/format'
import RoomIcon from '@/ui/shared/RoomIcon.vue'
import Composer from '../composer/Composer.vue'
import MessageRow from './MessageRow.vue'
import QueueItem from './QueueItem.vue'

const app = useClient()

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
const oldest = computed(() => sync.value?.more ? sync.value.oldest : undefined)
const belongs = (m: Message) => (thread ? m.thread === thread : ws.feeds.includes(m)) &&
  !hiddenEvent(m.eventType, ws.server.hiddenEvents, room.value?.hiddenEvents)
const messages = computed(() => {
  const view = range.value
  return ws.feeds.timeline(rid).filter(m => {
    if (!belongs(m)) return false
    if (view) return m.time >= view.from && (!view.next || m.time <= view.to)
    if (thread) return !ws.online || !ws.state.threadMore || m.time >= ws.state.threadOldest || m.id === isolated.value
    return !ws.online || !oldest.value || m.time >= oldest.value || m.id === isolated.value
  })
})
const list = ref<HTMLElement>()
const { total, vMeasure, rendered, newer, pagingAnchor, retain, include, updateViewport, atEnd, firstVisible, scrollOffset } =
  useTimelineScroll(messages, range, scroller, list, rows)
// The last row of a search result can be far behind the live tail.
const readingFrom = shallowRef<{ time: number; ids: Set<string> }>()
watch(bottom, atLatest => {
  if (atLatest) { readingFrom.value = undefined; return }
  const feed = ws.feeds.get(rid)
  const time = Math.max(feed.findLast(belongs)?.time ?? 0, (thread ? ws.root?.replyTime : room.value?.lastTime) ?? 0)
  const ids = new Set<string>()
  for (let i = feed.length - 1; i >= 0 && feed[i]!.time >= time; i--) ids.add(feed[i]!.id)
  readingFrom.value = { time, ids }
}, { flush: 'sync' })
const arrivals = computed(() => {
  const edge = readingFrom.value
  if (!edge || locked.value) return 0
  const feed = ws.feeds.get(rid)
  let count = 0
  for (let i = feed.length - 1; i >= 0; i--) {
    const m = feed[i]!
    if (m.time < edge.time) break
    if (belongs(m) && !m.system && m.author.id !== ws.user.id && !edge.ids.has(m.id)) count++
  }
  return count
})
const pending = computed(() => ws.state.queue.filter(item => item.rid === rid && (thread ? item.thread === thread : !item.thread || item.mirror || ws.account.preferences.showThreadsInMainChannel)))
const seeking = ref(false)
const loading = computed(() => !!pagingAnchor.value || seeking.value || (thread ? ws.state.threadLoading : ws.state.busy || ws.feeds.opening.has(rid) || ws.feeds.loading.has(rid)))
const canLoadOlder = computed(() => range.value ? !!range.value.previous : thread ? ws.state.threadMore : sync.value?.more)
const hasCache = computed(() => !thread && !range.value && ws.feeds.hasEarlier(rid))
const more = computed(() => hasCache.value || ws.online && canLoadOlder.value)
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
const unreadNavigation = ref<HTMLElement>()
const overflow = ref(false)

function measureOverflow() {
  const view = scroller.value
  if (!view) return
  // Measuring against the full viewport keeps a short chat still when the read receipt arrives.
  const available = view.clientHeight + (unreadNavigation.value?.offsetHeight ?? 0)
  overflow.value = view.scrollHeight > available + 1
}
let observer: ResizeObserver | undefined
let resizeFrame: number | undefined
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
  return previous && previous.author.id === message.author.id && previous.alias === message.alias && previous.private === message.private && !message.system && !previous.system &&
    message.id !== firstUnread.value && message.groupable !== false && message.time - previous.time < (ws.server.groupingSeconds ?? 300) * 1000 && sameDay(message.time, previous.time)
    && !message.pinned && !message.starred && message.thread === previous.thread
}
function dateChanged(message: Message, i: number) {
  const previous = messages.value[i - 1]
  return !previous || !sameDay(previous.time, message.time)
}

function markRead() {
  clearTimeout(reader)
  reader = setTimeout(() => {
    const current = room.value
    if (!current || app.active !== ws || ws.state.current !== rid || document.hidden || !document.hasFocus()
      || !bottom.value || !atEnd() || !initialized || loading.value || !ws.online || app.ui.dialog || locked.value || scrolling
      || app.ui.compact && (!app.ui.mobileRoom || !thread && ws.state.panel) || !messages.value.length) return
    if (offerUnread.value && !userMoved) {
      const first = firstUnread.value
      const target = first && rows.get(first)?.$el as HTMLElement | undefined
      if (!target || !scroller.value || target.getBoundingClientRect().top < scroller.value.getBoundingClientRect().top) return
    }
    if (thread) { void ws.threads.readThread(thread); return }
    if (ws.feeds.awaitingMessage(rid)) return
    if (current.unread || current.alert || current.mentions) void ws.rooms.read(current, true, 'visible')
  }, 450)
}

function remember() {
  if (!scroller.value || !initialized || scrolling || seeking.value || !userMoved || thread && ws.state.threadLoading) return
  bottom.value = atEnd()
  if (bottom.value) {
    ws.feeds.remember(rid, thread)
    markRead()
    return
  }
  const first = firstVisible()
  if (!first) return
  ws.feeds.remember(rid, thread, { ...first, range: range.value })
}

let latestRequest = 0
function toBottom(explicit = false) {
  latestRequest++
  pageOnScroll = false
  if (explicit) visited.value = true
  range.value = undefined
  isolated.value = ''
  ws.feeds.remember(rid, thread)
  bottom.value = true
  userMoved = false
  void nextTick(() => {
    const el = scroller.value
    if (el && bottom.value) {
      el.scrollTop = el.scrollHeight
      updateViewport()
    }
    markRead()
  })
}

function dismissPanel(event: MouseEvent) {
  if (thread || !ws.state.panel || !ws.account.preferences.hideFlexTab || event.defaultPrevented || !event.detail) return
  const target = event.target
  if (!(target instanceof Element) || target.closest('a, button, input, select, textarea, label, video, audio, dialog, [contenteditable], [role="button"], [role="slider"], [role="link"]')) return
  if (!document.getSelection()?.isCollapsed) return
  ws.threads.closePanel()
}

function returnToLatest() {
  scroller.value?.focus({ preventScroll: true })
  toBottom(true)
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
      if (!el || ws.state.jumpTo) return
      const index = messages.value.findIndex(m => m.id === mid)
      if (index >= 0 && !rows.has(mid)) {
        include(index)
        await nextTick()
      }
      const top = scrollOffset(el, saved)
      if (top === undefined || Math.round(top) <= el.scrollHeight - el.clientHeight) return
      if (!await extendRange('newer')) return
    }
  } finally { seeking.value = false }
}

function alignPage() {
  const el = scroller.value
  if (!el || !pagingAnchor.value) return
  const top = scrollOffset(el, pagingAnchor.value)
  if (top !== undefined && Math.abs(el.scrollTop - top) >= 1) el.scrollTop = top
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
      if (Math.abs(el.scrollTop - top) >= 1) el.scrollTop = top
      updateViewport()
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
  if (bottom.value) {
    el.scrollTop = el.scrollHeight
    markRead()
  }
  updateViewport()
}

async function shift(direction: 'older' | 'newer') {
  if (loading.value || scrolling || !scroller.value || !room.value) return
  const el = scroller.value
  pageOnScroll = false
  const request = latestRequest
  const anchor = firstVisible()
  pagingAnchor.value = anchor
  scrolling = true
  try {
    const view = range.value
    if (view) {
      seeking.value = true
      if (!await extendRange(direction)) return
    } else if (direction === 'older') {
      if (thread) await ws.threads.moreThread()
      else await ws.run(() => ws.feeds.older(room.value!))
    }
    await nextTick()
    if (!scroller.value || request !== latestRequest) return
    // Prepending moves the old first message and may remove its date divider.
    // Keep the original anchor until newly mounted rows have reported their sizes.
    let stable = 0
    for (let pass = 0; anchor && pass < 10 && stable < 3; pass++) {
      if (pass) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      if (scroller.value !== el || request !== latestRequest) return
      const top = scrollOffset(el, anchor)
      if (top === undefined) continue
      stable = Math.abs(el.scrollTop - top) < 1 ? stable + 1 : 0
      if (!stable) el.scrollTop = top
    }
    updateViewport()
    userMoved = true
  } finally {
    pagingAnchor.value = undefined
    scrolling = false
    seeking.value = false
    if (request !== latestRequest) restore()
  }
  if (anchor && rows.has(anchor.mid)) {
    bottom.value = false
    ws.feeds.remember(rid, thread, { ...anchor, range: range.value })
    restore()
  } else remember()
}
let edgeFrame = 0
let pageOnScroll = false
function pointerScroll() {
  pageOnScroll = false
  userMoved = true
}

function onScrollKey(event: KeyboardEvent) {
  if (['ArrowDown', 'ArrowUp', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) userScroll()
}

function userScroll() {
  userMoved = true
  pageOnScroll = true
  checkEdges()
}

function checkEdges() {
  cancelAnimationFrame(edgeFrame)
  edgeFrame = requestAnimationFrame(() => {
    const el = scroller.value
    if (!pageOnScroll || !el || loading.value || scrolling || el.scrollHeight <= el.clientHeight) return
    if (el.scrollTop < 64 && more.value) void shift('older')
    else if (el.scrollHeight - el.scrollTop - el.clientHeight < 64 && newer.value && ws.online) void shift('newer')
  })
}

async function onScroll() {
  // Wheel and touch events can arrive a frame before the compositor updates scrollTop.
  if (pageOnScroll) checkEdges()
  updateViewport()
  await nextTick()
  remember()
}

async function reveal(id: string) {
  const pos = messages.value.findIndex(m => m.id === id)
  if (pos < 0) return false
  pageOnScroll = false
  bottom.value = false
  include(pos)
  await nextTick()
  const target = rows.get(id)?.$el as HTMLElement | undefined
  if (!target) return false
  target.scrollIntoView({ block: 'center' })
  updateViewport()
  userMoved = true
  focused.value = id
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => { focused.value = '' }, 2000)
  return true
}

async function showMessage(id: string) {
  if (seeking.value || scrolling || !thread && ws.state.thread || !scroller.value) return
  const message = ws.feeds.get(rid).find(m => m.id === id)
  if (!message || !(thread ? message.thread === thread : ws.feeds.includes(message))) return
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
      const before = thread ? ws.state.threadOffset : messages.value
      if (thread) await ws.threads.moreThread()
      else await ws.run(() => ws.feeds.older(room.value!))
      if (before === (thread ? ws.state.threadOffset : messages.value)) return
    }
    if (!scroller.value) return
    const id = firstUnread.value
    if (id) visited.value = await reveal(id)
    else if (boundaryMissing.value) app.notice('chat.partial')
    else app.notice('chat.unreadMissing')
  } catch (error) { ws.error(error) }
  finally { seeking.value = false }
  remember()
}

async function editLast() {
  const last = messages.value.findLast(m => m.author.id === ws.user.id && ws.actions.allowed(m).edit)
  if (!ws.online || !last) return
  if (!rows.has(last.id)) await reveal(last.id)
  rows.get(last.id)?.edit()
}
function drop(event: DragEvent) {
  dragging.value = false
  composer.value?.addFiles(Array.from(event.dataTransfer?.files ?? []))
}
function quote(message: Message) { composer.value?.quote(message) }

watch(() => messages.value.length > 0, ready => {
  if (!ready || !scroller.value || ws.state.jumpTo) return
  const saved = ws.feeds.position(rid, thread)
  const pos = saved ? messages.value.findIndex(m => m.id === saved.mid) : messages.value.length - 1
  if (pos >= 0) include(pos)
}, { flush: 'pre' })

function layoutChanged() {
  measureOverflow()
  if (!initialized || ws.state.jumpTo) return
  if (pagingAnchor.value) alignPage()
  else restore()
}
watch([total, () => messages.value[0]?.id], layoutChanged, { flush: 'post' })
watch([() => messages.value.at(-1)?.id, () => pending.value.length, loading, () => ws.state.connection], async () => {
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
  if (messages.value.length) {
    const pos = saved ? messages.value.findIndex(m => m.id === saved.mid) : messages.value.length - 1
    if (pos >= 0) include(pos)
    await nextTick()
  }
  if (!body.value || !scroller.value) return
  initialized = true
  measureOverflow()
  observer = new ResizeObserver(() => {
    // Showing unread actions resizes the viewport that triggered this observation.
    resizeFrame ??= requestAnimationFrame(() => {
      resizeFrame = undefined
      layoutChanged()
    })
  })
  if (body.value) observer.observe(body.value)
  if (scroller.value) observer.observe(scroller.value)
  window.addEventListener('focus', markRead)
  document.addEventListener('visibilitychange', markRead)
  if (ws.state.jumpTo) await showMessage(ws.state.jumpTo)
  else restore()
})
onBeforeUnmount(() => {
  initialized = false
  cancelAnimationFrame(edgeFrame)
  ws.feeds.savePosition(rid)
  observer?.disconnect()
  if (resizeFrame !== undefined) cancelAnimationFrame(resizeFrame)
  clearTimeout(reader)
  clearTimeout(flashTimer)
  window.removeEventListener('focus', markRead)
  document.removeEventListener('visibilitychange', markRead)
})
defineExpose({ quote, focus: () => composer.value?.focus() })
</script>

<template>
  <div class="conversation" :class="{ thread, dragging }" @dragover.prevent="dragging = true" @dragleave.self="dragging = false" @drop.prevent="drop">
    <div v-if="dragging" class="drop" @dragleave="dragging = false"><UploadCloud class="lg"/> {{ t('chat.drop') }}</div>
    <div v-if="!ws.online && !ws.state.busy" class="banner">
      <CloudOff class="sm"/> {{ t('chat.offline') }}
      <ActionButton variant="link" @click="ws.reconnect()">{{ t('common.retry') }}</ActionButton>
    </div>
    <div v-else-if="locked && messages.length" class="banner">
      <LockKeyhole class="sm"/>
      <span class="grow">{{ t(room?.keyState === 'waiting' ? 'chat.needRoomKey' : 'chat.mixedHistory') }}</span>
      <ActionButton v-if="ws.encryption" variant="link" @click="app.dialog('encryption')">
        {{ room?.keyState === 'waiting' ? t('chat.roomKey') : t('security.unlock') }}
      </ActionButton>
    </div>
    <div v-else-if="ws.feeds.stale.has(rid)" class="banner">{{ t('chat.unverified') }} <ActionButton variant="link" @click="ws.feeds.refresh(rid)"><RefreshCw class="sm"/> {{ t('chat.refresh') }}</ActionButton></div>
    <div v-if="offerUnread && (boundaryMissing || newer || overflow)" ref="unreadNavigation" class="unread-actions">
      <ActionButton variant="link" :disabled="loading" @click="goToUnread"><Spinner v-if="seeking" class="sm"/><ArrowUp v-else class="sm"/> {{ t('chat.firstUnread') }}</ActionButton>
      <ActionButton variant="link" :disabled="loading" @click="returnToLatest">{{ t('chat.latest') }}</ActionButton>
    </div>
    <div class="timeline-wrap grow">
      <div ref="scroller" class="timeline scroll" role="log" :aria-live="bottom ? 'polite' : 'off'" :aria-label="thread ? t('chat.replies') : t('chat.timeline')" tabindex="0" @scroll.passive="onScroll" @click="dismissPanel"
        @wheel.passive="userScroll" @pointerdown="pointerScroll" @touchmove.passive="userScroll" @keydown.self="onScrollKey">
        <div ref="body" class="messages">
          <template v-if="thread && ws.root">
            <MessageRow :ws="ws" :message="ws.root" root @quote="quote"/>
            <TextDivider class="separator thread-split">{{ messages.length ? t('chat.repliesOn', { date: dayLabel(messages[0]!.time) }) : t('chat.replies') }}</TextDivider>
          </template>
          <div v-if="loading && !messages.length || more" class="history-control">
            <ActionButton variant="link" v-if="more" :disabled="loading" @click="shift('older')"><Spinner v-if="loading" class="sm"/> {{ t('chat.older') }}</ActionButton>
            <Spinner v-else :label="t('chat.loading')"/>
          </div>
          <div v-if="!messages.length && !loading && (!pending.length || locked)" class="empty">
            <div v-if="!thread" class="pictogram"><RoomIcon :room="room"/></div>
            <template v-if="locked">
              <h3>{{ t('chat.encryptedRoom') }}</h3>
              <p v-if="room?.keyState === 'waiting'">{{ t('chat.needRoomKey') }}</p>
              <p v-else>{{ t('chat.unlock') }}</p>
              <ActionButton v-if="ws.encryption" variant="primary" :disabled="!ws.online" @click="app.dialog('encryption')">
                {{ room?.keyState === 'waiting' ? t('chat.roomKey') : t('security.unlock') }}
              </ActionButton>
            </template>
            <template v-else-if="!ws.online"><h3>{{ t('chat.noneSaved') }}</h3><p>{{ t('chat.whenOnline') }}</p></template>
            <template v-else-if="ws.feeds.stale.has(rid)"><h3>{{ t('chat.historyFailed') }}</h3></template>
            <template v-else>
              <h3>{{ thread ? t('chat.startThread') : t('chat.empty') }}</h3>
              <p v-if="!thread && !room?.readOnly">{{ t('chat.first') }}</p>
              <ActionButton variant="link" v-if="!thread" @click="ws.feeds.refresh(rid)">{{ t('chat.refresh') }}</ActionButton>
            </template>
          </div>
          <div ref="list" class="message-list" :style="{ height: total + 'px' }">
            <div v-for="{ message, index, top } in rendered" :key="message.id" v-measure class="message-slot"
              :data-row="message.id" :data-index="index" :style="{ top: top + 'px' }">
              <TextDivider v-if="dateChanged(message, index) && (!thread || index > 0)" class="separator">{{ dayLabel(message.time) }}</TextDivider>
              <TextDivider v-if="firstUnread === message.id" class="separator unread">{{ t('chat.newMessages') }}</TextDivider>
              <MessageRow :ref="component => bindRow(message, component)" :ws="ws" :message="message" :thread="!!thread"
                :grouped="grouped(message, messages[index - 1])" :class="{ focused: message.id === focused }"
                @retain="retain(message.id, $event)" @quote="quote"/>
            </div>
          </div>
          <div v-if="ws.online && newer" class="history-control">
            <ActionButton variant="link" :disabled="loading" @click="shift('newer')">{{ t('chat.newer') }}</ActionButton>
          </div>
          <QueueItem v-for="post of newer ? [] : pending" :key="post.id" :ws="ws" :post="post"/>
        </div>
      </div>
      <IconButton v-if="!bottom" class="down" :disabled="seeking" @click="returnToLatest"
        :label="arrivals ? quantity('chat.toLatestCount', arrivals) : t('chat.toLatest')">
        <ArrowDown/><CountBadge v-if="arrivals" :count="arrivals" aria-hidden="true"/>
      </IconButton>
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
.message-list { flex: none; position: relative; }
.message-slot { position: absolute; inset-inline: 0; display: flow-root; }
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
.timeline-wrap :deep(.down) { z-index: 3; position: absolute; right: var(--gutter); bottom: var(--space-8); background: var(--canvas);
  border: var(--border-line); box-shadow: var(--shadow);
  color: var(--accent-text); width: auto; min-width: var(--room-symbol); height: var(--room-symbol);
  padding: 0 var(--space-8); gap: var(--space-4); border-radius: var(--radius-surface); }
@media (pointer: coarse) {
  .timeline-wrap :deep(.down) { min-width: var(--control-lg); height: var(--control-lg); }
}
.drop { position: absolute; z-index: 6; inset: var(--space-10);
  background: color-mix(in srgb,var(--accent-bg) 92%, transparent); display: flex; align-items: center;
  justify-content: center; gap: var(--space-10); color: var(--accent-text); border: 2px dashed var(--accent-line);
  border-radius: var(--radius-surface); }
.drop svg { pointer-events: none; }
.thread { --gutter: var(--space-16); }
</style>
