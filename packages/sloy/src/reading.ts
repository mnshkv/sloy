/** The id is local to a view host. It names the list, never an array index. */
export type ListAnchor = { id: string; followEnd?: boolean }

type Point = { key: string; top: number }
export type ReadingPosition = {
  follow: boolean
  bottom: boolean
  points: Point[]
  scroll?: number
  height?: number
}

// Keep only small snapshots of the reading edge, never DOM nodes, closures
// over a scene or the row objects themselves. Forget them with the host.
export function readingHistory() {
  const recent = new Map<string, ReadingPosition>()
  return ({ id, followEnd = false }: ListAnchor) => {
    if (!id) throw new TypeError('Expected a stable list id')
    const position = recent.get(id) ?? { follow: followEnd, bottom: true, points: [] }
    position.follow = followEnd
    recent.delete(id)
    recent.set(id, position)
    if (recent.size > 20) recent.delete(recent.keys().next().value!)
    return position
  }
}

/** Called only for opted-in lists. Use logical row offsets from the height
 * index, including subpixels. A DOM read per visible row would force layout
 * during scroll. The nearest previous row is the last recovery candidate. */
export function rememberReading<K>(
  position: ReadingPosition,
  root: HTMLElement,
  slots: Map<K, { index: number }>,
  top: number,
  offset: (index: number) => number,
  preserveFraction: boolean,
) {
  const height = root.clientHeight
  if (!height) return
  const points: Point[] = []
  let previous: Point | undefined
  for (const [key, { index }] of slots) {
    if (typeof key !== 'string') continue
    const y = offset(index) - top
    if (y >= height) break
    if (offset(index + 1) <= top) {
      previous = { key, top: y }
      continue
    }
    const first = position.points[0]
    // WebKit rounds assignments to scrollTop. Do not accumulate the
    // rounding error over a series of independent ResizeObserver deliveries.
    const same = preserveFraction && first?.key === key && Math.abs(first.top - y) <= 1
    points.push({ key, top: same ? first.top : y })
    if (points.length >= 511) break
  }
  if (points.length && previous) points.push(previous)
  position.points = points
  position.scroll = root.scrollTop
  position.height = height
  position.bottom = root.scrollHeight - height - position.scroll <= 1
}
