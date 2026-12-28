import { connectPreview } from './preview.mjs'
import { presets } from '../playground/presets.mjs'
const link = document.querySelector('.showcase-controls .link')
connectPreview({
  code: presets[0].code,
  onTheme: theme => {
    link.hash = 'example=checklist&view=code&theme=' + theme
  },
})
