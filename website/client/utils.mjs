const root = document.documentElement
export const base = new URL(root.dataset.base || './', document.baseURI)
export const one = (selector, parent = document) => parent.querySelector(selector)
export const all = (selector, parent = document) => [...parent.querySelectorAll(selector)]
export const media = matchMedia('(prefers-color-scheme:dark)')
export const appearance = () => root.dataset.appearance || (media.matches ? 'dark' : 'light')
let noticeTimeout
export function notify(text) {
  const note = one('.notice')
  note.textContent = text
  note.classList.add('active')
  clearTimeout(noticeTimeout)
  noticeTimeout = setTimeout(() => note.classList.remove('active'), 2600)
}
export async function copy(text, manualDialog) {
  try {
    if (!navigator.clipboard?.writeText) throw Error()
    await navigator.clipboard.writeText(text)
  } catch {
    // A single-line prompt would lose newlines from the agent instructions.
    if (manualDialog) {
      const field = one('textarea', manualDialog)
      field.value = text
      manualDialog.showModal()
      field.select()
      return false
    }
    const active = document.activeElement
    const holder = document.createElement('textarea')
    holder.value = text
    holder.setAttribute('readonly', '')
    holder.className = 'copy-buffer'
    document.body.append(holder)
    holder.select()
    const copied = document.execCommand('copy')
    holder.remove()
    active?.focus({ preventScroll: true })
    if (!copied) {
      window.prompt('Скопируйте текст', text)
      return false
    }
  }
  notify('Скопировано')
  return true
}
export async function download(button, options) {
  const error = one('#zip-error')
  error.hidden = true
  button.disabled = true
  button.setAttribute('aria-busy', 'true')
  try {
    const { projectZip } = await import('../export/project.mjs')
    const data = await projectZip({ ...options, baseURL: new URL('templates/', base).href })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/zip' }))
    a.download = options.name + '.zip'
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    notify('Архив проекта готов')
  } catch (e) {
    error.textContent = e.message
    error.hidden = false
  } finally {
    button.disabled = false
    button.removeAttribute('aria-busy')
  }
}
