import { button, h } from './dom.js'
import { Toolbar, type ToolbarItem } from './toolbar.js'
import { activeScope, checkShortcut, pageShortcuts, runShortcut, shortcutText } from './shortcuts.js'
import { presentationChanged } from './action-menu.js'
import { setSymbol, type SymbolContent } from './symbol.js'
import type { EditorCommand } from './editor-model.js'
import type { BarAxis } from './viewport.js'
import type { createViewHost } from './view.js'
import type { SceneOptions, Tool } from './scene.js'
import type { Sink } from './page-core.js'

export function pageTools<M>(
  el: HTMLElement,
  tree: ReturnType<typeof createViewHost<M>>,
  sink: Sink<M>,
  options: SceneOptions,
  overlay: () => typeof tree | undefined,
) {
  const bar = new Toolbar({ label: 'Действия', overflowLabel: options.overflowLabel ?? 'Ещё' })
  type Control = ToolbarItem & {
    id?: string
    disabled?: boolean
    selected?: boolean
    destructive?: boolean
    label: string
    on: M
    symbol: SymbolContent
    editorCommand?: EditorCommand
  }
  let controls: Control[] = []
  let hasTitle = false
  let collapsed = true
  let editing = false
  let overlayEditor = false
  let editingTools = false
  let blurFrame = 0
  let items: Tool<M>[] = []
  let stopShortcuts: (() => void) | undefined
  bar.el.hidden = true
  const controlFor = (tool: Tool<M>): Control => {
    const run = (anchor: HTMLButtonElement) => {
      if (control.disabled || !controls.includes(control) || !activeScope(el)) return
      if (control.editorCommand) {
        const floating = overlay()
        const first = overlayEditor && floating ? floating : tree
        const other = first === tree ? floating : tree
        if (
          first.editorCommand(control.editorCommand, anchor) ||
          other?.editorCommand(control.editorCommand, anchor)
        )
          return
      }
      sink({ action: control.on })
    }
    const control: Control = {
      id: tool.id,
      button: button(tool.label, h('span', { 'aria-hidden': 'true' }), () => run(control.button)),
      overflow: run,
      label: tool.label,
      symbol: tool.symbol,
      on: tool.on,
      placement: tool.placement,
    }
    setSymbol(control.button.firstElementChild!, tool.symbol, options.icons)
    control.button.onmousedown = e => {
      if (control.editorCommand) e.preventDefault()
    }
    return control
  }
  const identity = (item: Tool<M> | Control) =>
    item.id === undefined ? item.placement + '-' + item.label : 'id:' + item.id
  const updateBar = () => {
    const tools =
      collapsed && !editingTools
        ? items
        : items.filter(
            t =>
              (collapsed || !t.collapsedOnly) && (t.whenEditing === undefined || t.whenEditing === editing),
          )
    // Fitting a toolbar measures the layout of the entire scene. A change
    // to a command's payload, enabled state or glyph doesn't change its slot.
    const rebuild =
      tools.length !== controls.length ||
      tools.some((tool, i) => {
        const old = controls[i]
        return (
          tool.id !== old.id ||
          tool.label !== old.label ||
          (tool.symbol === tool.label) !== (old.symbol === old.label) ||
          tool.placement !== old.placement ||
          tool.group !== old.group ||
          tool.priority !== old.priority ||
          tool.menuOnly !== old.menuOnly ||
          (bar.menuOpen && presentationChanged(old, tool))
        )
      })
    if (rebuild) {
      // Index once. A consumed ID also detects duplicates in the new toolbar.
      const available = new Map<string, Control | null>()
      for (const old of controls) available.set(identity(old), old)
      controls = tools.map(tool => {
        if (tool.id !== undefined && (!tool.id.trim() || !tool.label.trim()))
          throw new TypeError('A toolbar action requires an ID and a label')
        const id = identity(tool)
        const old = available.get(id)
        if (old === null) throw new Error('Duplicate toolbar action: ' + tool.label)
        available.set(id, null)
        const control = old ?? controlFor(tool)
        control.button.toggleAttribute('data-sl-text-item', tool.symbol === tool.label)
        control.placement = tool.placement
        if (control.label !== tool.label) {
          control.button.setAttribute('aria-label', tool.label)
          control.button.title = control.label = tool.label
        }
        control.group = tool.group
        control.priority = tool.priority
        control.menuOnly = tool.menuOnly
        return control
      })
    }
    for (let i = 0; i < tools.length; i++) {
      const tool = tools[i],
        control = controls[i]
      control.on = tool.on
      control.editorCommand = tool.editorCommand
      control.disabled = tool.disabled
      control.destructive = tool.destructive
      if (tool.id !== undefined && control.button.dataset.slAction !== tool.id)
        control.button.dataset.slAction = tool.id
      if (control.selected !== tool.selected) {
        control.selected = tool.selected
        if (tool.selected === undefined) control.button.removeAttribute('aria-pressed')
        else control.button.setAttribute('aria-pressed', String(tool.selected))
      }
      if (tool.shortcut) {
        checkShortcut(tool.shortcut)
        const { aria } = shortcutText(tool.shortcut)
        if (control.button.getAttribute('aria-keyshortcuts') !== aria)
          control.button.setAttribute('aria-keyshortcuts', aria)
      } else if (control.shortcut) control.button.removeAttribute('aria-keyshortcuts')
      control.shortcut = tool.shortcut
      control.button.classList.toggle('sl-danger', !!tool.destructive)
      if (control.symbol !== tool.symbol)
        setSymbol(control.button.firstElementChild!, (control.symbol = tool.symbol), options.icons)
      if (control.button.disabled !== !!tool.disabled) control.button.disabled = !!tool.disabled
    }
    if (rebuild) {
      bar.el.hidden = !tools.length && !hasTitle
      bar.set(controls)
    }
    if (controls.some(tool => tool.shortcut)) stopShortcuts ??= pageShortcuts(el, shortcut)
    else if (stopShortcuts) {
      stopShortcuts()
      stopShortcuts = undefined
    }
  }
  const updateEditing = () => {
    const active = (el.getRootNode() as Partial<DocumentOrShadowRoot>).activeElement ?? null
    // Tab and a pointer down may move focus to a command before its click.
    // Keep the same slots under the finger until the action runs.
    if (editing && (bar.el.contains(active) || bar.menuOpen)) return
    const local = active && el.contains(active)
    if (local && active.closest('.sl-document-host')) overlayEditor = !!active.closest('.sl-page-overlay')
    const next =
      !!local &&
      active.matches(
        'input:is([type=text],[type=search],[type=email],[type=url],[type=tel],[type=password]):not([readonly]), textarea:not([readonly]), [contenteditable=true]',
      )
    if (editing === next) return
    editing = next
    if (editingTools) updateBar()
  }
  const focusIn = () => {
    cancelAnimationFrame(blurFrame)
    updateEditing()
  }
  const focusOut = () => {
    // A focus transfer (for instance between table cells) is one change.
    cancelAnimationFrame(blurFrame)
    blurFrame = requestAnimationFrame(updateEditing)
  }
  bar.el.onmousedown = e => {
    if (editing && editingTools && (e.target as Element).closest('button')) e.preventDefault()
  }
  el.addEventListener('focusin', focusIn)
  el.addEventListener('focusout', focusOut)
  const shortcut = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey) runShortcut(event, controls, control => control.button.click())
  }
  // A single page can gain its first toolbar while a field is focused.
  if (el.isConnected) updateEditing()
  return {
    el: bar.el,
    get hasCommands() {
      return items.length > 0 && (collapsed || items.some(t => !t.collapsedOnly))
    },
    heading(value?: HTMLElement) {
      hasTitle = !!value
      bar.el.hidden = !hasTitle && !controls.length
      bar.setHeading(value)
    },
    axis(axis: BarAxis, stacked: boolean) {
      bar.setAxis(axis)
      if (collapsed !== stacked) {
        collapsed = stacked
        if (items.some(t => t.collapsedOnly)) updateBar()
      }
    },
    overlayChanged() {
      overlayEditor = false
      // Removing a focused element doesn't always deliver a blur event.
      updateEditing()
    },
    update(next: Tool<M>[]) {
      items = next
      editingTools = items.some(t => t.whenEditing !== undefined)
      if (items.length || controls.length) updateBar()
    },
    dispose() {
      el.removeEventListener('focusin', focusIn)
      el.removeEventListener('focusout', focusOut)
      stopShortcuts?.()
      cancelAnimationFrame(blurFrame)
      controls = []
      bar.dispose()
    },
  }
}

