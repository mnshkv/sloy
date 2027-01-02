export * from './surfaces.js'
export * from './tool-surface.js'
export {
  panX,
  panY,
  closeSwipe,
  swipeActions,
  motionTarget,
  backSwipe,
  contextActions,
} from './gestures.js'
export type { ActionItem, SwipeEdge, SwipeTint } from './actions.js'
export type { ColorPanel } from './color-panel.js'
export type { Calendar, CalendarStyle, Weekday } from './calendar.js'
export type { AccessoryBar } from './accessory.js'
export type { Popover, PopoverAlignment, PopoverEdge } from './popover.js'
export type { ScrollEdgeEffect } from './scroll-edges.js'
export type { MenuPanel } from './menu-panel.js'
export type { MenuStyle } from './action-menu.js'
export type { Glass } from './glass.js'
export type { ListAnchor } from './reading.js'
export type { GrowingEditor, PastedFile, TextReplacement } from './growing-editor.js'
export type { TextRun, RichText } from './rich-text.js'
export type { Shortcut } from './shortcuts.js'
export * from './dom.js'
export type { FieldPurpose, FieldStyle, FormField, SubmitLabel, TextCapitalization } from './form-field.js'
export type {
  CheckState,
  ContentButton,
  ControlLabel,
  ListRow,
  RowLabel,
  SidebarRow,
  SectionHeaderStyle,
} from './list-row.js'
export { createView, render, mount } from './view-full.js'
export type {
  MenuAction,
  Transition,
  FilterChip,
  RadioOption,
  UiEvent,
  View,
} from './view.js'
export type {
  Align,
  Anchor as StackAnchor,
  Axis,
  Border,
  FontWeight,
  Insets,
  Justify,
  Layout as ViewLayout,
  Length,
  Shadow,
  Surface as SurfaceRole,
  TextAlign,
  TextStyle,
} from './layout.js'
export {
  bindAppearance,
  createThemeScope,
  colorHex,
  colorLuminance,
  colorVariables,
  contrastingInk,
  type ColorRole,
  type ColorPair,
  type Appearance,
  type Theme,
  type ViewStyle,
  type ListStyle,
  type CardStyle,
  type ButtonStyle,
  type ButtonRole,
  type ControlSize,
  type EmptyStateStyle,
} from './style.js'
export { bindSearch, type Search } from './search.js'
export {
  createScene,
  type Alert,
  type AlertAction,
  type Tab,
  type TabBar,
  type TabBarMinimizeBehavior,
  type TabRole,
  type Tabs,
  type Split,
  type SidebarSplit,
  type Tool,
  type Page,
  type TitleDisplayMode,
  type SidebarStyle,
  type Sheet,
  type SheetDetent,
  type Stack,
  type Scene,
  type SceneOptions,
  type LocalSceneOptions,
} from './scene.js'
export { mountScene, mountLocal } from './lazy-full.js'
export { setSymbol, type Icon, type IconAssets, type SymbolContent } from './symbol.js'
export * from './record-db.js'
export * from './store.js'
export { documentEditor } from './editor.js'
export type {
  DocumentBlock,
  DocumentView,
  EditorOptions,
  EditorCommand,
  EditorFactory,
  Span,
  Mark,
  FileRef,
  BlockStyle,
} from './editor-model.js'

export { compileModule, connect, type ModuleSource } from './bridge.js'

export * from './collection.js'

/** Serialize writes even if an earlier operation failed. */
export class Queue {
  private tail: Promise<unknown> = Promise.resolve()
  run<T>(job: () => Promise<T>): Promise<T> {
    const p = this.tail.then(job)
    this.tail = p.catch(() => {})
    return p
  }
  async flush() {
    await this.tail
  }
}
export * from './pwa.js'
export { retryLaunch } from './pwa-retry.js'
export * from './platform.js'
export type { ImageAssets } from './picture.js'
export { launchApp } from './application.js'
export { watchDisplay, type DisplaySettings } from './display.js'
export { mountApplication, type ApplicationOptions } from './runtime.js'

export * from './navigation.js'
export * from './viewport.js'
export * from './toolbar.js'
