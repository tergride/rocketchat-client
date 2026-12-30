export function listSelection(value: string, start: number, end: number, ordered: boolean) {
  const from = start ? value.lastIndexOf('\n', start - 1) + 1 : 0
  const after = value.indexOf('\n', end > start && value[end - 1] === '\n' ? end - 1 : end)
  const to = after < 0 ? value.length : after
  const lines = value.slice(from, to).split('\n')
  const current = ordered ? /^\d{1,9}\.\s+/ : /^[-+*]\s+/
  const remove = lines.every(line => current.test(line))
  const content = lines.map((line, index) => {
    const body = line.replace(/^(?:[-+*]|\d{1,9}\.)\s+/, '')
    if (remove) return body
    return (ordered ? (index + 1) + '. ' : '- ') + body
  }).join('\n')
  return { from, to, content }
}
