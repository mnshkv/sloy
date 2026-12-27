import { confirmDiscard, h, toolSurface, toast } from '@sloy/ui'
import { chooseFile, problem, select, tool } from './ui'
import { loadImage, canvasBlob } from './sketch'
import type { Writer } from './writer'
import { mediaDraft } from './media'

type Page = { file: File; angle: number; mode: string; margin: number }
const page = (file: File): Page => ({ file, angle: 0, mode: 'color', margin: 0 })
async function paint(page: Page, canvas: HTMLCanvasElement, limit: number) {
  const image = await loadImage(page.file)
  const { naturalWidth: w, naturalHeight: height } = image
  const scale = Math.min(1, limit / Math.max(w, height)),
    m = page.margin / 100
  const W = Math.max(1, Math.round(w * (1 - 2 * m) * scale)),
    H = Math.max(1, Math.round(height * (1 - 2 * m) * scale))
  canvas.width = page.angle % 180 ? H : W
  canvas.height = page.angle % 180 ? W : H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((page.angle * Math.PI) / 180)
  ctx.drawImage(image, w * m, height * m, w * (1 - 2 * m), height * (1 - 2 * m), -W / 2, -H / 2, W, H)
  if (page.mode !== 'color') {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height),
      d = pixels.data
    for (let i = 0; i < d.length; i += 4) {
      const l = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114
      d[i] = d[i + 1] = d[i + 2] = page.mode === 'bw' ? (l > 151 ? 255 : 0) : (l - 128) * 1.32 + 140
    }
    ctx.putImageData(pixels, 0, 0)
  }
}

export async function scan(writer: Writer, files: File[]) {
  const pages = files.map(page)
  let index = 0,
    tick = 0
  const canvas = h('canvas', { 'aria-label': 'Предпросмотр скана' })
  const mode = select('Фильтр', { color: 'Цвет', gray: 'Серый', bw: 'Ч/б' }, 'color')
  const margin = h('input', { type: 'range', min: 0, max: 35, value: 0, 'aria-label': 'Обрезать поля' })
  const counter = h('strong', { class: 'page-number', 'aria-live': 'polite' })
  const modal = toolSurface('Сканирование', {
    cls: 'draw-sheet scan-sheet',
    beforeDismiss: (_reason, signal) => confirmDiscard('Вы ещё не сохранили скан документа.', signal),
  })
  const editor = writer.editor
  const insert = mediaDraft(writer)
  const canInsert = () => modal.el.open && writer.editable && editor === writer.editor
  const prev = tool('Предыдущий лист', 'ChevronLeft', () => {
    index--
    void display()
  })
  const next = tool('Следующий лист', 'ChevronRight', () => {
    index++
    void display()
  })
  const remove = tool('Удалить страницу', 'Trash2', () => {
    pages.splice(index, 1)
    index = Math.min(index, pages.length - 1)
    void display()
  })
  const add = tool('Добавить страницу', 'PlusCircle', async () => {
    const files = await chooseFile('image/*', true, 'environment')
    if (files.length) {
      index = pages.length
      pages.push(...files.map(page))
      void display()
    }
  })
  const rotate = tool('Повернуть', 'RotateCw', () => {
    pages[index].angle += 90
    void display()
  })
  const cancel = tool('Отмена', 'X', modal.dismiss)
  const tools = h(
    'div',
    'draw-tools',
    h('div', 'draw-brushes', prev, counter, next),
    mode,
    h('label', 'crop-control', 'Поля ', margin),
  )
  const save = tool('Сохранить скан', 'Check', async () => {
    await modal
      .perform(async () => {
        const copy = pages.map(p => ({ ...p }))
        if (copy.length === 1) {
          const c = h('canvas')
          await paint(copy[0], c, 2300)
          const image = await canvasBlob(c, 'image/jpeg')
          if (!canInsert()) return
          await insert(image, 'scan', 'Скан документа.jpg')
        } else {
          const { PDFDocument } = await import('pdf-lib')
          const pdf = await PDFDocument.create()
          const c = h('canvas')
          for (const p of copy) {
            if (!canInsert()) return
            await paint(p, c, 2200)
            const jpg = await pdf.embedJpg(await (await canvasBlob(c, 'image/jpeg')).arrayBuffer())
            const page = pdf.addPage([jpg.width * 0.5, jpg.height * 0.5])
            page.drawImage(jpg, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() })
          }
          const file = new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' })
          if (!canInsert()) return
          await insert(file, 'scan', 'Скан документа.pdf')
        }
        modal.close()
      }, 'Сохранение скана…')
      .catch(problem)
  })
  async function display() {
    const p = pages[index],
      id = ++tick
    mode.value = p.mode
    margin.value = String(p.margin)
    prev.disabled = index === 0
    next.disabled = index >= pages.length - 1
    remove.disabled = pages.length < 2
    counter.textContent = index + 1 + ' из ' + pages.length
    const preview = h('canvas')
    try {
      await paint(p, preview, 1040)
      if (id !== tick) return
      canvas.width = preview.width
      canvas.height = preview.height
      canvas.getContext('2d')!.drawImage(preview, 0, 0)
    } catch {
      toast('Не удалось открыть эту фотографию')
    }
  }
  mode.onchange = () => {
    pages[index].mode = mode.value
    void display()
  }
  margin.onchange = () => {
    pages[index].margin = Number(margin.value)
    void display()
  }
  modal.show(
    [
      { button: cancel, placement: 'navigation' },
      { button: save, placement: 'confirmation' },
      { button: add, placement: 'primary', group: 'pages' },
      { button: rotate, placement: 'primary', group: 'pages' },
      { button: remove, placement: 'bottom', priority: 15 },
    ],
    h('div', 'draw-area', canvas),
    tools,
  )
  await display()
}
