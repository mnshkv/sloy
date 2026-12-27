import { openBridge, type ModuleSource } from './bridge.js'
import type { Scene, Page } from './scene.js'
import type { View } from './view.js'
import { wireRows } from './window.js'

type Part<M> = { version: string; body: View<M> }
// Only bodies reconstructed by this bridge are immutable. Plain JS users
// can mutate a View and pass the same object to createView again.
export const wireParts = new WeakSet<object>()
type WireView<M> = View<M> | { kind: 'retained'; name: string; version: string; body?: View<M> }

// Walk only actual view nodes. A user's action or snapshot can itself be
// an arbitrary JSON object with the same field names as a protocol marker.
function resolve<M>(frame: Scene<M>, previous: Map<string, Part<M>>) {
  const next = new Map<string, Part<M>>()
  const expand = (view: WireView<M>): View<M> => {
    if (view.kind === 'retained') {
      const { name, version } = view
      if (next.has(name)) throw new Error('Duplicate retained view: ' + name)
      const old = previous.get(name)
      if (!view.body && old?.version !== version) throw new Error('Missing retained view: ' + name)
      const body = view.body ? expand(view.body) : old!.body
      if (view.body) {
        const inner = body.kind === 'keyed' ? body.body : body
        wireParts.add(inner.kind === 'styled' ? inner.body : inner)
      }
      if (next.has(name)) throw new Error('Duplicate retained view: ' + name)
      next.set(name, { version, body })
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
        if (layout) view.style.layout = layout
        view.body = part.body
      } else view.body = part
    } else if (view.kind === 'transition' || view.kind === 'padding') {
      view.body = expand(view.body)
    } else if ('children' in view) {
      if (view.kind === 'section' && view.rowHeight !== undefined) wireRows.add(view.children)
      for (let i = 0; i < view.children.length; i++) view.children[i] = expand(view.children[i])
    }
    return view
  }
  const page = (p: Pick<Page<M>, 'body'>) => {
    p.body = expand(p.body)
  }
  const outer = frame.kind === 'themed' ? frame.base : frame
  const content = outer.kind === 'alert' ? outer.base : outer
  if (content.kind === 'presented') page(content.sheet)
  const base = content.kind === 'presented' ? content.base : content
  const scene = base.kind === 'tabs' ? base.content : base
  if (scene.kind === 'page') page(scene)
  else if (scene.kind === 'stack') for (const layer of scene.pages) page(layer.page)
  else {
    page(scene.sidebar)
    page(scene.content)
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
) {
  const bridge = await openBridge<E, F>(source)
  let views = new Map<string, Part<M>>()
  let snapshot: string | undefined
  let acknowledged = false
  return {
    update(event: E, apply: (frame: Scene<M>) => void): F {
      const frame = bridge.send(
        event,
        bridge.retained
          ? {
              views: Object.fromEntries(Array.from(views, ([name, part]) => [name, part.version])),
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
      const scene = sceneOf<M>(frame)
      const next = bridge.retained ? resolve(scene, views) : undefined
      acknowledged = false
      apply(scene)
      if (next) views = next
      acknowledged = true
      return frame
    },
    saved(version?: string | null) {
      snapshot = version ?? undefined
    },
    clear() {
      acknowledged = false
      views.clear()
      snapshot = undefined
    },
  }
}
