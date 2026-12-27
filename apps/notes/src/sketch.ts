import { button, confirmDiscard, h, toolSurface, toast } from '@sloy/ui'
import type { Node as PNode } from '@tiptap/pm/model'
import type { Writer } from './writer'
import { mediaDraft } from './media'
import { problem, tool, type Glyph } from './ui'

type Point = { x: number; y: number; p: number }
type Brush = 'pen' | 'marker' | 'pencil' | 'ruler' | 'eraser'
type Stroke = { mode: Brush; color: string; width: number; points: Point[] }

export async function loadImage(file: Blob) {
  const url = URL.createObjectURL(file)
  const img = new Image()
  try {
    img.src = url
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(url)
  }
}
export function canvasBlob(canvas: HTMLCanvasElement, mime = 'image/png', quality = 0.91) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('Не удалось сохранить изображение'))),
      mime,
      quality,
    ),
  )
}

export async function draw(writer: Writer, start?: { file: Blob; node: PNode; pos: number }) {
  const editor = writer.editor
  const insert = mediaDraft(writer, start)
  const plain = !start || start.node.attrs.kind === 'drawing'
  const raster =
    start && (!plain || !Array.isArray(start.node.attrs.strokes)) ? await loadImage(start.file) : null
  if (!writer.editable || writer.editor !== editor) return
  const ratio = raster ? Math.min(1, 2400 / Math.max(raster.naturalWidth, raster.naturalHeight)) : 1
  // The sheet follows the window. The paper keeps its own coordinate space,
  // including drawings from older releases which were always 1500 × 1080.
  const portrait = start
    ? start.node.attrs.paper === 'portrait'
    : matchMedia('(max-aspect-ratio: 4/5)').matches
  const w = raster ? Math.max(1, Math.round(ratio * raster.naturalWidth)) : portrait ? 1080 : 1500
  const hh = raster ? Math.max(1, Math.round(ratio * raster.naturalHeight)) : portrait ? 1500 : 1080
  const canvas = h('canvas', {
    width: w,
    height: hh,
    'aria-label': 'Холст для рисования',
    class: 'draw-canvas',
  })
  const ctx = canvas.getContext('2d')!
  const ink = h('canvas', { width: w, height: hh })
  const ic = ink.getContext('2d')!
  const strokes: Stroke[] =
    start && plain && Array.isArray(start.node.attrs.strokes)
      ? structuredClone(start.node.attrs.strokes)
      : []
  let redo: Stroke[] = [],
    current: Stroke | undefined,
    frame = 0,
    committed = 0
  let active: number | undefined,
    mode: Brush = 'pen',
    color = '#232323',
    width = 6
  const range = h('input', { type: 'range', min: 2, max: 36, value: width, 'aria-label': 'Толщина' })
  const colors = h('div', 'draw-colors')
  const brushes = h('div', 'draw-brushes')
  const undo = tool('Отменить штрих', 'Undo2', () => {
    const s = strokes.pop()
    if (s) redo.push(s)
    render()
  })
  const repeat = tool('Вернуть штрих', 'Redo2', () => {
    const s = redo.pop()
    if (s) strokes.push(s)
    render()
  })
  const clear = tool('Очистить холст', 'Trash2', () => {
    redo = [...redo, ...strokes.splice(0).reverse()]
    render()
  })
  const original = strokes.slice()
  const modal = toolSurface(plain ? 'Рисунок' : 'Разметка', {
    cls: 'draw-sheet',
    onClose: () => {
      cancelAnimationFrame(frame)
      // Drop both large pixel buffers as soon as the sheet goes away.
      canvas.width = ink.width = 0
    },
    beforeDismiss: (_reason, signal) => {
      if (!current && original.length === strokes.length && strokes.every((s, i) => original[i] === s))
        return true
      return confirmDiscard('Вы внесли изменения в рисунок.', signal)
    },
  })
  const cancel = tool('Отмена', 'X', modal.dismiss)
  const save = tool('Готово', 'Check', async () => {
    if (current || save.disabled) return
    if (!strokes.length && !raster) {
      toast('Сделайте рисунок на холсте')
      return
    }
    await modal
      .perform(async () => {
        cancelAnimationFrame(frame)
        render()
        const png = await canvasBlob(canvas)
        if (!modal.el.open || editor !== writer.editor || !writer.editable) return
        const extra =
          plain && !raster
            ? { strokes: structuredClone(strokes), paper: portrait ? 'portrait' : 'landscape', wide: false }
            : { wide: false, description: start?.node.attrs.description }
        await insert(png, plain ? 'drawing' : 'image', plain ? 'Рисунок.png' : 'Разметка.png', extra)
        modal.close()
      }, 'Сохранение рисунка…')
      .catch(problem)
  })
  function stroke(c: CanvasRenderingContext2D, s: Stroke) {
    if (!s.points.length) return
    c.save()
    c.strokeStyle = c.fillStyle = s.color
    c.globalCompositeOperation = s.mode === 'eraser' ? 'destination-out' : 'source-over'
    c.lineCap = 'round'
    c.lineJoin = 'round'
    c.lineWidth = s.width * (s.mode === 'marker' ? 5 : s.mode === 'eraser' ? 5 : 1)
    c.globalAlpha = s.mode === 'marker' ? 0.33 : s.mode === 'pencil' ? 0.64 : 1
    const p = s.points
    c.beginPath()
    if (p.length === 1) {
      c.arc(p[0].x, p[0].y, c.lineWidth * 0.5, 0, 2 * Math.PI)
      c.fill()
    } else if (s.mode === 'ruler' || s.mode === 'marker' || s.mode === 'eraser') {
      c.moveTo(p[0].x, p[0].y)
      for (const point of s.mode === 'ruler' ? [p.at(-1)!] : p) c.lineTo(point.x, point.y)
      c.stroke()
    } else {
      let prev = p[0]
      for (let i = 1; i < p.length; i++) {
        const mid =
          i + 1 === p.length
            ? p[i]
            : { x: (p[i].x + p[i + 1].x) / 2, y: (p[i].y + p[i + 1].y) / 2, p: p[i].p }
        c.beginPath()
        c.lineWidth = Math.max(1, s.width * p[i].p * (s.mode === 'pencil' ? 0.6 : 1))
        c.moveTo(prev.x, prev.y)
        c.quadraticCurveTo(p[i].x, p[i].y, mid.x, mid.y)
        c.stroke()
        prev = mid
      }
    }
    c.restore()
  }
  function render() {
    if (!modal.el.open) return
    cancelAnimationFrame(frame)
    frame = 0
    // Rasterize a finished stroke once. Only undo/clear invalidates the layer.
    // Erasing affects the ink, never the original photo underneath it.
    if (committed > strokes.length) {
      ic.clearRect(0, 0, w, hh)
      committed = 0
    }
    while (committed < strokes.length) stroke(ic, strokes[committed++])
    ctx.clearRect(0, 0, w, hh)
    ctx.drawImage(ink, 0, 0)
    if (current) stroke(ctx, current)
    ctx.save()
    ctx.globalCompositeOperation = 'destination-over'
    if (raster) ctx.drawImage(raster, 0, 0, w, hh)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, w, hh)
    ctx.restore()
    undo.disabled = clear.disabled = !strokes.length
    repeat.disabled = !redo.length
  }
  const schedule = () => {
    if (!frame && modal.el.open) frame = requestAnimationFrame(render)
  }
  const toolbar = () => {
    const names: [Brush, string, Glyph][] = [
      ['pen', 'Ручка', 'PenLine'],
      ['pencil', 'Карандаш', 'Pencil'],
      ['marker', 'Маркер', 'Highlighter'],
      ['ruler', 'Линейка', 'Ruler'],
      ['eraser', 'Ластик', 'Eraser'],
    ]
    brushes.replaceChildren(
      ...names.map(([v, label, g]) =>
        tool(
          label,
          g,
          () => {
            mode = v
            toolbar()
          },
          v === mode ? 'active' : '',
        ),
      ),
    )
    for (const b of brushes.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.classList.contains('active')))
    colors.replaceChildren(
      ...['#232323', '#77777b', '#1b82eb', '#39a156', '#ffb400', '#f34336', '#9552d5'].map((c, i) => {
        const b = button(
          ['Чёрный', 'Серый', 'Синий', 'Зелёный', 'Жёлтый', 'Красный', 'Фиолетовый'][i],
          '',
          () => {
            color = c
            if (mode === 'eraser') mode = 'pen'
            toolbar()
          },
          'swatch' + (c === color ? ' active' : ''),
        )
        b.setAttribute('aria-pressed', String(c === color))
        b.style.setProperty('--ink-color', c)
        return b
      }),
    )
  }
  range.oninput = () => {
    width = Number(range.value)
  }
  function position(e: PointerEvent, r = canvas.getBoundingClientRect()): Point {
    return {
      x: Math.round(((e.clientX - r.left) / r.width) * w),
      y: Math.round(((e.clientY - r.top) / r.height) * hh),
      p: e.pointerType === 'pen' ? Math.max(0.12, e.pressure * 1.55) : 1,
    }
  }
  canvas.onpointerdown = e => {
    if (active !== undefined || e.button !== 0) return
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    active = e.pointerId
    current = { mode, color, width, points: [position(e)] }
    schedule()
  }
  canvas.onpointermove = e => {
    if (!current || active !== e.pointerId) return
    const events = e.getCoalescedEvents?.() || []
    const bounds = canvas.getBoundingClientRect()
    for (const event of events.length ? events : [e]) current.points.push(position(event, bounds))
    schedule()
  }
  canvas.onpointerup =
    canvas.onpointercancel =
    canvas.onlostpointercapture =
      e => {
        if (!current || active !== e.pointerId) return
        strokes.push(current)
        current = undefined
        active = undefined
        redo = []
        schedule()
      }
  modal.show(
    [
      { button: cancel, placement: 'navigation' },
      { button: save, placement: 'confirmation' },
      { button: undo, placement: 'primary', group: 'history' },
      { button: repeat, placement: 'primary', group: 'history', priority: 45 },
      { button: clear, placement: 'bottom', priority: 15 },
    ],
    h('div', 'draw-area', canvas),
    h('div', 'draw-tools', brushes, range, colors),
  )
  render()
  toolbar()
}
