export function encode64(input: ArrayBuffer | Uint8Array) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  let ascii = ''
  for (let i = 0; i < bytes.length; i += 8192) ascii += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(ascii)
}

export const decode64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0))
