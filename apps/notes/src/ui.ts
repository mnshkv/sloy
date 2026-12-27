import { button, h, sheet, toast, type MenuItem, type Child } from '@sloy/ui'
import {
  createElement,
  type IconNode,
  ArrowDown,
  ArrowDownAZ,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  AudioLines,
  Bold,
  CalendarDays,
  Camera,
  Captions,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleEllipsis,
  CircleX,
  Code,
  Copy,
  Download,
  Ellipsis,
  Eraser,
  Eye,
  File,
  FileDown,
  FileJson,
  FileScan,
  FileText,
  FileUp,
  Files,
  Folder,
  FolderCog,
  FolderInput,
  FolderPen,
  FolderPlus,
  Grid2X2,
  Highlighter,
  Image,
  Info,
  Italic,
  Link,
  List,
  ListChecks,
  ListFilter,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  LockKeyhole,
  LockKeyholeOpen,
  Maximize2,
  Mic,
  Minimize2,
  Minus,
  NotebookText,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelTop,
  Paperclip,
  Pause,
  PenLine,
  PenTool,
  Pencil,
  Pilcrow,
  Pin,
  PinOff,
  Play,
  PlusCircle,
  Printer,
  Quote,
  Redo2,
  RefreshCw,
  RemoveFormatting,
  RotateCcw,
  RotateCw,
  Ruler,
  ScanText,
  Search,
  Send,
  Settings,
  Settings2,
  Share,
  Square,
  SquareCheckBig,
  SquarePen,
  SquareStack,
  Strikethrough,
  Table2,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignStart,
  TextCursorInput,
  Trash2,
  Underline,
  Undo2,
  X,
} from 'lucide'
const glyphs = {
  Checklist: [
    ['circle', { cx: '5', cy: '6', r: '4.5', fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M3 6.1 4.7 8 7.2 4', stroke: 'var(--sl-panel)', 'stroke-width': '1.35' }],
    ['circle', { cx: '5', cy: '18', r: '3.8', 'stroke-width': '1.45' }],
    ['path', { d: 'M12.4 6H23 M12.4 18H23', 'stroke-width': '1.65' }],
  ],
  Markup: [
    ['circle', { cx: '12', cy: '12', r: '9.7' }],
    ['path', { d: 'M7.9 20.3 9.6 13 12 7.6 14.4 13 16.1 20.3 M9.6 13H14.4', 'stroke-width': '1.45' }],
    ['path', { d: 'M9.6 13 12 7.6 14.4 13Z', fill: 'currentColor', stroke: 'none' }],
  ],
  ArrowDown,
  ArrowDownAZ,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  AudioLines,
  Bold,
  CalendarDays,
  Camera,
  Captions,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleEllipsis,
  CircleX,
  Code,
  Copy,
  Download,
  Ellipsis,
  Eraser,
  Eye,
  File,
  FileDown,
  FileJson,
  FileScan,
  FileText,
  FileUp,
  Files,
  Folder,
  FolderCog,
  FolderInput,
  FolderPen,
  FolderPlus,
  Grid2X2,
  Highlighter,
  Image,
  Info,
  Italic,
  Link,
  List,
  ListChecks,
  ListFilter,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  LockKeyhole,
  LockKeyholeOpen,
  Maximize2,
  Mic,
  Minimize2,
  Minus,
  NotebookText,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelTop,
  Paperclip,
  Pause,
  PenLine,
  PenTool,
  Pencil,
  Pilcrow,
  Pin,
  PinOff,
  Play,
  PlusCircle,
  Printer,
  Quote,
  Redo2,
  RefreshCw,
  RemoveFormatting,
  RotateCcw,
  RotateCw,
  Ruler,
  ScanText,
  Search,
  Send,
  Settings,
  Settings2,
  Share,
  Square,
  SquareCheckBig,
  SquarePen,
  SquareStack,
  Strikethrough,
  Table2,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignStart,
  TextCursorInput,
  Trash2,
  Underline,
  Undo2,
  X,
} satisfies Record<string, IconNode>
export type Glyph = keyof typeof glyphs
export function icon(name: Glyph, size = 20, cls = '') {
  return createElement(glyphs[name], {
    width: size,
    height: size,
    'stroke-width': 1.8,
    class: 'ic ' + cls,
    'aria-hidden': 'true',
  })
}
export function tool(
  title: string,
  glyph: Glyph,
  action: (target: HTMLButtonElement, event: MouseEvent) => unknown,
  cls = '',
  size = 21,
) {
  const b: HTMLButtonElement = button(title, icon(glyph, size), e => action(b, e), 'tool ' + cls)
  return b
}
export function item(
  text: string,
  glyph: Glyph,
  action: () => unknown,
  extra: Partial<MenuItem> = {},
): MenuItem {
  return { text, icon: icon(glyph, 19), action, ...extra }
}
export function line(title: string, control: Child) {
  return h('label', 'form-row', h('span', '', title), control)
}
export function field(label: string, value = '', type = 'text') {
  const input = h('input', {
    type,
    'aria-label': label,
    placeholder: label,
    class: 'field',
    autocomplete: 'off',
    value,
  })
  return input
}
export function select(label: string, options: Record<string, string>, value: string) {
  return h(
    'select',
    { 'aria-label': label },
    ...Object.entries(options).map(([id, s]) => h('option', { value: id, selected: id === value }, s)),
  )
}
export function check(label: string, checked = false) {
  return h('input', { 'aria-label': label, type: 'checkbox', checked, class: 'toggle' })
}
export function group(...rows: Child[]) {
  return h('div', 'form-group', ...rows)
}
export function option(text: string, glyph: Glyph, fn: () => unknown, danger = false) {
  return button(
    text,
    h('span', 'option-content', icon(glyph, 19), text),
    fn,
    'option' + (danger ? ' sl-danger' : ''),
  )
}
export function ask(
  title: string,
  label: string,
  callback: (value: string) => unknown,
  original = '',
  kind = 'text',
) {
  const input = field(label, original, kind)
  input.required = true
  const dialog = sheet(title, [input], { submit: () => callback(input.value.trim()) })
  input.focus()
  input.select()
  return dialog
}
export function problem(e: unknown) {
  if (e instanceof DOMException && e.name === 'AbortError') return
  console.error(e)
  const reason =
    e instanceof DOMException && e.name === 'QuotaExceededError'
      ? 'Недостаточно места. Освободите память и повторите сохранение.'
      : e instanceof Error
        ? e.message
        : 'Не удалось выполнить действие'
  toast(reason, undefined, 6000)
}
export function chooseFile(accept: string, multiple = false, capture?: string) {
  return new Promise<File[]>(resolve => {
    const input = h('input', { type: 'file', accept, multiple, capture })
    input.onchange = () => resolve(Array.from(input.files || []))
    input.oncancel = () => resolve([])
    input.click()
  })
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = h('a', { href: url, download: name.replace(/[\\/:*?"<>|]/g, '_') })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast('Скопировано')
  } catch {
    const area = h('textarea', { class: 'field', readonly: true }, text)
    sheet('Скопировать', [area], { done: 'Готово' })
    area.focus()
    area.select()
  }
}
export function saveSetting(key: string, value: unknown) {
  try {
    localStorage.setItem('sloy.' + key, JSON.stringify(value))
  } catch {}
}
export function setting<T>(key: string, initial: T): T {
  try {
    return JSON.parse(localStorage.getItem('sloy.' + key) || 'null') ?? initial
  } catch {
    return initial
  }
}
