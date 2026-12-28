import { computed, ref, type Ref } from 'vue'
import type { HistoryRange, Message } from '@/domain/model'

export function useTimelineScroll(
  messages: Readonly<Ref<Message[]>>,
  range: Readonly<Ref<HistoryRange | undefined>>,
  scroller: Ref<HTMLElement | undefined>,
  rows: ReadonlyMap<string, { $el: unknown }>,
) {
  const capacity = 130
  const firstId = ref('')
  const start = computed(() => {
    const pos = firstId.value ? messages.value.findIndex(message => message.id === firstId.value) : -1
    return pos >= 0 ? pos : Math.max(0, messages.value.length - capacity)
  })
  const rendered = computed(() => messages.value.slice(start.value, start.value + capacity))
  const localNewer = computed(() => start.value + capacity < messages.value.length)
  const newer = computed(() => localNewer.value || !!range.value?.next)
  const localMore = computed(() => start.value > 0)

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

  function include(pos: number) {
    if (pos >= start.value && pos < start.value + capacity) return
    const first = Math.max(0, Math.min(pos - 40, messages.value.length - capacity))
    firstId.value = messages.value[first]?.id ?? ''
  }

  function scrollOffset(el: HTMLElement, anchor: { mid: string; top: number }) {
    const row = rows.get(anchor.mid)?.$el as HTMLElement | undefined
    if (row) return el.scrollTop + row.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.top
  }

  return { firstId, capacity, rendered, localMore, localNewer, newer, include, atEnd, firstVisible, scrollOffset }
}
