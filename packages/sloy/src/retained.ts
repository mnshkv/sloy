import { openBridge, type ModuleSource } from './bridge.js'
import type { Scene, Page } from './scene.js'
import type { View } from './view.js'
import { wireRows } from './window.js'

type Child = { name: string; slot?: number }
type Parts<M> = {
  versions: Record<string, string>
  bodies: Map<string, View<M>>
  children: Map<string, Child[]>
}

// Keep the wire acknowledgements alongside their resolved bodies. View
// names can be arbitrary strings, including "__proto__" and "constructor".
function emptyParts<M>(): Parts<M> {
  return { versions: Object.create(null), bodies: new Map(), children: new Map() }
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
type Marker<M> = { kind: 'retained'; name: string; version: string; body?: View<M> | RowChanges<M> }
type WireView<M> = View<M> | Marker<M>
type PageSearch<M> = { kind: 'pageSearch'; search: WireView<M>; body: View<M> | PageSearch<M> }
type Tracked<M> = { version: string; template: Scene<M>; scene: Scene<M> }
type RowTuple<M> =
  | [key: string, text: string]
  | [key: string, text: string, on: M]
  | [key: string, text: string, on: M, pressed: boolean]

// Walk only actual view nodes. A user's action or snapshot can itself be
// an arbitrary JSON object with the same field names as a protocol marker.
function resolve<M>(frame: Scene<M>, previous: Parts<M>, track = false, changes?: Marker<M>[]) {
  const next = emptyParts<M>()
  const patches = changes && new Map<string, Marker<M>>()
  if (patches && changes) {
    for (const part of changes) {
      if (
        part?.kind !== 'retained' ||
        typeof part.name !== 'string' ||
        typeof part.version !== 'string' ||
        !part.body ||
        patches.has(part.name) ||
        previous.versions[part.name] === part.version
      )
        throw new Error('Invalid region update')
      patches.set(part.name, part)
    }
  }
  // Resolved views no longer contain wire markers. Preserve their actual
  // ownership, including arbitrary user-supplied names, across a parent hit.
  let parent: (Child & { body?: View<M> | RowChanges<M> }) | undefined
  // Only the outer scene and the paths to its first retained boundaries
  // form the reusable template. Bodies are owned by Parts, never cloned.
  const copy = <T extends object>(value: T): T => (track && !parent ? { ...value } : value)
  function reserve(name: string, version: string) {
    if (Object.hasOwn(next.versions, name)) throw new Error('Duplicate retained view: ' + name)
    next.versions[name] = version
  }
  function reuseChildren(name: string, replaced?: Set<number>) {
    const children = previous.children.get(name)
    if (!children) return
    const kept = replaced ? children.filter(c => c.slot !== undefined && !replaced.has(c.slot)) : children
    if (kept.length) next.children.set(name, kept)
    for (const { name: child } of kept) {
      reserve(child, previous.versions[child])
      next.bodies.set(child, previous.bodies.get(child)!)
      reuseChildren(child)
    }
  }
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
      if (track && !parent) {
        if (patches) {
          const { name } = view
          view = patches.get(name) ?? { ...view, version: previous.versions[name] }
          patches.delete(name)
        } else if (view.body) {
          const marker = view
          view = { ...marker }
          delete marker.body
        }
      }
      const { name, version } = view
      reserve(name, version)
      const outer = parent
      if (outer) {
        const child = { name, slot: outer.slot }
        const siblings = next.children.get(outer.name)
        if (siblings) siblings.push(child)
        else next.children.set(outer.name, [child])
      }
      parent = { name, body: view.body }
      let body = previous.bodies.get(name)
      if (view.body?.kind === 'rowChanges') {
        if (
          body?.kind !== 'column' &&
          body?.kind !== 'lazyList' &&
          body?.kind !== 'list' &&
          body?.kind !== 'card' &&
          body?.kind !== 'row'
        )
          throw new Error('Missing retained rows: ' + name)
        // Never edit a previously applied array. On failure the next event
        // must still acknowledge the last successful selection and its rows.
        const changes = view.body.changes
        if (changes.length) {
          const children = body.children.slice()
          const replaced = new Set<number>()
          for (const [index] of changes) {
            if (
              !Number.isSafeInteger(index) ||
              index < 0 ||
              index >= children.length ||
              replaced.has(index)
            )
              throw new Error('Invalid retained row: ' + name)
            replaced.add(index)
          }
          reuseChildren(name, replaced)
          for (const [index, row] of changes) {
            parent.slot = index
            children[index] = expand(row)
          }
          if (body.kind === 'lazyList') wireRows.add(children)
          else columnChanges.set(children, new WeakMap([[body.children, changes]]))
          body = { ...body, children }
        } else reuseChildren(name)
      } else if (view.body) body = expand(view.body)
      else reuseChildren(name)
      parent = outer
      if (!body || (!view.body && previous.versions[name] !== version))
        throw new Error('Missing retained view: ' + name)
      if (view.body) {
        const inner = body.kind === 'keyed' ? body.body : body
        wireParts.add(inner.kind === 'styled' ? inner.body : inner)
      }
      next.bodies.set(name, body)
      return body
    }
    if (view.kind === 'keyed') {
      view = copy(view)
      const inner = expand(view.body)
      view.body = inner.kind === 'keyed' ? inner.body : inner
    } else if (view.kind === 'styled') {
      view = copy(view)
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
    } else if (view.kind === 'bottomToolbar') {
      view = copy(view)
      if (view.leading) view.leading = view.leading.map(expand)
      if (view.center) view.center = view.center.map(expand)
      if (view.trailing) view.trailing = view.trailing.map(expand)
    } else if (view.kind === 'contentButton') {
      view = copy(view)
      if (view.leading) view.leading = expand(view.leading)
      view.body = expand(view.body)
      if (view.trailing) view.trailing = expand(view.trailing)
    } else if (view.kind === 'richText') {
      view = copy(view)
      if (view.trailing) view.trailing = expand(view.trailing)
    } else if (view.kind === 'overlay') {
      view = copy(view)
      view.body = expand(view.body)
      if (view.layer) view.layer = expand(view.layer)
    } else if (
      view.kind === 'transition' ||
      view.kind === 'indexedList' ||
      view.kind === 'glass' ||
      view.kind === 'padding' ||
      view.kind === 'actions' ||
      view.kind === 'refreshable'
    ) {
      view = copy(view)
      view.body = expand(view.body)
      if (view.kind === 'actions' && view.panel) {
        view.panel = copy(view.panel)
        if (view.panel.preview) view.panel.preview = expand(view.panel.preview)
        if (view.panel.accessory) view.panel.accessory = expand(view.panel.accessory)
      }
    } else if ('children' in view) {
      if (track && !parent) view = { ...view, children: view.children.slice() }
      if (view.kind === 'lazyList' || (view.kind === 'section' && view.rowHeight !== undefined))
        wireRows.add(view.children)
      for (let i = 0; i < view.children.length; i++) {
        if (parent?.body === view) parent.slot = i
        view.children[i] = expand(view.children[i])
      }
    }
    return view
  }
  const page = <T extends Pick<Page<M>, 'body' | 'search' | 'overlay' | 'bottomBar' | 'keyboardBar'>>(
    p: T,
  ) => {
    // Keep the marker in the tracked template. The renderer receives the
    // same page.search as it would from a complete, untracked projection.
    let body: View<M> | PageSearch<M> = p.body as View<M> | PageSearch<M>
    while (body.kind === 'pageSearch') {
      const wrapped = expand(body.search)
      const field = wrapped.kind === 'keyed' ? wrapped.body : wrapped
      if (field.kind !== 'searchField') throw new TypeError('Invalid retained page search')
      const { kind: _, ...search } = field
      p.search ??= search
      body = body.body
    }
    p.body = expand(body)
    if (p.overlay) p.overlay = expand(p.overlay)
    if (p.bottomBar) p.bottomBar = expand(p.bottomBar)
    if (p.keyboardBar) p.keyboardBar = expand(p.keyboardBar)
    return p
  }
  const result = copy(frame)
  const outer = result.kind === 'themed' ? (result.base = copy(result.base)) : result
  const content = outer.kind === 'alert' ? (outer.base = copy(outer.base)) : outer
  if (content.kind === 'presented') {
    let sheet = (content.sheet = page(copy(content.sheet)))
    while (sheet.sheet) {
      sheet.sheet = page(copy(sheet.sheet))
      sheet = sheet.sheet
    }
  }
  const base = content.kind === 'presented' ? (content.base = copy(content.base)) : content
  const scene = base.kind === 'tabs' ? (base.content = copy(base.content)) : base
  if (scene.kind === 'page') page(scene)
  else if (scene.kind === 'stack') {
    if (track) scene.pages = scene.pages.map(layer => ({ ...layer, page: page(copy(layer.page)) }))
    else for (const layer of scene.pages) page(layer.page)
  } else {
    scene.sidebar = page(copy(scene.sidebar))
    if (scene.kind === 'split') scene.content = page(copy(scene.content))
    scene.detail = page(copy(scene.detail))
  }
  if (patches?.size) throw new Error('Unknown region: ' + patches.keys().next().value)
  return { next, scene: result }
}

export type LocalUpdate<M, S> = ({ scene: Scene<M> } | { unchanged: true }) & {
  snapshot?: S
  snapshotVersion?: string | null
}

function sceneOf<M>(frame: Scene<M> | { scene: Scene<M> }): Scene<M> {
  return 'scene' in frame ? frame.scene : frame
}

/** Retain only the last successfully applied frame of this instance. Raw
 * connect() and older Wasm modules always exchange self-contained frames. */
export async function sceneBridge<M, E, F extends Scene<M> | LocalUpdate<M, unknown> | { unchanged: true }>(
  source: ModuleSource,
  acceptDeltas = false,
  signal?: AbortSignal,
) {
  const bridge = await openBridge<E, F & { root?: string; regions?: Marker<M>[] }>(source, signal)
  let parts = emptyParts<M>()
  let snapshot: string | undefined
  let tracked: Tracked<M> | undefined
  let acknowledged = false
  let pending: Promise<unknown> | undefined
  const isPromise = (value: unknown): value is Promise<unknown> =>
    typeof (value as Promise<unknown> | undefined)?.then === 'function'
  function run(event: E, apply: (frame: Scene<M>) => void | Promise<void>): F | Promise<F> {
    const ready = acknowledged && acceptDeltas
    // A failed send, malformed reply or failed DOM apply can't acknowledge
    // a new scene. Previous bodies stay available for a complete retry.
    acknowledged = false
    const frame = bridge.send(
      event,
      bridge.retained
        ? {
            views: parts.versions,
            rowChanges: true,
            keyedChanges: true,
            compactRows: true,
            pageSearch: acceptDeltas || undefined,
            snapshot,
            scene: ready || undefined,
            root: acceptDeltas ? (ready && tracked ? tracked.version : '') : undefined,
          }
        : undefined,
    )
    if ('unchanged' in frame) {
      if (!frame.unchanged || !ready || 'scene' in frame || 'regions' in frame || 'root' in frame)
        throw new Error('Missing acknowledged scene')
      acknowledged = true
      return frame
    }
    const { root, regions } = frame
    if (root !== undefined && (!bridge.retained || !acceptDeltas || typeof root !== 'string' || !root))
      throw new Error('Invalid tracked root')
    if (regions !== undefined) {
      if (
        !ready ||
        !tracked ||
        !root ||
        !Array.isArray(regions) ||
        'scene' in frame ||
        (regions.length === 0) !== (tracked.version === root)
      )
        throw new Error('Missing acknowledged root')
      if (!regions.length) {
        // The host may need to undo an edit the model didn't accept.
        const done = () => {
          acknowledged = true
          return Object.assign(frame, { scene: tracked!.scene })
        }
        const applied = apply(tracked.scene)
        if (isPromise(applied))
          return applied.then(done, error => {
            throw error
          })
        return done()
      }
    }
    const template = regions ? tracked!.template : sceneOf<M>(frame)
    const { next, scene } = bridge.retained
      ? resolve(template, parts, root !== undefined, regions)
      : { next: parts, scene: template }
    const applied = apply(scene)
    const finish = () => {
      parts = next
      tracked = root ? { version: root, template, scene } : undefined
      acknowledged = true
      if (root) Object.assign(frame, { scene })
      return frame
    }
    if (isPromise(applied))
      return applied.then(finish, error => {
        throw error
      })
    return finish()
  }
  const track = <T>(result: Promise<T>): Promise<T> => {
    const done: Promise<unknown> = result.then(
      () => {
        if (pending === done) pending = undefined
      },
      () => {
        if (pending === done) pending = undefined
      },
    )
    pending = done
    return result
  }
  return {
    update(event: E, apply: (frame: Scene<M>) => void | Promise<void>): F | Promise<F> {
      if (pending) return track(pending.then(() => run(event, apply)))
      const result = run(event, apply)
      return isPromise(result) ? track(result) : result
    },
    saved(version?: string | null) {
      snapshot = version ?? undefined
    },
    clear() {
      acknowledged = false
      parts = emptyParts<M>()
      tracked = undefined
      snapshot = undefined
    },
  }
}
