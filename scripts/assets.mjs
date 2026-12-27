import { mkdirSync, copyFileSync } from 'node:fs'
const path = 'apps/notes/public/ocr/'
mkdirSync(path, { recursive: true })
for (const locale of ['rus', 'eng'])
  copyFileSync(
    'apps/notes/node_modules/@tesseract.js-data/' +
      locale +
      '/4.0.0_best_int/' +
      locale +
      '.traineddata.gz',
    path + locale + '.traineddata.gz',
  )
copyFileSync('apps/notes/node_modules/tesseract.js/dist/worker.min.js', path + 'worker.min.js')
copyFileSync('apps/notes/node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', path + 'core.js')
copyFileSync('apps/notes/node_modules/tesseract.js-core/LICENSE', path + 'LICENSE.txt')
copyFileSync(
  'apps/notes/node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt',
  path + 'worker.min.js.LICENSE.txt',
)
