import { decode64, encode64 } from '../../domain/base64'
import { ClientError } from '../errors'
import { number, object, required, string, type Json } from '../decode'

export interface CipherContent {
  algorithm: 'rc.v2.aes-sha2'
  kid: string
  iv: string
  ciphertext: string
}

export interface SessionKey {
  kid: string
  key: CryptoKey
}

export interface IdentityKeys {
  publicKey: string
  privateKey: CryptoKey
}

const rsa = { name: 'RSA-OAEP', hash: 'SHA-256' }
const utf8 = new TextEncoder()
const decode = new TextDecoder('utf-8', { fatal: true })
const subtle = () => crypto.subtle

export const encryptionError = (reason: string) => new ClientError('denied', reason)
function malformed(): never { throw encryptionError('Неверный формат ключа или зашифрованного сообщения.') }

// Rocket.Chat's Binary codec treats each code unit of the key password as a single byte.
function binary(text: string) {
  if (/[^\u0000-\u00ff]/.test(text)) throw encryptionError('Для совместимости используйте в пароле E2EE латинские буквы, цифры и знаки.')
  return Uint8Array.from(text, c => c.charCodeAt(0))
}

async function wrappingKey(password: string, salt: string, iterations: number, legacy: boolean) {
  if (!password || !salt || !Number.isInteger(iterations) || iterations < 1 || iterations > 2000000) malformed()
  const input = binary(password)
  try {
    const base = await subtle().importKey('raw', input, 'PBKDF2', false, ['deriveKey'])
    return await subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations, salt: binary(salt) },
      base, { name: legacy ? 'AES-CBC' : 'AES-GCM', length: 256 }, false, legacy ? ['decrypt'] : ['encrypt', 'decrypt'])
  } finally { input.fill(0) }
}

export async function protectPrivateKey(userId: string, password: string, key: CryptoKey) {
  const salt = `v2:${userId}:${crypto.randomUUID()}`
  const iterations = 100000
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const protector = await wrappingKey(password, salt, iterations, false)
  const data = utf8.encode(JSON.stringify(await subtle().exportKey('jwk', key)))
  try {
    const encrypted = await subtle().encrypt({ name: 'AES-GCM', iv }, protector, data)
    return JSON.stringify({ salt, iterations, iv: encode64(iv), ciphertext: encode64(encrypted) })
  } finally { data.fill(0) }
}

export async function unlockIdentity(userId: string, password: string, publicKey: string, stored: string): Promise<IdentityKeys> {
  try {
    const envelope = object(JSON.parse(stored))
    const legacy = string(envelope.$binary) ? decode64(required(envelope.$binary)) : undefined
    const iv = legacy ? legacy.slice(0, 16) : decode64(required(envelope.iv))
    const ciphertext = legacy ? legacy.slice(16) : decode64(required(envelope.ciphertext))
    if (iv.length !== 12 && iv.length !== 16) malformed()
    const base = await wrappingKey(password, legacy ? userId : required(envelope.salt), legacy ? 1000 : number(envelope.iterations), iv.length === 16)
    const decrypted = new Uint8Array(await subtle().decrypt({ name: base.algorithm.name, iv }, base, ciphertext))
    try {
      const parsed = object(JSON.parse(decode.decode(decrypted)))
      const pub = object(JSON.parse(publicKey))
      if (parsed.kty !== 'RSA' || !parsed.n || pub.n !== parsed.n || pub.e !== parsed.e) malformed()
      const privateKey = await subtle().importKey('jwk', parsed, rsa, true, ['decrypt'])
      return { privateKey, publicKey }
    } finally { decrypted.fill(0) }
  } catch (error) {
    if (error instanceof ClientError) throw error
    throw encryptionError('Не удалось открыть ключи. Проверьте пароль сквозного шифрования.')
  }
}

export async function createIdentity(): Promise<IdentityKeys> {
  const pair = await subtle().generateKey({ ...rsa, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt'])
  return { publicKey: JSON.stringify(await subtle().exportKey('jwk', pair.publicKey)), privateKey: pair.privateKey }
}

export async function createSession(): Promise<SessionKey> {
  const key = await subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
  return { kid: crypto.randomUUID(), key }
}

export async function wrapSession(session: SessionKey, publicKey: string) {
  const jwk = object(JSON.parse(publicKey))
  if (jwk.kty !== 'RSA' || jwk.d) malformed()
  const recipient = await subtle().importKey('jwk', jwk, rsa, false, ['encrypt'])
  const payload = utf8.encode(JSON.stringify(await subtle().exportKey('jwk', session.key)))
  try {
    const wrapped = await subtle().encrypt({ name: rsa.name }, recipient, payload)
    if (wrapped.byteLength !== 256) malformed()
    return session.kid + encode64(wrapped)
  } finally { payload.fill(0) }
}

export async function unwrapSession(wrapped: string, privateKey: CryptoKey, roomKeyId?: string): Promise<SessionKey> {
  const kid = wrapped.slice(0, -344) || roomKeyId
  if (wrapped.length < 344 || !kid || roomKeyId && kid !== roomKeyId) malformed()
  const raw = new Uint8Array(await subtle().decrypt({ name: rsa.name }, privateKey, decode64(wrapped.slice(-344))))
  try {
    const jwk = object(JSON.parse(decode.decode(raw)))
    if (jwk.kty !== 'oct' || jwk.alg !== 'A256GCM' && jwk.alg !== 'A128CBC') malformed()
    const name = jwk.alg === 'A256GCM' ? 'AES-GCM' : 'AES-CBC'
    return { kid, key: await subtle().importKey('jwk', jwk, name, true, ['encrypt', 'decrypt']) }
  } finally { raw.fill(0) }
}

export async function encryptContent(session: SessionKey, data: Json): Promise<CipherContent> {
  const name = session.key.algorithm.name
  const iv = crypto.getRandomValues(new Uint8Array(name === 'AES-GCM' ? 12 : 16))
  const bytes = utf8.encode(JSON.stringify(data))
  try {
    const ciphertext = await subtle().encrypt({ name, iv }, session.key, bytes)
    return { algorithm: 'rc.v2.aes-sha2', kid: session.kid, iv: encode64(iv), ciphertext: encode64(ciphertext) }
  } finally { bytes.fill(0) }
}

export async function decryptContent(keys: ReadonlyMap<string, SessionKey>, value: unknown): Promise<Json> {
  const item = typeof value === 'string' ? { algorithm: 'rc.v1.aes-sha2', ciphertext: value } : object(value)
  const payload = required(item.ciphertext)
  if (item.algorithm !== 'rc.v2.aes-sha2' && item.algorithm !== 'rc.v1.aes-sha2') malformed()
  const legacy = item.algorithm === 'rc.v1.aes-sha2'
  const kid = legacy ? payload.slice(0, 12) : required(item.kid)
  const session = keys.get(kid)
  if (!session) throw encryptionError('Для этого сообщения нужен другой ключ комнаты.')
  const encrypted = decode64(legacy ? payload.slice(12) : payload)
  const iv = legacy ? encrypted.slice(0, 16) : decode64(required(item.iv))
  const name = session.key.algorithm.name
  if (iv.length !== (name === 'AES-GCM' ? 12 : 16)) malformed()
  const plaintext = await subtle().decrypt({ name, iv }, session.key, legacy ? encrypted.slice(16) : encrypted)
  const data = object(JSON.parse(decode.decode(plaintext)))
  if (!Object.keys(data).length) malformed()
  return data
}
