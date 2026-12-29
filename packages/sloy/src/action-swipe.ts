import { backOwner } from './back.js'
import { button, h } from './dom.js'
import { claimSwipe, closeSwipe, edge, panX } from './gestures.js'
import { activeScope, shortcutText } from './shortcuts.js'
import { setSymbol, type IconAssets } from './symbol.js'
import type { ActionItem, SwipeEdge } from './actions.js'

function fullWidthRow(row: HTMLElement) {
  const list = row.parentElement
  if (list?.classList.contains('sl-form-list')) return list.dataset.slListStyle === 'fullWidth'
  if (!list?.classList.contains('sl-form-body')) return false
  // An unstyled section inherits its column's list style.
  const section = list.parentElement
  return (section?.dataset.slListStyle ?? section?.parentElement?.dataset.slListStyle) === 'fullWidth'
}

/** Only the currently revealed row owns document listeners. A windowed
 * list can detach it between any two events, even without a Rust update. */
function watchReveal(row: HTMLElement, close: () => void) {
  const listeners = new AbortController()
  const capture = { capture: true, signal: listeners.signal }
  const outside = (event: Event) => {
    if (event.target instanceof Node && !row.contains(event.target)) close()
  }
  document.addEventListener('pointerdown', outside, capture)
  document.addEventListener('focusin', outside, capture)
  document.addEventListener(
    'scroll',
    event => {
      if (event.target instanceof Node && event.target.contains(row)) close()
    },
    capture,
  )
  document.addEventListener(
    'keydown',
    event => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      close()
    },
    capture,
  )
  window.addEventListener('pagehide', close, capture)
  // A child can lose focus on the way to a tray button. Only an actual
  // window blur cancels the interaction before the button's click.
  window.addEventListener('blur', close, { signal: listeners.signal })
  window.addEventListener('resize', close, capture)
  const initial = row.clientWidth
  const initialHeight = row.clientHeight
  const theme = row.closest<HTMLElement>('[data-sl-theme]')?.dataset.slTheme
  const size = new ResizeObserver(() => {
    if (row.clientWidth !== initial || row.clientHeight !== initialHeight) close()
  })
  size.observe(row)
  const rtl = row.matches(':dir(rtl)')
  const fullWidth = theme === 'hig' && fullWidthRow(row)
  const watch = new MutationObserver(() => {
    if (
      !activeScope(row) ||
      row.matches(':dir(rtl)') !== rtl ||
      (theme === 'hig' && fullWidthRow(row) !== fullWidth) ||
      row.closest<HTMLElement>('[data-sl-theme]')?.dataset.slTheme !== theme
    )
      close()
  })
  for (let el: HTMLElement | null = row; el; el = el.parentElement)
    watch.observe(el, {
      childList: true,
      attributeFilter: ['hidden', 'inert', 'dir', 'data-sl-theme', 'data-sl-list-style'],
    })
  const release = claimSwipe(close)
  const dismiss = backOwner(row)?.reveal(row, close)
  return () => {
    release()
    dismiss?.()
    listeners.abort()
    size.disconnect()
    watch.disconnect()
  }
}

export function bindActionSwipe<M>(
  row: HTMLElement,
  front: HTMLElement,
  more: HTMLButtonElement,
  items: () => readonly ActionItem<M>[],
  accepts: (target: EventTarget | null) => boolean,
  pick: (id: string) => void,
  openMenu: () => void,
  icons?: IconAssets,
) {
  let release: (() => void) | undefined
  let tray: HTMLElement | undefined
  let offset = 0,
    start = 0,
    size = 0,
    rtl = false
  const side = (x: number): SwipeEdge => ((rtl ? -x : x) > 0 ? 'leading' : 'trailing')
  const shift = (x: number) => {
    offset = x
    front.style.transform = x ? 'translate3d(' + x + 'px,0,0)' : ''
  }
  const clear = () => {
    tray?.remove()
    tray = undefined
    size = 0
  }
  const close = () => {
    release?.()
    release = undefined
    row.removeAttribute('data-revealed')
    row.removeAttribute('data-swiping')
    if (tray) {
      if (tray.contains(document.activeElement) && activeScope(more)) more.focus({ preventScroll: true })
      tray.inert = true
      if (!offset || !row.isConnected || matchMedia('(prefers-reduced-motion: reduce)').matches) clear()
      else {
        const closing = tray
        // A theme may disable the transition, or a second pan can cancel
        // it. In either case transitionend alone would strand the old tray.
        const pending = () => tray === closing && !offset && !row.hasAttribute('data-swiping')
        requestAnimationFrame(async () => {
          if (!pending()) return
          await Promise.allSettled(
            front
              .getAnimations()
              .filter(
                animation =>
                  animation instanceof CSSTransition && animation.transitionProperty === 'transform',
              )
              .map(animation => animation.finished),
          )
          if (pending()) clear()
        })
      }
    }
    shift(0)
  }
  const reveal = (edge: SwipeEdge) => {
    if (tray?.dataset.edge === edge) return
    clear()
    const commands = items().filter(item => item.swipe === edge)
    // Always leave part of the front visible for a tap to close. Overflow
    // opens the same menu as the stationary button on the front.
    const room = row.clientWidth - 44
    const hig = row.closest<HTMLElement>('[data-sl-theme]')?.dataset.slTheme === 'hig'
    const gap = hig ? Math.min(10, room - 44) : 8
    const slots = Math.min(3, Math.floor(room / (44 + gap)), commands.length)
    if (slots < 1) return
    // Full-width rows extend to the screen edge. Align the tray with the
    // content but give up the gutter before shrinking any target below 44.
    const fullWidth = hig && fullWidthRow(row)
    const inset = fullWidth
      ? Math.min(
          room - slots * (44 + gap),
          parseFloat(
            getComputedStyle(front)[edge === 'leading' ? 'paddingInlineStart' : 'paddingInlineEnd'],
          ),
        )
      : 0
    const available = room - inset
    // With just one slot and several commands, offer More instead of
    // stranding the user with the first (possibly disabled) action.
    const overflow = commands.length > slots
    // Row with Swipe Actions has three variants. Prefer the text label
    // when it fits, stack it in tall rows and collapse to the symbol on
    // narrow trays. A command without a symbol always keeps its label.
    const layout = !hig
      ? undefined
      : row.closest('[data-sl-labels-hidden]')?.getAttribute('data-sl-labels-hidden') === 'true'
        ? 'symbol'
        : row.clientHeight >= 68
          ? 'tall'
          : available >= slots * (84 + gap)
            ? 'label'
            : 'symbol'
    const span = Math.min(
      available,
      hig ? slots * ((layout === 'label' ? 84 : 60) + gap) : slots * 76 + gap,
    )
    size = span + inset
    const panel = (tray = h('div', {
      class: 'sl-action-tray',
      'data-edge': edge,
      'data-layout': layout,
      'data-full-width': fullWidth,
      role: 'group',
      'aria-label': more.title,
    }))
    panel.inert = true
    panel.style.width = span - gap + 'px'
    if (inset) panel.style[edge === 'leading' ? 'insetInlineStart' : 'insetInlineEnd'] = inset + 'px'
    for (const item of commands.slice(0, slots - Number(overflow))) {
      const icon = h('span', { 'aria-hidden': 'true' })
      if (item.symbol) setSymbol(icon, item.symbol, icons)
      else icon.textContent = item.label
      const id = item.id
      const entry = button(
        item.label,
        icon,
        () => {
          if (tray !== panel || !release || panel.inert || !activeScope(panel)) return
          close()
          pick(id)
        },
        'sl-swipe-button',
      )
      entry.dataset.slAction = id
      if (item.swipeTint) entry.dataset.swipeTint = item.swipeTint
      if (layout && item.symbol) {
        icon.className = 'sl-swipe-symbol'
        if (layout !== 'symbol')
          entry.append(h('span', { class: 'sl-swipe-label', 'aria-hidden': 'true' }, item.label))
      }
      entry.disabled = !!item.disabled
      entry.toggleAttribute('data-destructive', !!item.destructive)
      if (item.selected !== undefined) entry.setAttribute('aria-pressed', String(item.selected))
      if (item.shortcut) entry.setAttribute('aria-keyshortcuts', shortcutText(item.shortcut).aria)
      panel.append(entry)
    }
    if (overflow) {
      const all = button(
        more.title,
        '•••',
        () => {
          if (tray !== panel || !release || panel.inert || !activeScope(panel)) return
          close()
          openMenu()
        },
        'sl-swipe-button sl-swipe-more',
      )
      all.setAttribute('aria-haspopup', 'menu')
      panel.append(all)
    }
    row.append(panel)
  }

  const stop = panX(row, {
    start(touch) {
      if (touch.clientX < edge || !accepts(touch.target) || !activeScope(row)) return false
      if (!release) closeSwipe()
      start = offset
      rtl = row.matches(':dir(rtl)')
      return true
    },
    claim(dx) {
      if (!activeScope(row) || row.clientWidth < 96) return false
      if (!start && !items().some(item => item.swipe === side(dx) && !item.disabled)) return false
      row.setAttribute('data-swiping', '')
      row.removeAttribute('data-revealed')
      if (tray) tray.inert = true
      return true
    },
    move(dx) {
      if (!row.hasAttribute('data-swiping')) return
      const raw = start + dx
      if (raw) reveal(side(raw))
      shift(Math.sign(raw) * Math.min(size, Math.abs(raw)))
    },
    finish(dx, velocity, cancelled) {
      const projected = offset + Math.max(-42, Math.min(42, velocity * 65))
      if (
        cancelled ||
        !tray ||
        !row.hasAttribute('data-swiping') ||
        !activeScope(row) ||
        !items().some(item => item.swipe === tray?.dataset.edge && !item.disabled) ||
        side(projected) !== tray.dataset.edge ||
        Math.abs(projected) < size * 0.4 ||
        (!start && Math.abs(dx) < 14)
      ) {
        close()
        return
      }
      row.removeAttribute('data-swiping')
      row.dataset.revealed = tray.dataset.edge
      shift(Math.sign(projected) * size)
      tray.inert = false
      release ??= watchReveal(row, close)
    },
  })
  const dismiss = (event: MouseEvent) => {
    if (!release) return
    close()
    if (event.target instanceof Node && more.contains(event.target)) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  front.addEventListener('click', dismiss, true)
  return () => {
    stop()
    close()
    clear()
    front.removeEventListener('click', dismiss, true)
  }
}
