// Stable libtest has no JSON formatter. Cargo reports compiler errors as JSON,
// then each test binary prints its own pretty summary. Do not forward captured
// stdout, full backtraces, timing data or arbitrary package scripts to the agent.
export function testReport(add, clip) {
  const totals = { passed: 0, failed: 0, ignored: 0, filteredOut: 0 }
  let suites = 0
  let running = false
  let inFailures = false
  let failure
  let reported = 0
  function flush() {
    if (!failure) return
    const { name, at, message, values } = failure
    const issue = add(
      'TEST_FAILED',
      message || 'Тест завершился ошибкой.',
      'error',
      values?.join('\n'),
      ...at,
    )
    if (issue) issue.test = name
    failure = undefined
    reported++
  }
  function read(line) {
    if (!running && /^running \d+ tests?$/.test(line)) {
      running = true
      inFailures = false
      reported = 0
    }
    if (!running) return false
    const result =
      /^test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; \d+ measured; (\d+) filtered out;/.exec(
        line,
      )
    if (result) {
      flush()
      const [, passed, failed, ignored, filtered] = result
      totals.passed += Number(passed)
      totals.failed += Number(failed)
      totals.ignored += Number(ignored)
      totals.filteredOut += Number(filtered)
      if (+failed > reported)
        add('TEST_FAILED', 'Есть тесты без описания ошибки. Запустите cargo test --locked.')
      suites++
      running = false
      return true
    }
    if (line === 'failures:') {
      flush()
      inFailures = true
    }
    if (!inFailures) return true
    const header = /^---- (.+) stdout ----$/.exec(line)
    if (header) {
      flush()
      failure = { name: clip(header[1], 240), at: [] }
    }
    if (!failure || !line) return true
    const location = /^thread '.+'(?: \(\d+\))? panicked at (.+):(\d+):(\d+):$/.exec(line)
    if (location) {
      failure.at = location.slice(1)
      failure.expectMessage = true
    } else if (failure.expectMessage || (!failure.message && line.startsWith('Error: '))) {
      let message = line
      // TestApp returns location-prefixed strings through AppResult. The
      // Rust harness writes an escaped Debug string instead of a panic.
      if (!failure.expectMessage && line.startsWith('Error: "')) {
        try {
          const error = JSON.parse(line.slice(7))
          const at = /^(.+?\.rs):(\d+):(\d+): (.+)$/s.exec(error)
          if (at) {
            failure.at = at.slice(1, 4)
            message = at[4]
          }
        } catch {
          // Rust Debug may use escapes that are not JSON. Keep the original.
        }
      }
      failure.message = clip(message, 800)
      failure.expectMessage = false
      failure.values = []
    } else if (failure.values && failure.values.length < 2 && /^(?:left|right): /.test(line)) {
      failure.values.push(clip(line, 240))
    }
    return true
  }
  function finish(exitCode) {
    flush()
    if (exitCode === 0) {
      if (!suites || running) add('TEST_REPORT_UNAVAILABLE', 'Не удалось получить полный отчёт cargo test.')
      else if (totals.passed + totals.failed === 0)
        add(
          'NO_TESTS_RUN',
          'Ни один тест не был выполнен.',
          'error',
          'Проверьте фильтр, атрибуты #[test] и #[ignore].',
        )
    }
    return suites ? totals : undefined
  }
  return { read, finish }
}
