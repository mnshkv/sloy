import { platformError, type PlatformError } from './platform.js'

export type PhotoSource = 'library' | 'rearCamera' | 'frontCamera'
export type PickedPhoto = {
  name: string
  mime: string
  size: number
  width: number
  height: number
  url: string
}
export type PhotoResult = { Ok: PickedPhoto } | { Err: PlatformError }

/** Per-application previews. Only metadata and an object URL cross the
 * Wasm bridge. Reuse a key to replace a preview without accumulating files. */
export class PhotoPicker {
  private urls = new Map<string, string>()
  private dismiss?: () => void

  pick(key: string, source: PhotoSource, signal: AbortSignal): Promise<PhotoResult> {
    if (signal.aborted) return Promise.resolve({ Err: 'cancelled' })
    if (this.dismiss) return Promise.resolve({ Err: 'busy' })
    if (typeof URL.createObjectURL !== 'function') return Promise.resolve({ Err: 'unavailable' })
    if (navigator.userActivation?.isActive === false) return Promise.resolve({ Err: 'denied' })
    return new Promise(resolve => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/*'
      input.hidden = true
      if (source !== 'library')
        input.setAttribute('capture', source === 'rearCamera' ? 'environment' : 'user')
      const image = new Image()
      let pending: string | undefined
      const abort = () => finish({ Err: 'cancelled' })
      const finish = (result: PhotoResult) => {
        if (this.dismiss !== abort) return
        this.dismiss = undefined
        signal.removeEventListener('abort', abort)
        input.removeEventListener('cancel', abort)
        input.onchange = null
        input.remove()
        image.onload = image.onerror = null
        image.removeAttribute('src')
        if ('Ok' in result) {
          this.release(key)
          this.urls.set(key, result.Ok.url)
        } else if (pending) URL.revokeObjectURL(pending)
        resolve(result)
      }
      this.dismiss = abort
      signal.addEventListener('abort', abort, { once: true })
      input.addEventListener('cancel', abort)
      input.onchange = () => {
        input.onchange = null
        const file = input.files?.[0]
        if (!file) return abort()
        // accept is a chooser hint. Check the type and a real image load
        // before replacing an existing preview. Never parse or insert SVG.
        if (!file.size || !/^image\/(jpe?g|png|webp|gif|avif|heic|heif|bmp|tiff|jxl)$/i.test(file.type))
          return finish({ Err: 'invalidData' })
        try {
          const url = URL.createObjectURL(file)
          pending = url
          image.onerror = () => finish({ Err: 'invalidData' })
          image.onload = () => {
            const { naturalWidth: width, naturalHeight: height } = image
            if (!width || !height) return finish({ Err: 'invalidData' })
            finish({ Ok: { name: file.name, mime: file.type, size: file.size, width, height, url } })
          }
          image.src = url
        } catch (error) {
          finish({ Err: platformError(error) })
        }
      }
      // No asynchronous work before opening the chooser. System cancellation
      // is reported separately from an invalid or unsupported image.
      try {
        document.body.append(input)
        // WebKit may expose showPicker() but do nothing for file inputs.
        input.click()
      } catch (error) {
        finish({ Err: platformError(error) })
      }
    })
  }
  release(key: string) {
    const url = this.urls.get(key)
    if (url) {
      URL.revokeObjectURL(url)
      this.urls.delete(key)
    }
  }
  dispose() {
    this.dismiss?.()
    for (const url of this.urls.values()) URL.revokeObjectURL(url)
    this.urls.clear()
  }
}
