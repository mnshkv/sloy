;(() => {
  // No network or parent proxy. The script runs inside a same-origin child.
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.srcdoc = `<!doctype html><script>
    const port = window.sloyHost || window.webkit?.messageHandlers?.sloyHost
    port?.postMessage('{"v":1,"sid":"probe","type":"hello"}')
  </script>`
  document.body.appendChild(frame)
  setTimeout(() => {
    frame.remove()
    location.assign('https://foreign.example.invalid/')
  }, 500)
})()
