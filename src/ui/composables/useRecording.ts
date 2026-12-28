import { t } from '../../i18n'
import type { TextKey } from '../../i18n/catalog'
import { computed, onBeforeUnmount, ref, type Ref } from 'vue'
import type { attachmentMode } from '@/domain/history'

type Mode = ReturnType<typeof attachmentMode>

export function useRecording(
  busy: Ref<boolean>, fileMode: () => Mode, addFiles: (files: File[], mode: Mode) => void, notice: (text: TextKey) => void,
) {
  const recording = ref(false)
  const seconds = ref(0)
  let recorder: MediaRecorder | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let disposed = false
  const time = computed(() => `${Math.floor(seconds.value / 60)}:${String(seconds.value % 60).padStart(2, '0')}`)
  function endRecord(cancel = false) {
    if (cancel && recorder) recorder.onstop = null
    recording.value = false
    clearInterval(timer)
    if (recorder?.state === 'recording') recorder.stop()
    recorder?.stream.getTracks().forEach(track => track.stop())
  }
  async function record() {
    const mode = fileMode()
    if (busy.value || recording.value || mode === 'blocked') return
    busy.value = true
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (disposed) { stream.getTracks().forEach(track => track.stop()); return }
      const chunks: Blob[] = []
      const audio = new MediaRecorder(stream)
      recorder = audio
      audio.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      audio.onstop = () => {
        if (disposed || !chunks.length) return
        const type = (audio.mimeType || chunks[0]?.type || 'audio/webm').split(';')[0]!
        const ext = type.includes('mp4') ? 'm4a' : type.split('/')[1] || 'webm'
        addFiles([new File(chunks, t('chat.audioName', { time: Date.now(), ext }), { type })], mode)
      }
      audio.onerror = () => { endRecord(true); notice('chat.audioError') }
      audio.start(1000)
      seconds.value = 0
      recording.value = true
      timer = setInterval(() => { seconds.value++ }, 1000)
    } catch {
      stream?.getTracks().forEach(track => track.stop())
      notice('chat.microphone')
    } finally { busy.value = false }
  }

  onBeforeUnmount(() => { disposed = true; endRecord(true) })
  return { recording, time, record, endRecord }
}
