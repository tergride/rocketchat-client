import type { Server } from '../domain/model'

/** Version hints only. Servers can still disable endpoints or deny individual operations. */
export function features(server: Pick<Server, 'version' | 'threads'>) {
  const modern = Number.parseInt(server.version, 10) >= 9
  return {
    historyContext: modern,
    threadContext: modern && server.threads,
    confirmedFiles: modern,
  }
}
