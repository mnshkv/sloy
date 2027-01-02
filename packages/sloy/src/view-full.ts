import type { ModuleSource } from './bridge.js'
import { basicControls } from './basic.js'
import { extendedControls } from './extended.js'
import {
  combineExtensions,
  createViewHost,
  mountView,
  patch,
  type Sink,
  type UiEvent,
  type View,
  type ViewOptions,
} from './view.js'

/** A retained tree. A new frame updates text and event handlers in place.
 * Identity is local to a parent, as in a keyed ForEach. */
const fullControls = combineExtensions(basicControls, extendedControls)

export function createView<M>(target: HTMLElement, sink: Sink<M>, options: ViewOptions = {}) {
  return createViewHost(target, sink, options, fullControls)
}

function actions<M>(dispatch: (msg: M) => void): Sink<M> {
  return event => {
    if (!('action' in event)) throw new TypeError('Use createView or mountScene for form events')
    dispatch(event.action)
  }
}
/** For simple, button-driven views. Use createView or mountScene for bindings. */
export function render<M>(view: View<M>, dispatch: (msg: M) => void): HTMLElement {
  return patch(view, actions(dispatch), undefined, { extensions: fullControls }).el
}
export function mount<M>(target: HTMLElement, source: ModuleSource, initial: M) {
  return mountView(target, source, initial, fullControls)
}

export type { UiEvent, View }
