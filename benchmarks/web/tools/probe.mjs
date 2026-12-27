// Playwright installs this same function before any app code. It and the optional
// effect are never part of the application payload. No app's setState is timed
// in isolation, and the driver never calls an application action directly.
export function installProbe() {
  if (window !== top) return
  let pending,
    status,
    initialized = false
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
  const channel = new MessageChannel()
  const tasks = []
  channel.port1.onmessage = () => tasks.shift()()
  const afterFrame = (callback, onFrame) =>
    requestAnimationFrame(() => {
      onFrame?.()
      tasks.push(callback)
      channel.port2.postMessage(0)
    })
  // A Flutter widget post-frame callback may precede the first asynchronous
  // skwasm raster. Its engine signals completion with this DOM event.
  const flutterPaint = new Promise(resolve =>
    addEventListener('flutter-first-frame', resolve, { once: true }),
  )
  const ready = new Promise(resolve => {
    window.atlasReport = text => {
      status = text
      if (!initialized) {
        initialized = true
        const first = performance.now()
        // Force initial DOM font discovery. Flutter loads its own font from the bundle.
        document.body.getBoundingClientRect()
        Promise.all([
          document.fonts.ready,
          document.querySelector('flutter-view') ? flutterPaint : null,
        ]).then(() =>
          afterFrame(() => {
            resolve({ first, ready: performance.now(), status })
          }),
        )
      }
      if (pending?.start !== undefined && status === pending.expected && !pending.reported) {
        pending.reported = performance.now()
      }
    }
  })

  // Schedule from the real event, *before* either a DOM commit or Flutter's
  // addPostFrameCallback. A queued task sees all callbacks from this opportunity.
  function start(e) {
    if (!e.isTrusted || e.type !== pending?.kind || pending.start !== undefined) return
    const active = pending
    active.start = performance.now()
    let firstRaf,
      frames = 0
    function observeFrame() {
      firstRaf ??= performance.now() - active.start
      frames++
    }
    function check() {
      if (pending !== active) return
      if (active.reported && status === active.expected) {
        active.finish([performance.now() - active.start, active.reported - active.start, firstRaf, frames])
      } else afterFrame(check, observeFrame)
    }
    afterFrame(check, observeFrame)
  }
  for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, start, true)
  window.probe = {
    ready,
    status: () => status,
    frames: async count => {
      while (count-- > 0) await frame()
    },
    arm({ expected, kind }) {
      if (pending || expected === status) throw Error('Invalid test sequence ' + [status, expected])
      const active = (pending = { expected, kind })
      active.result = new Promise(resolve => {
        const timeout = setTimeout(
          () =>
            resolve({
              error:
                'Expected ' +
                expected +
                ', got ' +
                status +
                ' on ' +
                kind +
                ', event received=' +
                (active.start !== undefined),
            }),
          4000,
        )
        active.finish = times => {
          clearTimeout(timeout)
          resolve({ times })
        }
      })
    },
    async read() {
      const { times, error } = await pending.result
      pending = undefined
      if (error) throw Error(error)
      return times
    },
  }
}
