import type { Auth } from '../domain/model'
import { ClientError } from '../domain/errors'
import { newId } from '../domain/history'
import { socketUrl } from '../domain/urls'
import { openSocket, type Socket } from '../platform/socket'
import { responseError } from './errors'
import { object, required, string, type Json } from './decode'

// Meteor creates the new session on the connection that consumes the one-time token.
// The ordinary REST method wrapper has no DDP session. Never replay after a timeout.
export function resetSession(server: string, token: string, password: string, open = openSocket) {
  return loginMethod(server, 'resetPassword', [token, password], open)
}

export function casSession(server: string, credentialToken: string, open = openSocket) {
  return loginMethod(server, 'login', [{ cas: { credentialToken } }], open)
}

export function oneTimeSession(server: string, loginToken: string, code?: string, open = openSocket) {
  return loginWithFactor(server, { loginToken }, code, open)
}

function loginWithFactor(server: string, login: Json, code: string | undefined, open: typeof openSocket) {
  return loginMethod(server, 'login', [code ? { totp: { login, code: code.trim() } } : login], open)
}

function loginMethod(server: string, method: 'resetPassword' | 'login', params: unknown[], open: typeof openSocket) {
  return new Promise<Auth>((resolve, reject) => {
    const id = newId()
    let socket: Socket | undefined
    let sent = false
    let done = false
    const timeout = setTimeout(lost, 35000)
    function finish(auth?: Auth, error?: ClientError) {
      if (done) return
      done = true
      clearTimeout(timeout)
      socket?.close()
      if (auth) resolve(auth)
      else reject(error ?? new ClientError('invalid', method === 'login' ? 'accounts.ssoRejected' : 'accounts.invalidReset'))
    }
    function lost() { finish(undefined, new ClientError('offline')) }
    function send(data: Json) { void socket?.send(JSON.stringify(data)).catch(lost) }
    function receive(raw: string) {
      if (done || !socket) return
      try {
        const frame = object(JSON.parse(raw))
        if (frame.msg === 'ping') send({ msg: 'pong', id: frame.id })
        else if (frame.msg === 'failed') finish()
        else if (frame.msg === 'connected' && !sent) {
          sent = true
          send({ msg: 'method', method, params, id })
        } else if (sent && frame.msg === 'result' && frame.id === id) {
          if (method === 'login' && frame.error) {
            const fault = object(frame.error)
            const reason = responseError(400, string(fault.error) + ' ' + string(fault.reason), true)
            if (reason.reason === 'login') return finish()
            return finish(undefined, reason)
          }
          if (object(frame.error).error === 'error-invalid-login-attempt') {
            return finish(undefined, new ClientError('login', 'accounts.resetSignIn'))
          }
          if (frame.error) return finish()
          const data = object(frame.result)
          finish({ userId: required(data.id), token: required(data.token) })
        }
      } catch { finish() }
    }
    void open(socketUrl(server), receive, lost).then(active => {
      if (done) { active.close(); return }
      socket = active
      send({ msg: 'connect', version: '1', support: ['1', 'pre2', 'pre1'] })
    }).catch(lost)
  })
}
