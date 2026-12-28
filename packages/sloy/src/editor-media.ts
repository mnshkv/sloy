import { button, h } from './dom.js'
import { requestPlatform } from './platform.js'
import { menu, sheet, toast, type Surface } from './surfaces.js'
import type { FileRef } from './editor-model.js'

export function download(file: Blob, name: string) {
  const url = URL.createObjectURL(file)
  h('a', { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export function shareText(title: string, text: string, owner: HTMLElement, signal: AbortSignal) {
  if (typeof navigator.share === 'function') {
    void requestPlatform({ share: { title, text } }, signal).then(error => {
      if (error && error !== 'cancelled')
        toast('Не удалось поделиться документом', undefined, undefined, signal)
    })
  } else {
    const area = h('textarea', {
      class: 'sl-field',
      rows: 6,
      readonly: true,
      'aria-label': 'Текст документа',
    })
    area.value = text
    return sheet(
      'Поделиться',
      [
        area,
        button(
          'Сохранить текст',
          'Сохранить текст',
          () => download(new Blob([text], { type: 'text/plain;charset=utf-8' }), title + '.txt'),
          'sl-button',
        ),
      ],
      {
        owner,
        label: 'Копировать',
        submit: async () => {
          if ((await requestPlatform({ copyText: text }, signal)) === null || signal.aborted) return true
          area.focus()
          area.select()
          return false
        },
      },
    )
  }
}

export function pickFile(picked: (files: File[]) => void, kind: 'camera' | 'image' | 'any' = 'any') {
  const input = h('input', { type: 'file', multiple: kind !== 'camera' })
  if (kind !== 'any') input.accept = kind === 'image' ? 'image/*,video/*' : 'image/*'
  if (kind === 'camera') input.setAttribute('capture', 'environment')
  input.onchange = () => {
    if (input.files?.length) picked([...input.files])
  }
  input.click()
}

/** The binary stays in IndexedDB until its placeholder approaches the viewport. */
export function mediaView(file: FileRef, load: () => Promise<Blob | undefined>, signal: AbortSignal) {
  const card = h('div', { class: 'sl-file', contenteditable: 'false' })
  const image = file.mime.startsWith('image/') && file.mime !== 'image/svg+xml'
  const icon = h('span', { 'aria-hidden': true }, image ? '▧' : '↧')
  const label = button(
    file.name,
    h('span', 'sl-file-title', icon, h('span', '', file.name)),
    () => void open(),
    'sl-file-open',
  )
  card.append(label)
  let url: string | undefined,
    preview: Surface | undefined,
    pending: Promise<Blob | undefined> | undefined,
    disposed = false
  const get = () => (pending ??= load().catch(() => undefined))
  async function open() {
    const blob = await get()
    if (disposed) return
    if (!blob) {
      toast('Вложение недоступно', undefined, undefined, signal)
      return
    }
    if (image) {
      url ??= URL.createObjectURL(blob)
      preview = sheet(
        file.name,
        [
          h('img', { src: url, class: 'sl-full-image', alt: file.name }),
          button('Сохранить файл', 'Сохранить файл', () => download(blob, file.name), 'sl-button'),
        ],
        {
          done: 'Готово',
          owner: card,
          onClose: () => {
            preview = undefined
          },
        },
      )
    } else download(blob, file.name)
  }
  let observer: IntersectionObserver | undefined
  if (image || file.mime.startsWith('audio/') || file.mime.startsWith('video/')) {
    observer = new IntersectionObserver(
      entries => {
        if (!entries.some(e => e.isIntersecting)) return
        observer?.disconnect()
        void get().then(blob => {
          if (disposed || !blob) return
          url ??= URL.createObjectURL(blob)
          if (image) {
            const img = h('img', { src: url, alt: file.name, decoding: 'async', draggable: 'false' })
            img.onerror = () => label.replaceChildren(file.name)
            label.replaceChildren(img)
          } else {
            card.prepend(
              file.mime.startsWith('audio/')
                ? h('audio', { src: url, controls: true, preload: 'metadata' })
                : h('video', { src: url, controls: true, playsinline: true, preload: 'metadata' }),
            )
          }
        })
      },
      { rootMargin: '400px' },
    )
    observer.observe(card)
  }
  return {
    card,
    dispose() {
      disposed = true
      preview?.close()
      observer?.disconnect()
      if (url) URL.revokeObjectURL(url)
    },
  }
}

type Stroke = { color: string; points: number[][] }
export function sketch(attach: (files: File[]) => void, owner?: HTMLElement) {
  const canvas = h('canvas', { width: 1200, height: 880, 'aria-label': 'Область рисунка' })
  const ctx = canvas.getContext('2d')!
  let color = '#1d1b20',
    pointer = -1
  const history: Stroke[] = []
  const colors = h('div', 'sl-ink')
  const undo = button('Отменить штрих', '↶', () => {
    history.pop()
    pointer = -1
    redraw()
  })
  for (const [label, value] of [
    ['Чёрный', '#1d1b20'],
    ['Синий', '#0088ff'],
    ['Красный', '#ff383c'],
    ['Зелёный', '#248a3d'],
    ['Жёлтый', '#ffcc00'],
  ]) {
    const b = button(label, '', () => {
      color = value
      colors.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false')
      b.setAttribute('aria-pressed', 'true')
    })
    b.setAttribute('aria-pressed', String(value === color))
    b.style.setProperty('--ink', value)
    colors.append(b)
  }
  colors.append(undo)
  function segment(a: number[], b: number[], color: string) {
    ctx.strokeStyle = color
    ctx.lineWidth = b[2]
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(a[0], a[1])
    ctx.lineTo(b[0] + 0.01, b[1] + 0.01)
    ctx.stroke()
  }
  function redraw() {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    for (const stroke of history)
      stroke.points.forEach((p, i) => segment(stroke.points[i - 1] ?? p, p, stroke.color))
    undo.disabled = !history.length
  }
  const draw = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return
    const stroke = history.at(-1)!
    const r = canvas.getBoundingClientRect()
    for (const event of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
      const p = [
        ((event.clientX - r.x) * canvas.width) / r.width,
        ((event.clientY - r.y) * canvas.height) / r.height,
        3 + event.pressure * 9,
      ]
      segment(stroke.points.at(-1) ?? p, p, stroke.color)
      stroke.points.push(p)
    }
  }
  canvas.onpointerdown = e => {
    if (pointer !== -1) return
    pointer = e.pointerId
    canvas.setPointerCapture(pointer)
    history.push({ color, points: [] })
    undo.disabled = false
    draw(e)
  }
  canvas.onpointermove = draw
  canvas.onpointercancel = canvas.onpointerup = e => {
    if (e.pointerId === pointer) pointer = -1
  }
  redraw()
  return sheet('Рисунок', [h('div', 'sl-drawing', canvas, colors)], {
    owner,
    label: 'Вставить',
    submit: async () => {
      if (!history.length) throw new Error('Нарисуйте что-нибудь')
      const blob = await new Promise<Blob | null>(ok => canvas.toBlob(ok, 'image/png'))
      if (!blob) throw new Error('Не удалось сохранить рисунок')
      attach([new File([blob], 'Рисунок.png', { type: blob.type })])
    },
  })
}

export function audioNote(attach: (files: File[]) => void, owner?: HTMLElement) {
  const status = h('p', { role: 'status' }, 'Подключение микрофона…')
  let microphone: MediaStream | undefined,
    recorder: MediaRecorder | undefined,
    closed = false
  let finish: Promise<Blob> | undefined
  const stop = () => {
    microphone?.getTracks().forEach(t => t.stop())
  }
  const dialog = sheet('Аудиозапись', [status], {
    owner,
    label: 'Завершить',
    onClose: () => {
      closed = true
      stop()
    },
    submit: async () => {
      if (!recorder || !finish) return false
      if (recorder.state !== 'inactive') recorder.stop()
      const blob = await finish
      if (!blob.size) throw new Error('Запись пуста')
      const name = blob.type.includes('mp4') ? 'Аудио.m4a' : 'Аудио.webm'
      attach([new File([blob], name, { type: blob.type })])
    },
  })
  dialog.ok.disabled = true
  void navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then(stream => {
      microphone = stream
      if (closed) {
        stop()
        return
      }
      const data: Blob[] = []
      recorder = new MediaRecorder(stream)
      const r = recorder
      finish = new Promise(resolve => {
        r.ondataavailable = e => data.push(e.data)
        r.onstop = () => {
          stop()
          resolve(new Blob(data, { type: r.mimeType || data[0]?.type }))
        }
      })
      r.start()
      status.textContent = 'Идёт запись'
      dialog.ok.disabled = false
    })
    .catch(() => {
      stop()
      status.textContent = 'Нет доступа к микрофону'
    })
  return dialog
}
export function attachmentMenu(
  anchor: HTMLButtonElement,
  attach: (files: File[]) => void,
  own: (s: Surface) => void,
) {
  return menu(
    anchor,
    [
      { text: 'Фото или видео', action: () => pickFile(attach, 'image') },
      { text: 'Снять фото', action: () => pickFile(attach, 'camera') },
      { text: 'Выбрать файл', action: () => pickFile(attach) },
      !!navigator.mediaDevices?.getUserMedia &&
        typeof MediaRecorder !== 'undefined' && {
          text: 'Записать аудио',
          action: () => own(audioNote(attach, anchor)),
        },
    ],
    'Вложение',
  )
}
