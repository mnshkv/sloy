import { h } from './dom.js'
import { setSymbol, type IconAssets, type SymbolContent } from './symbol.js'
import type { Stack, Page, SplitContent } from './scene.js'
import type { SceneTraits } from './viewport.js'
import { colorVariables, type ColorRole } from './roles.js'
import { glassElement, patchGlass, type Glass } from './glass.js'
import type { UiEvent } from './view.js'
import type { BackTarget } from './back.js'

export type TabRole = 'search' | 'prominent'
export type TabBarMinimizeBehavior = 'never' | 'onScrollDown' | 'onScrollUp'
export type Tab<M> = {
  id: string
  label: string
  symbol: SymbolContent
  on: M
  badge?: string
  dot?: boolean
  role?: TabRole
}
export type TabBar = {
  buttonSize?: number
  iconSize?: number
  gap?: number
  padding?: number
  labels?: boolean
  blur?: boolean
  selectionGlass?: Glass
  background?: ColorRole
  selected?: ColorRole
  inactive?: ColorRole
}
export type Tabs<M> = {
  kind: 'tabs'
  selected: string
  label?: string
  items: readonly Tab<M>[]
  content: Stack<M> | SplitContent<M> | ({ kind: 'page' } & Page<M>)
  bottomBar?: TabBar
  minimized?: boolean
  minimizeBehavior?: TabBarMinimizeBehavior
  topBarOnWide?: boolean
  sidebarButton?: readonly [label: string, on: M]
}
type Sink<M> = (event: UiEvent<M>) => void
type Panel<M> = BackTarget & {
  update(model: Stack<M> | SplitContent<M>): void
  layout(value: SceneTraits): void
  suspend(): void
  dispose(): void
}
let serial = 0

function tabStyle(bar: HTMLElement, style: TabBar) {
  const length = (n: number | undefined, fallback: number, min: number, max: number) =>
    Math.min(max, Math.max(min, n != null && Number.isFinite(n) ? n : fallback)) + 'px'
  const color = (role: ColorRole | undefined, fallback: ColorRole) =>
    'var(' + colorVariables[role && Object.hasOwn(colorVariables, role) ? role : fallback] + ')'
  bar.style.setProperty('--sl-tab-size', length(style.buttonSize, 56, 44, 96))
  bar.style.setProperty('--sl-tab-icon', length(style.iconSize, 24, 12, 40))
  bar.style.setProperty('--sl-tab-spacing', length(style.gap, 8, 0, 48))
  bar.style.setProperty('--sl-tab-padding', length(style.padding, 8, 0, 48))
  bar.style.setProperty('--sl-tab-background', color(style.background, 'panel'))
  bar.style.setProperty('--sl-tab-selected', color(style.selected, 'accent'))
  bar.style.setProperty('--sl-tab-inactive', color(style.inactive, 'muted'))
  bar.toggleAttribute('data-labels', !!style.labels)
  bar.toggleAttribute('data-blur', !!style.blur)
}

/** One viewport observer and one active panel. Only visited tabs own view
 * trees. Inactive panels are inert and have no platform back watcher. */
export function tabHost<M>(
  root: HTMLElement,
  sink: Sink<M>,
  mount: (el: HTMLElement, send: Sink<M>) => Panel<M>,
  icons?: IconAssets,
) {
  const bar = h('div', { class: 'sl-tab-bar', role: 'tablist' })
  let cluster: HTMLElement | undefined
  let wide = false
  let pairWidth = ''
  let header: HTMLElement | undefined
  let sidebar: HTMLButtonElement | undefined
  let toggle: Tabs<M>['sidebarButton']
  let trailing: HTMLButtonElement | undefined
  let previous: HTMLButtonElement | undefined
  let requested = false
  let frame: Tabs<M> | undefined
  let adaptive = false
  const usesHig = () => root.closest<HTMLElement>('[data-sl-theme]')?.dataset.slTheme === 'hig'
  let compact = false
  let minimized = false
  let behavior: TabBarMinimizeBehavior = 'never'
  let scrollSource: HTMLElement | undefined
  let scrollAnchor = 0
  const scrolled = (event: Event) => {
    const target = event.target
    if (
      !compact ||
      traits.keyboard ||
      (bar.contains(document.activeElement) && document.activeElement?.matches(':focus-visible')) ||
      !(target instanceof HTMLElement) ||
      !target.classList.contains('sl-page-scroll') ||
      target.closest('[hidden], [inert]')
    )
      return
    // Ignore rubber-banding beyond the ends and small direction changes
    // during momentum scrolling. The scroll root stays the same size.
    const top = Math.max(0, Math.min(target.scrollTop, target.scrollHeight - target.clientHeight))
    if (scrollSource !== target) {
      scrollSource = target
      scrollAnchor = 0
    }
    const delta = top - scrollAnchor
    if (Math.abs(delta) < 16 && top !== 0) return
    scrollAnchor = top
    minimize(top > 0 && (behavior === 'onScrollDown' ? delta > 0 : delta < 0))
  }
  function presentation() {
    compact =
      !custom &&
      entries.size > 1 &&
      (root.dataset.dock === 'side' || root.dataset.dock === 'bottom') &&
      usesHig()
    root.toggleAttribute('data-sl-compound', compact && !!trailing)
    const small = compact && minimized
    root.toggleAttribute('data-sl-minimized', small)
    const shown = current?.button === trailing ? previous : current?.button
    for (const { button } of entries.values()) {
      const retained = small && button === shown
      if (retained !== button.hasAttribute('aria-expanded')) {
        if (retained) button.setAttribute('aria-expanded', 'false')
        else button.removeAttribute('aria-expanded')
      }
      const hidden = small && button !== trailing && !retained
      if (button.hidden !== hidden) button.hidden = hidden
    }
  }
  function minimize(value: boolean) {
    if (minimized === value) return
    minimized = value
    presentation()
    if (!value) current?.button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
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
    let last: SceneTraits | undefined
    let action = tab.on
    button.onclick = () => {
      if (compact && minimized && button !== trailing) {
        minimize(false)
        if (current?.button === button) return
      }
      sink({ action })
    }
    return {
      button,
      el,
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
        badge.toggleAttribute('data-dot', !!item.dot)
        setSymbol(glyph, item.symbol, icons)
        if (button.getAttribute('aria-selected') !== String(selected)) {
          button.setAttribute('aria-selected', String(selected))
          button.tabIndex = selected ? 0 : -1
        }
      },
      hide() {
        el.hidden = true
        last = undefined
        panel?.suspend()
      },
      show(traits: SceneTraits) {
        if (el.hidden) el.hidden = false
        panel ??= mount(el, event => {
          if (!el.hidden) sink(event)
        })
        if (last !== traits) {
          last = traits
          panel.layout(traits)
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
  let traits: SceneTraits
  let custom: string | undefined
  let vertical = false
  let indicator: HTMLElement | undefined
  // Offset coordinates stay relative to the scrollable bar in both writing
  // directions. Animate selection only. A resize should snap to the new layout.
  function placeIndicator(travel = false) {
    const button = current?.button
    if (!indicator || !button?.offsetWidth) return
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = button
    const position = offsetLeft + 'px ' + offsetTop + 'px'
    if (indicator.style.translate !== position) {
      indicator.toggleAttribute('data-travel', travel && !!indicator.style.translate)
      indicator.style.translate = position
    }
    if (indicator.style.width !== offsetWidth + 'px') indicator.style.width = offsetWidth + 'px'
    if (indicator.style.height !== offsetHeight + 'px') indicator.style.height = offsetHeight + 'px'
  }
  const measure = () => {
    const inset =
      !vertical && !header && !traits.keyboard && bar.offsetHeight ? root.offsetHeight - bar.offsetTop : 0
    if (root.style.getPropertyValue('--sl-tab-inset') !== inset + 'px')
      root.style.setProperty('--sl-tab-inset', inset + 'px')
    placeIndicator()
  }
  const observer = new ResizeObserver(measure)
  observer.observe(bar, { box: 'border-box' })
  const updateSidebar = () => {
    if (!header || !toggle) {
      if (sidebar && document.activeElement === sidebar) current?.button.focus({ preventScroll: true })
      sidebar?.remove()
      sidebar = undefined
      return
    }
    if (!sidebar) {
      const glyph = h('span', { 'aria-hidden': true })
      setSymbol(glyph, { icon: 'sidebar' }, icons)
      sidebar = h('button', { type: 'button', class: 'sl-tab-sidebar' }, glyph)
      sidebar.onclick = () => {
        if (toggle) sink({ action: toggle[1] })
      }
      header.prepend(sidebar)
    }
    if (sidebar.getAttribute('aria-label') !== toggle[0]) {
      sidebar.setAttribute('aria-label', toggle[0])
      sidebar.title = toggle[0]
    }
  }
  const layout = (next: SceneTraits) => {
    traits = next
    const bottom = traits.layout === 'stack' || traits.width < 720
    const dock = custom
      ? 'bottom'
      : traits.axis === 'vertical'
        ? 'side'
        : bottom
          ? 'bottom'
          : wide
            ? 'top'
            : 'leading'
    vertical = dock === 'side' || dock === 'leading'
    if (root.dataset.dock !== dock) {
      const focused = document.activeElement
      const restore = focused instanceof HTMLElement && bar.contains(focused)
      const leavingSidebar = !!sidebar && focused === sidebar
      root.dataset.dock = dock
      bar.setAttribute('aria-orientation', vertical ? 'vertical' : 'horizontal')
      if (dock === 'top') {
        header = h('div', 'sl-top-tabs', bar)
        root.prepend(header)
        updateSidebar()
      } else if (header) {
        root.prepend(bar)
        sidebar?.remove()
        header.remove()
        header = sidebar = undefined
      }
      if (trailing || minimized || behavior !== 'never') presentation()
      if (leavingSidebar) current?.button.focus({ preventScroll: true })
      else if (restore && focused !== document.activeElement) {
        const target = focused.hidden ? current?.button : focused
        target?.focus({ preventScroll: true })
      }
    }
    current?.show(traits)
    measure()
  }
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
    if (minimized) minimize(false)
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
    layout,
    refresh() {
      // A surrounding theme can change without changing the viewport.
      // Reconcile the tab buttons only, preserving edits in the active panel.
      if (frame && !frame.bottomBar && adaptive !== usesHig()) this.update(frame, true)
    },
    update(next: Tabs<M>, barOnly = false) {
      let { items } = next
      const {
        content,
        selected,
        label,
        bottomBar,
        minimized: start = false,
        minimizeBehavior = 'never',
        topBarOnWide,
        sidebarButton,
      } = next
      const ids = new Set(items.map(item => item.id))
      if (ids.size !== items.length || ids.has('') || !ids.has(selected))
        throw new Error('Tabs need unique nonempty IDs and an existing selection')
      frame = next
      const style = bottomBar && JSON.stringify(bottomBar)
      let geometryChanged = style !== custom
      const hadPresentation = !!trailing || minimized || behavior !== 'never'
      if (requested !== start) minimized = requested = start
      if (behavior !== minimizeBehavior) {
        behavior = minimizeBehavior
        scrollSource = undefined
        if (behavior === 'never') {
          root.removeEventListener('scroll', scrolled, true)
          minimized = start
        } else root.addEventListener('scroll', scrolled, { capture: true, passive: true })
      }
      adaptive = !bottomBar && usesHig()
      const nextWide = adaptive && !!topBarOnWide
      const wideChanged = nextWide !== wide
      wide = nextWide
      toggle = sidebarButton
      let detached: Tab<M> | undefined
      if (adaptive && items.length > 1) {
        for (const item of items) if (item.role) detached = item
      }
      const focus = bar.contains(document.activeElement)
        ? (document.activeElement as HTMLElement)
        : undefined
      if (detached) {
        if (!cluster) {
          cluster = h('div', { class: 'sl-tab-cluster', role: 'presentation' })
          bar.prepend(cluster)
        }
        if (detached !== items[items.length - 1]) items = [...items.filter(x => x !== detached), detached]
      }
      if (geometryChanged) {
        custom = style
        root.toggleAttribute('data-sl-custom-tabs', !!bottomBar)
        if (bottomBar) tabStyle(bar, bottomBar)
        if (bottomBar?.selectionGlass) {
          if (!indicator) {
            indicator = glassElement()
            indicator.classList.add('sl-tab-selection')
            indicator.setAttribute('aria-hidden', 'true')
            bar.append(indicator)
          }
          patchGlass(indicator, bottomBar.selectionGlass)
        } else {
          indicator?.remove()
          indicator = undefined
        }
      }
      if (geometryChanged || wideChanged) {
        // Changing the dock can change the effective column width.
        layout({ ...traits })
      } else if (header) updateSidebar()
      const name = label ?? 'Разделы'
      if (bar.getAttribute('aria-label') !== name) bar.setAttribute('aria-label', name)
      if (root.dataset.tabs !== String(items.length)) {
        geometryChanged = true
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
      trailing = undefined
      for (const [i, item] of items.entries()) {
        let entry = entries.get(item.id)
        if (!entry) entries.set(item.id, (entry = create(item)))
        entry.update(item, item.id === selected)
        if (item.id === selected && bar.dataset.choice !== String(i)) {
          bar.dataset.choice = String(i)
          bar.style.setProperty('--sl-selected-tab', String(i))
        }
        const separate = item === detached
        if (separate) {
          trailing = entry.button
          if (trailing.dataset.slRole !== item.role) trailing.dataset.slRole = item.role
        } else if (entry.button.hasAttribute('data-sl-role')) entry.button.removeAttribute('data-sl-role')
        const parent = !separate && detached ? cluster! : bar
        const slot = separate ? 1 : i
        if (parent.children[slot] !== entry.button) {
          geometryChanged = true
          parent.insertBefore(entry.button, parent.children[slot] ?? null)
        }
      }
      if (!detached && cluster) {
        cluster.remove()
        cluster = undefined
      }
      const target = entries.get(selected)!
      const changed = target !== current
      if (target !== current) {
        const travel = !!current
        current?.hide()
        current = target
        scrollSource = undefined
        placeIndicator(travel)
      } else if (geometryChanged) placeIndicator()
      if (target.button !== trailing) previous = target.button
      else if (!previous || previous === trailing || !bar.contains(previous))
        previous = cluster!.querySelector('button')!
      if (hadPresentation || trailing || minimized || behavior !== 'never') presentation()
      if (focus && (document.activeElement !== focus || focus.hidden)) {
        const next = bar.contains(focus) && !focus.hidden ? focus : target.button
        next.focus({ preventScroll: true })
      }
      if (changed || geometryChanged) target.button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      if (!barOnly)
        current.show(traits).update(
          content.kind !== 'page'
            ? content
            : {
                kind: 'stack',
                pages: [{ id: selected, page: content }],
                back: items.find(i => i.id === selected)!.on,
              },
        )
      // The floating strip is a sibling of the active panel. Copy only
      // its declared sidebar width, leaving the CSS grid to clamp it on
      // resize. A hidden, retained split must not offset another tab.
      const nextWidth =
        wide && content.kind === 'sidebarSplit' ? current.el.style.getPropertyValue('--sl-pair-width') : ''
      if (nextWidth !== pairWidth) {
        pairWidth = nextWidth
        root.style.setProperty('--sl-tabs-pair-width', pairWidth)
      }
    },
    dispose() {
      frame = undefined
      observer.disconnect()
      root.removeEventListener('scroll', scrolled, true)
      for (const entry of entries.values()) entry.dispose()
      current = undefined
      entries.clear()
      bar.remove()
      header?.remove()
      root.classList.remove('sl-tabs')
      delete root.dataset.tabs
      delete root.dataset.dock
      root.removeAttribute('data-sl-custom-tabs')
      root.removeAttribute('data-sl-compound')
      root.removeAttribute('data-sl-minimized')
      root.style.removeProperty('--sl-tab-inset')
      root.style.removeProperty('--sl-tab-count')
      root.style.removeProperty('--sl-tabs-pair-width')
    },
  }
}
