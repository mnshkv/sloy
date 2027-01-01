// B02 budgets for the mini-catalog benchmark. Publication sizes are
// deterministic and checked on every run; runtime ceilings are generous and
// only catch large regressions. `--baseline` compares two series measured on
// one machine with the same settings.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

export const budgetFile = new URL('./budgets.json', import.meta.url)

export function loadBudgets(file = budgetFile) {
  const budgets = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(budgets.format, 1, 'Unknown budget format')
  return budgets
}

const round = (value, digits) => Number(value.toFixed(digits))

export function budgetViolations(report, budgets, baseline) {
  const problems = []
  const publication = new Map(report.publication.map(item => [item.id, item]))
  for (const [id, max] of Object.entries(budgets.publication.codeGzip)) {
    const item = publication.get(id)
    if (!item) problems.push(`publication ${id}: missing from the report`)
    else if (item.codeGzip > max) problems.push(`publication ${id}: code gzip ${item.codeGzip} > ${max}`)
  }
  for (const item of report.publication) {
    if (item.id.endsWith('-embedded')) {
      const web = publication.get(item.id.slice(0, -'-embedded'.length))
      const delta = web ? item.codeGzip - web.codeGzip : 0
      if (delta > budgets.publication.embeddedOverhead)
        problems.push(`${item.id}: embedded overhead ${delta} > ${budgets.publication.embeddedOverhead}`)
    }
    if (item.id.includes('-photos')) {
      const plain = publication.get(item.id.replace('-photos', ''))
      const delta = plain ? item.codeGzip - plain.codeGzip : 0
      if (delta > budgets.publication.photosOverhead)
        problems.push(`${item.id}: photos overhead ${delta} > ${budgets.publication.photosOverhead}`)
    }
    if (item.id.startsWith('stack')) {
      const full = publication.get(item.id.replace(/^stack/, 'full'))
      if (full && item.codeGzip > budgets.publication.stackRatioOfFull * full.codeGzip)
        problems.push(
          `${item.id}: ${item.codeGzip} > ${budgets.publication.stackRatioOfFull} × full ${full.codeGzip}`,
        )
    }
  }
  for (const profile of report.ordinary ?? []) {
    const caps = budgets.ordinary[profile.id]
    if (!caps) continue
    for (const [unit, value] of [
      ['jsGzip', profile.jsGzip],
      ['cssGzip', profile.cssGzip],
    ])
      if (value > caps[unit]) problems.push(`ordinary ${profile.id}: ${unit} ${value} > ${caps[unit]}`)
  }
  if (report.settings.launches < budgets.runtime.minLaunches) return problems
  for (const engine of report.browsers)
    for (const result of engine.results) {
      const summary = result.summary
      if (!summary) continue
      const base = baseline?.browsers
        ?.find(item => item.engine === engine.engine)
        ?.results.find(item => item.id === result.id && item.count === result.count)?.summary
      for (const [name, quantiles] of Object.entries(summary))
        for (const level of ['p50', 'p95']) {
          const value = quantiles[level]
          const max = budgets.runtime[level][name]
          if (max !== undefined && value > max)
            problems.push(
              `runtime ${engine.engine} ${result.id} ${result.count}: ${name} ${level} ${round(value, 2)} > ${max}`,
            )
          const prior = base?.[name]?.[level]
          const tolerance = budgets.baseline[level]
          if (prior > 0 && value > prior * (1 + tolerance))
            problems.push(
              `baseline ${engine.engine} ${result.id} ${result.count}: ${name} ${level} ${round(value, 2)} > ${round(prior * (1 + tolerance), 2)} (${round((value / prior - 1) * 100, 1)}% over ${prior})`,
            )
        }
    }
  return problems
}

export function assertBudgets(report, budgets, baseline) {
  const problems = budgetViolations(report, budgets, baseline)
  if (problems.length) throw new assert.AssertionError({ message: problems.join('\n') })
}

const cell = (quantile, digits = 1) =>
  quantile == null ? '—' : `${round(quantile.p50, digits)} / ${round(quantile.p95, digits)}`

export function formatReport(report, budgets) {
  const lines = []
  lines.push('# Sloy mini-catalog benchmark', '')
  lines.push(
    `- Version: \`${report.version}\`, commit \`${report.sha}\`${report.dirty ? ' (dirty tree)' : ''}, created ${report.created}`,
  )
  lines.push(
    `- Environment: ${report.environment.cpu}, ${report.environment.node}, ${report.environment.rust}, Playwright ${report.environment.playwright}`,
  )
  lines.push(
    `- Settings: launches ${report.settings.launches}, every ${report.settings.every}, actions ${report.settings.actions}, warmup ${report.settings.warmup}, cycles ${report.settings.cycles}`,
  )
  lines.push(`- Ranking: ${report.ranking}. ${report.unit}.`)
  lines.push(`- Clock: ${report.clock}`, '')
  lines.push('## Publication', '')
  lines.push(
    '| Variant | Code gzip | JS | CSS | Wasm | Total raw | Total gzip |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  )
  for (const item of report.publication) {
    const groups = item.groups
    lines.push(
      `| ${item.id} | ${item.codeGzip} | ${groups.js.gzip} | ${groups.css.gzip} | ${groups.wasm.gzip} | ${item.total.raw} | ${item.total.gzip} |`,
    )
  }
  lines.push('', '## Compact profiles', '')
  lines.push('| Profile | JS gzip | CSS gzip | Modules |', '| --- | ---: | ---: | ---: |')
  for (const profile of report.ordinary ?? [])
    lines.push(
      `| ${profile.id} | ${profile.jsGzip} | ${profile.cssGzip} | ${profile.dependencies.length} |`,
    )
  for (const engine of report.browsers) {
    lines.push('', `## ${engine.engine} ${engine.version}`, '')
    lines.push('Cold start (ms, p50 / p95):', '')
    lines.push(
      '| Variant | Items | ready | contentReady | initialCommit |',
      '| --- | ---: | ---: | ---: | ---: |',
    )
    for (const result of engine.results)
      lines.push(
        `| ${result.id} | ${result.count} | ${cell(result.summary.ready)} | ${cell(result.summary.contentReady)} | ${cell(result.summary.initialCommit)} |`,
      )
    lines.push('', 'Toggle a favorite (ms, p50 / p95):', '')
    lines.push('| Variant | Items | sync | frame | commit |', '| --- | ---: | ---: | ---: | ---: |')
    for (const result of engine.results)
      lines.push(
        `| ${result.id} | ${result.count} | ${cell(result.summary.sync, 2)} | ${cell(result.summary.frame, 1)} | ${cell(result.summary.commit, 2)} |`,
      )
  }
  if (budgets) {
    lines.push('', '## Budgets', '')
    lines.push(`- Publication: ${JSON.stringify(budgets.publication)}`)
    lines.push(`- Compact profiles: ${JSON.stringify(budgets.ordinary)}`)
    lines.push(`- Runtime: ${JSON.stringify(budgets.runtime)}`)
    lines.push(`- Baseline tolerances: ${JSON.stringify(budgets.baseline)}`)
  }
  return lines.join('\n') + '\n'
}
