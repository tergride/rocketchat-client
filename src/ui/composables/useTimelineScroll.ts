import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/vue-virtual'
import { computed, onBeforeUnmount, ref, shallowReactive, type ObjectDirective, type Ref } from 'vue'
import type { HistoryRange, Message } from '@/domain/model'

export function useTimelineScroll(
  messages: Readonly<Ref<Message[]>>,
  range: Readonly<Ref<HistoryRange | undefined>>,
  scroller: Ref<HTMLElement | undefined>,
  list: Ref<HTMLElement | undefined>,
  rows: ReadonlyMap<string, { $el: unknown }>,
) {
  const newer = computed(() => !!range.value?.next)
  const margin = ref(0)
  const pinned = shallowReactive(new Set<string>())
  const target = ref('')
  const pagingAnchor = ref<{ mid: string; top: number }>()
  const options = computed(() => {
    const items = messages.value
    const retained = new Set(pinned)
    const extra = Array.from(retained, id => items.findIndex(item => item.id === id))
    // Preserve visible media and editor instances until the virtualizer sees the new scroll offset.
    const anchor = pagingAnchor.value?.mid || target.value
    if (anchor) {
      const first = items.findIndex(item => item.id === anchor)
      const count = Math.ceil((scroller.value?.clientHeight ?? 0) / 22) + 2
      const end = Math.min(items.length, first + count)
      const start = pagingAnchor.value ? first : Math.max(0, end - count)
      if (first >= 0) for (let i = start; i < end; i++) extra.push(i)
    }
    return {
      count: items.length,
      getScrollElement: () => scroller.value ?? null,
      getItemKey: (index: number) => items[index]!.id,
      estimateSize: (index: number) => 48 + items[index]!.attachments.reduce((height, file) =>
        height + (file.kind === 'image' ? 188 : file.kind === 'video' ? 252 : 64), 0),
      measureElement: (el: HTMLElement) => el.getBoundingClientRect().height,
      overscan: 10,
      scrollMargin: margin.value,
      useAnimationFrameWithResizeObserver: true,
      rangeExtractor(view: Range) {
        const indices = defaultRangeExtractor(view)
        for (const index of extra) if (index >= 0 && !indices.includes(index)) indices.push(index)
        return extra.length ? indices.sort((a, b) => a - b) : indices
      },
    }
  })
  const virtual = useVirtualizer<HTMLElement, HTMLElement, string>(options)
  // Timeline preserves the exact article offset across page changes, including date dividers.
  virtual.value.shouldAdjustScrollPositionOnItemSizeChange = () => false
  const total = computed(() => virtual.value.getTotalSize())
  const rendered = computed(() => virtual.value.getVirtualItems().map(({ index, start }) =>
    ({ message: messages.value[index]!, index, top: start - margin.value })))

  function retain(id: string, value: boolean) {
    if (value) pinned.add(id)
    else pinned.delete(id)
  }

  const vMeasure: ObjectDirective<HTMLElement> = {
    mounted: el => virtual.value.measureElement(el),
    unmounted: () => virtual.value.measureElement(null),
  }

  function updateViewport() {
    const el = scroller.value
    if (!el || !list.value) return
    // Include the thread root and history buttons in the scroll offset, outside the list height.
    margin.value = Math.round(el.scrollTop + list.value.getBoundingClientRect().top - el.getBoundingClientRect().top)
  }

  function atEnd() {
    const el = scroller.value
    return !!el && !newer.value && el.scrollHeight - el.scrollTop - el.clientHeight < 72
  }

  function firstVisible() {
    const el = scroller.value
    if (!el || !list.value) return
    const { top, bottom } = el.getBoundingClientRect()
    for (const row of list.value.querySelectorAll<HTMLElement>('[data-mid]')) {
      const rect = row.getBoundingClientRect()
      if (row.dataset.mid && rect.bottom > top && rect.top < bottom) return { mid: row.dataset.mid, top: rect.top - top }
    }
  }

  // Mount a jump destination before asking the browser for its exact offset.
  let frame = 0
  function include(pos: number) {
    target.value = messages.value[pos]!.id
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => { target.value = '' })
    })
  }
  onBeforeUnmount(() => cancelAnimationFrame(frame))

  function scrollOffset(el: HTMLElement, anchor: { mid: string; top: number }) {
    const row = rows.get(anchor.mid)?.$el as HTMLElement | undefined
    if (row) return el.scrollTop + row.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.top
  }

  return { total, vMeasure, rendered, newer, pagingAnchor, retain, include, updateViewport, atEnd, firstVisible, scrollOffset }
}
