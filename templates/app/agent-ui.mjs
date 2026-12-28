// Short Rust expressions, checked against the actual crate in every profile.
// Each expression is valid after "use sloy::prelude::*;" as a View<String>
// unless it declares a more specific exampleType, e.g. for page toolbars.
// Search names are analogies, not extra methods or compatibility guarantees.
import { scan } from './agent-api.mjs'

const title = 'View::text("Заголовок")'
const row = 'View::row([View::text("A"), View::text("B")])'
const button = 'View::button("Готово", "done".into())'
const box = 'View::column([View::text("A"), View::text("B")])'
const date = 'View::date_picker("Дата", "2027-01-01", "date".into())'
const document = 'View::document_editor("pages", "Текст", &sloy::Document::default(), "patch".into())'
const options = '"Период", "day", [("day", "День"), ("week", "Неделя")], "period".into()'
const copy = '["Копировать", "Готово", "Выделено"]'
const form = (call, aliases, events = 'Input') => [
  'FormField::new("Имя", "", "edit".into()).' + call + '.into()',
  aliases,
  events,
]
const labelRow = call => 'View::info_row(RowLabel::new("Обновления").' + call + ')'
const itinerary = 'View::button("Маршрут", "open".into()).key("trip")'
const pin = 'ActionItem::new("pin", "Закрепить", "pin".into())'
const command = (call, aliases) => [
  itinerary + '.context_menu("Действия", [' + pin + '.' + call + '])',
  aliases,
  'Action',
]
const tapPin = 'app.tap(sloy::testing::Target::action_in("trip", "pin"))?;'
const radio = call =>
  'View::radio_group("Доставка", "shop", [RadioOption::new("shop", "Самовывоз"), RadioOption::new("post", "Почта").' +
  call +
  '], "delivery".into())'
const entries = {
  // [expression, search aliases, event variants]
  column: [box, 'VStack|Column|вертикальная группа|колонка'],
  row: [row, 'HStack|строка|горизонтальная группа'],
  list: ['View::list([View::text("Запись")])', 'ListView|список'],
  windowed_list: ['View::windowed_list("Строки", 52, [View::text("Первая").key(1)])', 'виртуальный список'],
  section: ['View::section("Раздел", [View::text("Описание")])', 'секция|раздел|Form'],
  text: [title, 'текст|TextView'],
  heading: ['View::heading("Профиль")', 'заголовок|Headline'],
  button: [button, 'кнопка|FilledButton|ElevatedButton|TextButton', 'Action'],
  toggle_button: ['View::toggle_button("Важное", true, "pin".into())', 'выбор кнопкой', 'Action'],
  navigation_link: [
    'View::navigation_link("Настройки", false, "settings".into())',
    'навигация|ссылка',
    'Action',
  ],
  field: ['View::field("Имя", "", "name".into())', 'TextField|OutlinedTextField|поле ввода', 'Input'],
  submit_field: [
    'View::submit_field("Запрос", "", "edit".into(), "send".into())',
    'ввод с подтверждением|onSubmit',
    'Input,Action',
  ],
  form_field: [
    'FormField::new("Почта", "", "edit".into()).purpose(FieldPurpose::Email).required(true).into()',
    'FormField::new|TextFormField|форма|валидация|email',
    'Input',
  ],
  'FormField::purpose': [
    'FormField::new("Пароль", "", "edit".into()).purpose(FieldPurpose::Password).into()',
    'FieldPurpose|keyboardType|SecureField|obscureText|пароль|тип клавиатуры',
    'Input',
  ],
  'FormField::submit_label': form(
    'submit_label(SubmitLabel::Next).submit("next".into())',
    'submitLabel|imeAction|textInputAction|клавиша ввода',
    'Input,Action',
  ),
  'FormField::capitalization': form(
    'capitalization(TextCapitalization::Words)',
    'textInputAutocapitalization|textCapitalization|автокапитализация',
  ),
  'FormField::autocorrect': form('autocorrect(false)', 'autocorrect|autocorrectionDisabled|автокоррекция'),
  'FormField::max_length': form('max_length(64)', 'maxLength|лимит символов|ограничение длины'),
  'FormField::read_only': form('read_only(true)', 'readOnly|поле только для чтения', ''),
  'FormField::placeholder': form('placeholder("Иван")', 'placeholder|hintText|плейсхолдер'),
  'FormField::hint': form('hint("Как в документе")', 'helperText|подсказка поля'),
  'FormField::error': form('error("Укажите имя")', 'errorText|ошибка поля'),
  'FormField::required': form('required(true)', 'required|обязательное поле'),
  'FormField::disabled': form('disabled(true)', 'заблокировать поле', ''),
  'FormField::submit': form('submit("save".into())', 'подтвердить поле', 'Input,Action'),
  search_field: [
    'View::search_field("Фильтр", "", "query".into()).on_submit("find".into())',
    'SearchBar|SearchView|SearchField|поисковая строка|поиск внутри экрана',
    'Input,Action',
  ],
  on_submit: [
    'View::field("Город", "", "edit".into()).on_submit("send".into())',
    'onSubmitted|keyboardActions|отправить по enter',
    'Input,Action',
  ],
  toggle: ['View::toggle("Выполнено", false, "check".into())', 'Checkbox|флажок', 'Toggle'],
  switch: ['View::switch("Уведомления", true, "notify".into())', 'переключатель', 'Toggle'],
  text_editor: [
    'View::text_editor("Описание", "", "details".into())',
    'многострочный текст|textarea',
    'Input',
  ],
  color_picker: ['View::color_picker("Цвет", 0x0088ff, "color".into())', 'цвет', 'Input'],
  picker: ['View::picker(' + options + ')', 'DropdownButton|DropdownMenu|выпадающий список|выбор', 'Input'],
  segmented: [
    'View::segmented(' + options + ')',
    'SegmentedButton|SegmentedControl|сегменты|выбор',
    'Input',
  ],
  radio_group: [
    'View::radio_group("Доставка", "local", [RadioOption::new("local", "Самовывоз").detail("Сегодня"), RadioOption::new("courier", "Курьер"), RadioOption::new("mail", "Почта").disabled(true)], "delivery".into())',
    'RadioButton|RadioListTile|RadioOption::new|радиокнопки|выбор',
    'Input',
  ],
  'RadioOption::detail': [radio('detail("До 5 дней")'), 'описание варианта', 'Input'],
  'RadioOption::disabled': [radio('disabled(true)'), 'недоступный вариант', 'Input'],
  icon: ['View::icon(Icon::Star)', 'значок|иконка'],
  icon_button: [
    'View::icon_button("Поделиться", Icon::Share, "share".into())',
    'кнопка со значком|кнопка с иконкой',
    'Action',
  ],
  toggle_icon_button: [
    'View::toggle_icon_button("Избранное", Icon::Heart, false, "like".into())',
    'IconToggleButton|избранное',
    'Action',
  ],
  label: ['View::label("Профиль", Icon::Person)', 'подпись со значком'],
  info_row: [
    'View::info_row(RowLabel::new("Версия").value("1.0"))',
    'ListItem|RowLabel|RowLabel::new|информационная строка|строка со значением',
  ],
  'RowLabel::symbol': [labelRow('symbol(Icon::Refresh)'), 'leadingIcon|значок строки'],
  'RowLabel::subtitle': [
    labelRow('subtitle("По Wi-Fi")'),
    'subtitle|supportingContent|подзаголовок строки',
  ],
  'RowLabel::value': [labelRow('value(3)'), 'trailingContent|значение строки'],
  action_row: [
    'View::action_row(RowLabel::new("Обновить").symbol(Icon::Refresh).subtitle("Получить изменения"), "refresh".into())',
    'ListTile|строка действия|кнопка в списке',
    'Action',
  ],
  navigation_row: [
    'View::navigation_row(RowLabel::new("Оформление").symbol(Icon::Palette).value("Авто"), "theme".into())',
    'NavigationListTile|строка настроек|строка перехода',
    'Action',
  ],
  check_row: [
    'View::check_row(RowLabel::new("Выбрать все").value("2/3"), CheckState::Mixed, "all".into())',
    'CheckboxListTile|TriStateCheckbox|select all|выбрать все|частичный выбор|строка с флажком',
    'Toggle',
  ],
  switch_row: [
    'View::switch_row(RowLabel::new("Синхронизация").subtitle("Только по Wi-Fi"), false, "sync".into())',
    'SwitchListTile|строка с переключателем',
    'Toggle',
  ],
  context_menu: command(
    "symbol(Icon::Pin).swipe(SwipeEdge::Leading).shortcut(Shortcut::primary('k').shift())",
    'ActionItem|ActionItem::new|contextMenu|combinedClickable|onLongPress|longPress|контекстное меню|долгое нажатие',
  ),
  swipe_actions: [
    itinerary +
      '.swipe_actions("Действия", SwipeEdge::Trailing, [ActionItem::new("archive", "В архив", "archive".into()).symbol(Icon::Folder)])',
    'SwipeActions|SwipeToDismissBox|Dismissible|свайп|действия строки',
    'Action',
  ],
  'ActionItem::swipe': command('swipe(SwipeEdge::Leading)', 'SwipeEdge|край свайпа'),
  'ActionItem::button': [
    pin + '.symbol(Icon::Pin).selected(true).button().key("trip")',
    'ActionButton|кнопка действия|кнопка команды',
    'Action',
  ],
  refreshable: [
    'View::list([View::text("До моря")]).refreshable(false, ActionItem::new("refresh", "Обновить", "load".into()))',
    'PullToRefreshBox|RefreshIndicator|pull to refresh|потянуть для обновления|обновить список',
    'Action',
  ],
  snackbar: [
    'View::snackbar("В архиве", ActionItem::new("undo", "Вернуть", "restore".into()))',
    'SnackbarHost|SnackBarAction|undo|отменить действие|сообщение с действием',
    'Action',
  ],
  'ActionItem::menu_item': [
    'View::menu("Ещё", [' + pin + '.symbol(Icon::Pin).menu_item()]).key("trip")',
    'MenuItem|DropdownMenuItem|пункт меню',
    'Action',
  ],
  'ActionItem::symbol': command('symbol(Icon::Pin)', 'actionIcon|значок действия'),
  'ActionItem::selected': command('selected(true)', 'selectedAction|выбранное действие'),
  'ActionItem::disabled': command('disabled(true)', 'disabledAction|недоступное действие'),
  'ActionItem::destructive': [
    itinerary +
      '.context_menu("Действия", [ActionItem::new("remove", "Удалить", "ask".into()).destructive().symbol(Icon::Trash)])',
    'destructive|опасное действие',
    'Action',
  ],
  'ActionItem::shortcut': command(
    "shortcut(Shortcut::primary('k'))",
    'Shortcut|Shortcut::primary|keyboardShortcut|сочетание клавиш|горячие клавиши',
  ),
  'Shortcut::shift': command("shortcut(Shortcut::primary('k').shift())", 'shift|с shift'),
  'Shortcut::alt': command("shortcut(Shortcut::primary('k').alt())", 'alt|optionKey'),
  'ActionItem::toolbar': [
    '{ let pin: ActionItem<String> = ' +
      pin +
      '.symbol(Icon::Pin); Page::new("Поездка", ' +
      itinerary +
      '.context_menu("Действия", [pin.clone()])).toolbar([pin.toolbar(Placement::Primary)]) }',
    'toolbar|ToolbarItem|панель действий',
    'Action',
    'Page<String>',
  ],
  badge: ['View::badge(3)', 'счётчик|метка'],
  activity_indicator: [
    'View::activity_indicator("Загрузка")',
    'CircularProgressIndicator|spinner|загрузка',
  ],
  date_picker: [date, 'календарь|дата', 'Input'],
  time_picker: ['View::time_picker("Начало", "09:30", "time".into())', 'время', 'Input'],
  date_input: [
    'View::date_input(DateMode::DatetimeLocal, "Начало", "2027-01-01T09:30", "start".into())',
    'дата и время',
    'Input',
  ],
  date_range: [date + '.date_range("2027-01-01", "2027-12-31")', 'диапазон дат'],
  filter_chips: [
    'View::filter_chips("Фильтр", [FilterChip::new("hot", "Горячее", false, "filter".into())])',
    'FilterChip|чипы|фильтр',
    'Toggle',
  ],
  empty_state: [
    'View::empty_state("Пусто", "Создайте запись", Icon::Folder, Some(("Добавить", "add".into())))',
    'ContentUnavailableView|пустое состояние',
    'Action',
  ],
  notice: [
    'View::notice("Ошибка", Icon::Refresh, Some(("Повторить", "retry".into())))',
    'Banner|сообщение|ошибка',
    'Action',
  ],
  menu: [
    'View::menu("Ещё", [MenuAction::new("Сохранить", "save".into())])',
    'PopupMenuButton|меню',
    'Action',
  ],
  labeled: ['View::labeled("Количество", 3)', 'LabeledContent|значение'],
  image: ['View::image("./cover.jpg", "Обложка", 180, ImageFit::Cover)', 'AsyncImage|изображение|фото'],
  avatar: ['View::avatar("Анна Иванова", 48)', 'CircleAvatar|аватар'],
  avatar_image: ['View::avatar_image("Анна Иванова", "./avatar.jpg", 48)', 'аватар с фото'],
  mesh_gradient: ['View::mesh_gradient(160, [0x23184f, 0x15448b, 0xeb647e, 0xffbf84], false)', 'градиент'],
  progress: ['View::progress("Загрузка", 3, 10)', 'ProgressView|LinearProgressIndicator|прогресс'],
  stepper: ['View::stepper("Количество", 1, 0..=10, "count".into())', 'шаговый ввод', 'Input'],
  step: [
    'View::stepper("Интервал", 10, 0..=60, "minutes".into()).step(5)',
    'stepSize|шаг значения',
    'Input',
  ],
  slider: ['View::slider("Громкость", 5, 0..=10, "volume".into())', 'ползунок', 'Input'],
  copyable_text: ['View::copyable_text("Текст", ' + copy + ')', 'копировать текст'],
  code: ['View::code("let x = 1;")', 'код'],
  copyable_code: ['View::copyable_code("let x = 1;", ' + copy + ')', 'копировать код'],
  destination: [
    'View::destination("Профиль", "Настройки", Icon::Person, false, "open".into())',
    'ListTile|пункт меню',
    'Action',
  ],
  disclosure: [
    'View::disclosure("Подробнее", false, "expand".into(), [View::text("Детали")])',
    'DisclosureGroup|ExpansionTile|аккордеон',
    'Toggle',
  ],
  transition: [title + '.transition(Transition::Fade, 1)', 'анимация'],
  key: [button + '.key("save")', 'identity|идентификатор|ключ'],
  request_focus: [
    'View::field("Имя", "", "edit".into()).request_focus(1)',
    'FocusRequester|FocusNode|autofocus|focused|перевести фокус|фокус поля',
    'Input',
  ],
  test_id: [
    button + '.test_id("profile.save")',
    'accessibilityIdentifier|testTag|data-testid|идентификатор теста',
    'Action',
  ],
  card: [
    'View::card([View::heading("Профиль"), View::divider(), View::text("Описание")])',
    'GroupBox|карточка',
  ],
  flow: ['View::flow([View::text("Метки"), View::text("Темы")]).gap(8)', 'FlowRow|WrapLayout|перенос'],
  adaptive_stack: [
    'View::adaptive_stack(480, [View::text("Регион"), View::text("Город")]).gap(12)',
    'ViewThatFits|AnyLayout|BoxWithConstraints|LayoutBuilder|адаптивная раскладка|по ширине панели',
  ],
  divider: ['View::divider()', 'HorizontalDivider|разделитель'],
  vertical_divider: ['View::vertical_divider()', 'вертикальный разделитель'],
  scroll: [
    'View::scroll("Последние", Axis::Vertical, [View::text("Строка")]).max_height(180)',
    'ScrollView|SingleChildScrollView|verticalScroll|horizontalScroll|прокрутка',
  ],
  zstack: ['View::zstack(Anchor::TopEnd, [View::text("Слой"), View::text("Поверх")])', 'Box|Stack|слои'],
  grid: ['View::grid(140, [View::text("A"),View::text("B")])', 'GridView|LazyVGrid|сетка'],
  spacer: ['View::spacer()', 'расширитель'],
  padding: [title + '.padding(Insets::symmetric(16, 8))', 'отступы|отступ'],
  padding_horizontal: [title + '.padding_horizontal(16)', 'horizontalPadding|боковые отступы'],
  padding_vertical: [title + '.padding_vertical(8)', 'verticalPadding|вертикальные отступы'],
  overlay: [button + '.overlay(Anchor::TopEnd, View::text("3").padding(4))', 'Positioned|слой поверх'],
  frame: [title + '.frame(140, 56)', 'SizedBox|размер'],
  layout: [box + '.layout(Layout { gap: Some(8), ..Layout::default() })', 'компоновка'],
  gap: [box + '.gap(12)', 'spacing|расстояние'],
  align: [row + '.align(Align::Center)', 'crossAxisAlignment|выравнивание'],
  align_self: [title + '.align_self(Align::End)', 'выравнивание элемента'],
  justify: [row + '.justify(Justify::SpaceBetween)', 'mainAxisAlignment|Arrangement|распределение'],
  wrap: [row + '.wrap(true)', 'перенос'],
  weight: [title + '.weight(1)', 'Expanded|layoutWeight|вес'],
  width: [title + '.width(160)', 'ширина'],
  height: [box + '.height(120)', 'высота'],
  fill_width: [title + '.fill_width()', 'fillMaxWidth|на всю ширину'],
  fill_height: [box + '.fill_height()', 'fillMaxHeight|на всю высоту'],
  min_width: [title + '.min_width(80)', 'минимальная ширина'],
  max_width: [title + '.max_width(280)', 'максимальная ширина'],
  min_height: [box + '.min_height(56)', 'минимальная высота'],
  max_height: [box + '.max_height(280)', 'максимальная высота'],
  aspect_ratio: [box + '.width(240).aspect_ratio(16, 9)', 'AspectRatio|пропорции|соотношение сторон'],
  corner_radius: [box + '.surface(Surface::Panel).corner_radius(14)', 'borderRadius|скругление'],
  surface: [box + '.surface(Surface::Tint)', 'поверхность'],
  background: [box + '.background(ColorRole::Panel)', 'backgroundColor|фон'],
  isolation: [box + '.isolation(true)', 'изоляция'],
  text_style: [title + '.text_style(TextStyle::Headline)', 'font|стиль текста'],
  text_align: [title + '.text_align(TextAlign::End)', 'multilineTextAlignment|выравнивание текста'],
  font_weight: [title + '.font_weight(FontWeight::Semibold)', 'bold|начертание|жирность'],
  italic: [title + '.italic(true)', 'курсив'],
  monospaced_digits: [
    'View::text("12:40").monospaced_digits(true)',
    'monospacedDigit|tabularFigures|табличные цифры',
  ],
  underline: [title + '.underline(true)', 'подчёркивание|подчеркивание'],
  strikethrough: [title + '.strikethrough(true)', 'lineThrough|зачёркивание|зачеркивание'],
  line_limit: [title + '.line_limit(2)', 'maxLines|строки|обрезка текста'],
  foreground: [title + '.foreground(ColorRole::Muted)', 'foregroundStyle|foregroundColor|цвет текста'],
  border: [box + '.border(1, ColorRole::Outline)', 'обводка|рамка'],
  shadow: [box + '.shadow(Shadow::Small)', 'elevation|тень'],
  opacity: [box + '.opacity(0.65)', 'alpha|прозрачность'],
  clipped: [box + '.clipped(true)', 'clip|clipToBounds|обрезка'],
  modifier: [
    title + '.modifier(|v: View<String>| v.font_weight(FontWeight::Medium))',
    'ViewModifier|модификатор',
  ],
  when: [title + '.when(true, |v| v.padding(8))', 'условие'],
  when_some: [title + '.when_some(Some(2), View::line_limit)', 'ifLet|условие'],
  style: [title + '.style("subtitle")', 'css|стиль'],
  theme: [box + '.theme(Theme::material3())', 'тема'],
  button_style: [button + '.button_style(ButtonStyle::Tinted)', 'стиль кнопки'],
  disabled: [button + '.disabled(true)', 'блокировка|недоступно|отключить'],
  map: ['View::button("Сохранить", 1).map(|id| id.to_string())', 'события'],
  lazy_list: [
    'View::lazy_list("Строки", 56, 100, ListRange::default(), "range".into(), |i| View::text(i.to_string()).key(i))',
    'LazyColumn|LazyVStack|ListView.builder|ленивый список',
    'Input',
  ],
  component: ['View::component("title", || View::text("Заголовок"))', 'компонент'],
  component_with: ['View::component_with("detail", 1, || View::text("Детали"))', 'компонент с версией'],
  document_editor: [document, 'документ|редактор', 'Input'],
  focus_editor: [document + '.focus_editor()', 'фокус редактора'],
  read_only_editor: [document + '.read_only_editor(true)', 'только чтение'],
}

// The interaction targets the label and stable option key in this exact
// expression. Only offer it when the vendored TestApp exposes the method.
const interactions = {
  search_field: 'app.fill("Фильтр", "Чай")?;',
  on_submit: 'app.submit("Город")?;',
  stepper: 'app.increment("Количество")?;',
  slider: 'app.set_slider("Громкость", 7)?;',
  step: 'app.decrement("Интервал")?;',
  action_row: 'app.tap("Обновить")?;',
  navigation_row: 'app.tap("Оформление")?;',
  switch_row: 'app.set_checked("Синхронизация", true)?;',
  check_row: 'app.set_checked("Выбрать все", true)?;',
  context_menu: tapPin,
  swipe_actions: 'app.tap(sloy::testing::Target::action_in("trip", "archive"))?;',
  'ActionItem::swipe': tapPin,
  'ActionItem::menu_item': tapPin,
  'ActionItem::button': tapPin,
  snackbar: 'app.tap(sloy::testing::Target::action("undo"))?;',
  refreshable: 'app.tap(sloy::testing::Target::action("refresh"))?;',
  'ActionItem::toolbar': 'app.tap(sloy::testing::Target::toolbar_action("pin"))?;',
  'ActionItem::shortcut': tapPin,
  test_id: 'app.tap(sloy::testing::Target::id("profile.save"))?;',
  button: 'app.tap("Готово")?;',
  toggle_button: 'app.tap("Важное")?;',
  navigation_link: 'app.tap("Настройки")?;',
  field: 'app.fill("Имя", "Ирина")?;',
  submit_field: 'app.submit("Запрос")?;',
  form_field: 'app.fill("Почта", "hello@example.com")?;',
  'FormField::max_length': 'app.fill("Имя", "Анна")?;',
  'FormField::read_only': 'assert!(app.control("Имя")?.read_only);',
  'FormField::submit_label': 'app.submit("Имя")?;',
  toggle: 'app.set_checked("Выполнено", true)?;',
  switch: 'app.set_checked("Уведомления", false)?;',
  text_editor: 'app.fill("Описание", "Новый текст")?;',
  picker: 'app.choose("Период", "week")?;',
  segmented: 'app.choose("Период", "week")?;',
  radio_group: 'app.choose("Доставка", "courier")?;',
  icon_button: 'app.tap("Поделиться")?;',
  toggle_icon_button: 'app.tap("Избранное")?;',
  filter_chips: 'app.set_checked("Горячее", true)?;',
  empty_state: 'app.tap("Добавить")?;',
  notice: 'app.tap("Повторить")?;',
  destination: 'app.tap("Профиль")?;',
  disclosure: 'app.set_checked("Подробнее", true)?;',
  disabled: 'assert!(!app.control("Готово")?.enabled);',
}

// Profiles are determined from the installed declarations, including when
// invoked from a newer SDK next to an older generated project.
const replacements = {
  action_row: 'button',
  navigation_row: 'navigation_link',
  switch_row: 'switch',
  check_row: 'toggle',
  info_row: 'labeled',
  radio_group: 'picker',
  segmented: 'picker',
  icon_button: 'button',
  toggle_icon_button: 'toggle_button',
  form_field: 'field',
  document_editor: 'text_editor',
  destination: 'navigation_link',
  activity_indicator: 'progress',
  notice: 'text',
  label: 'text',
  date_picker: 'field',
  time_picker: 'field',
  avatar_image: 'image',
}

function normalize(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/^(?:swiftui|flutter|compose|jetpack compose|sloy)(?:[.:]+|\s+)/u, '')
    .replace(/^(?:prelude::)?view[.:]+/, '')
    .replace(/ё/g, 'е')
    .replace(/[\s._:()-]+/gu, '')
}
function rank(name, aliases, term) {
  const id = normalize(name)
  if (id === term) return 0
  const tags = aliases.split('|').filter(Boolean).map(normalize)
  if (tags.includes(term)) return 1
  if (id.startsWith(term)) return 2
  if (tags.some(tag => tag.startsWith(term))) return 3
  if (id.includes(term) || tags.some(tag => tag.includes(term))) return 4
  return Infinity
}
function members(root, profile, kind, application = false) {
  const result = new Map()
  const declarations = scan(root, profile)
  const methods = application && new Set(declarations.map(d => d.symbol))
  for (const item of declarations) {
    // Builder methods run before conversion into a View. Keep the owner in
    // the symbol to distinguish e.g. RadioOption::disabled and View::disabled.
    const builder = Object.hasOwn(entries, item.symbol)
    if (!item.symbol.startsWith('View::') && item.symbol !== 'FormField::new' && !builder) continue
    const type = /\((?:mut )?self[,)]/.test(item.signature) ? 'modifier' : 'view'
    if (kind && type !== kind) continue
    const name = builder
      ? item.symbol
      : item.symbol === 'FormField::new'
        ? 'form_field'
        : item.symbol.slice('View::'.length)
    const [example, aliases = '', events, exampleType] = Object.hasOwn(entries, name) ? entries[name] : []
    const test = methods && Object.hasOwn(interactions, name) && interactions[name]
    const method = test && 'testing::TestApp::' + /app\.(\w+)\(/.exec(test)[1]
    const target = test && /Target::\w+/.exec(test)?.[0]
    result.set(name, {
      aliases,
      item: {
        ...item,
        kind: type,
        ...(example && { example }),
        ...(exampleType && { exampleType }),
        ...(events && { events: events.split(',') }),
        ...(test &&
          methods.has(method) &&
          (!target || methods.has('testing::' + target)) && {
            test: { symbol: method, example: test },
          }),
      },
    })
  }
  return result
}

// Preserve rustc's diagnostic and only attach exact API/alias matches.
// In particular "layout" is not evidence for an arbitrary "layout_*" call.
export function suggestUi(root, profile, diagnostics) {
  let available, all
  for (const issue of diagnostics) {
    if (issue.tool !== 'cargo' || issue.code !== 'E0599') continue
    const match =
      /^no (method|variant, associated function, or constant|variant or associated item|function or associated item) named \x60(\w+)\x60 found for (?:enum|struct|type) \x60(?:sloy::)?(View|FormField|RowLabel|RadioOption|ActionItem|Shortcut)(?:<[^\x60]*>)?\x60/.exec(
        issue.message,
      )
    if (!match) continue
    const type = match[1] === 'method' ? 'modifier' : 'view'
    const term = normalize(match[2])
    available ??= members(root, profile)
    all ??= profile === 'full' ? available : members(root, 'full')
    const hits = [...all].filter(
      ([name, { aliases, item }]) =>
        item.kind === type && item.symbol.startsWith(match[3] + '::') && rank(name, aliases, term) <= 1,
    )
    if (hits.length !== 1) continue
    const [name, { item }] = hits[0]
    const candidate = available.get(name) ?? available.get(replacements[name])
    if (!candidate || !candidate.item.example) continue
    const { symbol, example, file, line } = candidate.item
    issue.ui = {
      profile,
      symbol,
      example,
      ...(candidate.item.exampleType && { exampleType: candidate.item.exampleType }),
      file: 'vendor/sloy/src/' + file,
      line,
      ...(!available.has(name) && { unavailable: item.symbol }),
    }
  }
}

export function lookupUi({ root, profile = 'full', query = '', kind, limit, application = true }) {
  const available = members(root, profile, kind, application && !!query)
  if (!query) {
    const list = type =>
      [...available.values()]
        .map(({ item }) => item)
        .filter(item => item.kind === type)
        .map(item => item.symbol)
        .sort()
    return { total: available.size, views: list('view'), modifiers: list('modifier') }
  }
  const term = normalize(query)
  const result = { total: 0, items: [] }
  if (!term) return result
  const matches = []
  for (const [name, { aliases, item }] of available) {
    const score = rank(name, aliases, term)
    if (Number.isFinite(score)) matches.push({ score, item })
  }
  matches.sort((a, b) => a.score - b.score || a.item.symbol.localeCompare(b.item.symbol, 'en'))
  result.total = matches.length
  result.items = matches.slice(0, limit ?? 8).map(match => match.item)
  if (profile !== 'full' && (!matches.length || matches[0].score > 1)) {
    const missing = [...members(root, 'full', kind)].find(
      ([name, { aliases }]) => !available.has(name) && rank(name, aliases, term) <= 1,
    )
    if (missing) {
      const [name, { item }] = missing
      const profiles = ['full']
      if (profile !== 'stack-images' && members(root, 'stack-images', kind).has(name))
        profiles.push('stack-images')
      result.unavailable = { symbol: item.symbol, profiles }
      const fallback = available.get(replacements[name])
      if (fallback) result.alternative = fallback.item
    }
  }
  return result
}
