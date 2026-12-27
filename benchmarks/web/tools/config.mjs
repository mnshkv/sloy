import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const web = fileURLToPath(new URL('../', import.meta.url))
export const repo = resolve(web, '../..')
export const dist = resolve(web, 'dist')
export const apps = ['sloy', 'react', 'expo', 'flutter', 'flutter-wasm']
export const engines = ['webkit', 'chromium']
export const labels = {
  sloy: 'Sloy',
  react: 'React + TS',
  expo: 'Expo · RN Web',
  flutter: 'Flutter JS',
  'flutter-wasm': 'Flutter Wasm',
}
