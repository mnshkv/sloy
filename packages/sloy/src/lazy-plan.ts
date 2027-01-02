import { BASIC_KINDS, CORE_KINDS } from './kinds.js'
import type { Page, Scene } from './scene.js'

export type ViewNeeds = 'extended' | 'basic' | null

function pushChildren(
  kind: string,
  node: { body?: unknown; layer?: unknown; children?: unknown },
  stack: unknown[],
) {
  switch (kind) {
    case 'column':
    case 'row':
    case 'card':
    case 'list':
    case 'lazyList':
    case 'scroll':
    case 'grid':
    case 'zStack':
    case 'adaptiveStack':
    case 'section':
      if (Array.isArray(node.children)) for (const child of node.children) stack.push(child)
      break
    case 'padding':
      stack.push(node.body)
      break
    case 'overlay':
      stack.push(node.body)
      if (node.layer) stack.push(node.layer)
      break
  }
}

export function viewNeeds(view: unknown): ViewNeeds {
  const stack: unknown[] = [view]
  let basic = false
  while (stack.length) {
    const item = stack.pop()
    if (!item || typeof item !== 'object') continue
    const node = item as {
      kind?: unknown
      body?: unknown
      layer?: unknown
      children?: unknown
      style?: unknown
    }
    const kind = node.kind
    const style = node.style
    if (style && typeof style === 'object') {
      const fields = style as Record<string, unknown>
      const layout = fields.layout
      if (
        (layout &&
          typeof layout === 'object' &&
          Object.keys(layout).some(
            key => key !== 'isolation' && (layout as Record<string, unknown>)[key] !== undefined,
          )) ||
        fields.buttonStyle ||
        fields.buttonRole ||
        fields.listStyle
      )
        basic = true
    }
    if (typeof kind !== 'string') return 'extended'
    if (kind === 'styled' || kind === 'keyed') {
      stack.push(node.body)
      continue
    }
    if (CORE_KINDS.has(kind)) {
      pushChildren(kind, node, stack)
      continue
    }
    if (BASIC_KINDS.has(kind)) {
      basic = true
      pushChildren(kind, node, stack)
      continue
    }
    return 'extended'
  }
  return basic ? 'basic' : null
}

export function pageNeeds(page: Page<unknown>): ViewNeeds {
  const p = page as Page<unknown> & {
    subtitle?: unknown
    titleDisplayMode?: unknown
    inlineTitle?: unknown
  }
  let basic = !!(p.subtitle || p.titleDisplayMode || p.inlineTitle)
  for (const view of [page.body, page.overlay, page.bottomBar]) {
    if (!view) continue
    const needs = viewNeeds(view)
    if (needs === 'extended') return 'extended'
    if (needs === 'basic') basic = true
  }
  return basic ? 'basic' : null
}

export function pageHasFullFeatures(page: Page<unknown>): boolean {
  return !!(
    page.toolbar?.length ||
    page.search ||
    page.background ||
    page.keyboardBar ||
    page.topEdge ||
    page.bottomEdge
  )
}

export function baseOf(frame: Scene<unknown>) {
  return frame.kind === 'themed' ? frame.base : frame
}
