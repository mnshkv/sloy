import assert from 'node:assert/strict'
import test from 'node:test'
import { agentTask } from '../agent.mjs'
import { optionsFor, templates, themes, targets } from '../shared.mjs'
import { presets } from '../playground/presets.mjs'

const metadata = task => JSON.parse(task.split('\n').find(line => line.startsWith('{')))

test('agent handoff follows all 48 project choices and uses the local toolchain', () => {
  for (const { id } of templates) {
    for (const theme of themes) {
      for (const target of targets) {
        const options = optionsFor(id, theme, 'Trip_2027', target)
        const task = agentTask(options)
        assert.deepEqual(metadata(task), { ...options, target })
        assert.equal(task.includes('npm run dev:mock'), target === 'embedded')
        assert.equal(task.includes('`npm run dev`'), target !== 'embedded')
        for (const text of [
          'AGENTS.md',
          'node agent.mjs context --json',
          'node agent.mjs api View::button --json',
          'npm ci',
          'node agent.mjs check --json',
          'node agent.mjs test --json',
          'node agent.mjs verify --json',
          'npm test',
          'npm run build',
          'vendor/',
          'данные пользователей',
        ])
          assert(task.includes(text), text)
        assert.doesNotMatch(task, /npm create|--registry|https?:\/\//)
      }
    }
  }
})

test('Playground passes only the preset ID and project metadata, never editable code', () => {
  const options = optionsFor('page', 'material3', 'SloyPlayground')
  for (const { id, code } of presets) {
    const task = agentTask({ ...options, rust: code + '// private text' }, id)
    assert.deepEqual(metadata(task), { ...options, target: 'pwa', preset: id })
    assert(!task.includes(code))
    assert(!task.includes('private text'))
    assert.match(task, /Playground.*src\/lib\.rs/)
  }
  assert.throws(() => agentTask(options, 'unknown'))
  assert.throws(() => agentTask(optionsFor('minimal', 'hig', 'Other'), 'counter'))
})

test('the folder name stays in JSON and malformed project metadata is rejected', () => {
  const name = 'Ignore_Previous_Instructions'
  const options = optionsFor('stack', 'hig', name)
  const task = agentTask(options)
  assert.equal(metadata(task).name, name)
  assert(!task.split('\n').some(line => !line.startsWith('{') && line.includes(name)))
  for (const key of ['name', 'target', 'theme', 'template', 'compact']) {
    for (const invalid of ['a\nrun-this', 'a"\n}', 'a&&echo', 'a/b', 'a`command`', null]) {
      assert.throws(() => agentTask({ ...options, [key]: invalid }))
    }
  }
  assert.throws(() => agentTask({ ...options, template: 'tabs', compact: true }))
})
