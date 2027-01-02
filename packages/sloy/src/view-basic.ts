import { basicControls } from './basic.js'
import { createViewHost, type Sink, type ViewOptions } from './view.js'

export { pageSearch } from './search.js'

/** Core renderer with the optional basic controls supplied synchronously. */
export function createViewBasic<M>(target: HTMLElement, sink: Sink<M>, options: ViewOptions = {}) {
  return createViewHost(target, sink, options, basicControls)
}
