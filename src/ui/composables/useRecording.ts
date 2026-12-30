import { t } from '../../i18n'
import type { TextKey } from '../../i18n/catalog'
import { computed, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import type { attachmentMode } from '@/domain/history'

type Mode = ReturnType<typeof attachmentMode>

function videoOptions() {
  const mimeType = ['video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm']
    .find(type => MediaRecorder.isTypeSupported(type))
  return { ...(mimeType && { mimeType }), videoBitsPerSecond: 2_500_000 }
}

export function useRecording(
  busy: Ref<boolean>, fileMode: () => Mode, maxSize: () => number,
  addFiles: (files: File[], mode: Mode) => void, notice: (text: TextKey) => void,
) {
  const recording = ref(false)
  const starting = ref(false)
  const camera = shallowRef<MediaStream>()
  const seconds = ref(0)
  let recorder: MediaRecorder | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let startup: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  const time = computed(() => `${Math.floor(seconds.value / 60)}:${String(seconds.value % 60).padStart(2, '0')}`)
  function release() {
    clearInterval(timer)
    clearTimeout(startup)
    starting.value = false
    recorder?.stream.getTracks().forEach(track => track.stop())
    camera.value = undefined
    recording.value = false
    recorder = undefined
  }
  function endRecord(cancel = false) {
    if (cancel) generation++
    if (!recorder || starting.value && !cancel) return
    if (cancel) {
      recorder.onstart = null
      recorder.ondataavailable = null
      recorder.onstop = null
      recorder.onerror = null
    }
    if (recorder.state !== 'inactive') recorder.stop()
    if (cancel) release()
  }

  async function record(video = false) {
    const mode = fileMode()
    if (busy.value || recording.value || mode === 'blocked') return
    const id = ++generation
    busy.value = true
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true, video: video && { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      if (id !== generation) { stream.getTracks().forEach(track => track.stop()); return }
      const chunks: Blob[] = []
      let size = 0
      const media = new MediaRecorder(stream, video ? videoOptions() : undefined)
      recorder = media
      // The preview may already be live while the encoder still has no frames to save.
      media.onstart = () => {
        if (recorder !== media) return
        clearTimeout(startup)
        starting.value = false
        timer = setInterval(() => { seconds.value++ }, 1000)
      }
      media.ondataavailable = event => {
        if (!event.data.size) return
        size += event.data.size
        if (maxSize() > 0 && size > maxSize()) {
          endRecord(true)
          notice('errors.fileSize')
          return
        }
        chunks.push(event.data)
      }
      media.onstop = () => {
        if (id !== generation) return
        release()
        if (!chunks.length) { notice(video ? 'chat.videoError' : 'chat.audioError'); return }
        const type = (media.mimeType || chunks[0]?.type || (video ? 'video/webm' : 'audio/webm')).split(';')[0]!
        const ext = !video && type.includes('mp4') ? 'm4a' : type.split('/')[1] || 'webm'
        const name = t(video ? 'chat.videoName' : 'chat.audioName', { time: Date.now(), ext })
        addFiles([new File(chunks, name, { type })], mode)
      }
      const fail = () => {
        if (recorder !== media) return
        endRecord(true)
        notice(video ? 'chat.videoError' : 'chat.audioError')
      }
      media.onerror = fail
      starting.value = true
      startup = setTimeout(fail, 15000)
      media.start(1000)
      camera.value = video ? stream : undefined
      seconds.value = 0
      recording.value = true
    } catch {
      stream?.getTracks().forEach(track => track.stop())
      release()
      if (id === generation) notice(video ? 'chat.camera' : 'chat.microphone')
    } finally { busy.value = false }
  }

  watch(fileMode, () => endRecord(true), { flush: 'sync' })
  onBeforeUnmount(() => endRecord(true))
  return { recording, starting, camera, time, record, endRecord }
}
