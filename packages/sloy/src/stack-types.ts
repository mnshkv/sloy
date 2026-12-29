import type { Theme } from './style.js'
import type { Page as BasePage, Stack as BaseStack, Tool as BaseTool } from './scene.js'

export type Tool<M> = Omit<BaseTool<M>, 'editorCommand'> & { editorCommand?: never }
export type Page<M, V> = Omit<BasePage<M>, 'body' | 'overlay' | 'toolbar'> & {
  body: V
  overlay?: V
  inlineTitle?: never
  titleDisplayMode?: never
  subtitle?: never
  bottomBar?: never
  keyboardBar?: never
  toolbar?: Tool<M>[]
}
export type Stack<M, V> = Omit<BaseStack<M>, 'pages'> & {
  pages: readonly { id: string; page: Page<M, V> }[]
}
type Content<M, V> = ({ kind: 'page' } & Page<M, V>) | Stack<M, V>
export type Scene<M, V> = Content<M, V> | { kind: 'themed'; theme: Theme; base: Content<M, V> }
export type Handle<M, V> = {
  update(frame: Scene<M, V>): void
  refresh(): void
  swapSide(): void
  readonly canGoBack: boolean
  handleBack(): import('./scene.js').BackResult
  setInputEnabled(enabled: boolean): void
  dispose(): void
}
