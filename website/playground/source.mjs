export { presets } from './presets.mjs'

// Only these typed constructors cross the Wasm boundary. No expression is
// evaluated by the browser or sent to a compiler.
const containers = ['column', 'row', 'list', 'section']
const buttonStyles = ['Prominent', 'Tinted', 'Plain', 'Bordered', 'Destructive']
const actions = ['Increment', 'Decrement', 'Reset']

export function validate(code) {
  if (typeof code !== 'string') throw new TypeError('Ожидался текст примера')
  let pos = 0
  let nodes = 0
  function error(message, offset = pos) {
    const lines = code.slice(0, offset).split('\n')
    throw Object.assign(new SyntaxError(message), {
      line: lines.length,
      column: Array.from(lines.at(-1)).length + 1,
    })
  }
  if (code.length > 8192) error('Сократите пример до 8192 символов', 8192)

  const trivia = /(?:[ \n\t\r]+|\/\/[^\n]*)+/y
  const token = /[a-zA-Z_][a-zA-Z_0-9]*|\d+|::|\.\.=|"(?:[^"\\\r\n]|\\.)*"|./suy
  function peek() {
    trivia.lastIndex = pos
    if (trivia.test(code)) pos = trivia.lastIndex
    token.lastIndex = pos
    return token.exec(code)?.[0] ?? ''
  }
  function take(value) {
    if (peek() !== value) return false
    pos += value.length
    return true
  }
  function expect(value) {
    if (!take(value)) error('Ожидается «' + value + '»')
  }
  function choice(options, message) {
    const value = peek()
    if (!options.includes(value)) error(message + ' ' + options.join(', '))
    pos += value.length
    return value
  }
  function integer(max = 9999) {
    const digits = peek()
    if (!/^(0|[1-9]\d*)$/.test(digits) || Number(digits) > max) error('Укажите целое число от 0 до ' + max)
    pos += digits.length
    return Number(digits)
  }
  function text() {
    const dynamic = take('format')
    if (dynamic) {
      expect('!')
      expect('(')
    }
    const raw = peek()
    if (!/^"(?:[^"\\\x00-\x1f\u202a-\u202e\u2066-\u2069\ud800-\udfff]|\\["\\ntr])*"$/u.test(raw))
      error('Нужна строка в двойных кавычках')
    const value = JSON.parse(raw)
    if (value.length > 256) error('Сократите строку до 256 символов')
    if (dynamic) {
      const withoutFields = value.replace(/\{(?:done|count)\}/g, '')
      if (/[{}]/.test(withoutFields) || withoutFields === value)
        error('В format! доступны подстановки {count} и {done}')
    }
    pos += raw.length
    if (dynamic) expect(')')
    return dynamic ? { Format: value } : { Literal: value }
  }
  function close() {
    take(',')
    expect(')')
  }
  function action(name) {
    expect('Action')
    expect('::')
    if (name) expect(name)
    else return choice(actions, 'Выберите действие кнопки из списка')
  }
  function view(depth) {
    if (++nodes > 80) error('Сократите пример до 80 элементов')
    if (depth > 12) error('Сократите вложенность до 12 уровней')
    expect('View')
    expect('::')
    const name = choice(
      [
        ...containers,
        'heading',
        'text',
        'labeled',
        'button',
        'toggle',
        'switch',
        'progress',
        'stepper',
        'slider',
      ],
      'Доступны компоненты',
    )
    const kind = name[0].toUpperCase() + name.slice(1)
    expect('(')
    if (containers.includes(name)) {
      const label = name === 'section' ? text() : null
      if (label) expect(',')
      expect('[')
      const children = []
      while (!take(']')) {
        children.push(view(depth + 1))
        if (take(']')) break
        expect(',')
      }
      close()
      return { [kind]: label ? [label, children] : children }
    }
    const label = text()
    if (name === 'heading' || name === 'text') {
      close()
      return { [kind]: label }
    }
    expect(',')
    if (name === 'labeled') {
      const value = text()
      close()
      return { Labeled: [label, value] }
    }
    if (name === 'button') {
      const on = action()
      close()
      let style = null
      if (take('.')) {
        expect('button_style')
        expect('(')
        expect('ButtonStyle')
        expect('::')
        style = choice(buttonStyles, 'Выберите стиль кнопки из списка')
        close()
      }
      return { Button: [label, on, style] }
    }
    if (name === 'toggle' || name === 'switch') {
      expect('checks')
      expect('[')
      const index = integer(7)
      expect(']')
      expect(',')
      action('Check')
      expect('(')
      const offset = pos
      if (integer(7) !== index)
        error('Номер в Action::Check должен совпадать с checks[' + index + ']', offset)
      close()
      close()
      return { [kind]: [label, index] }
    }
    if (name === 'progress') {
      let value
      if (take('count')) {
        expect('as')
        expect('u32')
        value = 'Count'
      } else if (take('done')) value = 'Done'
      else value = { Value: integer() }
      expect(',')
      const total = integer()
      close()
      return { Progress: [label, value, total] }
    }
    expect('count')
    expect(',')
    const min = integer()
    expect('..=')
    const offset = pos
    const max = integer()
    if (max < min) error('Конец диапазона меньше начала', offset)
    expect(',')
    action('Set')
    close()
    return { [kind]: [label, min, max] }
  }
  const tree = view(1)
  take(';')
  if (peek()) error('Оставьте одно выражение View')
  return tree
}

// Emit known Rust constructors from the AST, never copy unparsed editor
// contents or comments into the downloadable application.
export function exportRust(code, { theme } = {}) {
  if (theme !== undefined && !['hig', 'material3'].includes(theme))
    throw new TypeError('Выберите HIG или Material 3')
  const tree = validate(code)
  const uses = new Set()
  const variable = name => {
    uses.add(name)
    return name
  }
  function text(value) {
    if ('Literal' in value) return JSON.stringify(value.Literal)
    for (const match of value.Format.matchAll(/\{(count|done)\}/g)) variable(match[1])
    return 'format!(' + JSON.stringify(value.Format) + ')'
  }
  function print(tree, indent) {
    const [[kind, args]] = Object.entries(tree)
    const name = kind.toLowerCase()
    const start = 'View::' + name + '('
    if (containers.includes(name)) {
      const [label, children] = name === 'section' ? [text(args[0]) + ', ', args[1]] : ['', args]
      if (!children.length) return start + label + '[])'
      const pad = indent + '    '
      const body = children.map(child => pad + print(child, pad) + ',').join('\n')
      return start + label + '[\n' + body + '\n' + indent + '])'
    }
    if (name === 'text' || name === 'heading') return start + text(args) + ')'
    const [label, value, other] = args
    const head = start + text(label) + ', '
    if (name === 'labeled') return head + text(value) + ')'
    if (name === 'button') {
      const button = head + 'Action::' + value + ')'
      if (!other) return button
      uses.add('ButtonStyle')
      return button + '\n' + indent + '    .button_style(ButtonStyle::' + other + ')'
    }
    if (name === 'switch' || name === 'toggle') {
      return head + variable('checks') + '[' + value + '], Action::Check(' + value + '))'
    }
    if (name === 'progress') {
      const n =
        value === 'Count'
          ? variable('count') + ' as u32'
          : value === 'Done'
            ? variable('done')
            : value.Value
      return head + n + ', ' + other + ')'
    }
    return head + variable('count') + ', ' + value + '..=' + other + ', Action::Set)'
  }
  const body = print(tree, '        ')
  const declarations = []
  if (uses.has('count')) declarations.push('let count = self.count;')
  if (uses.has('checks') || uses.has('done')) declarations.push('let checks = &self.checks;')
  if (uses.has('done'))
    declarations.push('let done = checks.iter().filter(|&&checked| checked).count() as u32;')
  declarations.push('let body = ' + body + ';')
  const applyTheme = theme === undefined ? '' : '.theme("' + theme + '")'
  return `use serde::{Deserialize, Serialize};
use sloy::{${uses.has('ButtonStyle') ? 'ButtonStyle, ' : ''}LocalState, Page, Scene, UiApp, UiEvent, View};

#[derive(Clone, Serialize, Deserialize)]
pub struct Model {
    count: i32,
    checks: [bool; 8],
}

impl Default for Model {
    fn default() -> Self {
        Self {
            count: 3,
            checks: [true, false, false, false, false, false, false, false],
        }
    }
}

#[derive(Deserialize, Serialize)]
pub enum Action {
    Start,
    Increment,
    Decrement,
    Reset,
    Set,
    Check(usize),
}

impl UiApp for Model {
    type Action = Action;

    fn handle(&mut self, event: UiEvent<Action>) -> Result<(), String> {
        match event {
            UiEvent::Action(Action::Start) => {}
            UiEvent::Action(Action::Increment) => self.count = (self.count + 1).min(9999),
            UiEvent::Action(Action::Decrement) => self.count = (self.count - 1).max(0),
            UiEvent::Action(Action::Reset) => {
                self.count = 0;
                self.checks.fill(false);
            }
            UiEvent::Toggle(Action::Check(index), value) => {
                *self.checks.get_mut(index).ok_or("Нет такого пункта")? = value;
            }
            UiEvent::Input(Action::Set, value) => {
                self.count = value
                    .parse::<i32>()
                    .map_err(|_| "Ожидалось число")?
                    .clamp(0, 9999);
            }
            _ => return Err("Неизвестное действие".into()),
        }
        Ok(())
    }

    fn body(&self) -> Scene<Action> {
        ${declarations.join('\n        ')}
        Scene::from(Page::new("", body))${applyTheme}
    }
}

impl LocalState for Model {
    type Snapshot = Self;

    fn snapshot(&self) -> Self {
        self.clone()
    }

    fn restore(&mut self, snapshot: Self) -> Result<(), String> {
        if !(0..=9999).contains(&snapshot.count) {
            return Err("Неверное сохранённое значение".into());
        }
        *self = snapshot;
        Ok(())
    }
}

sloy::export!(sloy::Local<Model>, reactive);
`
}
