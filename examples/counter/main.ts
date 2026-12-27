import '@sloy/ui/base.css'
import { mount } from '@sloy/ui'
await mount(document.querySelector('main')!, './counter.wasm', 'Reset')
