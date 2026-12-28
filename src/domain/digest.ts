const utf8 = new TextEncoder()
export const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('')

export const digest = async (value: string) => hex(await crypto.subtle.digest('SHA-256', utf8.encode(value)))
