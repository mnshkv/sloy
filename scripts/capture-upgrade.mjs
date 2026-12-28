// Maintainer command. Pass the root of a verified, unpacked previous SDK.
// It imports that SDK, never a user application. Only public checksums go into the CLI.
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { starters } from './distribution.mjs'
import { hash, runtimeFiles } from './upgrade-files.mjs'

if (process.argv.length !== 3) throw new Error('node scripts/capture-upgrade.mjs <unpacked-sloy-sdk>')
const sdk = await import(pathToFileURL(join(resolve(process.argv[2]), 'scripts/new.mjs')).href)
const files = new Map()
for (const preset of starters.values()) {
  for (const target of sdk.targets)
    for (const theme of sdk.themes) {
      for (const [path, data] of runtimeFiles(sdk.createApp, { ...preset, target, theme })) {
        if (!files.has(path)) files.set(path, new Set())
        files.get(path).add(hash(data))
      }
    }
}
const allowed = Object.fromEntries(
  [...files.keys()].sort().map(path => [path, [...files.get(path)].sort()]),
)
console.log(JSON.stringify({ version: sdk.version, files: allowed }, null, 2))
