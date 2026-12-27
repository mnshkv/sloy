import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { PNG } from 'pngjs'

// Pack once in the SDK. Generated applications ship the PNGs and never
// need an encoder. Flat fills often compress better without row filtering.
function pack(source) {
  const decoded = PNG.sync.read(source)
  const opaque = decoded.data.every((value, index) => index % 4 !== 3 || value === 255)
  let best = source
  for (const filterType of [0, -1]) {
    const candidate = PNG.sync.write(decoded, {
      colorType: opaque ? 2 : 6,
      deflateStrategy: 0,
      filterType,
    })
    if (candidate.length < best.length) best = candidate
  }
  const result = PNG.sync.read(best)
  assert.equal(result.width, decoded.width)
  assert.equal(result.height, decoded.height)
  assert(result.data.equals(decoded.data), 'Icon compression changed pixels')
  return best
}

for (const root of process.argv.includes('--notes')
  ? ['apps/notes/public/']
  : ['templates/app/public/', 'examples/packing/public/']) {
  const icon = readFileSync(root + 'icon.svg')
  for (const size of [180, 192, 512]) {
    const svg = new Resvg(icon, {
      fitTo: { mode: 'width', value: size },
      background: size === 180 ? '#ffffff' : undefined,
    })
    writeFileSync(
      root + (size === 180 ? 'apple-touch-icon' : `icon-${size}`) + '.png',
      pack(svg.render().asPng()),
    )
  }
}
