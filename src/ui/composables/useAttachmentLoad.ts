import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { attachment } from '@/app/messages/media'
import type { Workspace } from '@/app/sessions/workspace'
import type { Attachment } from '@/domain/model'
import { sizeLabel } from '@/ui/shared/format'

export function useAttachmentLoad() {
  const request = shallowRef<{ file: Attachment; controller: AbortController }>()
  const received = ref(0)
  const pending = computed(() => request.value?.file)
  const percent = computed(() => {
    const total = pending.value?.size
    if (!total || received.value > total) return null
    return Math.min(99, Math.floor(100 * received.value / total))
  })
  const progress = computed(() => {
    const file = pending.value
    if (!file || !received.value) return ''
    const label = sizeLabel(received.value)
    if (percent.value == null) return label
    return percent.value + '% · ' + label + ' / ' + sizeLabel(file.size)
  })
  const cancel = () => request.value?.controller.abort()
  onBeforeUnmount(cancel)

  async function fetchFile(ws: Workspace, rid: string, file: Attachment, auto = false, limitMB = 0) {
    cancel()
    const controller = new AbortController()
    request.value = { file, controller }
    received.value = 0
    let updated = 0
    try {
      return await attachment(ws, rid, file, auto, limitMB, {
        signal: controller.signal,
        progress: bytes => {
          const now = performance.now()
          if (controller.signal.aborted || received.value && now - updated < 100) return
          received.value = bytes
          updated = now
        },
      })
    } finally {
      if (request.value?.controller === controller) request.value = undefined
    }
  }

  return { pending, percent, progress, fetchFile, cancel }
}
