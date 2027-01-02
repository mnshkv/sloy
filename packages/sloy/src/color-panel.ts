import { bindSegments, controlElement, patchControl } from './controls-extended.js'
import { h } from './dom.js'
import { activeScope } from './shortcuts.js'
import { colorHex } from './style.js'
import { controlPopup, type Surface } from './surfaces.js'
import { setSymbol } from './symbol.js'
import type { UiEvent } from './view.js'

export interface ColorPanel<M> {
  kind: 'colorPanel'
  label: string
  value: number
  on: M
  opacity?: readonly [label: string, percent: number, on: M]
  swatches?: readonly number[]
  save?: readonly [label: string, on: M]
  modes?: readonly [grid: string, spectrum: string, sliders: string]
}

// Color Picker / Color Grid. The iPhone and iPad Assets share the
// same sRGB cells, including the slightly off-white first swatch.
const palette = `fefffe ebebeb d6d6d6 c2c2c2 adadad 999999 858585 707070 5c5c5c 474747 333333 000000
00374a 011d57 11053b 2e063d 3c071b 5c0701 5a1c00 583300 563d00 666100 4f5504 263e0f
004d65 012f7b 1a0a52 450d59 551029 831100 7b2900 7a4a00 785800 8d8602 6f760a 38571a
016e8f 0042a9 2c0977 61187c 791a3d b51a00 ad3e00 a96800 a67b01 c4bc00 9ba50e 4e7a27
008cb4 0056d6 371a94 7a219e 99244f e22400 da5100 d38301 d19d01 f5ec00 c3d117 669d34
00a1d8 0061fd 4d22b2 982abc b92d5d ff4015 ff6a00 ffab01 fcc700 fefb41 d9ec37 76bb40
01c7fc 3a87fd 5e30eb be38f3 e63b7a fe6250 fe8648 feb43f fecb3e fff76b e4ef65 96d35f
52d6fc 74a7ff 864ffd d357fe ee719e ff8c82 fea57d fec777 fed977 fff994 eaf28f b1dd8b
93e3fc a7c6ff b18cfe e292fe f4a4c0 ffb5af ffc5ab fed9a8 fde4a8 fffbb9 f1f7b7 cde8b5
cbf0ff d2e2fe d8c9fe efcafe f9d3e0 ffdad8 ffe2d6 feecd4 fef1d5 fdfbdd f6fadb deeed4`
const suggestions = [
  0x34c759, 0xffcc00, 0xff8d28, 0xff383c, 0xcb30e0, 0x0088ff, 0x6155f5, 0xff2d55, 0xac7f5e,
]

const clamp = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v))) || 0
const rgb = (hex: string) => parseInt(hex.slice(1), 16)
function label(el: HTMLElement, value: string) {
  if (el.getAttribute('aria-label') !== value) el.setAttribute('aria-label', value)
}
function range(max: number) {
  return h('input', { type: 'range', min: 0, max, step: 1 })
}
function numberBox(max: number) {
  return h('input', {
    type: 'text',
    inputmode: 'numeric',
    maxlength: String(max).length,
    autocomplete: 'off',
    dir: 'ltr',
  })
}
function integer(input: HTMLInputElement, max: number, set: (n: number) => void, read: () => number) {
  input.oninput = () => {
    if (!/^\d+$/.test(input.value) || +input.value > max) {
      input.setAttribute('aria-invalid', 'true')
      return
    }
    input.removeAttribute('aria-invalid')
    set(+input.value)
  }
  input.onblur = () => {
    input.removeAttribute('aria-invalid')
    input.value = String(read())
  }
}
// Capture the pointer so a drag across cells stays inside a single
// gesture. Keyboard and assistive-technology clicks still use buttons.
function drag(el: HTMLElement, set: (x: number, y: number) => void) {
  let pointer: number | undefined
  const move = (e: PointerEvent) => {
    if (pointer !== e.pointerId || !activeScope(el)) return
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    set((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height)
  }
  el.onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary || pointer != null || !activeScope(el)) return
    pointer = e.pointerId
    el.setPointerCapture(pointer)
    move(e)
  }
  el.onpointermove = move
  el.onpointerup = e => {
    if (pointer === e.pointerId) {
      move(e)
      pointer = undefined
    }
  }
  el.onlostpointercapture = el.onpointercancel = e => {
    if (pointer === e.pointerId) pointer = undefined
  }
}

function colorGrid(set: (value: number) => void) {
  const el = h('div', { class: 'sl-color-grid', role: 'grid', dir: 'ltr' })
  const cells = palette.split(/\s+/).map((hex, i) => {
    const b = h('button', {
      type: 'button',
      role: 'gridcell',
      'aria-label': '#' + hex,
      'aria-selected': 'false',
      tabindex: -1,
    })
    b.style.backgroundColor = '#' + hex
    if (i % 12 === 0) el.append(h('div', { role: 'row' }))
    el.lastElementChild!.append(b)
    b.onclick = () => {
      if (activeScope(b)) set(parseInt(hex, 16))
    }
    return b
  })
  const indexes = new Map(cells.map((b, i) => [b.getAttribute('aria-label'), i]))
  let selected = -1,
    cursor = 0
  function point(i: number) {
    cells[cursor].tabIndex = -1
    cursor = i
    cells[i].tabIndex = 0
  }
  drag(el, (x, y) => {
    const i = clamp(Math.floor(y * 10), 9) * 12 + clamp(Math.floor(x * 12), 11)
    if (i !== selected) set(rgb(cells[i].getAttribute('aria-label')!))
  })
  el.onkeydown = e => {
    if (e.ctrlKey || e.metaKey || e.altKey || !activeScope(el)) return
    const i = cells.indexOf(e.target as HTMLButtonElement)
    if (i < 0) return
    const offset = i % 12
    let next = i
    switch (e.key) {
      case 'ArrowLeft':
        if (offset) next--
        break
      case 'ArrowRight':
        if (offset !== 11) next++
        break
      case 'ArrowUp':
        if (i >= 12) next -= 12
        break
      case 'ArrowDown':
        if (i + 12 < cells.length) next += 12
        break
      case 'Home':
        next -= offset
        break
      case 'End':
        next += 11 - offset
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
    point(clamp(next, cells.length - 1))
    cells[cursor].focus()
  }
  return {
    el,
    update(hex: string, name: string) {
      label(el, name)
      const index = indexes.get(hex) ?? -1
      if (index !== selected) {
        cells[selected]?.setAttribute('aria-selected', 'false')
        selected = index
        cells[selected]?.setAttribute('aria-selected', 'true')
      }
      if (!el.contains(document.activeElement)) point(Math.max(0, index))
      else if (index >= 0 && document.activeElement === cells[index]) point(index)
    },
  }
}

// Horizontal hue and vertical lightness. Keep the hue at the two
// achromatic endpoints, where RGB cannot carry it through an update.
function spectrum(set: (value: number) => void, ru: boolean) {
  const hue = range(360),
    light = range(100)
  label(hue, ru ? 'Тон' : 'Hue')
  label(light, ru ? 'Светлота' : 'Lightness')
  const el = h(
    'div',
    { class: 'sl-color-spectrum', role: 'group', dir: 'ltr' },
    hue,
    light,
    h('span', { 'aria-hidden': 'true' }),
  )
  function place(h: number, l: number) {
    hue.valueAsNumber = h
    light.valueAsNumber = l
    el.style.setProperty('--sl-hue', h / 3.6 + '%')
    el.style.setProperty('--sl-lightness', l + '%')
  }
  function select(h: number, l: number) {
    place(h, l)
    const a = Math.min(l, 100 - l)
    const channel = (n: number) => {
      const k = (n + h / 30) % 12
      return clamp((255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))) / 100, 255)
    }
    set((channel(0) << 16) | (channel(8) << 8) | channel(4))
  }
  drag(el, (x, y) => select(clamp(x * 360, 360), clamp((1 - y) * 100, 100)))
  hue.oninput = light.oninput = () => select(hue.valueAsNumber, light.valueAsNumber)
  return {
    el,
    update(rgb: number, name: string) {
      label(el, name)
      const r = (rgb >> 16) & 255,
        g = (rgb >> 8) & 255,
        b = rgb & 255
      const max = Math.max(r, g, b),
        min = Math.min(r, g, b),
        d = max - min
      let h = hue.valueAsNumber
      if (d) {
        const raw = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d
        h = (Math.round(raw * 60) + 360) % 360
        if (!h && hue.valueAsNumber === 360) h = 360
      }
      place(h, Math.round(((max + min) * 50) / 255))
    },
  }
}

function channels(set: (value: number) => void, ru: boolean) {
  const names = ru ? ['Красный', 'Зелёный', 'Синий'] : ['Red', 'Green', 'Blue']
  const el = h('div', { class: 'sl-color-channels', role: 'group' })
  let current = 0
  const parts = names.map((name, i) => {
    const track = range(255),
      field = numberBox(255)
    const shift = 16 - i * 8,
      mask = 255 << shift
    const value = () => (current >> shift) & 255
    const change = (n: number) => set((current & ~mask) | (n << shift))
    label(field, name)
    label(track, name)
    integer(field, 255, change, value)
    track.oninput = () => change(track.valueAsNumber)
    el.append(h('div', 'sl-color-channel', h('span', '', name), track, field))
    return () => {
      track.valueAsNumber = value()
      if (!field.hasAttribute('aria-invalid')) field.value = String(value())
      track.style.setProperty('--sl-channel-from', colorHex(current & ~mask))
      track.style.setProperty('--sl-channel-to', colorHex(current | mask))
    }
  })
  const hex = h('input', {
    type: 'text',
    maxlength: 7,
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    dir: 'ltr',
    'aria-label': 'HEX',
  })
  el.append(h('div', 'sl-color-hex', h('span', '', 'HEX'), hex))
  hex.oninput = () => {
    const raw = hex.value.replace(/^#/, '')
    if (!/^[\da-f]{6}$/i.test(raw)) return hex.setAttribute('aria-invalid', 'true')
    hex.removeAttribute('aria-invalid')
    set(parseInt(raw, 16))
  }
  hex.onblur = () => {
    hex.removeAttribute('aria-invalid')
    hex.value = colorHex(current)
  }
  el.onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing && e.target instanceof HTMLInputElement) {
      e.preventDefault()
      e.stopPropagation()
      e.target.blur()
    }
  }
  return {
    el,
    update(rgb: number, name: string) {
      current = rgb
      label(el, name)
      for (const update of parts) update()
      if (!hex.hasAttribute('aria-invalid') && hex.value !== colorHex(rgb)) hex.value = colorHex(rgb)
    },
  }
}

function alphaControl(change: (value: number) => void) {
  const track = range(100),
    field = numberBox(100)
  const heading = h('span')
  const percent = h('label', 'sl-color-percent', field, h('span', { 'aria-hidden': 'true' }, '%'))
  const el = h('div', 'sl-color-alpha', heading, h('div', 'sl-color-adjust', track, percent))
  let value = 100
  integer(field, 100, change, () => value)
  track.oninput = () => change(track.valueAsNumber)
  field.onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      e.stopPropagation()
      field.blur()
    }
  }
  return {
    el,
    update(name: string | undefined, n: number) {
      el.hidden = name === undefined
      if (name === undefined) return
      label(track, name)
      label(field, name)
      if (heading.textContent !== name) heading.textContent = name
      value = n
      field.style.setProperty('--sl-percent-digits', String(String(n).length))
      track.valueAsNumber = n
      track.setAttribute('aria-valuetext', n + '%')
      if (!field.hasAttribute('aria-invalid')) field.value = String(n)
    },
  }
}

function paint(el: HTMLElement, color: string, percent: number) {
  el.style.setProperty('--sl-rgb', color)
  el.style.setProperty('--sl-alpha', String(percent / 100))
}

function panel<M>(
  initial: ColorPanel<M>,
  recent: number[],
  send: (event: UiEvent<M>) => void,
  close: () => void,
  ru: boolean,
) {
  let model = initial
  let value = initial.value & 0xffffff
  let alpha = clamp(initial.opacity?.[1] ?? 100, 100)
  let mode = 'grid'
  const title = h('span')
  const done = h('button', { type: 'button', 'aria-label': ru ? 'Закрыть' : 'Close' })
  setSymbol(done, { icon: 'close' })
  done.onclick = close
  // The system picker supplies platform tools (including eyedroppers
  // where available), without asking for screen capture permissions.
  const system = h('input', { type: 'color', 'aria-label': ru ? 'Системная палитра' : 'System colors' })
  const icon = h('span', { 'aria-hidden': 'true' })
  setSymbol(icon, { icon: 'palette' })
  const toolbar = h('div', 'sl-color-toolbar', h('label', 'sl-color-system', icon, system), title, done)
  const segments = controlElement('segmented')
  const grid = colorGrid(setColor)
  const wheel = spectrum(n => {
    if (mode === 'spectrum') setColor(n)
  }, ru)
  const sliders = channels(n => {
    if (mode === 'sliders') setColor(n)
  }, ru)
  const alphaBar = alphaControl(setAlpha)
  const sample = h('output', { 'aria-live': 'polite', dir: 'ltr' })
  const add = h('button', { type: 'button', class: 'sl-color-add' })
  setSymbol(add, { icon: 'plus' })
  const dots = Array.from({ length: 9 }, () => h('button', { type: 'button' }))
  const buttons = h('div', 'sl-color-dots', ...dots, add)
  const saved = h('div', 'sl-color-saved', sample, buttons)
  const el = h(
    'div',
    'sl-color-panel',
    toolbar,
    segments,
    grid.el,
    wheel.el,
    sliders.el,
    alphaBar.el,
    saved,
  )
  const modes = () =>
    model.modes ?? (ru ? ['Сетка', 'Спектр', 'Ползунки'] : ['Grid', 'Spectrum', 'Sliders'])
  bindSegments(segments, key => {
    if (!activeScope(segments)) return
    mode = key
    updateMode()
  })
  system.oninput = system.onchange = () => setColor(rgb(system.value))
  function setColor(rgb: number) {
    if (!activeScope(el) || rgb === value) return
    value = rgb
    updateColor()
    send({ input: [model.on, colorHex(rgb)] })
  }
  function setAlpha(percent: number) {
    if (!activeScope(el) || !model.opacity || percent === alpha) return
    alpha = percent
    updatePreview()
    send({ input: [model.opacity[2], String(percent)] })
  }
  function swatches() {
    const saved = model.swatches ?? suggestions
    if (model.save || !recent.length) return saved
    return [...recent, ...saved.filter(c => !recent.includes(c))]
  }
  for (const [i, dot] of dots.entries())
    dot.onclick = () => {
      const color = swatches()[i]
      if (color !== undefined) setColor(color & 0xffffff)
    }
  add.onclick = () => {
    if (!activeScope(add)) return
    if (model.save) send({ action: model.save[1] })
    else {
      const i = recent.indexOf(value)
      if (i !== -1) recent.splice(i, 1)
      recent.unshift(value)
      recent.length = Math.min(recent.length, 9)
      updateSwatches()
    }
  }
  function updateSwatches() {
    label(add, model.save?.[0] ?? (ru ? 'Добавить цвет' : 'Add color'))
    const colors = swatches()
    for (const [i, dot] of dots.entries()) {
      const color = colors[i]
      if (dot.hidden !== (color === undefined)) dot.hidden = color === undefined
      if (color === undefined) continue
      const hex = colorHex(color)
      if (dot.getAttribute('aria-label') !== hex) {
        dot.style.setProperty('--sl-dot', hex)
        label(dot, hex)
      }
      const pressed = String((color & 0xffffff) === value)
      if (dot.getAttribute('aria-pressed') !== pressed) dot.setAttribute('aria-pressed', pressed)
    }
  }
  function updatePreview() {
    const hex = colorHex(value)
    if (system.value !== hex) system.value = hex
    paint(el, hex, alpha)
    alphaBar.update(model.opacity?.[0], alpha)
    const description = model.opacity ? hex + ' ' + alpha + '%' : hex
    if (sample.value !== description) sample.value = description
  }
  function updateColor() {
    const names = modes()
    if (mode === 'grid') grid.update(colorHex(value), names[0])
    else if (mode === 'spectrum') wheel.update(value, names[1])
    else sliders.update(value, names[2])
    updatePreview()
    updateSwatches()
  }
  function updateMode() {
    const [a, b, c] = modes()
    patchControl(segments, {
      kind: 'segmented',
      label: model.label,
      value: mode,
      options: [
        ['grid', a],
        ['spectrum', b],
        ['sliders', c],
      ],
      on: null,
    })
    grid.el.hidden = mode !== 'grid'
    wheel.el.hidden = mode !== 'spectrum'
    sliders.el.hidden = mode !== 'sliders'
    updateColor()
  }
  return {
    el,
    update(next: ColorPanel<M>) {
      model = next
      value = model.value & 0xffffff
      alpha = clamp(model.opacity?.[1] ?? 100, 100)
      if (title.textContent !== model.label) title.textContent = model.label
      updateMode()
    },
  }
}

/** All controls inside the editor are allocated only while the panel is open. */
export function bindColorPanel<M>(el: HTMLElement, send: (event: UiEvent<M>) => void) {
  const trigger = el as HTMLButtonElement
  const recent: number[] = []
  let frame: Surface | undefined
  let content: ReturnType<typeof panel<M>> | undefined
  let model: ColorPanel<M>
  trigger.onclick = event => {
    if (trigger.disabled || frame || !activeScope(trigger)) return
    const language = trigger.closest('[lang]')?.getAttribute('lang') || navigator.language
    content = panel(model, recent, send, () => frame?.close(), /^ru(?:-|$)/i.test(language))
    content.update(model)
    frame = controlPopup(trigger, content.el, model.label, 'sl-color-popup', event, () => {
      frame = content = undefined
    })
  }
  return (view: ColorPanel<M>, disabled: boolean) => {
    if (disabled) frame?.close()
    model = view
    const value = colorHex(model.value),
      percent = clamp(view.opacity?.[1] ?? 100, 100)
    paint(trigger, value, percent)
    label(trigger, view.label)
    trigger.setAttribute('aria-description', view.opacity ? value + ' ' + percent + '%' : value)
    trigger.disabled = disabled
    if (frame) label(frame.el, model.label)
    content?.update(model)
  }
}
