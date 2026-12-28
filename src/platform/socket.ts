import { isTauri } from '@tauri-apps/api/core'
import { loopback } from '../domain/urls'

export interface Socket {
  send(text: string): Promise<void>
  close(): void
}
export type OpenSocket = (url: string, receive: (raw: string) => void, lost: () => void) => Promise<Socket>

export const openSocket: OpenSocket = async (url, receive, lost) => {
  if (isTauri()) {
    const { default: WebSocket } = await import('@tauri-apps/plugin-websocket')
    const socket = await WebSocket.connect(url)
    const stop = socket.addListener(message => {
      if (message.type === 'Text') receive(message.data)
      if (message.type === 'Close') lost()
    })
    return {
      send: text => socket.send(text),
      close() { stop(); void socket.disconnect().catch(() => undefined) },
    }
  }
  if (!import.meta.env.DEV || !loopback(new URL(url))) throw new Error('native-only')
  return new Promise<Socket>((resolve, reject) => {
    const ws = new WebSocket(url)
    ws.onopen = () => resolve({ send: async text => ws.send(text), close: () => ws.close() })
    ws.onclose = lost
    ws.onerror = () => { reject(new Error('closed')); lost() }
    ws.onmessage = event => { if (typeof event.data === 'string') receive(event.data) }
  })
}
