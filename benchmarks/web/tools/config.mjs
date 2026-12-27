import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const web = fileURLToPath(new URL('../', import.meta.url))
export const repo = resolve(web, '../..')
export const dist = resolve(web, 'dist')
export const apps = ['sloy', 'react', 'expo', 'flutter', 'flutter-wasm']
// Extra builds for A/B runs leave the regular five-application suite intact.
export const buildable = [...apps, 'sloy-page', 'sloy-stack']
export const measurable = [...buildable, 'sloy-base', 'sloy-page-base', 'react-base']
export const engines = ['webkit', 'chromium']
export const labels = {
  sloy: 'Sloy',
  'sloy-page': 'Sloy · Page',
  'sloy-stack': 'Sloy · Stack',
  'sloy-base': 'Sloy · база',
  'sloy-page-base': 'Page · база',
  react: 'React + TS',
  'react-base': 'React · база',
  expo: 'Expo · RN Web',
  flutter: 'Flutter JS',
  'flutter-wasm': 'Flutter Wasm',
}

// On a complete pair of even-sized blocks, balance positions and adjacent
// application pairs independently for each browser and workload order.
// In a row, jump +1, -2, +3, ... to visit every other build once.
export function roundOrder({ apps, rounds }, round) {
  const n = apps.length
  if (n % 2 || rounds < 2 * n) return apps.map((_, i) => apps[(i + round) % n])
  const start = round + Math.floor(round / n)
  return apps.map((_, i) => {
    const offset = i % 2 ? (i + 1) / 2 : -i / 2
    return apps[(start + offset + n) % n]
  })
}
