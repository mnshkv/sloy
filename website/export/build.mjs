import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { starters } from '../../scripts/distribution.mjs'
import { createApp, targets, themes } from '../../scripts/new.mjs'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
// Match the two inputs that vary per user in createApp: title and crate suffix.
// Placeholders use characters the CLI cannot accept in names.
const sample = 'SloyExportExample_7F2AC9'
const suffix = digest(sample).slice(0, 12)

export async function buildTemplates(directory) {
  const temp = mkdtempSync(join(tmpdir(), 'sloy-templates-'))
  const ids = new Map()
  const files = []
  const variants = {}
  const overrides = {}
  const presets = new Map()
  let baseCount
  const chunks = []
  let length = 0

  function store(bytes, inline) {
    const hash = digest(bytes)
    if (ids.has(hash)) return ids.get(hash)
    const id = files.length
    ids.set(hash, id)
    if (inline || bytes.includes(sample) || bytes.includes(suffix)) {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      if (/[\x00\x01]/.test(text)) throw new Error('Invalid template text')
      files.push(text.replaceAll(sample, '\x00').replaceAll(suffix, '\x01'))
    } else {
      // The browser can add this stream directly to a ZIP, without inflating,
      // modifying or recompressing the SDK.
      const data = deflateRawSync(bytes, { level: 9 })
      files.push([length, data.length, bytes.length, crc32(bytes)])
      chunks.push(data)
      length += data.length
    }
    return id
  }

  function project(options) {
    const dir = createApp(join(temp, sample), options)
    const entries = readdirSync(dir, { recursive: true, withFileTypes: true })
    const paths = entries
      .filter(entry => !entry.isDirectory())
      .map(entry => {
        if (!entry.isFile()) throw new Error('Unexpected template file ' + entry.name)
        return relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/')
      })
      .sort()
    const tree = Object.fromEntries(
      paths.map(path => [
        path,
        // Compress small, nearly identical direct manifests together.
        store(readFileSync(join(dir, path)), options.target && path === 'package.json'),
      ]),
    )
    rmSync(dir, { recursive: true })
    return tree
  }

  // Keep PWA keys compatible with existing clients. Other launch modes store
  // only changed file IDs and explicit removals (null), never another SDK.
  try {
    for (const { template, compact } of starters.values()) {
      for (const theme of themes) {
        const key = [template, compact ? 'compact' : 'full', theme].join('/')
        const options = { template, compact, theme }
        presets.set(key, options)
        variants[key] = project(options)
      }
    }
    baseCount = files.length
    for (const target of targets) {
      if (target === 'pwa') continue
      overrides[target] = {}
      for (const [key, options] of presets) {
        const base = variants[key]
        const tree = project({ ...options, target })
        const changes = {}
        for (const path of Object.keys({ ...base, ...tree }))
          if (base[path] !== tree[path]) changes[path] = tree[path] ?? null
        overrides[target][key] = changes
      }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }

  const trees = Object.values(variants)
  const shared = {}
  for (const [path, id] of Object.entries(trees[0])) {
    if (!trees.every(tree => tree[path] === id)) continue
    shared[path] = id
    for (const tree of trees) delete tree[path]
  }
  // The legacy header stays readable. Only clients requesting a direct
  // launch inflate the extra templates, compressed together as one block.
  const delta = deflateRawSync(Buffer.from(JSON.stringify({ files: files.splice(baseCount), overrides })), {
    level: 9,
  })
  const header =
    JSON.stringify({ files, variants, shared, length: length + delta.length, delta: length }) + '\n'
  const data = Buffer.concat([Buffer.from(header), ...chunks, delta])
  const checksum = createHash('sha256').update(data).digest()
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'projects.bin'), Buffer.concat([checksum, data]))
}
