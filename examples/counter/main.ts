import '@sloy/ui/page.css'
import { mount } from '@sloy/ui/page'
await mount(document.querySelector('main')!, './counter.wasm', 'Reset')
