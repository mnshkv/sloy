import { h, sheet, toast } from '@sloy/ui'
import type { Worker } from 'tesseract.js'

/** All language data is served from the PWA itself. Photos never leave this device. */
export async function recognize(image: Blob): Promise<string> {
  let done = false
  let worker: Worker | undefined
  const label = h('p', 'tip', 'Загружаем русский и английский словари…')
  const progress = h('progress', { max: 100, value: 0 })
  const modal = sheet('Распознавание', [label, progress], {
    onClose: () => {
      done = true
      void worker?.terminate()
    },
  })
  let cancel!: () => void
  const cancelled = new Promise<string>(resolve => {
    cancel = () => resolve('')
  })
  modal.el.addEventListener('close', () => cancel())
  const run = async () => {
    const { createWorker, OEM } = await import('tesseract.js')
    const url = new URL('./ocr/', location.href).href
    worker = await createWorker(['rus', 'eng'], OEM.LSTM_ONLY, {
      workerPath: url + 'worker.min.js',
      corePath: url + 'core.js',
      langPath: url,
      workerBlobURL: false,
      logger: e => {
        if (e.status === 'recognizing text') {
          label.textContent = 'Распознаём текст на устройстве…'
          progress.value = Math.round(e.progress * 100)
        }
      },
    })
    if (done) {
      await worker.terminate()
      return ''
    }
    const result = await worker.recognize(image)
    return result.data.text.trim()
  }
  try {
    const text = await Promise.race([run(), cancelled])
    if (!done) {
      modal.close()
      if (!text) toast('Разборчивого текста не найдено')
    }
    return text
  } catch {
    modal.close()
    throw new Error('Не удалось распознать текст. Проверьте доступность языковых файлов.')
  }
}

export async function pdfText(file: Blob) {
  const pdf = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: true })
  task.onPassword = () => {
    void task.destroy()
  }
  try {
    const doc = await task.promise
    const chunks: string[] = []
    for (let i = 1; i <= Math.min(100, doc.numPages); i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      chunks.push(content.items.flatMap(item => ('str' in item ? [item.str] : [])).join(' '))
      page.cleanup()
    }
    return chunks.join('\n').slice(0, 200000)
  } finally {
    await task.destroy()
  }
}
