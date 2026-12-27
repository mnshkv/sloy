import { chromium, webkit } from '@playwright/test'

// Keep the Playwright executable and application code identical. Request
// hardware acceleration only in the additional, separately reported series.
export function launch(engine) {
  if (engine === 'webkit') return webkit.launch()
  if (engine === 'chromium') return chromium.launch()
  if (engine === 'chromium-gpu') return chromium.launch({ args: ['--enable-gpu'] })
  throw Error('Unknown browser ' + engine)
}

export function verifyGraphics(renderer) {
  if (
    !renderer ||
    /SwiftShader|llvmpipe|Software Rasterizer|Basic Render Driver|softpipe|^WebKit WebGL$/i.test(renderer)
  )
    throw Error('Hardware WebGL unavailable or masked: ' + renderer)
}

// This check runs after measurements so that context creation cannot warm up
// the graphics stack for one configuration's cold start.
export async function checkHardware(browser) {
  const page = await browser.newPage()
  try {
    const renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'low-power' })
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      return info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
    })
    verifyGraphics(renderer)
    return renderer
  } finally {
    await page.close()
  }
}
