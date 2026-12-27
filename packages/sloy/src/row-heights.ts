// Sparse Fenwick tree. Only visited rows change the estimated geometry.
// A jump to the middle of a large Rust list never walks the skipped rows.
export class RowHeights {
  private changes = new Map<number, number>()
  private length = 0
  constructor(
    count: number,
    readonly estimate: number,
  ) {
    this.resize(count)
  }
  get count() {
    return this.length
  }
  resize(count: number) {
    if (this.length === count) return
    // The tree uses positive signed 32-bit indices. Browser scroll limits
    // in CSS pixels are much lower than this bound.
    if (count > 0x7fffffff) throw new RangeError('Too many measured rows')
    // When a feed grows, only the new ancestors spanning the old end
    // inherit corrections. Do not discard the reader's previous scroll range.
    if (count < this.length) {
      for (const end of this.changes.keys()) if (end > count) this.changes.delete(end)
    } else if (this.changes.size) {
      const total = this.correction(this.length)
      for (let i = this.length + 1; i <= count; i += i & -i) {
        const change = total - this.correction(i - (i & -i))
        if (change) this.changes.set(i, change)
      }
    }
    this.length = count
  }

  offset(index: number) {
    return index * this.estimate + this.correction(index)
  }
  private correction(index: number) {
    let y = 0
    for (let i = index; i > 0; i -= i & -i) y += this.changes.get(i) ?? 0
    return y
  }

  /** Row intersecting the offset, or count at or beyond the last edge. */
  at(y: number) {
    let index = 0
    for (let step = 2 ** Math.floor(Math.log2(this.count)); step >= 1; step /= 2) {
      const next = index + step
      if (next > this.count) continue
      const span = step * this.estimate + (this.changes.get(next) ?? 0)
      if (span <= y) {
        index = next
        y -= span
      }
    }
    return index
  }

  // Keep overscan local to the viewport when a whole section is far above it.
  first(top: number) {
    const i = this.at(top)
    return i === this.count ? i + Math.floor((top - this.offset(i)) / this.estimate) : i
  }

  measure(index: number, height: number) {
    if (index < 0 || index >= this.count || !Number.isFinite(height)) return false
    const delta = height - (this.offset(index + 1) - this.offset(index))
    if (Math.abs(delta) < 0.01 || !(height > 0)) return false
    for (let i = index + 1; i <= this.count; i += i & -i) {
      const value = (this.changes.get(i) ?? 0) + delta
      if (value === 0) this.changes.delete(i)
      else this.changes.set(i, value)
    }
    return true
  }
}
