// A self-contained reference using the public Sloy renderer. Open themes.html
// directly, without a compiler, a local server or a connection to the network.
import palettes from './palettes.json'
import {
  colorVariables,
  colorLuminance,
  colorHex,
  contrastingInk,
  type ColorRole,
  type ColorPair,
  createThemeScope,
  createView,
  h,
  type ButtonStyle,
  type View,
} from '@sloy/ui'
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
const colors = [
  ['hig', 'HIG'],
  ['material3', 'Material 3'],
] as const
type Palette = keyof typeof palettes
const roles: Record<ColorRole, string> = {
  accent: 'Акцент',
  onAccent: 'Текст на акценте',
  background: 'Фон',
  panel: 'Поверхность',
  text: 'Текст',
  muted: 'Подписи',
  divider: 'Разделитель',
  danger: 'Ошибка',
  onDanger: 'Текст ошибки',
  outline: 'Контур',
  secondaryContainer: 'Фон выделения',
  onSecondaryContainer: 'Текст выделения',
}
const keys = Object.keys(colorVariables) as ColorRole[]
let custom: Partial<Record<ColorRole, ColorPair>> = {}
const role = h(
  'select',
  { 'aria-label': 'Роль' },
  ...keys.map(key => h('option', { value: key }, roles[key])),
)
const swatch = h('select', { 'aria-label': 'Палитра' })
const clear = h(
  'button',
  { type: 'button', class: 'reset clear', 'aria-label': 'Сбросить цвет', title: 'Сбросить цвет' },
  '↺',
)
const variants: Record<Exclude<ButtonStyle, 'elevated'>, string> = {
  prominent: 'Акцентная',
  tinted: 'С оттенком',
  bordered: 'Контурная',
  plain: 'Текстовая',
  destructive: 'Удаление',
}
const swatches = h('div', { class: 'swatches', role: 'group', 'aria-label': 'Тема' })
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
const picker = h('input', { type: 'color', 'aria-label': 'Выбрать цвет' })
const hex = h('input', {
  type: 'text',
  'aria-label': 'Цвет в HEX',
  spellcheck: 'false',
  autocomplete: 'off',
  maxlength: 7,
})
const reset = h('button', { type: 'button', class: 'reset' }, 'Сбросить')
const channel = h('span')
const accent = h('div', 'accent', h('label', 'pick', channel, picker), hex, clear)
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
  h('label', 'choice', 'Роль', role),
  h('label', 'choice', 'Палитра', swatch),
  accent,
  radius.row,
  spacing.row,
  height.row,
  h('div', 'footer', note, reset),
)
const result = h('section', { class: 'result', 'aria-label': 'Код для проекта' }, target, code, tip)
doc.append(style, top, h('div', 'workbench', controls, sample), result)
const theme = createThemeScope(sample)
const recipe = createView<never>(code, () => {})
let palette: Palette = 'hig',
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

const currentRole = () => role.value as ColorRole
const channelIndex = () => (dark.checked ? 1 : 0)
function pair(key: ColorRole): ColorPair {
  const set = custom[key]
  if (set) return set
  const background =
    key === 'onAccent'
      ? custom.accent
      : key === 'onDanger'
        ? custom.danger
        : key === 'onSecondaryContainer'
          ? custom.secondaryContainer
          : undefined
  if (background) return [contrastingInk(background[0]), contrastingInk(background[1])]
  const [light, night] = palettes[palette].colors[key]
  return [parseInt(light, 16), parseInt(night, 16)]
}
function changeColor(value: string) {
  const next: [number, number] = [...pair(currentRole())]
  next[channelIndex()] = parseInt(value.slice(-6), 16)
  custom[currentRole()] = next
  saved = false
  paint()
}
function load(id: Palette) {
  palette = id
  const preset = palettes[id]
  radius.input.value = String(preset.radius)
  spacing.input.value = String(preset.spacing)
  height.input.value = String(preset.height)
  swatch.replaceChildren(
    h('option', { value: '', disabled: true }, 'По умолчанию'),
    ...preset.swatches.map(([label], i) => h('option', { value: String(i) }, label)),
  )
  saved = false
  paint()
}
role.onchange = () => paint()
swatch.onchange = () => {
  if (!swatch.value) return
  const [, a, b] = palettes[palette].swatches[Number(swatch.value)]
  custom[currentRole()] = [parseInt(a, 16), parseInt(b, 16)]
  saved = false
  paint()
}
clear.onclick = () => {
  delete custom[currentRole()]
  saved = false
  paint()
}
function low(a: ColorRole, b: ColorRole) {
  const x = colorLuminance(pair(a)[channelIndex()]) + 0.05
  const y = colorLuminance(pair(b)[channelIndex()]) + 0.05
  return Math.max(x, y) / Math.min(x, y) < 4.5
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
  theme.update({
    name: palette,
    radius: +radius.input.value,
    spacing: +spacing.input.value,
    controlHeight: +height.input.value,
    colors: custom,
  })
  host.dataset.palette = palette
  const key = currentRole()
  const selected = pair(key)
  const color = colorHex(selected[channelIndex()])
  swatch.options[0].textContent = custom[key] ? 'Свой цвет' : 'По умолчанию'
  swatch.selectedIndex =
    1 +
    palettes[palette].swatches.findIndex(
      ([, a, b]) => parseInt(a, 16) === selected[0] && parseInt(b, 16) === selected[1],
    )
  clear.disabled = !custom[key]
  channel.textContent = dark.checked ? 'Тёмный' : 'Светлый'
  picker.value = color
  if (hex.value.toLowerCase() !== color) hex.value = color
  hex.removeAttribute('aria-invalid')
  note.textContent =
    low('text', 'panel') ||
    low('text', 'background') ||
    low('onAccent', 'accent') ||
    low('onSecondaryContainer', 'secondaryContainer') ||
    (palette === 'material3' && low('accent', 'background'))
      ? 'Низкий контраст текста. Проверьте цвета в примере.'
      : ''
  const buttonStyle = variant.value as ButtonStyle
  const cssText = [
    ':root[data-sl-theme="' + palette + '"],',
    '[data-sl-theme="' + palette + '"] {',
    ...keys
      .filter(
        key =>
          custom[key] ||
          key === 'accent' ||
          key === 'onAccent' ||
          (key === 'onDanger' && custom.danger) ||
          (key === 'onSecondaryContainer' && custom.secondaryContainer),
      )
      .flatMap(key => [
        '  ' + colorVariables[key] + ': light-dark(',
        '    ' + pair(key).map(colorHex).join(', ') + ');',
      ]),
    '  --sl-radius: ' + radius.input.value + 'px;',
    '  --sl-spacing: ' + spacing.input.value + 'px;',
    '  --sl-control-height: ' + height.input.value + 'px;',
    '}',
  ].join('\n')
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
    ...(keys.some(key => key !== 'accent' && custom[key]) ? ['use sloy::ColorRole;'] : []),
    'use sloy::{',
    '    ButtonStyle, Theme, View,',
    '};',
    '',
    'pub fn theme() -> Theme {',
    '    Theme::' + palette + '()',
    '        .radius(' + radius.input.value + ')',
    '        .spacing(' + spacing.input.value + ')',
    '        .control_height(' + height.input.value + ')',
    ...keys.flatMap(key => {
      const set = custom[key]
      if (!set) return []
      const variant = key[0].toUpperCase() + key.slice(1)
      return [
        ...(key === 'accent'
          ? ['        .accent(']
          : ['        .color(', '            ColorRole::' + variant + ',']),
        '            ' + set.map(n => '0x' + colorHex(n).slice(1)).join(', ') + ',',
        '        )',
      ]
    }),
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
    : 'Сохраните код в src/design.rs. В src/lib.rs добавьте mod design; и примените .theme(design::theme()) к сцене.'
}
picker.oninput = () => changeColor(picker.value)
hex.oninput = () => {
  if (/^#?[\da-f]{6}$/i.test(hex.value)) changeColor('#' + hex.value.slice(-6).toLowerCase())
  else hex.setAttribute('aria-invalid', 'true')
}
hex.onblur = () => {
  hex.value = colorHex(pair(currentRole())[channelIndex()])
  hex.removeAttribute('aria-invalid')
}
hex.onkeydown = event => {
  if (event.key === 'Enter' || event.key === 'Escape') hex.blur()
}
reset.onclick = () => {
  custom = {}
  role.value = 'accent'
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
