// Maintainer command. Only import verified, unpacked public SDKs, in release
// order. Never import a user project. No application bytes go into the CLI.
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { starters } from './distribution.mjs'
import { hash, runtimeFiles } from './upgrade-files.mjs'

const paths = process.argv.slice(2)
if (!paths.length) throw new Error('node scripts/capture-upgrade.mjs <oldest-sdk> [<next-sdk> …]')
const releases = []
let previous = {}
for (const path of paths) {
  const sdk = await import(pathToFileURL(join(resolve(path), 'scripts/new.mjs')).href)
  if (releases.some(item => item.version === sdk.version)) throw new Error('Duplicate SDK ' + sdk.version)
  const files = new Map()
  for (const preset of starters.values()) {
    for (const target of sdk.targets)
      for (const theme of sdk.themes) {
        for (const [file, data] of runtimeFiles(sdk.createApp, { ...preset, target, theme })) {
          if (!files.has(file)) files.set(file, new Set())
          files.get(file).add(hash(data))
        }
      }
  }
  const allowed = Object.fromEntries(
    [...files.keys()].sort().map(file => [file, [...files.get(file)].sort()]),
  )
  const delta = {}
  for (const file of [...new Set([...Object.keys(previous), ...Object.keys(allowed)])].sort()) {
    if (!isDeepStrictEqual(allowed[file], previous[file])) delta[file] = allowed[file] ?? null
  }
  releases.push({ version: sdk.version, files: delta })
  previous = allowed
}
console.log(JSON.stringify(releases, null, 2))
