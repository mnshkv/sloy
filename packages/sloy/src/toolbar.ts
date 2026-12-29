import { button, h } from './dom.js'
import { visibleTrigger } from './back.js'
import { reconcileChildren } from './reconcile.js'
import { menu, type MenuItem } from './surfaces.js'
import type { Shortcut } from './shortcuts.js'

/** Placements express intent. The bar decides spacing and compression. */
export type Placement = 'navigation' | 'confirmation' | 'primary' | 'secondary' | 'bottom' | 'compose'
export type ToolbarItem = {
  button: HTMLButtonElement
  shortcut?: Shortcut
  placement: Placement
  priority?: number
  /** Keep this action in the menu even when there is room on the bar. */
  menuOnly?: boolean
  /** A group is presented as a single capsule. */
  group?: string
  /** Optional alternate action when this item is reached through overflow. */
  overflow?: (anchor: HTMLButtonElement) => void
}
type Config = {
  label: string
  overflowLabel?: string
  /** Add app-specific commands after compressed items. */
  menu?: (anchor: HTMLButtonElement) => Array<MenuItem | false | 'line' | undefined>
  axis?: 'vertical' | 'horizontal'
}
const verticalOrder: Placement[] = [
  'navigation',
  'confirmation',
  'primary',
  'secondary',
  'bottom',
  'compose',
]
const horizontalOrder: Placement[] = [
  'navigation',
  'primary',
  'secondary',
  'bottom',
  'compose',
  'confirmation',
]
const defaults: Record<Placement, number> = {
  navigation: 100,
  confirmation: 95,
  primary: 70,
  secondary: 20,
  bottom: 55,
  compose: 75,
}
const bundleKey = ({ placement, priority, group }: ToolbarItem) =>
  placement + ':' + (priority ?? defaults[placement]) + ':' + group

/** A semantic, compressible toolbar. Button nodes and focus survive a resize.
 * Removed actions remain reachable from the ellipsis, including on keyboard resize. */
export class Toolbar {
  readonly el: HTMLElement
  private more: HTMLButtonElement
  private config: Config
  private observer: ResizeObserver
  private items: ToolbarItem[] = []
  private heading?: HTMLElement
  private overflow: ToolbarItem[] = []
  private groups = new Map<string, HTMLElement>()
  private compressedFocus?: HTMLButtonElement
  private popup?: ReturnType<typeof menu>
  constructor(config: Config) {
    this.config = config
    this.el = h('div', {
      class: 'sl-toolbar',
      role: 'toolbar',
      'aria-label': config.label,
      'aria-orientation': config.axis ?? 'vertical',
    })
    this.more = button(
      config.overflowLabel ?? 'More',
      h('span', { 'aria-hidden': 'true' }, '•••'),
      () => this.showMenu(),
      'sl-more',
    )
    this.el.addEventListener('keydown', e => {
      const vertical = this.el.getAttribute('aria-orientation') === 'vertical'
      const prev = vertical ? 'ArrowUp' : 'ArrowLeft',
        next = vertical ? 'ArrowDown' : 'ArrowRight'
      if (e.key !== prev && e.key !== next) return
      const visible = [...this.el.querySelectorAll('button:not([hidden]):enabled')] as HTMLButtonElement[]
      const i = visible.indexOf(document.activeElement as HTMLButtonElement)
      if (i < 0) return
      e.preventDefault()
      visible[(i + (e.key === next ? 1 : -1) + visible.length) % visible.length]?.focus({
        preventScroll: true,
      })
    })
    this.observer = new ResizeObserver(() => this.fit())
    this.observer.observe(this.el)
  }
  set(items: (ToolbarItem | false | undefined | null)[]) {
    this.popup?.close()
    this.items = items.filter((item): item is ToolbarItem => !!item)
    this.render()
  }
  /** Share the available width between navigation and trailing commands. */
  setHeading(heading?: HTMLElement) {
    if (this.heading === heading) return
    this.heading = heading
    this.render()
  }
  setAxis(axis: 'horizontal' | 'vertical') {
    if (this.el.getAttribute('aria-orientation') === axis) return
    this.el.setAttribute('aria-orientation', axis)
    if (this.items.some(i => i.placement === 'confirmation')) this.render()
    else this.fit()
  }
  private render() {
    const horizontal = this.el.getAttribute('aria-orientation') === 'horizontal'
    const order = horizontal ? horizontalOrder : verticalOrder
    const focused = document.activeElement
    const items = [...this.items, { button: this.more, placement: 'secondary' as const, group: 'actions' }]
    items.sort((a, b) => order.indexOf(a.placement) - order.indexOf(b.placement))
    const groups = new Map<string, HTMLElement>()
    const children = new Map<HTMLElement, HTMLButtonElement[]>()
    let bottom = false
    const nodes: HTMLElement[] = []
    const heading = horizontal ? this.heading : undefined
    for (const item of items) {
      const atEnd =
        item.placement === 'bottom' ||
        item.placement === 'compose' ||
        (horizontal && item.placement === 'confirmation')
      if (heading && !bottom && item.placement !== 'navigation') {
        nodes.push(heading)
        bottom = true
      } else if (!bottom && atEnd) {
        nodes.push(this.el.querySelector<HTMLElement>('.sl-bar-space') ?? h('span', 'sl-bar-space'))
        bottom = true
      }
      const key =
        item.placement === 'confirmation'
          ? 'confirmation'
          : (atEnd ? 'end-' : 'start-') + (item.group ?? item.placement)
      let group = groups.get(key)
      if (!group) {
        group = this.groups.get(key) ?? h('div', { class: 'sl-bar-group', 'data-group': key })
        children.set(group, [])
        nodes.push(group)
        groups.set(key, group)
      }
      if (item.button.dataset.placement !== item.placement) item.button.dataset.placement = item.placement
      children.get(group)!.push(item.button)
    }
    this.groups = groups
    for (const [group, content] of children) reconcileChildren(group, content)
    reconcileChildren(this.el, nodes)
    this.fit(focused)
  }
  get menuOpen() {
    return !!this.popup
  }
  private showMenu() {
    if (this.popup) return
    const rest = this.config.menu?.(this.more) || []
    // Opening the modal can blur the editor, and closing it can restore
    // focus. Both may rebuild the buttons synchronously. Keep the commands
    // the user saw and check the lifetime of the bar that owns them.
    const commands = this.overflow
    const available = () => visibleTrigger(this.el)
    const extra = commands.map(({ button: b, overflow, shortcut }): MenuItem => ({
      text: b.getAttribute('aria-label') || b.title,
      actionId: b.dataset.slAction,
      shortcut,
      selected: b.hasAttribute('aria-pressed') ? b.getAttribute('aria-pressed') === 'true' : undefined,
      icon:
        b.querySelector('svg, .sl-local-icon')?.cloneNode(true) ??
        (b.textContent && b.textContent.length <= 3
          ? h('span', { class: 'sl-menu-symbol', 'aria-hidden': true }, b.textContent)
          : undefined),
      danger: b.classList.contains('sl-danger'),
      disabled: b.disabled,
      action: () => {
        if (b.disabled || !available()) return
        if (overflow) overflow(this.more)
        else b.click()
      },
    }))
    // A popup lives in document.body, outside its owning page. Invalidate
    // only that popup when the page leaves or its command snapshot expires.
    const watch = new MutationObserver(records => {
      if (!available() || records.some(record => record.attributeName === 'disabled')) this.popup?.close()
    })
    this.popup = menu(
      this.more,
      [...extra, extra.length > 0 && rest.length > 0 && 'line', ...rest],
      this.more.title,
      () => {
        watch.disconnect()
        this.popup = undefined
      },
    )
    if (!available()) return this.popup.close()
    for (let owner: HTMLElement | null = this.el; owner; owner = owner.parentElement)
      watch.observe(owner, { attributeFilter: ['inert', 'hidden'] })
    for (const item of commands) watch.observe(item.button, { attributeFilter: ['disabled'] })
  }
  private fit(focused: Element | null = document.activeElement) {
    const vertical = this.el.getAttribute('aria-orientation') === 'vertical'
    const length = vertical ? this.el.clientHeight : this.el.clientWidth
    if (length === 0) return
    const style = getComputedStyle(this.el)
    const size = parseFloat(style.getPropertyValue('--sl-button-size')) || 44
    const between = parseFloat(style.gap) || 0
    const within = parseFloat(style.getPropertyValue('--sl-button-gap')) || 0
    // A Duo capsule with three symbols has 4pt end caps and a wider
    // stride. Count these before changing visibility, without forcing a
    // reflow after every candidate is moved to the menu.
    const caps = parseFloat(style.getPropertyValue('--sl-cluster-inset')) || 0
    const stride = (caps && parseFloat(style.getPropertyValue('--sl-cluster-gap'))) || within
    const clusterExtra = (n: number) => (n < 3 ? 0 : 2 * caps + (n - 1) * (stride - within))
    const reserve = !vertical && this.heading ? Math.min(120, Math.max(0, length - 2 * size - between)) : 0
    const sorted = this.items
      .filter(item => !item.menuOnly)
      .sort((a, b) => (a.priority ?? defaults[a.placement]) - (b.priority ?? defaults[b.placement]))
    const visible = new Set(sorted.map(item => item.button))
    if (this.config.menu || sorted.length < this.items.length) visible.add(this.more)
    // Reconsider overflowed labels as the bar grows. Unhide all candidates
    // before the first read, then commit visibility below in the same frame.
    // Icon-only toolbars keep the fixed-slot fast path.
    const labels = vertical ? [] : sorted.filter(({ button }) => button.hasAttribute('data-sl-text-item'))
    for (const { button } of labels) {
      if (button.hidden) button.hidden = false
      if (button.parentElement!.hidden) button.parentElement!.hidden = false
    }
    const widths = labels.length
      ? new Map(labels.map(({ button }) => [button, button.getBoundingClientRect().width - size]))
      : undefined
    let extra = 0
    // In the short landscape rail an explicitly grouped set of peer
    // commands moves together. A more important command can still stay
    // on the bar by using a different priority.
    let peers: Map<string, HTMLButtonElement[]> | undefined
    if (vertical && caps && style.getPropertyValue('--sl-pack-commands').trim() === 'together') {
      peers = new Map()
      for (const item of sorted) {
        if (!item.group) continue
        const key = bundleKey(item)
        const bundle = peers.get(key) ?? []
        bundle.push(item.button)
        peers.set(key, bundle)
      }
    }
    // Only the first or last visible button in a group changes its outer gap.
    // More may share a group with the commands it replaces.
    const counts = new Map<HTMLElement, number>()
    const adjust = (button: HTMLButtonElement, delta: number) => {
      const group = button.parentElement!
      if (widths) extra += delta * (widths.get(button) ?? 0)
      const count = (counts.get(group) ?? 0) + delta
      if (caps) extra += clusterExtra(count) - clusterExtra(count - delta)
      if (count) counts.set(group, count)
      else counts.delete(group)
    }
    for (const button of visible) adjust(button, 1)
    for (const item of sorted) {
      const { button } = item
      const n = visible.size,
        groups = counts.size
      if (size * n + extra + (groups - 1) * between + (n - groups) * within + reserve <= length) break
      if (!visible.delete(button)) continue
      adjust(button, -1)
      const bundle = item.group && peers?.get(bundleKey(item))
      if (bundle) for (const peer of bundle) if (visible.delete(peer)) adjust(peer, -1)
      if (!visible.has(this.more)) {
        visible.add(this.more)
        adjust(this.more, 1)
      }
    }
    if (!vertical) {
      // Two 44pt commands and a 12pt gap fit on either side of the
      // wide tab strip. Roomier toolbars use their own row.
      let leading = 0
      for (const button of visible) if (button.dataset.placement === 'navigation') leading++
      this.el.toggleAttribute('data-sl-own-row', extra > 0 || leading > 2 || visible.size - leading > 2)
    }
    if (this.heading && !vertical) {
      // Center the title in the page even with an unequal number of
      // actions. Leave room for the title when the toolbar is crowded.
      const searchSpace = parseFloat(style.getPropertyValue('--sl-bar-search-space')) || 0
      let start = 0,
        end = 0,
        leading = true
      for (const child of this.el.children) {
        if (child === this.heading) leading = false
        const count = counts.get(child as HTMLElement)
        if (!count) continue
        let width = count * size + (count - 1) * within + between + clusterExtra(count)
        if (widths)
          for (const [button, more] of widths)
            if (button.parentElement === child && visible.has(button)) width += more
        if (leading) start += width
        else end += width
      }
      const room = Math.max(0, length - start - end - size)
      const correction = Math.max(-room, Math.min(room, end + searchSpace - start)) + 'px'
      if (this.el.style.getPropertyValue('--sl-title-balance') !== correction)
        this.el.style.setProperty('--sl-title-balance', correction)
    }
    // A resize can remove either the focused command or the overflow
    // button. Resolve the new target before hiding anything, then focus it
    // only after its whole group is visible.
    let target: HTMLButtonElement | undefined
    if (focused instanceof HTMLButtonElement && this.el.contains(focused)) {
      if (visible.has(focused)) target = focused
      else if (focused === this.more) {
        const previous = this.compressedFocus
        target =
          previous && visible.has(previous) && !previous.disabled
            ? previous
            : (this.overflow.find(item => visible.has(item.button) && !item.button.disabled)?.button ??
              [...visible].find(button => !button.disabled))
      } else {
        this.compressedFocus = focused
        target = this.more
      }
    }
    if (target !== this.more) this.compressedFocus = undefined
    this.overflow = this.items.filter(item => !visible.has(item.button))
    const show = (el: HTMLElement, shown: boolean) => {
      if (el.hidden === shown) el.hidden = !shown
    }
    for (const { button } of this.items) show(button, visible.has(button))
    show(this.more, visible.has(this.more))
    for (const group of this.groups.values()) show(group, counts.has(group))
    if (target && document.activeElement !== target) target.focus({ preventScroll: true })
  }
  dispose() {
    this.popup?.close()
    this.observer.disconnect()
    this.el.remove()
  }
}
