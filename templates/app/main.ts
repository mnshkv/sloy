import '@sloy/ui/base.css'
import '@sloy/ui/themes.css'
import './theme.css'
import { launchApp, mountLocal } from '@sloy/ui'

const app = await launchApp(mountLocal, { key: 'sloy.example.v1', development: import.meta.env.DEV })

// Vite removes this branch and the module from builds without --shaders.
if (import.meta.env.SLOY_SHADERS && app) {
  try {
    const { enableMeshGradients } = await import('@sloy/ui/shaders')
    enableMeshGradients()
  } catch {
    // Static CSS backgrounds stay available offline, even without this chunk.
  }
}
