// Loaded explicitly by Vite in development, before main.ts. This is a
// separate WebView peer and only speaks the JSON protocol on the native port.
if (
  !('sloyHost' in window) &&
  !(window as { webkit?: { messageHandlers?: { sloyHost?: unknown } } }).webkit?.messageHandlers?.sloyHost
) {
  const panel = document.createElement('details')
  panel.style.cssText =
    'position:fixed;z-index:9999;bottom:max(8px,env(safe-area-inset-bottom));left:8px;max-width:min(340px,95vw);background:Canvas;color:CanvasText;padding:8px;border:1px solid;border-radius:12px;font:14px system-ui'
  const summary = document.createElement('summary')
  summary.textContent = 'Имитатор WebView'
  const status = document.createElement('output')
  const controls = document.createElement('fieldset')
  controls.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;padding:8px 0;border:0'
  controls.disabled = true
  panel.append(summary, controls, status)
  document.body.append(panel)
  let sid = ''
  let next = 0
  let pending = 0
  const channel = {
    onmessage: null as ((event: MessageEvent<string>) => void) | null,
    postMessage(json: string) {
      const message = JSON.parse(json)
      if (message.v !== 1 || typeof message.sid !== 'string') return
      if (message.type === 'hello') {
        sid = message.sid
        next = pending = 0
        controls.disabled = true
        send({ type: 'init', appId: 'sloy-dev', scope: 'preview', appearance: 'system' })
        return
      }
      if (message.sid !== sid) return
      if (message.type === 'ready' || message.type === 'navigation') {
        if (message.type === 'ready') controls.disabled = false
        status.textContent = message.canGoBack ? 'Можно вернуться назад' : 'Начальный экран'
      } else if (message.type === 'result' || message.type === 'error') {
        if (!pending || message.id !== pending) return
        pending = 0
        status.textContent = message.value ?? message.code
        if (message.value === 'closed') location.reload()
        else controls.disabled = false
      }
    },
  }
  function send(message: object) {
    const data = JSON.stringify({ v: 1, sid, ...message })
    queueMicrotask(() => channel.onmessage?.(new MessageEvent('message', { data })))
  }
  function command(label: string, type: string, appearance?: string) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.style.cssText =
      'padding:6px 10px;background:ButtonFace;color:ButtonText;border:1px solid ButtonBorder;border-radius:8px'
    button.onclick = () => {
      if (pending || controls.disabled) return
      controls.disabled = true
      pending = ++next
      send({ type, id: pending, appearance })
    }
    controls.append(button)
  }
  command('Назад', 'back')
  command('Пауза', 'suspend')
  command('Продолжить', 'resume')
  command('Сохранить', 'flush')
  command('Повторить запись', 'retry')
  command('Светлая', 'setAppearance', 'light')
  command('Тёмная', 'setAppearance', 'dark')
  command('Системная', 'setAppearance', 'system')
  command('Закрыть и открыть снова', 'close')
  Object.defineProperty(window, 'sloyHost', { value: channel, configurable: true })
}

export {}
