// Excerpts can arrive truncated before the closing delimiter.
export function concealSpoilers(value: string) {
  return value.replace(/\|\|[\s\S]*?(?:\|\||$)/g, '•••')
}
