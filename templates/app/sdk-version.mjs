import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// A valid Rust build and a valid TypeScript build can still speak different
// versions of the UI protocol. Check local manifests before starting either.
export function runtimeMismatch(root, expected, { installed = true } = {}) {
  const rust = 'vendor/sloy/Cargo.toml'
  const ui = 'vendor/ui/package.json'
  const resolved = 'node_modules/@sloy/ui/package.json'
  for (const file of [rust, ui, ...(installed && existsSync(join(root, resolved)) ? [resolved] : [])]) {
    try {
      const text = readFileSync(join(root, file), 'utf8')
      if (file === rust) {
        const section = text.split(/(?=^\s*\[)/m).find(value => value.trimStart().startsWith('[package]'))
        if (section?.match(/^\s*version\s*=\s*"([^"]+)"/m)?.[1] === expected) continue
      } else {
        const manifest = JSON.parse(text)
        if (manifest.name === '@sloy/ui' && manifest.version === expected) continue
      }
    } catch {
      // Never copy arbitrary manifest contents to diagnostics.
    }
    return {
      file,
      code: 'SLOY_VERSION_MISMATCH',
      message:
        file === resolved
          ? 'Установленная @sloy/ui отличается от версии проекта. Выполните npm ci.'
          : 'Проверьте ' +
            file +
            '. Версии vendor/sloy, vendor/ui и sloy.version в package.json должны совпадать. Обновляйте их вместе командой upgrade из SDK.',
    }
  }
}
