import { checkAction, menuButton } from './action-menu.js'
import { bindActionButton, type ActionItem } from './actions.js'
import { h } from './dom.js'
import { formNavigation } from './keyboard-bar.js'
import { reconcileChildren } from './reconcile.js'
import { pageSearch, type Search } from './search.js'
import { activeScope } from './shortcuts.js'
import { setSymbol, type IconAssets, type SymbolContent } from './symbol.js'
import type { UiEvent } from './view.js'

export type AccessoryBar<M> =
  | { style: 'toolbar'; label: string; items: readonly ActionItem<M>[] }
  | { style: 'search' | 'url'; search: Search<M>; items: readonly [ActionItem<M>] }
  | {
      style: 'find'
      search: Search<M>
      status: string
      options?: readonly [label: string, choices: readonly ActionItem<M>[]]
      replacement?: readonly [field: Search<M>, replace: ActionItem<M>]
      items: readonly [ActionItem<M>, ActionItem<M>, ActionItem<M>]
    }
  | { style: 'form'; title: string; previous: string; next: string; items: readonly [ActionItem<M>] }

const fallback = {
  search: [{ icon: 'close' }],
  url: [{ icon: 'close' }],
  find: [{ icon: 'back' }, { icon: 'back' }, { icon: 'done' }],
  form: [{ icon: 'done' }],
  toolbar: [],
} as const

function name(button: HTMLElement, text: string) {
  if (!text.trim()) throw new TypeError('An accessory requires an accessible name')
  if (button.title !== text) {
    button.title = text
    button.setAttribute('aria-label', text)
  }
}

/** The query, navigation group, result announcement and Done button have
 * independent lifetimes. A status update cannot reset the input or its IME. */
export function bindAccessoryBar<M>(
  el: HTMLElement,
  sink: (event: UiEvent<M>) => void,
  clear: string,
  icons?: IconAssets,
) {
  const controls = h('div', 'sl-accessory-controls')
  const status = h('span', { class: 'sl-find-status', role: 'status', 'aria-atomic': 'true' })
  const title = h('span', 'sl-accessory-title')
  let search: ReturnType<typeof pageSearch<M>> | undefined
  let replacement:
    { field: ReturnType<typeof pageSearch<M>>; command: ReturnType<typeof command> } | undefined
  let menu: { button: HTMLButtonElement; binding: ReturnType<typeof menuButton<M>> } | undefined
  let model: AccessoryBar<M>
  let disabled = false
  let items: HTMLButtonElement[] = []
  const action = (index: number) => items.at(index)?.click()
  function command() {
    const button = h('button', { type: 'button', class: 'sl-accessory-action' })
    const update = bindActionButton<M>(
      button,
      on => {
        if (model.style !== 'toolbar' && button === items.at(-1)) {
          const active = document.activeElement
          if (
            active instanceof HTMLElement &&
            active.closest('.sl-page,.sl-sheet') === el.closest('.sl-page,.sl-sheet')
          )
            active.blur()
        }
        sink({ action: on })
      },
      icons,
    )
    return { button, update }
  }
  let keyed = new Map<string, ReturnType<typeof command>>()
  const move = formNavigation(el, (first, last) => {
    if (previous.disabled !== (disabled || first)) previous.disabled = disabled || first
    if (next.disabled !== (disabled || last)) next.disabled = disabled || last
  })
  const arrow = (dir: 0 | 1) => {
    const b = h('button', { type: 'button', class: 'sl-accessory-action', 'data-arrow': dir })
    setSymbol(b, { icon: 'back' })
    b.onclick = () => {
      if (!b.disabled && !disabled && activeScope(b)) move(dir)
    }
    return b
  }
  const previous = arrow(0),
    next = arrow(1)
  el.onmousedown = event => {
    if (event.target instanceof Element && event.target.closest('button')) event.preventDefault()
  }

  return (view: AccessoryBar<M>, blocked: boolean) => {
    const style = view.style
    if (style !== 'toolbar' && view.items.length !== (style === 'find' ? 3 : 1))
      throw new TypeError('Unexpected accessory command count')
    const ids = new Set<string>()
    const options = view.style === 'find' ? view.options : undefined
    const replace = view.style === 'find' ? view.replacement : undefined
    if (replace && !replace[0].label.trim())
      throw new TypeError('A replacement requires an accessible name')
    const commands = options ? [...view.items, ...options[1]] : view.items
    for (const item of replace ? [...commands, replace[1]] : commands) {
      const id = checkAction(item)
      if (ids.has(id)) throw new TypeError('Duplicate action ID: ' + id)
      ids.add(id)
    }
    const changed = !model || model.style !== style
    disabled = blocked
    model = view
    if (replacement && !replace) {
      const restore =
        replacement.field.el.contains(document.activeElement) ||
        replacement.command.button === document.activeElement
      replacement.field.dispose()
      replacement.command.button.remove()
      replacement = undefined
      el.removeAttribute('data-replace')
      if (restore && style === 'find' && !blocked)
        search!.el.querySelector('input')!.focus({ preventScroll: true })
    }
    if (menu && !options) {
      menu.binding.update('', [], true)
      menu.button.remove()
      menu = undefined
    }
    if (changed) {
      search?.dispose()
      search = undefined
      el.dataset.accessory = style
      if (style === 'search' || style === 'find' || style === 'url') {
        search = pageSearch<M>(
          event => {
            if (activeScope(el)) sink(event)
          },
          clear,
          'inline',
          icons,
          {
            address: style === 'url',
            dismiss: () => action(-1),
            navigate:
              style === 'find'
                ? back => {
                    if (model.style !== 'find' || disabled || !activeScope(el)) return
                    if (!back && model.search.submit != null) sink({ action: model.search.submit })
                    else action(back ? 0 : 1)
                  }
                : undefined,
          },
        )
        if (style === 'find') search.el.querySelector('input')!.after(status)
      }
    }
    if (options) {
      if (!menu) {
        const button = h('button', {
          type: 'button',
          class: 'sl-find-menu',
          'aria-haspopup': 'menu',
          'aria-expanded': 'false',
        })
        const lens = h('span', { 'aria-hidden': 'true' })
        const indicator = h('span', { 'aria-hidden': 'true' })
        setSymbol(lens, { icon: 'search' })
        setSymbol(indicator, { icon: 'back' })
        button.append(lens, indicator)
        search!.el.querySelector('.sl-search-icon')!.before(button)
        menu = { button, binding: menuButton<M>(button, on => sink({ action: on }), button, icons) }
      }
      name(menu.button, options[0])
      menu.binding.update(options[0], options[1], disabled)
    }
    const fresh = new Map<string, ReturnType<typeof command>>()
    items = view.items.map((item, index) => {
      const entry = keyed.get(item.id) ?? command()
      fresh.set(item.id, entry)
      const symbol: SymbolContent | undefined =
        item.symbol ?? (replace && index === 2 ? undefined : fallback[style][index])
      const b = entry.button
      entry.update(item.symbol === symbol ? item : { ...item, symbol }, disabled)
      name(b, item.label)
      b.toggleAttribute('data-symbol', symbol != null && symbol !== '')
      if (style === 'find' && index < 2 && item.symbol == null) b.dataset.arrow = String(index)
      else b.removeAttribute('data-arrow')
      return b
    })
    keyed = fresh
    let label: string
    switch (view.style) {
      case 'toolbar':
        label = view.label
        reconcileChildren(controls, items)
        reconcileChildren(el, [controls])
        break
      case 'form':
        label = view.title.trim() || view.items[0].label
        if (title.textContent !== view.title) title.textContent = view.title
        title.hidden = !view.title
        name(previous, view.previous)
        name(next, view.next)
        reconcileChildren(controls, [previous, next, items[0]])
        reconcileChildren(el, [title, controls])
        break
      case 'find':
      case 'url':
      case 'search':
        label = view.search.label
        search!.update(view.search, disabled)
        if (view.style === 'find') {
          if (status.textContent !== view.status) status.textContent = view.status
          status.hidden = !view.status
          reconcileChildren(controls, items.slice(0, 2))
          if (replace) {
            if (!replacement) {
              const field = pageSearch<M>(
                event => {
                  if (activeScope(el)) sink(event)
                },
                clear,
                'inline',
                icons,
                {
                  dismiss: () => action(-1),
                  navigate: () => {
                    if (disabled || !activeScope(el) || model.style !== 'find' || !model.replacement) return
                    const submit = model.replacement[0].submit
                    if (submit != null) sink({ action: submit })
                    else replacement?.command.button.click()
                  },
                },
              )
              const input = field.el.querySelector('input')!
              input.type = 'text'
              input.setAttribute('enterkeyhint', 'go')
              input.setAttribute('autocapitalize', 'none')
              field.el.setAttribute('role', 'group')
              field.el.classList.add('sl-replace-field')
              const marker = field.el.querySelector('.sl-search-icon')!
              marker.className = 'sl-replace-icon'
              setSymbol(marker, { icon: 'compose' })
              replacement = { field, command: command() }
              replacement.command.button.classList.add('sl-replace-command')
              el.setAttribute('data-replace', '')
            }
            replacement.field.update(replace[0], disabled)
            replacement.command.update(replace[1], disabled)
            name(replacement.command.button, replace[1].label)
            replacement.command.button.toggleAttribute('data-symbol', !!replace[1].symbol)
            reconcileChildren(el, [
              controls,
              search!.el,
              items[2],
              replacement.command.button,
              replacement.field.el,
            ])
          } else reconcileChildren(el, [controls, search!.el, items[2]])
        } else reconcileChildren(el, [search!.el, items[0]])
        break
    }
    if (!label.trim()) throw new TypeError('An accessory bar requires an accessible name')
    if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label)
  }
}
