export type Reason = 'offline' | 'redirect' | 'denied' | 'expired' | 'unsupported' | 'invalid' | 'large'
  | 'rate' | 'server' | 'login' | '2fa' | 'bad-code' | 'missing' | 'missing-upload' | 'cancel' | 'storage' | 'conflict' | 'invalid-server'

const descriptions: Record<Reason, string> = {
  offline: 'Нет связи с сервером. Проверьте адрес, сеть и сертификат.',
  redirect: 'Сервер перенаправляет запросы. Укажите конечный адрес рабочего пространства.',
  denied: 'Сервер запретил это действие.',
  expired: 'Сессия истекла. Войдите снова.',
  unsupported: 'Сервер не поддерживает эту операцию.',
  invalid: 'Неожиданный ответ Rocket.Chat. Проверьте адрес и версию сервера.',
  large: 'Превышен допустимый размер.',
  rate: 'Слишком много запросов. Повторите чуть позже.',
  server: 'Сервер временно недоступен.',
  login: 'Проверьте логин и пароль.',
  '2fa': 'Для входа нужен код подтверждения.',
  'bad-code': 'Код не подошёл. Попробуйте ещё раз.',
  missing: 'Объект не найден или уже недоступен.',
  'missing-upload': 'Сервер больше не хранит временный файл. Нажмите «Повторить», чтобы загрузить его заново.',
  cancel: 'Действие отменено.',
  storage: 'Не удалось сохранить данные на устройстве.',
  conflict: 'Такой объект уже существует.',
  'invalid-server': 'Укажите HTTPS-адрес сервера без логина, пароля и параметров.',
}

export class ClientError extends Error {
  factor?: 'email' | 'totp'
  constructor(public readonly reason: Reason, explanation?: string, public readonly retryMs?: number) {
    super(explanation ?? descriptions[reason])
  }
}

export function problem(error: unknown) {
  if (error instanceof ClientError) return error
  if (error instanceof DOMException && error.name === 'AbortError') return new ClientError('cancel')
  switch (error) {
    case 'file-too-large':
    case 'response-too-large': return new ClientError('large')
    case 'redirect': return new ClientError('redirect')
    case 'invalid-server':
    case 'invalid-path': return new ClientError('invalid-server')
    case 'denied': return new ClientError('denied')
    case 'not-found': return new ClientError('missing')
    case 'cancelled': return new ClientError('cancel')
    case 'invalid-upload': return new ClientError('invalid', 'Не удалось прочитать вложение. Проверьте файл и его имя.')
    case 'upload-error': return new ClientError('storage', 'Ошибка подготовки файла к отправке.')
    case 'busy': return new ClientError('rate', 'Слишком много одновременных загрузок.', 5000)
    default: return new ClientError('offline')
  }
}

export interface RetryHeaders {
  date?: string | null
  retryAfter?: string | null
  rateLimitReset?: string | null
}

function retryDelay({ date, retryAfter, rateLimitReset }: RetryHeaders, timeToReset: unknown) {
  const now = Date.parse(date ?? '') || Date.now()
  const retry = retryAfter?.trim()
  // Rocket.Chat sends an epoch in milliseconds. Use its clock even when the device is out of sync.
  const wait = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry ?? '') - now
  const reset = rateLimitReset && /^\d+$/.test(rateLimitReset) ? Number(rateLimitReset) - now : NaN
  const delay = [wait, timeToReset, reset].find((ms): ms is number =>
    typeof ms === 'number' && Number.isSafeInteger(ms) && ms >= 0 && ms <= 2147483647)
  return Math.max(1000, delay ?? 15000)
}

export function responseError(status: number, tag: string, login: boolean, headers: RetryHeaders = {}, timeToReset?: unknown) {
  if (/totp-invalid|invalid-totp|invalid-2fa|2fa-invalid/i.test(tag)) return new ClientError('bad-code')
  if (/totp-required|2fa-required|two-factor-required/i.test(tag)) return new ClientError('2fa')
  if (status === 429 || /too-many-requests/i.test(tag)) {
    return new ClientError('rate', undefined, retryDelay(headers, timeToReset))
  }
  if (status >= 500) return new ClientError('server')
  if (status === 401) return new ClientError(login ? 'login' : 'expired')
  if (status === 403 || /not-allowed|not-authorized|action-not-allowed|permission-denied/i.test(tag)) return new ClientError('denied')
  if (/invalid-message|message-not-found|invalid-room|room-not-found|invalid-file/i.test(tag)) return new ClientError('missing')
  if (status === 404 || status === 405) return new ClientError('unsupported')
  if (status === 409 || /duplicate|already-exists|already-taken/i.test(tag)) return new ClientError('conflict')
  if (status === 413 || /size-exceeded|too-large|too-long/i.test(tag)) return new ClientError('large')
  if (status >= 300 && status < 400) return new ClientError('redirect')
  return new ClientError(login ? 'login' : 'invalid', login ? undefined : 'Сервер отклонил запрос. Проверьте данные и права доступа.')
}
