import '../shared/dom.css'
import { memo, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  eager,
  editor,
  placeholder,
  stride,
  useAtlas,
  type ListProps,
  type RowProps,
} from '../shared/model'

const Row = memo(function Row({ entry, active, select }: RowProps) {
  if (editor) return <div className="entry">{entry.label}</div>
  return (
    <button
      className={active ? 'entry selected' : 'entry'}
      aria-pressed={active}
      onClick={() => select(entry.id)}
    >
      {entry.label}
    </button>
  )
})

const overscan = 6
const List = memo(function List({ entries, selected, select }: ListProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState({ start: 0, end: 16 })

  useLayoutEffect(() => {
    const list = ref.current!
    window.atlasScroll = offset => {
      list.scrollTop = offset
    }
    if (eager) return
    const update = () => {
      const top = Math.max(0, list.scrollTop)
      const start = Math.max(0, Math.floor(top / stride) - overscan)
      const end = Math.ceil((top + list.clientHeight) / stride) + overscan
      setRange(prev => (prev.start === start && prev.end === end ? prev : { start, end }))
    }
    const observer = new ResizeObserver(update)
    observer.observe(list)
    list.addEventListener('scroll', update, { passive: true })
    update()
    return () => {
      observer.disconnect()
      list.removeEventListener('scroll', update)
    }
  }, [])

  const start = eager ? 0 : Math.min(entries.length, range.start)
  const end = eager ? entries.length : Math.min(entries.length, range.end)
  const rows = eager ? entries : entries.slice(start, end)
  return (
    <div className="list" ref={ref}>
      {!eager && <div style={{ height: start * stride }} />}
      {rows.map(entry => (
        <Row key={entry.id} entry={entry} active={selected === entry.id} select={select} />
      ))}
      {!eager && <div style={{ height: (entries.length - end) * stride }} />}
    </div>
  )
})

function App() {
  const {
    title,
    status,
    value,
    setValue,
    entries,
    select,
    selected,
    open,
    setOpen,
    left,
    setLeft,
    detail,
  } = useAtlas()
  return (
    <div className={left ? 'atlas left' : 'atlas'}>
      <div className="head">
        <h1>{title}</h1>
        <p>{status}</p>
        <input
          aria-label={placeholder}
          placeholder={placeholder}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={event => setValue(event.target.value)}
        />
      </div>
      <div className="rail">
        <button onClick={() => setOpen(!open)}>{open ? 'Back' : 'Open'}</button>
        <button onClick={() => setLeft(!left)}>Move</button>
      </div>
      <List entries={entries} selected={selected} select={select} />
      {open && (
        <div className="preview">
          <div>{detail}</div>
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
