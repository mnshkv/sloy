import { confirmDiscard, h, sheet } from '@sloy/ui'
import type { Writer } from './writer'
import { check, icon, line, tool } from './ui'
import { mediaDraft, duration } from './media'

interface Speech {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: (event: {
    resultIndex: number
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>
  }) => void
  onerror: (event: { error: string }) => void
  start: () => void
  stop: () => void
}

export function record(writer: Writer) {
  const editor = writer.editor
  const insert = mediaDraft(writer)
  const API = window as unknown as {
    SpeechRecognition?: new () => Speech
    webkitSpeechRecognition?: new () => Speech
  }
  const Recognition = API.SpeechRecognition || API.webkitSpeechRecognition
  const caption = check('Расшифровка речи')
  const time = h('strong', 'record-time', '0:00')
  const status = h('p', 'tip', 'Нажмите кнопку записи, чтобы включить микрофон.')
  const text = h('textarea', {
    class: 'field',
    rows: 4,
    placeholder: 'Расшифровка или комментарий',
    'aria-label': 'Текст к записи',
  })
  const mic = tool('Начать запись', 'Mic', () => start(), 'record-start', 29)
  const stop = tool('Закончить запись', 'Square', () => finish(), 'record-stop', 23)
  const audio = h('audio', { class: 'audio-review', controls: true })
  const waveform = h('canvas', { class: 'waveform', width: 710, height: 138 })
  const context = waveform.getContext('2d')!
  const chunks: Blob[] = []
  let stream: MediaStream | undefined, recorder: MediaRecorder | undefined, blob: Blob | undefined
  let active = 0,
    elapsed = 0,
    frame = 0,
    audioCtx: AudioContext | undefined,
    transcript: Speech | undefined
  let stopped: Promise<void> | undefined, resolveStop: () => void
  let url = ''
  stop.hidden = true
  audio.hidden = true
  const box = sheet(
    'Аудиозапись',
    [
      h('div', 'record', time, waveform, h('div', 'record-actions', mic, stop), audio, status),
      Recognition && line('Распознавать речь', caption),
      Recognition &&
        h(
          'p',
          'tip',
          'Если включить распознавание, браузер может передавать речь своему сервису. По умолчанию выключено.',
        ),
      text,
    ],
    {
      label: 'Вставить',
      beforeDismiss: (_reason, signal) => {
        if (!recorder && !blob && !text.value.trim()) return true
        if (recorder?.state === 'recording') pause()
        audio.pause()
        return confirmDiscard('Запись или комментарий ещё не сохранены.', signal)
      },
      onClose: () => {
        if (recorder?.state !== 'inactive' && recorder) recorder.stop()
        clean()
        if (url) URL.revokeObjectURL(url)
      },
      submit: async () => {
        await finish()
        if (!box.el.open || !writer.editable || editor !== writer.editor) return false
        if (!blob?.size) throw new Error('Сначала сделайте запись')
        const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'
        status.textContent = 'Сохраняем запись в заметке…'
        try {
          await insert(blob, 'audio', 'Аудиозапись ' + new Date().toLocaleDateString('ru') + '.' + ext, {
            duration: elapsed / 1000,
            transcript: text.value.trim(),
          })
        } catch (error) {
          status.textContent =
            'Запись осталась открытой. Повторите вставку, когда хранилище будет доступно.'
          throw error
        }
      },
    },
  )

  function clean() {
    stream?.getTracks().forEach(t => t.stop())
    try {
      transcript?.stop()
    } catch {}
    transcript = undefined
    cancelAnimationFrame(frame)
    void audioCtx?.close()
    audioCtx = undefined
  }
  function pause() {
    if (recorder?.state === 'recording') {
      elapsed += performance.now() - active
      active = 0
      recorder.pause()
      mic.replaceChildren(icon('Play', 27))
      mic.setAttribute('aria-label', 'Продолжить')
      try {
        transcript?.stop()
      } catch {}
      status.textContent = 'Пауза'
    } else if (recorder?.state === 'paused') {
      active = performance.now()
      recorder.resume()
      mic.replaceChildren(icon('Pause', 27))
      mic.setAttribute('aria-label', 'Пауза')
      try {
        transcript?.start()
      } catch {}
      status.textContent = 'Идёт запись'
    }
  }
  async function start() {
    if (recorder) return pause()
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      status.textContent = 'Запись недоступна. Откройте приложение по HTTPS или на localhost.'
      return
    }
    mic.disabled = true
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!box.el.isConnected) {
        clean()
        return
      }
      recorder = new MediaRecorder(stream)
      recorder.ondataavailable = e => {
        if (e.data.size) chunks.push(e.data)
      }
      recorder.onstop = () => {
        // The OS can end a session as well, for example on an incoming call.
        if (!stop.hidden) {
          if (active) elapsed += performance.now() - active
          mic.hidden = stop.hidden = true
          clean()
        }
        time.textContent = duration(elapsed / 1000)
        blob = new Blob(chunks, {
          type: recorder?.mimeType?.split(';')[0] || chunks[0]?.type.split(';')[0] || 'audio/webm',
        })
        if (box.el.isConnected) {
          status.textContent = blob.size
            ? 'Готово к прослушиванию'
            : 'Не удалось записать звук. Попробуйте ещё раз.'
          if (blob.size) {
            url = URL.createObjectURL(blob)
            audio.src = url
            audio.hidden = false
          }
        }
        resolveStop()
      }
      stopped = new Promise(resolve => {
        resolveStop = resolve
      })
      recorder.start(600)
      active = performance.now()
      caption.disabled = true
      stop.hidden = false
      mic.replaceChildren(icon('Pause', 26))
      mic.setAttribute('aria-label', 'Пауза')
      mic.title = 'Пауза'
      status.textContent = 'Идёт запись'
      if (Recognition && caption.checked) {
        transcript = new Recognition()
        transcript.lang = 'ru-RU'
        transcript.continuous = true
        transcript.interimResults = false
        transcript.onresult = e => {
          for (let i = e.resultIndex; i < e.results.length; i++)
            if (e.results[i].isFinal) text.value += (text.value ? ' ' : '') + e.results[i][0].transcript
        }
        transcript.onerror = () => {
          status.textContent = 'Распознавание недоступно, аудио записывается.'
        }
        try {
          transcript.start()
        } catch {
          transcript.onerror({ error: 'start' })
        }
      }
      // The browser may support recording but not the Web Audio visualizer.
      let analyser: AnalyserNode | undefined
      const values = new Uint8Array(128)
      try {
        audioCtx = new AudioContext()
        const source = audioCtx.createMediaStreamSource(stream)
        analyser = audioCtx.createAnalyser()
        analyser.fftSize = 256
        source.connect(analyser)
      } catch {
        waveform.hidden = true
      }
      const draw = () => {
        if (recorder?.state === 'recording') {
          const seconds = (elapsed + performance.now() - active) / 1000
          time.textContent = duration(seconds)
          analyser?.getByteFrequencyData(values)
          context.clearRect(0, 0, 710, 138)
          context.fillStyle = '#fa493e'
          for (let i = 0; i < 86; i++) {
            const d = Math.max(4, values[i] * 0.52)
            context.fillRect(8 + i * 8, 69 - d / 2, 4, d)
          }
        }
        frame = requestAnimationFrame(draw)
      }
      draw()
    } catch {
      if (!recorder || recorder.state === 'inactive') {
        clean()
        recorder = undefined
        stopped = undefined
        status.textContent = 'Микрофон недоступен. Проверьте разрешение браузера.'
      }
    } finally {
      mic.disabled = false
    }
  }
  async function finish() {
    if (!recorder) return
    if (recorder.state !== 'inactive') {
      if (recorder.state === 'recording') elapsed += performance.now() - active
      recorder.stop()
      clean()
      mic.hidden = stop.hidden = true
      status.textContent = 'Сохраняем запись…'
    }
    await stopped
  }
}
