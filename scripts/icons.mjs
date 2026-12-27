import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync } from 'node:fs'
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
      svg.render().asPng(),
    )
  }
}
