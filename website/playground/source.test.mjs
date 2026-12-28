import assert from 'node:assert/strict'
import test from 'node:test'
import { exportRust, presets, validate } from './source.mjs'

test('all presets use compact Sloy constructors and can be exported for either theme', () => {
  assert.equal(new Set(presets.map(item => item.id)).size, presets.length)
  for (const { code } of presets) {
    assert.ok(validate(code).Column.length > 0)
    for (const theme of ['hig', 'material3']) {
      const source = exportRust(code, { theme })
      assert(source.includes('.theme("' + theme + '")'))
      assert(source.includes('sloy::export!(sloy::Local<Model>, reactive);'))
    }
  }
  assert.throws(() => exportRust(presets[0].code, { theme: '"); panic!();' }), /Material/)
})

test('line comments, CRLF, nested arrays, trailing commas and Cyrillic strings', () => {
  const code = [
    '// heading',
    'View::section("В пути", [',
    '    View::row([View::text("🦊"), View::text("https://example.org"),]),',
    '    View::progress("Путь", 3, 5,),',
    '],); // конец',
  ].join('\r\n')
  assert.deepEqual(validate(code), {
    Section: [
      { Literal: 'В пути' },
      [
        { Row: [{ Text: { Literal: '🦊' } }, { Text: { Literal: 'https://example.org' } }] },
        { Progress: [{ Literal: 'Путь' }, { Value: 3 }, 5] },
      ],
    ],
  })
  const output = exportRust(code)
  assert(output.includes('"https://example.org"'))
  assert(!output.includes('// конец'))
})

test('unsupported calls, unmatched bindings and trailing instructions stop before export', () => {
  for (const source of [
    'panic!()',
    'View::text(include_str!("data"))',
    'View::text("X"); std::process::exit(0)',
    'View::text("X")\u2028std::process::exit(0)',
    'View::button("Run", Action::Other)',
    'View::button("Run", Action::Reset).style("bad")',
    'View::toggle("X", checks[1], Action::Check(0))',
    'View::switch("X", checks[8], Action::Check(8))',
    'View::slider("X", count, 8..=2, Action::Set)',
    'View::stepper("X", count, 0..=10000, Action::Set)',
    'View::heading(format!("{count:?}"))',
    'View::text(format!("{secret}"))',
    'View::text("bad\\x00")',
    'View::text("\u202e")',
    'View::text("\ud800")',
  ])
    assert.throws(() => exportRust(source), SyntaxError, source)
})

test('the emitter quotes text and puts no user identifiers into the generated model', () => {
  const literal = 'a"); panic!(); /* <em>текст</em>\\\n'
  const text = JSON.stringify(literal)
  assert.deepEqual(validate('View::text(' + text + ')'), { Text: { Literal: literal } })
  assert(exportRust('View::text(' + text + ')').includes('let body = View::text(' + text + ');'))
  const dynamic = exportRust('View::text(format!("Всего {count} и {done}"))')
  assert(dynamic.includes('let count = self.count;'))
  assert(dynamic.includes('let done = checks.iter()'))
})

test('line and column diagnostics use one-based Unicode positions', () => {
  assert.throws(
    () => validate('View::column([\n    View::text("🍵" ?),\n])'),
    err => {
      assert.equal(err.line, 2)
      assert.equal(err.column, 20)
      return err instanceof SyntaxError
    },
  )
  assert.throws(() => validate('View::column([\n'), { line: 2, column: 1 })
})

test('bound the size and depth of work before creating a frame', () => {
  const nested = depth => 'View::column(['.repeat(depth) + 'View::text("X")' + '])'.repeat(depth)
  const wide = width => 'View::row([' + 'View::text("X"),'.repeat(width) + '])'
  validate(nested(11))
  validate(wide(79))
  assert.throws(() => validate(nested(12)), /12/)
  assert.throws(() => validate(wide(80)), /80/)
  assert.throws(() => validate('View::text("' + 'X'.repeat(257) + '")'), /256/)
  assert.throws(() => validate(' '.repeat(8193)), /8192/)
})
