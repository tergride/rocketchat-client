import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')

test('UI styles use the shared palette, type scale and radii, and reference existing tokens', () => {
  const sources = import.meta.glob(['../src/App.vue', '../src/ui/**/*.{css,vue,ts}'], { query: '?raw' })
  const definitions = new Set<string>()
  const references = new Set<string>()
  for (const file of Object.keys(sources)) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8')
    for (const [, name] of source.matchAll(/(--[\w-]+)['"]?\s*:/g)) definitions.add(name!)
    for (const [, name] of source.matchAll(/var\((--[\w-]+)/g)) {
      if (!name!.startsWith('--reka-')) references.add(name!)
    }
    if (file.endsWith('/tokens.css')) continue
    const style = file.endsWith('.vue') ? source.split('<style').slice(1).join('') : source
    expect(style, file).not.toMatch(/#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\s*\(/i)
    expect(style, file).not.toMatch(/\b(?:font-size|border-radius):\s*[\d.]+px/)
  }
  expect([...references].filter(name => !definitions.has(name))).toEqual([])
})

test('native commands match the platform adapters, handler and target-specific capabilities', () => {
  const adapters = import.meta.glob<string>('../src/platform/*.ts', { eager: true, import: 'default', query: '?raw' })
  const commands = Object.values(adapters).join('\n').matchAll(/invoke(?:<[^>]+>)?\(['"](\w+)['"]/g)
  const manifest = read('src-tauri/build.rs').split('const COMMANDS:')[1]!.split('];')[0]!
  const declared = [...manifest.matchAll(/"(\w+)"/g)].map(match => match[1]!).sort()
  expect([...new Set(Array.from(commands, match => match[1]!))].sort()).toEqual(declared)

  const handlers = read('src-tauri/src/lib.rs').split('generate_handler![')[1]!.split('])')[0]!
  const registered = [...handlers.matchAll(/(?:#\[cfg\((.+?)\)\]\s*)?\w+::(\w+)/g)]
  expect(registered.map(match => match[2]!).sort()).toEqual(declared)
  const notices = 'any(desktop, target_os = "android")'
  const targets: Record<string, (string | undefined)[]> = {
    graphics: ['any(windows, target_os = "linux")'],
    macos: ['target_os = "macos"', notices],
    main: [undefined], desktop: ['desktop'], android: ['target_os = "android"', notices], windows: [notices], linux: [notices],
  }
  for (const [target, conditions] of Object.entries(targets)) {
    const { permissions, windows, platforms }: { permissions: string[]; windows: string[]; platforms?: string[] } =
      JSON.parse(read('src-tauri/capabilities/' + target + '.json'))
    expect(windows, target).toEqual(['main'])
    if (conditions.includes(notices)) expect(platforms, target).toEqual([target === 'macos' ? 'macOS' : target])
    const expected = registered.filter(match => conditions.includes(match[1])).map(match => 'allow-' + match[2]!.replaceAll('_', '-'))
    expect(permissions.filter(p => p.startsWith('allow-')).sort(), target).toEqual(expected.sort())
  }
})
