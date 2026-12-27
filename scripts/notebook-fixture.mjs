// Mirrors the public Rust template's Record type. The fixture is shared by
// the non-timing wire tests and the browser benchmark. No user's DB is used.
export function notebookFixture({ count, blocks }) {
  const index = Array.from({ length: count }, (_, i) => {
    const id = i + 1
    return [
      'note/' + id,
      {
        Note: {
          id,
          folder: 0,
          title: 'Заметка ' + id,
          preview: 'Запланировать встречу',
          tags: [],
          pinned: false,
          deleted: false,
          rank: count - i,
          modified: 0,
          checks: false,
          files: false,
        },
      },
    ]
  })
  const content = Array.from({ length: blocks }, (_, i) => ({
    id: String(i + 1),
    style: i === 0 ? 'title' : 'paragraph',
    text:
      i === 0
        ? 'Заметка 1'
        : i === 1
          ? 'Запланировать встречу'
          : 'План на завтра. Обсудить сроки, проверить сборку и показать изменения команде. Проверка абзаца ' +
            (i + 1),
  }))
  const body = [
    ['order', { Part: { order: content.map(b => b.id) } }],
    ...content.map(block => ['b/' + block.id, { Part: { block } }]),
  ]
  return { index, body, content }
}
