import { useCallback, useLayoutEffect, useMemo, useState } from 'react'

declare global {
  interface Window {
    atlasReport?: (status: string) => void
    atlasScroll?: (offset: number) => void
  }
}

const params = new URLSearchParams(location.search)
const count = Number(params.get('count') ?? 1000)
export const editor = params.get('mode') === 'editor'
export const eager = params.get('mode') === 'eager'
export const stride = 56
export const placeholder = editor ? 'Edit first block' : 'Search entries'

export type Entry = { id: number; label: string }
export type ListProps = { entries: Entry[]; selected: number; select: (id: number) => void }
export type RowProps = { entry: Entry; active: boolean; select: ListProps['select'] }

// In editor mode the text field owns block 1, so this list starts at 2.
const source = Array.from({ length: editor ? count - 1 : count }, (_, i) => {
  const id = i + (editor ? 2 : 1)
  return { id, label: `${editor ? 'Block' : 'Entry'} ${String(id).padStart(5, '0')}` }
})

export function useAtlas() {
  const [value, setValue] = useState('')
  const [selected, setSelected] = useState(0)
  const [left, setLeft] = useState(false)
  const [open, setOpen] = useState(false)
  const select = useCallback((id: number) => setSelected(old => (old === id ? 0 : id)), [])
  const entries = useMemo(
    () => (!editor && value ? source.filter(entry => entry.label.includes(value)) : source),
    [value],
  )
  const title = open ? 'Preview' : editor ? 'Notebook' : 'Field notes'
  const description = editor ? `${count} blocks / ${value}` : `${entries.length} entries / ${selected}`
  const status = `${open ? 'Open / ' : ''}${description} / ${left ? 'L' : 'R'}`
  const detail = editor ? value || 'Empty' : source[(selected || 1) - 1].label

  useLayoutEffect(() => {
    window.atlasReport?.(status)
  }, [status, value])

  return { entries, selected, select, title, status, value, setValue, open, setOpen, left, setLeft, detail }
}
