// Keep :dir(rtl) in production. Inferring direction from a language list
// breaks dir overrides on individual controls and duplicates selectors.
export const webTargets = {
  target: 'es2022',
  cssTarget: ['safari16.4', 'ios16.4', 'chrome120', 'firefox115'],
}
