import './app.css'
import './chrome.css'
import { NotesApp } from './app'
import { Notebook } from './store'

export async function run(root: HTMLElement, wasm: WebAssembly.Module) {
  const app = new NotesApp(root, await Notebook.open(wasm))
  await app.start()
  return app
}
