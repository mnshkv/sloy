import { openBridge, type ModuleSource } from './bridge.js'
import type { Scene, Page } from './scene.js'
import type { View } from './view.js'
import { wireRows } from './window.js'

type Parts<M> = { versions: Record<string, string>; bodies: Map<string, View<M>> }

// Keep the wire acknowledgements alongside their resolved bodies. View
// names can be arbitrary strings, including "__proto__" and "constructor".
function emptyParts<M>(): Parts<M> {
  return { versions: Object.create(null), bodies: new Map() }
}

// Only bodies reconstructed by this bridge are immutable. Plain JS users
// can mutate a View and pass the same object to createView again.
export const wireParts = new WeakSet<object>()
type RowChanges<M> = { kind: 'rowChanges'; changes: [number, View<M>][] }
// A delta describes one particular pair of row arrays. Neither array
// should keep an older frame alive across a long run of selections.
export const columnChanges = new WeakMap<
  readonly unknown[],
  WeakMap<readonly unknown[], RowChanges<unknown>['changes']>
>()
type WireView<M> =
  View<M> | { kind: 'retained'; name: string; version: string; body?: View<M> | RowChanges<M> }
type RowTuple<M> =
  | [key: string, text: string]
  | [key: string, text: string, on: M]
  | [key: string, text: string, on: M, pressed: boolean]

// Walk only actual view nodes. A user's action or snapshot can itself be
// an arbitrary JSON object with the same field names as a protocol marker.
function resolve<M>(frame: Scene<M>, previous: Parts<M>) {
  const next = emptyParts<M>()
  const expand = (view: WireView<M> | RowTuple<M>): View<M> => {
    if (Array.isArray(view)) {
      // Only tuple length distinguishes missing actions from a null action.
      // Never recurse into the action, which can itself be an array.
      const key = view[0],
        text = view[1]
      if (
        typeof key !== 'string' ||
        typeof text !== 'string' ||
        view.length > 4 ||
        (view.length === 4 && typeof view[3] !== 'boolean')
      )
        throw new TypeError('Invalid compact row')
      return {
        kind: 'keyed',
        key,
        body:
          view.length === 2
            ? { kind: 'text', text }
            : view.length === 3
              ? { kind: 'button', text, on: view[2] }
              : { kind: 'button', text, pressed: view[3], on: view[2] },
      }
    }
    if (view.kind === 'retained') {
      const { name, version } = view
      if (next.bodies.has(name)) throw new Error('Duplicate retained view: ' + name)
      let body = previous.bodies.get(name)
      if (view.body?.kind === 'rowChanges') {
        if (body?.kind !== 'column' && body?.kind !== 'lazyList')
          throw new Error('Missing retained rows: ' + name)
        // Never edit a previously applied array. On failure the next event
        // must still acknowledge the last successful selection and its rows.
        const changes = view.body.changes
        if (changes.length) {
          const children = body.children.slice()
          for (const [index, row] of changes) {
            if (!Number.isSafeInteger(index) || index < 0 || index >= children.length)
              throw new Error('Invalid retained row: ' + name)
            children[index] = expand(row)
          }
          if (body.kind === 'lazyList') wireRows.add(children)
          else columnChanges.set(children, new WeakMap([[body.children, changes]]))
          body = { ...body, children }
        }
      } else if (view.body) body = expand(view.body)
      if (!body || (!view.body && previous.versions[name] !== version))
        throw new Error('Missing retained view: ' + name)
      if (view.body) {
        const inner = body.kind === 'keyed' ? body.body : body
        wireParts.add(inner.kind === 'styled' ? inner.body : inner)
      }
      if (next.bodies.has(name)) throw new Error('Duplicate retained view: ' + name)
      next.bodies.set(name, body)
      next.versions[name] = version
      return body
    }
    if (view.kind === 'keyed') {
      const inner = expand(view.body)
      view.body = inner.kind === 'keyed' ? inner.body : inner
    } else if (view.kind === 'styled') {
      // An observed component may already carry a style of its own. The
      // outer modifiers win. Do not mutate the retained object from last frame.
      const inner = expand(view.body)
      const part = inner.kind === 'keyed' ? inner.body : inner
      if (part.kind === 'styled') {
        const layout =
          part.style.layout && view.style.layout
            ? { ...part.style.layout, ...view.style.layout }
            : undefined
        view.style = { ...part.style, ...view.style }
        // A retained component is a separate subtree. Keep its own disabled
        // state even when a surrounding group has just become available.
        if (part.style.disabled) view.style.disabled = true
        if (layout) view.style.layout = layout
        view.body = part.body
      } else view.body = part
    } else if (view.kind === 'contentButton') {
      if (view.leading) view.leading = expand(view.leading)
      view.body = expand(view.body)
      if (view.trailing) view.trailing = expand(view.trailing)
    } else if (view.kind === 'richText') {
      if (view.trailing) view.trailing = expand(view.trailing)
    } else if (view.kind === 'overlay') {
      view.body = expand(view.body)
      if (view.layer) view.layer = expand(view.layer)
    } else if (
      view.kind === 'transition' ||
      view.kind === 'glass' ||
      view.kind === 'padding' ||
      view.kind === 'actions' ||
      view.kind === 'refreshable'
    ) {
      view.body = expand(view.body)
      if (view.kind === 'actions' && view.panel) {
        if (view.panel.preview) view.panel.preview = expand(view.panel.preview)
        if (view.panel.accessory) view.panel.accessory = expand(view.panel.accessory)
      }
    } else if ('children' in view) {
      if (view.kind === 'lazyList' || (view.kind === 'section' && view.rowHeight !== undefined))
        wireRows.add(view.children)
      for (let i = 0; i < view.children.length; i++) view.children[i] = expand(view.children[i])
    }
    return view
  }
  const page = (p: Pick<Page<M>, 'body' | 'overlay' | 'bottomBar' | 'keyboardBar'>) => {
    p.body = expand(p.body)
    if (p.overlay) p.overlay = expand(p.overlay)
    if (p.bottomBar) p.bottomBar = expand(p.bottomBar)
    if (p.keyboardBar) p.keyboardBar = expand(p.keyboardBar)
  }
  const outer = frame.kind === 'themed' ? frame.base : frame
  const content = outer.kind === 'alert' ? outer.base : outer
  if (content.kind === 'presented') {
    let sheet = content.sheet
    page(sheet)
    while (sheet.sheet) {
      sheet = sheet.sheet
      page(sheet)
    }
  }
  const base = content.kind === 'presented' ? content.base : content
  const scene = base.kind === 'tabs' ? base.content : base
  if (scene.kind === 'page') page(scene)
  else if (scene.kind === 'stack') for (const layer of scene.pages) page(layer.page)
  else {
    page(scene.sidebar)
    if (scene.kind === 'split') page(scene.content)
    page(scene.detail)
  }
  return next
}

export type LocalUpdate<M, S> = { scene: Scene<M>; snapshot?: S; snapshotVersion?: string | null }

function sceneOf<M>(frame: Scene<M> | LocalUpdate<M, unknown>): Scene<M> {
  return 'scene' in frame ? frame.scene : frame
}

/** Retain only the last successfully applied frame of this instance. Raw
 * connect() and older Wasm modules always exchange self-contained frames. */
export async function sceneBridge<M, E, F extends Scene<M> | LocalUpdate<M, unknown> | { unchanged: true }>(
  source: ModuleSource,
  acceptDeltas = false,
  signal?: AbortSignal,
) {
  const bridge = await openBridge<E, F>(source, signal)
  let parts = emptyParts<M>()
  let snapshot: string | undefined
  let acknowledged = false
  return {
    update(event: E, apply: (frame: Scene<M>) => void): F {
      const frame = bridge.send(
        event,
        bridge.retained
          ? {
              views: parts.versions,
              rowChanges: true,
              compactRows: true,
              snapshot,
              scene: (acceptDeltas && acknowledged) || undefined,
            }
          : undefined,
      )
      if ('unchanged' in frame) {
        if (!frame.unchanged || !acceptDeltas || !acknowledged)
          throw new Error('Missing acknowledged scene')
        return frame
      }
      // A malformed delta and a failed DOM apply both require a new frame.
      // Keep the last successful bodies to resolve its valid references.
      acknowledged = false
      const scene = sceneOf<M>(frame)
      const next = bridge.retained ? resolve(scene, parts) : undefined
      apply(scene)
      if (next) parts = next
      acknowledged = true
      return frame
    },
    saved(version?: string | null) {
      snapshot = version ?? undefined
    },
    clear() {
      acknowledged = false
      parts = emptyParts<M>()
      snapshot = undefined
    },
  }
}
