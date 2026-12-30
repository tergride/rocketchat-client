import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { language } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { hasTranslation } from '@/domain/message-tools'
import type { Message } from '@/domain/model'

export function useMessageTranslation(props: { ws: Workspace; message: Message }, allowed: () => boolean) {
  const room = computed(() => props.ws.findRoom(props.message.rid))
  const target = computed(() => room.value?.translationLanguage || language.value)
  const manual = ref<boolean>()
  const pending = ref(false)
  const unavailable = ref(false)
  const ready = computed(() => allowed() && hasTranslation(props.message, target.value))
  const visible = computed(() => ready.value && (manual.value ?? room.value?.translate))
  const locale = computed(() => visible.value ? target.value : undefined)
  const available = computed(() => allowed() && !!(props.message.text || props.message.attachments.some(file => file.description) ||
    props.message.quotes?.some(quote => quote.text) || props.message.cards?.some(card => card.kind === 'attachment' && card.body)))
  let timer: ReturnType<typeof setTimeout> | undefined
  let request = 0

  function stop() {
    clearTimeout(timer)
    pending.value = false
    request++
  }
  onBeforeUnmount(stop)
  watch([() => props.message.id, () => props.message.rid, () => props.message.text, target, allowed, () => room.value?.translate], () => {
    stop()
    manual.value = undefined
    unavailable.value = false
  })
  watch(ready, value => {
    if (value) {
      stop()
      unavailable.value = false
    }
  })

  async function toggle() {
    const { message, ws } = props
    if (!available.value || pending.value) return
    if (ready.value) {
      manual.value = !visible.value
      return
    }
    const api = ws.client.messageTools
    if (!api || !ws.online) return
    const id = ++request
    manual.value = true
    pending.value = true
    unavailable.value = false
    const current = () => id === request && allowed() && ws.state.current === message.rid && !ws.closedSession
    const result = await ws.run(() => api.translate(message.rid, message.id, target.value))
    if (id !== request) return
    if (!current() || !result || result.text !== message.text) return stop()
    if (hasTranslation(result, target.value)) {
      await ws.run(() => ws.feeds.apply(message.rid, { updated: [result], deleted: [] }))
    }
    if (!current() || ready.value) return
    // Rocket.Chat queues translation and may return the original message before the DDP update.
    timer = setTimeout(async () => {
      if (current() && !ready.value) await ws.fetchMessage(message.id, message.rid)
      if (id === request) {
        unavailable.value = !ready.value && current()
        stop()
      }
    }, 10000)
  }

  return { available, locale, ready, pending, unavailable, toggle }
}
