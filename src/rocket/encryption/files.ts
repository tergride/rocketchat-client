import type { EncryptedFile, Outgoing } from '../../domain/model'
import { digest } from '../../domain/digest'
import { decode64, encode64 } from '../../domain/base64'
import { encryptionError } from './codec'

async function hash(data: ArrayBuffer) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return [...hash].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function encryptFile(file: Blob, name: string) {
  const key = await crypto.subtle.generateKey({ name: 'AES-CTR', length: 256 }, true, ['encrypt', 'decrypt'])
  const counter = crypto.getRandomValues(new Uint8Array(16))
  const raw = await file.arrayBuffer()
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-CTR', counter, length: 64 }, key, raw)
  const metadata: EncryptedFile = { key: await crypto.subtle.exportKey('jwk', key), iv: encode64(counter), hash: await hash(raw) }
  return { file: new Blob([encrypted], { type: 'application/octet-stream' }), name: await digest(name), metadata }
}

export async function decryptFile(file: Blob, type: string, metadata: EncryptedFile) {
  const counter = decode64(metadata.iv)
  if (metadata.key.kty !== 'oct' || counter.length !== 16 || !metadata.hash) throw encryptionError('errors.metadata')
  const key = await crypto.subtle.importKey('jwk', metadata.key, 'AES-CTR', false, ['decrypt'])
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-CTR', counter, length: 64 }, key, await file.arrayBuffer())
  if (await hash(plaintext) !== metadata.hash) throw encryptionError('errors.damaged')
  return new Blob([plaintext], { type })
}

export function fileInfo(name: string, type: string, metadata: EncryptedFile, description?: string) {
  return {
    name, type, ...(description && { description }), typeGroup: type.split('/')[0], encryption: { key: metadata.key, iv: metadata.iv }, hashes: { sha256: metadata.hash },
  }
}

export function fileMessage(post: Outgoing) {
  const file = post.file
  if (!file?.encryption || !file.uploadedId || !file.url) throw encryptionError('errors.missingConfirmation')
  const { name, type, size } = file
  const info = fileInfo(name, type, file.encryption, file.description)
  const group = info.typeGroup || ''
  const descriptor = { name, type, size, ...(file.description && { description: file.description }), _id: file.uploadedId, format: name.includes('.') ? name.split('.').at(-1) : '' }
  const media = ['image', 'audio', 'video'].includes(group) ? {
    [group + '_type']: type, [group + '_size']: size, [group + '_url']: file.url,
  } : { size, format: descriptor.format }
  const attachment = {
    title: name, ...(file.description && (group === 'image' ? { image_alt: file.description } : { description: file.description })), type: 'file', title_link: file.url, title_link_download: true, fileId: file.uploadedId,
    encryption: info.encryption, hashes: info.hashes, ...media,
  }
  return { info, body: { attachments: [attachment], file: descriptor, files: [descriptor], msg: post.text } }
}
