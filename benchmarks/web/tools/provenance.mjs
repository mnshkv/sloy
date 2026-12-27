import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { arch, cpus, platform, release } from 'node:os'
import { join } from 'node:path'
import { repo, web } from './config.mjs'

export const read = path => JSON.parse(readFileSync(path, 'utf8'))
export function version(program, ...args) {
  try {
    return execFileSync(program, args, {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return null
  }
}

export function hostInfo() {
  return {
    cpu: cpus()[0]?.model,
    arch: arch(),
    os:
      platform() === 'darwin'
        ? 'macOS ' + version('sw_vers', '-productVersion')
        : platform() + ' ' + release(),
  }
}

export function source() {
  const revision = version('git', 'rev-parse', 'HEAD')
  const status = version(
    'git',
    'status',
    '--porcelain',
    '--',
    'benchmarks/web',
    'crates/sloy',
    'packages/sloy',
    'package.json',
    'package-lock.json',
    'rust-toolchain.toml',
    'templates/app/wasm-paths.mjs',
    'templates/app/web-targets.mjs',
  )
  return { revision, clean: status === null ? null : status === '' }
}

export function buildInfo(selected, env) {
  const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: repo, encoding: 'utf8', env }).trim()
  const deps = read(join(web, 'package.json')).dependencies
  const flutter = selected.some(id => id.startsWith('flutter'))
    ? JSON.parse(run('flutter', '--version', '--machine'))
    : null
  const pkg = (root, name) => read(join(root, 'node_modules', name, 'package.json')).version
  return {
    ...source(),
    node: process.version,
    vite: pkg(repo, 'vite'),
    typescript: pkg(web, 'typescript'),
    sloy: read(join(repo, 'packages/sloy/package.json')).version,
    rust: selected.some(id => id.startsWith('sloy')) ? run('rustc', '--version') : undefined,
    ...Object.fromEntries(Object.keys(deps).map(key => [key, pkg(web, key)])),
    flutter: flutter?.frameworkVersion,
    dart: flutter?.dartSdkVersion,
    material_ui: flutter
      ? readFileSync(join(web, 'flutter/pubspec.lock'), 'utf8').match(
          /  material_ui:\n[\s\S]*?\n    version: "([^"]+)"/,
        )?.[1]
      : undefined,
  }
}
