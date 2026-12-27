// A self-contained reference using the public Sloy renderer. Open themes.html
// directly, without a compiler, a local server or a connection to the network.
import { createThemeScope, createView, h, type ButtonStyle, type View } from '@sloy/ui'
import base from '@sloy/ui/base.css?inline'
import presets from '@sloy/ui/themes.css?inline'
import layout from './themes.css?inline'

const host = document.querySelector('main')!
// A standalone document owns its safe area. An embedded preview gets the
// width and insets of its host, even in a narrow pane on a large display.
if (window.top !== window.self) host.classList.remove('standalone')
const doc = host.attachShadow({ mode: 'open' })
// Confine the framework's document defaults to the preview. All controls,
// including the code block and its copy action, come from the package.
const scoped = (css: string) => css.replaceAll(':root', '.sample')
const style = h('style', {}, scoped(base + '\n' + presets) + '\n' + layout)
const custom = h('style')
const colors = [
  ['iris', 'Ирис'],
  ['forest', 'Хвоя'],
  ['paper', 'Бумага'],
] as const
const variants: Record<ButtonStyle, string> = {
  prominent: 'Акцентная',
  tinted: 'С оттенком',
  bordered: 'Контурная',
  plain: 'Текстовая',
  destructive: 'Удаление',
}
const swatches = h('div', { class: 'swatches', role: 'group', 'aria-label': 'Палитра' })
const dark = h('input', { type: 'checkbox' })
dark.checked = matchMedia('(prefers-color-scheme: dark)').matches
const mode = h('label', 'mode', h('span', 'mode-label', 'Тёмная'), dark)
const top = h('div', 'toolbar', swatches, mode)
const sample = h('section', { class: 'sample sl-sheet-content', 'aria-label': 'Пример компонентов' })
const variant = h(
  'select',
  { 'aria-label': 'Стиль кнопки' },
  ...Object.entries(variants).map(([id, label]) => h('option', { value: id }, label)),
)
function metric(label: string, min: number, max: number) {
  const input = h('input', { type: 'range', min, max, 'aria-label': label })
  const output = h('output')
  const row = h('label', 'metric', label, input, output)
  return { row, input, output }
}
const radius = metric('Скругление', 0, 30)
const spacing = metric('Интервал', 8, 30)
const height = metric('Высота кнопки', 44, 64)
const picker = h('input', { type: 'color', 'aria-label': 'Выбрать цвет акцента' })
const hex = h('input', {
  type: 'text',
  'aria-label': 'Цвет в HEX',
  spellcheck: 'false',
  autocomplete: 'off',
  maxlength: 7,
})
const reset = h('button', { type: 'button', class: 'reset' }, 'Сбросить')
const accent = h('div', 'accent', h('label', 'pick', 'Акцент', picker), hex)
const note = h('p', { role: 'status', class: 'note' })
const code = h('div', 'code')
const rust = h('button', { type: 'button' }, 'Rust')
const css = h('button', { type: 'button' }, 'theme.css')
const target = h('div', { class: 'target', role: 'group', 'aria-label': 'Формат кода' }, rust, css)
const tip = h('p', 'tip')
const controls = h(
  'section',
  { class: 'settings', 'aria-label': 'Настройки компонентов' },
  h('label', 'choice', 'Стиль кнопки', variant),
  accent,
  radius.row,
  spacing.row,
  height.row,
  h('div', 'footer', note, reset),
)
const result = h('section', { class: 'result', 'aria-label': 'Код для проекта' }, target, code, tip)
doc.append(style, custom, top, h('div', 'workbench', controls, sample), result)
const theme = createThemeScope(sample)
const recipe = createView<never>(code, () => {})
let palette: string = 'iris',
  active = true,
  count = 2,
  period = 'week',
  saved = false,
  showCSS = false
const preview = createView<string>(sample, event => {
  if ('input' in event) {
    const [key, value] = event.input
    if (key === 'period') period = value
    else count = Number(value)
  }
  if ('toggle' in event) active = event.toggle[1]
  saved = 'action' in event
  paint()
})

// Read both modes from the actual CSS. The exported colors therefore follow
// changes to the shipped palettes and do not depend on the viewer's OS mode.
function toHex(rgb: string) {
  return (
    '#' +
    rgb
      .match(/\d+/g)!
      .slice(0, 3)
      .map(n => Number(n).toString(16).padStart(2, '0'))
      .join('')
  )
}
function readSwatch(scheme: 'light' | 'dark') {
  sample.dataset.theme = scheme
  const probe = h('span')
  probe.style.cssText =
    'position:absolute;visibility:hidden;color:var(--sl-accent);background:var(--sl-soft);border-color:var(--sl-on-accent)'
  sample.append(probe)
  const swatch = getComputedStyle(probe)
  const value = {
    color: toHex(swatch.color),
    ink: toHex(swatch.borderTopColor),
    surface: toHex(swatch.backgroundColor),
  }
  probe.remove()
  return value
}
type Swatch = ReturnType<typeof readSwatch>
let light: Swatch, night: Swatch
const current = () => (dark.checked ? night : light)
function luminance(value: string) {
  const [r, g, b] = value
    .slice(1)
    .match(/../g)!
    .map(hex => {
      const x = parseInt(hex, 16) / 255
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
    })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function changeColor(value: string) {
  const swatch = current()
  swatch.color = value
  const brightness = luminance(value) + 0.05
  swatch.ink = brightness / 0.05 >= 1.05 / brightness ? '#000000' : '#ffffff'
  showCSS = true
  saved = false
  paint()
}
function load(id: string) {
  palette = id
  custom.textContent = ''
  theme.update({ name: id })
  const defaults = getComputedStyle(sample)
  radius.input.value = String(parseFloat(defaults.getPropertyValue('--sl-radius')))
  spacing.input.value = String(parseFloat(defaults.getPropertyValue('--sl-spacing')))
  height.input.value = String(parseFloat(defaults.getPropertyValue('--sl-control-height')))
  light = readSwatch('light')
  night = readSwatch('dark')
  saved = false
  paint()
}
for (const [id, label] of colors) {
  const item = h(
    'button',
    { type: 'button', value: id },
    h('span', { 'aria-hidden': 'true', class: 'dot ' + id }),
    label,
  )
  item.onclick = () => {
    if (palette !== id) load(id)
  }
  swatches.append(item)
}
function paint() {
  for (const btn of swatches.querySelectorAll('button'))
    btn.setAttribute('aria-pressed', String(btn.value === palette))
  sample.dataset.theme = dark.checked ? 'dark' : 'light'
  for (const metric of [radius, spacing, height]) metric.output.value = metric.input.value + ' px'
  const swatch = current()
  // Keep editor controls readable even when the chosen accent matches the surface.
  host.dataset.palette = palette
  picker.value = swatch.color
  if (hex.value.toLowerCase() !== swatch.color) hex.value = swatch.color
  hex.removeAttribute('aria-invalid')
  const ink = luminance(swatch.color) + 0.05,
    background = luminance(swatch.surface) + 0.05
  const contrast = Math.max(ink, background) / Math.min(ink, background)
  note.textContent = contrast < 4.5 ? 'Низкий контраст текста на фоне. Попробуйте другой акцент.' : ''
  const buttonStyle = variant.value as ButtonStyle
  const cssText = [
    ':root[data-sl-theme="' + palette + '"],',
    '[data-sl-theme="' + palette + '"] {',
    '  --sl-accent: light-dark(',
    '    ' + light.color + ', ' + night.color + ');',
    '  --sl-on-accent: light-dark(',
    '    ' + light.ink + ', ' + night.ink + ');',
    '  --sl-radius: ' + radius.input.value + 'px;',
    '  --sl-spacing: ' + spacing.input.value + 'px;',
    '  --sl-control-height: ' + height.input.value + 'px;',
    '}',
  ].join('\n')
  if (custom.textContent !== scoped(cssText)) custom.textContent = scoped(cssText)
  const button: View<string> = {
    kind: 'styled',
    style: { buttonStyle },
    body: { kind: 'button', text: saved ? 'Готово ✓' : 'Применить', on: 'save' },
  }
  preview.update({
    kind: 'column',
    children: [
      { kind: 'heading', text: 'Напоминания' },
      {
        kind: 'segmented',
        label: 'Период',
        value: period,
        options: [
          ['day', 'День'],
          ['week', 'Неделя'],
          ['month', 'Месяц'],
        ],
        on: 'period',
      },
      {
        kind: 'list',
        children: [
          { kind: 'switch', label: 'Уведомления', checked: active, on: 'toggle' },
          { kind: 'stepper', label: 'Повторы', value: count, min: 0, max: 10, on: 'count' },
        ],
      },
      button,
    ],
  })
  const rustStyle = buttonStyle[0].toUpperCase() + buttonStyle.slice(1)
  const rustText = [
    'use sloy::{',
    '    ButtonStyle, Theme, View,',
    '};',
    '',
    'pub fn theme() -> Theme {',
    '    Theme::new("' + palette + '")',
    '        .radius(' + radius.input.value + ')',
    '        .spacing(' + spacing.input.value + ')',
    '        .control_height(' + height.input.value + ')',
    '}',
    '',
    'pub fn action<M>(',
    '    event: M,',
    ') -> View<M> {',
    '    let kind =',
    '        ButtonStyle::' + rustStyle + ';',
    '    View::button(',
    '        "Применить", event,',
    '    )',
    '    .button_style(kind)',
    '    .theme(theme())',
    '}',
  ].join('\n')
  rust.setAttribute('aria-pressed', String(!showCSS))
  css.setAttribute('aria-pressed', String(showCSS))
  recipe.update({
    kind: 'code',
    text: showCSS ? cssText : rustText,
    copy: [showCSS ? 'Копировать CSS' : 'Копировать Rust', 'Скопировано', 'Код выделен'],
  })
  tip.textContent = showCSS
    ? 'Добавьте в конец theme.css. Цвета действуют в теме «' +
      swatches.querySelector('[aria-pressed=true]')!.textContent +
      '» (' +
      palette +
      ').'
    : 'Сохраните код в src/design.rs. В src/lib.rs добавьте mod design; и примените .theme(design::theme()) к сцене. Свои цвета скопируйте из вкладки theme.css.'
}
picker.oninput = () => changeColor(picker.value)
hex.oninput = () => {
  if (/^#?[\da-f]{6}$/i.test(hex.value)) changeColor('#' + hex.value.slice(-6).toLowerCase())
  else hex.setAttribute('aria-invalid', 'true')
}
hex.onblur = () => {
  hex.value = current().color
  hex.removeAttribute('aria-invalid')
}
hex.onkeydown = event => {
  if (event.key === 'Enter' || event.key === 'Escape') hex.blur()
}
reset.onclick = () => {
  variant.value = 'prominent'
  load(palette)
}
rust.onclick = () => {
  showCSS = false
  paint()
}
css.onclick = () => {
  showCSS = true
  paint()
}
for (const metric of [radius, spacing, height])
  metric.input.oninput = () => {
    saved = false
    paint()
  }
variant.onchange = () => {
  showCSS = false
  saved = false
  paint()
}
dark.onchange = () => {
  saved = false
  paint()
}
load(palette)
