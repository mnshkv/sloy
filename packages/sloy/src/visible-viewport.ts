// WebKit also reports a non-unit scale during a fold, with no zoomed crop.
export function pinchZoom(vv: VisualViewport, width: number) {
  return vv.scale > 1.01 && vv.width < width - 3
}

/** Anchor dialogs in the same visual rectangle as the focused editor.
 * While folding, raw viewport events can describe a different panel or
 * even a negative height. The scene already resolves those samples. */
export function overlayViewport() {
  const html = document.documentElement
  const vv = window.visualViewport
  const layout = html.clientWidth || innerWidth
  if (html.hasAttribute('data-sl-keyboard')) {
    const read = (name: string) => parseFloat(html.style.getPropertyValue('--sl-' + name))
    const width = read('width')
    const height = read('height')
    if (width > 0 && height > 0 && !(vv && pinchZoom(vv, width))) {
      return { width, height, left: 0, top: read('top') || 0 }
    }
  }
  // Standalone controls can run without a scene. Pinch zoom also pans
  // independently of layout, so always follow the actual visible crop.
  return {
    width: vv && vv.width > 0 ? vv.width : layout,
    height: vv && vv.height > 0 ? vv.height : innerHeight,
    left: vv && vv.width > 0 ? Math.max(0, vv.offsetLeft) : 0,
    top: vv && vv.height > 0 ? Math.max(0, vv.offsetTop) : 0,
  }
}
