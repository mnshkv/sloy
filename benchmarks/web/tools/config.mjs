import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const web = fileURLToPath(new URL('../', import.meta.url))
export const repo = resolve(web, '../..')
export const dist = resolve(web, 'dist')
export const apps = ['sloy', 'react', 'expo', 'flutter', 'flutter-wasm']
// Extra builds for A/B runs leave the regular five-application suite intact.
export const buildable = [...apps, 'sloy-page']
export const measurable = [...buildable, 'sloy-base', 'sloy-page-base']
export const engines = ['webkit', 'chromium']
export const labels = {
  sloy: 'Sloy',
  'sloy-page': 'Sloy · Page',
  'sloy-base': 'Sloy · база',
  'sloy-page-base': 'Page · база',
  react: 'React + TS',
  expo: 'Expo · RN Web',
  flutter: 'Flutter JS',
  'flutter-wasm': 'Flutter Wasm',
}
