import { visibleTrigger } from './back.js'
import { h } from './dom.js'
import { activeScope } from './shortcuts.js'
import { popup, type Surface } from './surfaces.js'
import { setSymbol } from './symbol.js'

export type CalendarStyle = 'inline' | 'compact'
export type Weekday = 'sunday' | 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday'
export interface Calendar<M> {
  kind: 'calendar'
  label: string
  value: string
  on: M
  min?: string
  max?: string
  style?: CalendarStyle
  today?: string
  firstWeekday?: Weekday
  time?: readonly [label: string, value: string, on: M]
}

// Day numbers are integers in the proleptic Gregorian calendar. UTC is
// used only for arithmetic. Offsets and DST never cross the message bridge.
const ms = 86400000
const low = -719162 // 0001-01-01
const high = 2932896 // 9999-12-31
function key(day: number) {
  return new Date(day * ms).toISOString().slice(0, 10)
}
function parse(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return
  const day = Date.parse(value + 'T00:00:00Z') / ms
  if (day >= low && day <= high && key(day) === value) return day
}
function serial(year: number, month: number, date: number) {
  // Date.UTC treats years 0..99 as 1900..1999.
  return new Date(0).setUTCFullYear(year, month, date) / ms
}
function localDay() {
  const today = new Date()
  return serial(today.getFullYear(), today.getMonth(), today.getDate())
}
function monthOf(day: number) {
  const date = new Date(day * ms)
  return date.getUTCFullYear() * 12 + date.getUTCMonth()
}
function start(month: number) {
  return serial(Math.floor(month / 12), month % 12, 1)
}
function shift(day: number, delta: number) {
  const month = monthOf(day)
  return Math.min(start(month + delta) + (day - start(month)), start(month + delta + 1) - 1)
}
const weekdays: Weekday[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
function calendarLocale(tag: string) {
  let locale: Intl.Locale
  try {
    locale = new Intl.Locale(tag)
  } catch {
    locale = new Intl.Locale('en-US')
  }
  const info = locale as Intl.Locale & {
    getWeekInfo?: () => { firstDay: number }
    weekInfo?: { firstDay: number }
  }
  const firstDay = info.getWeekInfo?.()?.firstDay ?? info.weekInfo?.firstDay
  const format = (options: Intl.DateTimeFormatOptions) => {
    const fmt = new Intl.DateTimeFormat(locale.toString(), {
      calendar: 'gregory',
      timeZone: 'UTC',
      ...options,
    })
    return (day: number) => fmt.format(new Date(day * ms))
  }
  return {
    first:
      firstDay != null
        ? firstDay % 7
        : ['US', 'CA', 'JP', 'PH'].includes(locale.maximize().region ?? '')
          ? 0
          : 1,
    tag: locale.toString(),
    week: format({ weekday: 'short' }),
    weekday: format({ weekday: 'long' }),
    day: format({ day: 'numeric' }),
    month: format({ month: 'long' }),
    year: format({ year: 'numeric' }),
    heading: format({ year: 'numeric', month: 'long' }),
    full: format({ dateStyle: 'full' }),
    short: format({ dateStyle: 'medium' }),
  }
}

function label(target: HTMLElement, s: string) {
  if (target.getAttribute('aria-label') !== s) target.setAttribute('aria-label', s)
}

function monthPanel<M>(send: (on: M, value: string) => void, finish: () => void) {
  const title = h(
    'button',
    { type: 'button', class: 'sl-calendar-title', 'aria-expanded': 'false' },
    h('span'),
  )
  function arrow(back: boolean) {
    const b = h('button', { type: 'button', class: 'sl-calendar-arrow' })
    setSymbol(b, { icon: 'back' })
    b.onclick = () => moveMonth(back ? -1 : 1)
    return b
  }
  const previous = arrow(true),
    next = arrow(false)
  const head = h('div', 'sl-calendar-head', title, previous, next)
  const headers = Array.from({ length: 7 }, () => h('span', { role: 'columnheader' }))
  const names = h('div', { class: 'sl-calendar-week sl-calendar-weekdays', role: 'row' }, ...headers)
  const cells = Array.from({ length: 42 }, () =>
    h('button', { type: 'button', role: 'gridcell', tabindex: -1 }, h('span')),
  )
  const weeks = Array.from({ length: 6 }, (_, i) =>
    h('div', { class: 'sl-calendar-week', role: 'row' }, ...cells.slice(i * 7, i * 7 + 7)),
  )
  const grid = h('div', { class: 'sl-calendar-grid', role: 'grid' }, names, ...weeks)
  const months = h('select')
  const year = h('input', { type: 'number', inputmode: 'numeric', step: 1 })
  const picker = h('div', 'sl-calendar-jump', months, year)
  picker.hidden = true
  const time = h('input', { type: 'time' })
  const clock = h('label', 'sl-date-picker sl-calendar-clock', h('span'), time)
  const el = h('div', 'sl-calendar-panel', head, grid, picker, clock)
  let model: Calendar<M>,
    fmt: ReturnType<typeof calendarLocale>,
    lang = ''
  let first = 0,
    today = 0,
    from = low,
    to = high,
    blocked = false
  let selected: number | undefined
  let cursor = 0,
    origin = 0,
    painted = ''
  const clamp = (day: number) => Math.max(from, Math.min(to, day))
  const canAct = () => !blocked && activeScope(el)
  const ready = (day: number) => day >= from && day <= to
  function focus() {
    cells[cursor - origin]?.focus({ preventScroll: true })
  }
  function move(day: number, focusDate = true) {
    if (!canAct()) return
    cursor = clamp(day)
    render()
    if (focusDate) focus()
  }
  function moveMonth(delta: number) {
    move(shift(cursor, picker.hidden ? delta : delta * 12), false)
  }
  function jump() {
    const y = year.valueAsNumber
    if (!canAct() || !Number.isInteger(y) || y < 1 || y > 9999) return
    move(shift(cursor, y * 12 + months.selectedIndex - monthOf(cursor)), false)
  }
  function toggleJump() {
    if (!canAct()) return
    picker.hidden = !picker.hidden
    grid.hidden = !picker.hidden
    title.setAttribute('aria-expanded', String(!picker.hidden))
    render()
    if (picker.hidden) focus()
    else months.focus({ preventScroll: true })
  }
  title.onclick = toggleJump
  months.onchange = jump
  year.onchange = () => {
    jump()
    year.value = String(Math.floor(monthOf(cursor) / 12))
  }
  picker.onkeydown = event => {
    if (event.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape' || (event.key === 'Enter' && event.target === year)) {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Enter') jump()
      toggleJump()
    }
  }
  grid.onclick = e => {
    const b = e.target instanceof Element ? e.target.closest('button') : null
    if (!b || !grid.contains(b) || b.disabled || !b.dataset.day || !canAct()) return
    const day = parse(b.dataset.day)
    if (day === undefined || !ready(day)) return
    cursor = day
    render()
    if (!model.time) finish()
    if (day !== selected) send(model.on, key(day))
  }
  grid.onkeydown = e => {
    if (
      e.defaultPrevented ||
      e.isComposing ||
      e.keyCode === 229 ||
      e.metaKey ||
      e.altKey ||
      e.ctrlKey ||
      !canAct()
    )
      return
    const right = el.matches(':dir(rtl)') ? -1 : 1
    const offset = (cursor - origin) % 7
    let day = cursor
    switch (e.key) {
      case 'ArrowLeft':
        day -= right
        break
      case 'ArrowRight':
        day += right
        break
      case 'ArrowUp':
        day -= 7
        break
      case 'ArrowDown':
        day += 7
        break
      case 'PageUp':
        day = shift(cursor, e.shiftKey ? -12 : -1)
        break
      case 'PageDown':
        day = shift(cursor, e.shiftKey ? 12 : 1)
        break
      case 'Home':
        day -= offset
        break
      case 'End':
        day += 6 - offset
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
    move(day)
  }
  time.oninput = () => {
    if (model.time && activeScope(time) && !time.disabled && time.value !== model.time[1])
      send(model.time[2], time.value)
  }
  time.onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      e.stopPropagation()
      time.blur()
    }
  }

  function render() {
    const month = monthOf(cursor),
      begin = start(month),
      end = start(month + 1)
    const weekday = (new Date(begin * ms).getUTCDay() + 7 - first) % 7
    origin = begin - weekday
    const heading = fmt.heading(begin)
    const monthLabel = picker.hidden ? heading : fmt.year(begin)
    if (title.firstElementChild!.textContent !== monthLabel)
      title.firstElementChild!.textContent = monthLabel
    label(title, monthLabel)
    title.disabled = blocked
    for (const [button, dir] of [
      [previous, -1],
      [next, 1],
    ] as const) {
      const target = month + dir * (picker.hidden ? 1 : 12)
      const allowed = picker.hidden
        ? start(target) <= to && start(target + 1) > from
        : Math.floor(target / 12) >= Math.floor(monthOf(from) / 12) &&
          Math.floor(target / 12) <= Math.floor(monthOf(to) / 12)
      button.disabled = blocked || !allowed
      label(button, picker.hidden ? fmt.heading(start(target)) : fmt.year(start(target)))
    }
    if (!picker.hidden) {
      const y = Math.floor(month / 12)
      months.disabled = year.disabled = blocked
      label(months, fmt.month(begin))
      label(year, fmt.year(begin))
      year.min = String(Math.floor(monthOf(from) / 12))
      year.max = String(Math.floor(monthOf(to) / 12))
      if (document.activeElement !== year) year.value = String(y)
      for (const option of months.options) {
        const target = y * 12 + option.index
        option.disabled = start(target + 1) <= from || start(target) > to
      }
      months.selectedIndex = month % 12
      return
    }
    const state = [month, first, from, to, blocked, selected, today, lang].join('/')
    if (state !== painted) {
      painted = state
      label(grid, model.label + ', ' + heading)
      for (const [i, header] of headers.entries()) {
        label(header, fmt.weekday(origin + i))
        header.textContent = fmt
          .week(origin + i)
          .replace(/\.$/, '')
          .toLocaleUpperCase(fmt.tag)
      }
      for (const [i, week] of weeks.entries()) week.hidden = origin + i * 7 >= end
      for (const [i, cell] of cells.entries()) {
        const day = origin + i
        const blank = day < begin || day >= end
        cell.disabled = blank || blocked || !ready(day)
        if (blank) {
          cell.setAttribute('aria-hidden', 'true')
          cell.removeAttribute('data-day')
          cell.removeAttribute('aria-current')
          cell.removeAttribute('aria-label')
          cell.removeAttribute('aria-selected')
          cell.firstElementChild!.textContent = ''
          continue
        }
        cell.removeAttribute('aria-hidden')
        cell.dataset.day = key(day)
        cell.setAttribute('aria-selected', String(day === selected))
        if (day === today) cell.setAttribute('aria-current', 'date')
        else cell.removeAttribute('aria-current')
        label(cell, fmt.full(day))
        cell.firstElementChild!.textContent = fmt.day(day)
      }
    }
    for (const [i, cell] of cells.entries()) {
      const index = cursor === origin + i && !cell.disabled ? 0 : -1
      if (cell.tabIndex !== index) cell.tabIndex = index
    }
  }
  return {
    el,
    focus,
    update(view: Calendar<M>, disabled: boolean, language: string, formats: typeof fmt) {
      const next = parse(view.value)
      const reset = !model || model.value !== view.value || model.min !== view.min || model.max !== view.max
      if (!model || model.label !== view.label) painted = ''
      model = view
      if (!fmt || lang !== language) {
        lang = language
        fmt = formats
        months.replaceChildren(
          ...Array.from({ length: 12 }, (_, i) => h('option', '', fmt.month(serial(2026, i, 1)))),
        )
      }
      const weekday = weekdays.indexOf(view.firstWeekday!)
      first = weekday < 0 ? fmt.first : weekday
      today = parse(view.today) ?? localDay()
      selected = next
      from = parse(view.min) ?? low
      to = parse(view.max) ?? high
      blocked = disabled || from > to
      cursor = clamp(reset ? (selected ?? today) : cursor)
      const oldFocus = grid.contains(document.activeElement)
      clock.hidden = !view.time
      if (view.time) {
        const [caption, value] = view.time
        if (clock.firstElementChild!.textContent !== caption) clock.firstElementChild!.textContent = caption
        label(time, caption)
        time.disabled = disabled
        if (time.value !== value) time.value = value
      }
      render()
      if (oldFocus && !blocked && cells[cursor - origin] !== document.activeElement) focus()
    },
  }
}

/** A compact calendar only builds its weeks while the popup is open.
 * The dialog belongs to the same Back stack as its page or sheet. */
export function bindCalendar<M>(el: HTMLElement, send: (on: M, value: string) => void) {
  let model: Calendar<M>,
    disabled = false,
    lang = '',
    fmt: ReturnType<typeof calendarLocale>
  let panel: ReturnType<typeof monthPanel<M>> | undefined
  let open: Surface | undefined
  const caption = h('span')
  const trigger = h('button', {
    type: 'button',
    class: 'sl-calendar-trigger',
    'aria-haspopup': 'dialog',
    'aria-expanded': 'false',
  })
  const close = () => open?.close()
  const build = () => {
    panel = monthPanel(send, close)
    panel.update(model, disabled, lang, fmt)
    return panel
  }
  trigger.onclick = event => {
    if (disabled || open || !activeScope(trigger)) return
    // Keep keyboard focus visible on a keyboard activation, but let a touch
    // open on the dialog container without a second ring around the date.
    const keyboard = event.detail === 0 || !matchMedia('(pointer: coarse)').matches
    if (keyboard) trigger.focus({ preventScroll: true })
    const content = build()
    const observer = new MutationObserver(() => {
      if (!visibleTrigger(trigger)) close()
    })
    open = popup(trigger, content.el, model.label, 'sl-calendar-popup', () => {
      observer.disconnect()
      trigger.setAttribute('aria-expanded', 'false')
      open = undefined
      panel = undefined
    })
    if (!open.el.open) return
    trigger.setAttribute('aria-expanded', 'true')
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'inert'],
    })
    if (keyboard) content.focus()
  }
  return (view: Calendar<M>, blocked: boolean) => {
    const compact = view.style === 'compact'
    const changed = !model || (model.style === 'compact') !== compact
    if (changed || blocked) close()
    model = view
    disabled = blocked
    const language =
      el.closest('[lang]')?.getAttribute('lang') || document.documentElement.lang || navigator.language
    if (!fmt || lang !== language) {
      lang = language
      fmt = calendarLocale(lang)
    }
    if (changed) {
      if (compact) {
        panel = undefined
        el.replaceChildren(caption, trigger)
      } else el.replaceChildren(build().el)
      el.dataset.calendar = compact ? 'compact' : 'inline'
    }
    if (compact) {
      const day = parse(view.value)
      const text = day === undefined ? view.label : fmt.short(day)
      if (caption.textContent !== view.label) caption.textContent = view.label
      if (trigger.textContent !== text) trigger.textContent = text
      label(trigger, day === undefined ? view.label : view.label + ', ' + text)
      trigger.disabled = disabled
      if (open) label(open.el, view.label)
    }
    if (!changed) panel?.update(view, disabled, lang, fmt)
  }
}
