/** Keep platform Back tied to the model. An open native dialog owns its
 * higher-priority watcher. WebKit needs no duplicate history entries. */
export function platformBack(enabled: () => boolean, back: () => unknown) {
  let watcher: (EventTarget & { destroy(): void }) | undefined
  let disposed = false,
    handling = false
  const refresh = () => {
    if (disposed || handling || !('CloseWatcher' in window)) return
    if (!enabled()) {
      watcher?.destroy()
      watcher = undefined
      return
    }
    if (watcher) return
    const Watcher = window.CloseWatcher as new () => EventTarget & { destroy(): void }
    const current = (watcher = new Watcher())
    current.addEventListener('close', async () => {
      if (disposed || watcher !== current) return
      watcher = undefined
      handling = true
      try {
        if (enabled()) await back()
      } finally {
        handling = false
        refresh()
      }
    })
  }
  return {
    refresh,
    dispose() {
      disposed = true
      watcher?.destroy()
      watcher = undefined
    },
  }
}

export type BackResult = 'handled' | 'blocked' | 'unhandled'
export type BackTarget = { readonly canGoBack: boolean; handleBack(): BackResult }
type Layer = {
  el: HTMLDialogElement
  close(): void
  handleBack(): BackResult
}
type Owner = {
  readonly enabled: boolean
  readonly top: Layer | undefined
  handleBack(): BackResult
  present(layer: Layer, anchor: HTMLElement): () => void
  reveal(anchor: HTMLElement, close: () => void): () => void
}

// A native modal lives outside its scene. Associate both the root and the
// dialog itself so that a menu inside a sheet inherits the correct owner.
const owners = /* @__PURE__ */ new WeakMap<HTMLElement, Owner>()
export function backOwner(anchor: HTMLElement): Owner | undefined {
  for (let node: HTMLElement | null = anchor; node; node = node.parentElement) {
    const owner = owners.get(node)
    if (owner) return owner
  }
}

// Suspended roots and dialogs are inert but their menus still belong to them.
// Hidden tabs and inactive pages, in contrast, invalidate their menus.
export function visibleTrigger(anchor: HTMLElement) {
  if (!anchor.isConnected) return false
  for (let node: HTMLElement | null = anchor; node; node = node.parentElement) {
    if (node.hidden || (node.inert && owners.get(node)?.enabled !== false)) return false
  }
  return true
}

export function sceneBack(
  root: HTMLElement,
  route: () => BackTarget | undefined,
  options: { signal?: AbortSignal; externalBack?: boolean; onNavigationChange?: () => void },
) {
  const layers: (Layer & { anchor: HTMLElement })[] = []
  // A revealed row is nonmodal. Back dismisses it before its sheet or page.
  let tray: { anchor: HTMLElement; close: () => void } | undefined
  let enabled = true,
    disposed = true,
    handling = false
  const canGoBack = () => !disposed && (!!tray || layers.length > 0 || !!route()?.canGoBack)
  const handleBack = (): BackResult => {
    if (disposed || !enabled || handling) return 'blocked'
    handling = true
    try {
      if (tray) {
        const visible = visibleTrigger(tray.anchor)
        tray.close()
        if (visible) return 'handled'
      }
      return (layers.at(-1) ?? route())?.handleBack() ?? 'unhandled'
    } finally {
      handling = false
    }
  }
  let platform: ReturnType<typeof platformBack> | undefined
  let reported = false,
    queued = false
  const refresh = () => {
    if (disposed) return
    platform?.refresh()
    // Coalesce replacements in a single render. Calling the host in the
    // middle of mounting a modal would expose an incomplete scene.
    if (!options.onNavigationChange || queued || reported === canGoBack()) return
    queued = true
    queueMicrotask(() => {
      queued = false
      if (disposed || reported === canGoBack()) return
      reported = canGoBack()
      options.onNavigationChange?.()
    })
  }
  const owner: Owner = {
    handleBack,
    get enabled() {
      return enabled
    },
    get top() {
      return layers.at(-1)
    },
    reveal(anchor, close) {
      tray?.close()
      const entry = (tray = { anchor, close })
      refresh()
      return () => {
        if (tray !== entry) return
        tray = undefined
        refresh()
      }
    },
    present(layer, anchor) {
      tray?.close()
      owners.set(layer.el, owner)
      const entry = { ...layer, anchor }
      layers.push(entry)
      layer.el.inert = !enabled
      refresh()
      return () => {
        if (tray && layer.el.contains(tray.anchor)) tray.close()
        owners.delete(layer.el)
        layers.splice(layers.indexOf(entry), 1)
        for (const child of layers.slice().reverse()) {
          if (layer.el.contains(child.anchor)) child.close()
        }
        refresh()
      }
    },
  }
  const setInputEnabled = (value: boolean) => {
    if (disposed || enabled === value) return
    enabled = value
    if (!value) tray?.close()
    for (const layer of layers) layer.el.inert = !value
    refresh()
  }
  const dispose = () => {
    if (disposed) return
    disposed = true
    enabled = false
    tray?.close()
    platform?.dispose()
    options.signal?.removeEventListener('abort', dispose)
    if (owners.get(root) === owner) owners.delete(root)
    for (const layer of layers.slice().reverse()) layer.close()
  }
  return {
    mount() {
      if (!disposed) return
      disposed = false
      reported = false
      enabled = true
      owners.set(root, owner)
      if (!options.externalBack)
        platform = platformBack(() => enabled && !layers.length && canGoBack(), handleBack)
      options.signal?.addEventListener('abort', dispose, { once: true })
    },
    get canGoBack() {
      return canGoBack()
    },
    handleBack,
    setInputEnabled,
    refresh() {
      if (tray && !visibleTrigger(tray.anchor)) tray.close()
      // A host may deliver another Back in the same task as a tab switch.
      // Do not wait for the menu's MutationObserver to retire a hidden anchor.
      for (let i = layers.length - 1; i >= 0; i--) {
        const layer = layers[i]
        if (layer && layer.anchor !== root && !visibleTrigger(layer.anchor)) layer.close()
      }
      refresh()
    },
    dispose,
  }
}
