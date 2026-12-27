import '@sloy/ui/base.css'
import '@sloy/ui/themes.css'
import './theme.css'
import { launchApp, mountLocal } from '@sloy/ui'

void launchApp(mountLocal, { key: 'sloy.example.v1', development: import.meta.env.DEV })
