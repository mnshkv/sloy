import { button, h } from './dom.js'
import { reconcileChildren } from './collection.js'
import { menu, type MenuItem } from './surfaces.js'

/** Placements express intent. The bar decides spacing and compression. */
export type Placement = 'navigation' | 'confirmation' | 'primary' | 'secondary' | 'bottom' | 'compose'
export type ToolbarItem = {
  button: HTMLButtonElement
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

/** A semantic, compressible toolbar. Button nodes and focus survive a resize.
 * Removed actions remain reachable from the ellipsis, including on keyboard resize. */
export class Toolbar {
  readonly el: HTMLElement
  private more: HTMLButtonElement
  private config: Config
  private observer: ResizeObserver
  private items: ToolbarItem[] = []
  private overflow: ToolbarItem[] = []
  private groups: HTMLElement[] = []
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
    for (const item of items) {
      const atEnd =
        item.placement === 'bottom' ||
        item.placement === 'compose' ||
        (horizontal && item.placement === 'confirmation')
      if (!bottom && atEnd) {
        nodes.push(this.el.querySelector<HTMLElement>('.sl-bar-space') ?? h('span', 'sl-bar-space'))
        bottom = true
      }
      const key =
        item.placement === 'confirmation'
          ? 'confirmation'
          : (atEnd ? 'end-' : 'start-') + (item.group ?? item.placement)
      let group = groups.get(key)
      if (!group) {
        group =
          this.groups.find(g => g.dataset.group === key) ??
          h('div', { class: 'sl-bar-group', 'data-group': key })
        children.set(group, [])
        nodes.push(group)
        groups.set(key, group)
      }
      if (item.button.dataset.placement !== item.placement) item.button.dataset.placement = item.placement
      children.get(group)!.push(item.button)
    }
    this.groups = [...groups.values()]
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
    const available = () => this.el.isConnected && !this.el.closest('[inert],[hidden]')
    const extra = commands.map(({ button: b, overflow }): MenuItem => ({
      text: b.getAttribute('aria-label') || b.title,
      icon:
        b.querySelector('svg')?.cloneNode(true) ??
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
    const watch = new MutationObserver(() => this.popup?.close())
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
    const sorted = this.items
      .filter(item => !item.menuOnly)
      .sort((a, b) => (a.priority ?? defaults[a.placement]) - (b.priority ?? defaults[b.placement]))
    const visible = new Set(sorted.map(item => item.button))
    if (this.config.menu || sorted.length < this.items.length) visible.add(this.more)
    const buttons = this.groups.map(group => Array.from(group.children) as HTMLButtonElement[])
    const need = () => {
      const count = buttons.reduce((n, children) => n + Number(children.some(b => visible.has(b))), 0)
      return size * visible.size + Math.max(0, count - 1) * between + (visible.size - count) * within
    }
    while (need() > length && sorted.length) {
      const next = sorted.shift()!
      visible.delete(next.button)
      visible.add(this.more)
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
    this.groups.forEach((group, i) => {
      const children = buttons[i]
      for (const b of children) if (b.hidden === visible.has(b)) b.hidden = !visible.has(b)
      const hidden = !children.some(b => visible.has(b))
      if (group.hidden !== hidden) group.hidden = hidden
    })
    if (target && document.activeElement !== target) target.focus({ preventScroll: true })
  }
  dispose() {
    this.popup?.close()
    this.observer.disconnect()
    this.el.remove()
  }
}
