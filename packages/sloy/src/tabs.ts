import { h } from './dom.js'
import { setSymbol, type IconAssets, type SymbolContent } from './symbol.js'
import type { Stack, Page } from './scene.js'
import type { BarAxis, SceneTraits } from './viewport.js'
import type { UiEvent } from './view.js'
import type { BackTarget } from './back.js'

export type Tab<M> = { id: string; label: string; symbol: SymbolContent; on: M; badge?: string }
export type Tabs<M> = {
  kind: 'tabs'
  selected: string
  label?: string
  items: readonly Tab<M>[]
  content: Stack<M> | ({ kind: 'page' } & Page<M>)
}
type Sink<M> = (event: UiEvent<M>) => void
type Panel<M> = BackTarget & {
  update(model: Stack<M>): void
  axis(value: BarAxis): void
  suspend(): void
  dispose(): void
}
let serial = 0

/** One viewport observer and one active stack. Only visited tabs own view
 * trees. Inactive panels are inert and have no platform back watcher. */
export function tabHost<M>(
  root: HTMLElement,
  sink: Sink<M>,
  mount: (el: HTMLElement, send: Sink<M>) => Panel<M>,
  icons?: IconAssets,
) {
  const bar = h('div', { class: 'sl-tab-bar', role: 'tablist' })
  const create = (tab: Tab<M>) => {
    const id = 'sl-tab-' + ++serial
    const glyph = h('span', { class: 'sl-tab-symbol', 'aria-hidden': true })
    const label = h('span', 'sl-tab-label')
    const badge = h('span', { class: 'sl-tab-badge', 'aria-hidden': true, hidden: true })
    const button = h(
      'button',
      { id, type: 'button', role: 'tab', 'aria-controls': id + '-panel', class: 'sl-tab' },
      glyph,
      label,
      badge,
    )
    const el = h('div', {
      id: id + '-panel',
      role: 'tabpanel',
      'aria-labelledby': id,
      class: 'sl-tab-panel',
      hidden: true,
    })
    root.append(el)
    let panel: Panel<M> | undefined
    let action = tab.on
    button.onclick = () => sink({ action })
    return {
      button,
      get panel() {
        return panel
      },
      update(item: Tab<M>, selected: boolean) {
        action = item.on
        if (label.textContent !== item.label) label.textContent = item.label
        const accessible = item.badge ? item.label + ', ' + item.badge : item.label
        if (button.getAttribute('aria-label') !== accessible) {
          button.setAttribute('aria-label', accessible)
          button.title = accessible
        }
        if (badge.textContent !== (item.badge ?? '')) {
          badge.textContent = item.badge ?? ''
          badge.hidden = !item.badge
        }
        setSymbol(glyph, item.symbol, icons)
        if (button.getAttribute('aria-selected') !== String(selected)) {
          button.setAttribute('aria-selected', String(selected))
          button.tabIndex = selected ? 0 : -1
        }
      },
      hide() {
        el.hidden = true
        panel?.suspend()
      },
      show(axis: BarAxis) {
        if (el.hidden) el.hidden = false
        panel ??= mount(el, event => {
          if (!el.hidden) sink(event)
        })
        if (el.dataset.axis !== axis) {
          el.dataset.axis = axis
          panel.axis(axis)
        }
        return panel
      },
      dispose() {
        panel?.dispose()
        el.remove()
        button.remove()
      },
    }
  }
  const entries = new Map<string, ReturnType<typeof create>>()
  let current: ReturnType<typeof create> | undefined
  let axis: BarAxis = 'horizontal'
  let vertical = false
  bar.onkeydown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const buttons = Array.from(bar.querySelectorAll('button'))
    const index = buttons.indexOf(event.target as HTMLButtonElement)
    if (index < 0) return
    const rtl = !vertical && bar.matches(':dir(rtl)')
    let next: number
    if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = buttons.length - 1
    else if (event.key === (vertical ? 'ArrowDown' : rtl ? 'ArrowLeft' : 'ArrowRight'))
      next = (index + 1) % buttons.length
    else if (event.key === (vertical ? 'ArrowUp' : rtl ? 'ArrowRight' : 'ArrowLeft'))
      next = (index + buttons.length - 1) % buttons.length
    else return
    event.preventDefault()
    buttons[next].focus()
    buttons[next].click()
  }
  root.classList.add('sl-tabs')
  root.replaceChildren(bar)
  return {
    get canGoBack() {
      return current?.panel?.canGoBack ?? false
    },
    handleBack() {
      return current?.panel?.handleBack() ?? 'unhandled'
    },
    layout(traits: SceneTraits) {
      axis = traits.axis
      // The unfolded inner display in portrait has room for two columns,
      // but its tabs still sit below the content, including with the IME up.
      const bottom = traits.layout === 'stack' || traits.width < 720
      const dock = axis === 'vertical' ? 'side' : bottom ? 'bottom' : 'leading'
      vertical = dock !== 'bottom'
      if (root.dataset.dock !== dock) {
        root.dataset.dock = dock
        bar.setAttribute('aria-orientation', vertical ? 'vertical' : 'horizontal')
      }
      current?.show(axis)
    },
    update({ items, content, selected, label }: Tabs<M>) {
      const ids = new Set(items.map(item => item.id))
      if (ids.size !== items.length || ids.has('') || !ids.has(selected))
        throw new Error('Tabs need unique nonempty IDs and an existing selection')
      const name = label ?? 'Разделы'
      if (bar.getAttribute('aria-label') !== name) bar.setAttribute('aria-label', name)
      if (root.dataset.tabs !== String(items.length)) {
        root.dataset.tabs = String(items.length)
        root.style.setProperty('--sl-tab-count', String(items.length))
      }
      for (const [id, entry] of entries) {
        if (!ids.has(id)) {
          if (current === entry) current = undefined
          entry.dispose()
          entries.delete(id)
        }
      }
      for (const [i, item] of items.entries()) {
        let entry = entries.get(item.id)
        if (!entry) entries.set(item.id, (entry = create(item)))
        entry.update(item, item.id === selected)
        if (item.id === selected && bar.dataset.choice !== String(i)) {
          bar.dataset.choice = String(i)
          bar.style.setProperty('--sl-selected-tab', String(i))
        }
        if (bar.children[i] !== entry.button) bar.insertBefore(entry.button, bar.children[i] ?? null)
      }
      const target = entries.get(selected)!
      if (target !== current) {
        current?.hide()
        current = target
        target.button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
      current.show(axis).update(
        content.kind === 'stack'
          ? content
          : {
              kind: 'stack',
              pages: [{ id: selected, page: content }],
              back: items.find(i => i.id === selected)!.on,
            },
      )
    },
    dispose() {
      for (const entry of entries.values()) entry.dispose()
      current = undefined
      entries.clear()
      bar.remove()
      root.classList.remove('sl-tabs')
      delete root.dataset.tabs
      delete root.dataset.dock
      root.style.removeProperty('--sl-tab-count')
    },
  }
}
