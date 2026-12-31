// Short Rust expressions, checked against the actual crate in every profile.
// Each expression is valid after "use sloy::prelude::*;" as a View<String>
// unless it declares a more specific exampleType, e.g. for page toolbars.
// Search names are analogies, not extra methods or compatibility guarantees.
import { scan } from './agent-api.mjs'

const title = 'View::text("Заголовок")'
const row = 'View::row([View::text("A"), View::text("B")])'
const horizontalCard =
  'View::card([View::row([View::column([View::heading("Заказ"), View::text("В пути")]), View::button("Открыть", "open".into())])]).card_style(CardStyle::Elevated)'
const button = 'View::button("Готово", "done".into())'
const toolbarPage =
  'Page::new("Документы", View::text("Договоры")).toolbar([ToolbarItem::new(Placement::Primary, "Добавить", Icon::Plus, "add".into())])'
const wideSearch = '.searchable(Search::new("Поиск", "", "query".into()).toolbar_on_wide(true))'
const glass = (material, aliases) => [button + '.glass_effect(Glass::' + material + ')', aliases, 'Action']
const box = 'View::column([View::text("A"), View::text("B")])'
const colorPanel = (call, aliases, events = 'Input') => [
  'ColorPanel::new("Цвета", 0xaf52de, "tint".into())' + call + '.into()',
  aliases,
  events,
]
const calendar = (call, aliases) => [
  'Calendar::new("Дата", "2026-04-20", "day".into())' + call + '.into()',
  aliases,
  'Input',
]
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
const pair = (call, aliases) => [
  'SidebarSplit::new(Page::new("Медиатека", View::button("Альбомы", "open".into())), Page::new("Альбомы", View::button("Закрыть", "back".into())), "back".into())' +
    call,
  aliases,
  'Action',
  'SidebarSplit<String>',
]
const sidebar = (call, aliases, events = 'Action') => [
  'SidebarRow::new(RowLabel::new("Альбомы").symbol(Icon::Star).value(12), "albums".into())' +
    call +
    '.into()',
  aliases,
  events,
]
const group = (call, aliases) => [
  'FormSection::new("Альбомы", [View::navigation_row("Избранное", "open".into())])' + call + '.into()',
  aliases,
  'Action',
]
const alert = (call, aliases, events = 'Action') => [
  'Alert::new("name", "Название", "Сохранить изменения?", "cancel".into())' + call,
  aliases,
  events,
  'Alert<String>',
]
const sheet = (call, aliases) => [
  'Sheet::new("edit", "Правка", View::text("Черновик"), "back".into(), "save".into())' +
    '.presentation_detent(SheetDetent::Medium)' +
    call,
  aliases,
  'Action',
  'Sheet<String>',
]
const erase = 'AlertAction::new("Удалить", "delete".into()).destructive()'
const itinerary = 'View::button("Маршрут", "open".into()).key("trip")'
const pin = 'ActionItem::new("pin", "Закрепить", "pin".into())'
const command = (call, aliases) => [
  itinerary + '.context_menu("Действия", [' + pin + '.' + call + '])',
  aliases,
  'Action',
]
const tapPin = 'app.tap(sloy::testing::Target::action_in("trip", "pin"))?;'
const menuStyle = (call, aliases) =>
  command('symbol(Icon::Pin).menu_style(MenuStyle::new()' + call + ')', aliases)
const input = 'GrowingEditor::new("Сообщение", "", "draft".into())'
const stack =
  'Stack::new("inbox", Page::new("Входящие", View::text("Письмо")), "back".into()).push("detail", Page::new("Письмо", View::text("Текст")))'
const growing = (call, aliases, events = 'Input') => [input + call + '.into()', aliases, events]
const rich = (run, aliases, events) => [
  'View::rich_text([TextRun::new("Встреча "), TextRun::new("@Аня")' +
    run +
    '], View::text("12:30").text_style(TextStyle::Caption))',
  aliases,
  events,
]
const label = 'ControlLabel::new("Поездка", View::text("Поездка"))'
const control = (slots, aliases) => [
  'View::content_row(' + label + slots + ', "open".into())',
  aliases,
  'Action',
]
const preview = '.preview(View::text("Маршрут"))'
const accessory = '.accessory(View::button("Нравится", "like".into()))'
const anchoredMenu = (panel, aliases) => [
  'View::text("Маршрут").anchored_menu("trip", "Действия", [' + pin + '], MenuPanel::new()' + panel + ')',
  aliases,
  'Action',
]
const history = (mode, aliases) => [
  '{ let ids = [30, 62, 89]; View::anchored_list("", ListAnchor::new("feed")' +
    mode +
    ', RowHeight::estimated(64), ids.len(), ListRange::default(), "range".into(), |i| View::text(ids[i].to_string()).key(ids[i])) }',
  aliases,
  'Input',
]
const tab = 'Tab::new("inbox", "Входящие", Icon::List, "inbox".into())'
const tabs =
  'Tabs::new("inbox", [' +
  tab +
  ', Tab::new("saved", "Избранное", Icon::Bookmark, "saved".into()), Tab::new("settings", "Настройки", Icon::Settings, "settings".into())], Page::new("Входящие", View::text("Писем нет")))'
const tabBar = (call, aliases) => ['TabBar::new().' + call, aliases, undefined, 'TabBar']
const bottomCommands =
  'leading(View::icon_button("Папки", Icon::Folder, "folders".into())).center(View::page_control("Страница", 1, 3, "page".into())).trailing(View::icon_button("Добавить", Icon::Plus, "add".into()))'
const bottomTools = (call, aliases, events = 'Action') => [
  'BottomToolbar::new("Просмотр").' + call + '.into()',
  aliases,
  events,
]
const formBar =
  'AccessoryBar::form("Профиль", "Назад", "Вперёд", ActionItem::new("done", "Готово", "done".into()))'
const findBar =
  'AccessoryBar::find(Search::new("Найти", "", "query".into()), "", ActionItem::new("prev", "Выше", "prev".into()), ActionItem::new("next", "Ниже", "next".into()), ActionItem::new("close", "Готово", "close".into()))'
const profileFields =
  'View::column([View::field("Имя", "", "name".into()), View::field("Город", "", "city".into())])'
const radio = call =>
  'View::radio_group("Доставка", "shop", [RadioOption::new("shop", "Самовывоз"), RadioOption::new("post", "Почта").' +
  call +
  '], "delivery".into())'
const bindingExample = automatic =>
  '{ let name = State::new(String::new()); /* ' +
  (automatic
    ? 'bindings! { update; Action::Name => name, } (или handle) сопоставляет вариант без данных с полем. Строковый action ниже — ручной UiEvent::Input в update/handle.'
    : 'В update обработайте UiEvent::Input и измените State.') +
  ' */ sloy::ui::text_field("Имя", name.binding("name".into())) }'
const navigationStack = titled =>
  '{ use sloy::ui::*; #[derive(PartialEq)] enum Route { Home, Detail(u32) } let mut navigation = Navigation::new(Route::Home); navigation.push(Route::Detail(7)); navigation_stack! { path: &navigation, back: "back".into(), ' +
  (titled
    ? 'Route::Home => ("home", text("Список").navigation_title("Домой")), Route::Detail(id) => (format!("detail-{id}"), text(format!("Запись {id}")).navigation_title("Детали")), '
    : 'Route::Home => ("home", Page::new("Домой", text("Список"))), Route::Detail(id) => (format!("detail-{id}"), Page::new("Детали", text(format!("Запись {id}")))), ') +
  '} }'
const entries = {
  // [expression, search aliases, event variants]
  'vstack!': [
    '{ use sloy::ui::*; vstack! { spacing: 12; text("Заголовок"), hstack! { alignment: Align::Center, spacing: 8; button("Готово", "done".into()), spacer(), }.padding(16), if true { text("Готово"), } else { text("Ждём"), }, } }',
    'SwiftUI composition|VStack macro|VStack(spacing:)|VStack(alignment:spacing:)|декларативный стек',
    'Action',
  ],
  'hstack!': [
    '{ use sloy::ui::*; hstack! { alignment: Align::Center, spacing: 8; text("Слева"), spacer(), button("Готово", "done".into()), }.padding(16) }',
    'HStack macro|HStack(spacing:)|HStack(alignment:spacing:)|горизонтальный декларативный стек',
    'Action',
  ],
  'zstack!': [
    '{ use sloy::ui::*; zstack! { alignment: Anchor::BottomEnd; text("Фон"), button("Готово", "done".into()), }.padding(16) }',
    'ZStack macro|ZStack(alignment:)|alignment|декларативные слои',
    'Action',
  ],
  'children!': [
    '{ use sloy::ui::*; View::list(children! { text("Первая"), for id in [1usize, 2] { button(id.to_string(), id.to_string()).key(id), } }) }',
    'children|ForEach|ForEach(_:id:)|SwiftUI.ForEach|дети стека|декларативный список',
    'Action',
  ],
  'ui::text': ['sloy::ui::text("Заголовок")', 'SwiftUI Text|declarative text'],
  'ui::button': [
    'sloy::ui::button("Готово", "done".into())',
    'SwiftUI Button|declarative button',
    'Action',
  ],
  'ui::spacer': ['sloy::ui::spacer()', 'SwiftUI Spacer|declarative spacer'],
  'ui::navigation_link': [
    'sloy::ui::navigation_link("Настройки", "settings".into())',
    'NavigationLink|SwiftUI.NavigationLink|navigationLink|навигация|ссылка|декларативная навигационная ссылка',
    'Action',
  ],
  'ui::image': [
    'sloy::ui::image("./cover.jpg", "Обложка", 180, ImageFit::Cover)',
    'AsyncImage|SwiftUI Image|declarative image',
  ],
  'ui::text_field': [
    '{ let name = State::new(String::new()); sloy::ui::text_field("Имя", name.binding("name".into())) }',
    'TextField binding|SwiftUI TextField binding|typed text field',
    'Input',
  ],
  'ui::submit_field': [
    '{ let query = State::new(String::new()); sloy::ui::submit_field("Поиск", query.binding("query".into()), "submit".into()) }',
    'SubmitField binding|SwiftUI SubmitField binding|onSubmit binding|typed submit field',
    'Input,Action',
  ],
  'ui::text_editor': [
    '{ let text = State::new(String::new()); sloy::ui::text_editor("Описание", text.binding("text".into())) }',
    'TextEditor binding|SwiftUI TextEditor binding|typed editor',
    'Input',
  ],
  'ui::toggle': [
    '{ let done = State::new(false); sloy::ui::toggle("Купить", done.binding("done".into())) }',
    'Toggle binding|SwiftUI Toggle binding|Checkbox binding',
    'Toggle',
  ],
  'ui::switch': [
    '{ let enabled = State::new(false); sloy::ui::switch("Уведомления", enabled.binding("enabled".into())) }',
    'Switch binding|SwiftUI Switch binding',
    'Toggle',
  ],
  'ui::search_field': [
    '{ let query = State::new(String::new()); sloy::ui::search_field("Поиск", query.binding("query".into())) }',
    'SearchField binding|SwiftUI SearchField binding|typed search field',
    'Input',
  ],
  'ui::picker': [
    '{ let sort = State::new(String::from("name")); sloy::ui::picker("Сортировка", sort.binding("sort".into()), [("name", "Имя"), ("date", "Дата")]) }',
    'Picker binding|SwiftUI Picker binding|typed picker',
    'Input',
  ],
  'ui::stepper': [
    '{ let count = State::new(2); /* UiEvent::Input передаёт число десятичной строкой. */ sloy::ui::stepper("Количество", count.binding("count".into()), 0..=10) }',
    'Stepper binding|SwiftUI Stepper binding|typed integer stepper',
    'Input',
  ],
  'ui::slider': [
    '{ let volume = State::new(30); /* UiEvent::Input передаёт число десятичной строкой. */ sloy::ui::slider("Громкость", volume.binding("volume".into()), 0..=100) }',
    'Slider binding|SwiftUI Slider binding|typed integer slider',
    'Input',
  ],
  'ui::date_picker': [
    '{ let day = State::new(String::from("2027-01-01")); sloy::ui::date_picker("Дата", day.binding("date".into())) }',
    'DatePicker binding|SwiftUI DatePicker binding|typed date picker',
    'Input',
  ],
  'ui::time_picker': [
    '{ let time = State::new(String::from("09:30")); sloy::ui::time_picker("Начало", time.binding("time".into())) }',
    'TimePicker binding|SwiftUI TimePicker binding|typed time picker',
    'Input',
  ],
  Binding: [
    bindingExample(false),
    'Binding|SwiftUI Binding|State binding|typed binding|UiEvent handle',
    'Input',
  ],
  'State::binding': [
    '{ let name = State::new(String::new()); sloy::ui::text_field("Имя", name.binding("name".into())) }',
    'State binding|SwiftUI Binding|typed binding',
    'Input',
  ],
  column: [box, 'VStack|Column|вертикальная группа|колонка'],
  row: [row, 'HStack|строка|горизонтальная группа'],
  list: ['View::list([View::text("Запись")])', 'ListView|список'],
  list_style: [
    'View::list([View::text("Запись")]).list_style(ListStyle::Plain)',
    'PlainListStyle|InsetGroupedListStyle|FullWidth|стиль списка|список без разделителей|список во всю ширину',
  ],
  list_row_insets: [
    'View::list([View::text("Глава").list_row_insets(36, 16)]).list_style(ListStyle::InsetGrouped)',
    'listRowInsets|отступ строки|отступ разделителя',
  ],
  push_to_end: [
    'View::flow([View::text("Ответы"), View::text("12:30").push_to_end()])',
    'прижать к краю|в конец строки',
  ],
  windowed_list: ['View::windowed_list("Строки", 52, [View::text("Первая").key(1)])', 'виртуальный список'],
  section: ['View::section("Раздел", [View::text("Описание")])', 'секция|раздел|Form'],
  'FormSection::new': group('', 'FormSection|группа строк'),
  'FormSection::header_style': group(
    '.header_style(SectionHeaderStyle::ExtraProminent)',
    'headerProminence|стиль заголовка раздела',
  ),
  'FormSection::supertitle': group('.supertitle("Фото")', 'надзаголовок раздела'),
  'FormSection::subtitle': group('.subtitle("Недавно обновлены")', 'подзаголовок раздела'),
  'FormSection::header_action': group('.header_action("Изменить", "edit".into())', 'кнопка заголовка'),
  'FormSection::footer': group('.footer("На этом устройстве")', 'подпись группы|пояснение раздела'),
  'FormSection::row_height': group('.row_height(RowHeight::estimated(52))', 'высота строк группы'),
  text: [title, 'текст|TextView'],
  rich_text: rich(
    '.mark(Mark::Bold).action("profile".into())',
    'AnnotatedString|AttributedString|размеченный текст|время сообщения',
    'Action',
  ),
  'TextRun::new': rich('', 'TextRun|TextSpan|фрагмент текста'),
  'TextRun::mark': rich('.mark(Mark::Italic)', 'SpanStyle|формат фрагмента'),
  'TextRun::action': rich(
    '.action("profile".into())',
    'ClickableText|упоминание|действие в тексте',
    'Action',
  ),
  'TextRun::link': rich('.link("https://example.org/anna")', 'гиперссылка|ссылка в тексте'),
  'TextRun::label': rich('.action("profile".into()).label("Профиль Анны")', 'имя фрагмента', 'Action'),
  'GrowingEditor::new': growing('', 'GrowingEditor|растущее поле|многострочный ввод'),
  'GrowingEditor::height': growing('.height(24, 128)', 'autosize|рост поля'),
  'GrowingEditor::placeholder': growing('.placeholder("Текст")', 'подсказка редактора'),
  'GrowingEditor::submit': growing('.submit("send".into())', 'отправка по Enter|IME', 'Input,Action'),
  'GrowingEditor::on_replace': growing('.on_replace("replace".into())', 'TextReplacement|замена выделения'),
  'GrowingEditor::on_paste_files': growing('.on_paste_files("paste".into())', 'PastedFile|вставка файлов'),
  'Page::new': [
    'Page::new("Документы", View::text("Содержимое"))',
    'navigationTitle|SwiftUI.navigationTitle|заголовок экрана',
    undefined,
    'Page<String>',
  ],
  navigation_title: [
    'View::text("Список").navigation_title("Домой")',
    'navigationTitle|SwiftUI.navigationTitle|заголовок экрана|заголовок страницы',
    undefined,
    'Page<String>',
  ],
  'Page::navigation_title': [
    'Page::new("Документы", View::text("Содержимое")).navigation_title("Архив")',
    'navigationTitle|SwiftUI.navigationTitle|переименовать экран|заголовок страницы',
    undefined,
    'Page<String>',
  ],
  'navigation_stack!': [
    navigationStack(true),
    'NavigationStack|SwiftUI.NavigationStack|navigationStack|стек навигации|глубина маршрута',
    'Action',
    'Stack<String>',
  ],
  'Navigation::stack': [
    '{ let mut navigation = Navigation::new("inbox"); navigation.push("message-42"); navigation.stack("back".into(), |route| (*route, Page::new(*route, View::text("Сообщение")))) }',
    'NavigationStack|SwiftUI.NavigationStack|стек навигации',
    'Action',
    'Stack<String>',
  ],
  'Scene::sheet': [
    '{ let presented = true; let scene = Scene::from(Page::new("Документы", View::text("Черновик"))); if presented { scene.sheet(Sheet::new("edit", "Правка", View::text("Сохранить изменения?"), "cancel".into(), "save".into())) } else { scene } }',
    'sheet(isPresented:)|SwiftUI.sheet(isPresented:)|conditional sheet|условный показ sheet',
    'Action',
    'Scene<String>',
  ],
  'Page::sheet_if': [
    'Page::new("Документы", View::text("Черновик")).sheet_if(true, || Sheet::new("edit", "Правка", View::text("Сохранить изменения?"), "cancel".into(), "save".into()))',
    'sheetIf|sheet(isPresented:)|SwiftUI.sheet(isPresented:)|conditional sheet|условный показ sheet',
    'Action',
    'Scene<String>',
  ],
  'Page::sheet_item': [
    'Page::new("Документы", View::text("Черновик")).sheet_item(Some("edit"), |id| Sheet::new(id, "Правка", View::text("Сохранить изменения?"), "cancel".into(), "save".into()))',
    'sheetItem|sheet(item:)|SwiftUI.sheet(item:)|sheet item|условный показ sheet по элементу',
    'Action',
    'Scene<String>',
  ],
  'Scene::sheet_if': [
    'Scene::from(Page::new("Документы", View::text("Черновик"))).sheet_if(true, || Sheet::new("edit", "Правка", View::text("Сохранить изменения?"), "cancel".into(), "save".into()))',
    'sheetIf|sheet(isPresented:)|SwiftUI.sheet(isPresented:)|conditional sheet|условный показ sheet',
    'Action',
    'Scene<String>',
  ],
  'Scene::sheet_item': [
    'Scene::from(Page::new("Документы", View::text("Черновик"))).sheet_item(Some("edit"), |id| Sheet::new(id, "Правка", View::text("Сохранить изменения?"), "cancel".into(), "save".into()))',
    'sheetItem|sheet(item:)|SwiftUI.sheet(item:)|sheet item|условный показ sheet по элементу',
    'Action',
    'Scene<String>',
  ],
  'Stack::sheet_if': [
    'Stack::new("inbox", Page::new("Входящие", View::text("Письмо")), "back".into()).sheet_if(true, || Sheet::new("edit", "Правка", View::text("Сохранить изменения?"), "cancel".into(), "save".into()))',
    'sheetIf|sheet(isPresented:)|условный показ sheet над стеком',
    'Action',
    'Scene<String>',
  ],
  'Stack::sheet_item': [
    'Stack::new("inbox", Page::new("Входящие", View::text("Письмо")), "back".into()).sheet_item(Some("edit"), |id| Sheet::new(id, "Правка", View::text("Сохранить изменения?"), "cancel".into(), "save".into()))',
    'sheetItem|sheet(item:)|условный показ sheet над стеком по элементу',
    'Action',
    'Scene<String>',
  ],
  'Page::bottom_bar': [
    'Page::new("Разговор", View::text("Сегодня")).bottom_bar(' + input + '.height(24, 128))',
    'bottomBar|safeAreaInset|нижняя панель|над клавиатурой',
    'Input',
    'Page<String>',
  ],
  'Page::keyboard_bar': [
    'Page::new("Профиль", ' + profileFields + ').keyboard_bar(' + formBar + ')',
    'inputAccessoryView|toolbar keyboard|панель ввода|над клавиатурой',
    'Input,Action',
    'Page<String>',
  ],
  'Sheet::keyboard_bar': [
    'Sheet::new("edit", "Профиль", ' +
      profileFields +
      ', "back".into(), "save".into()).keyboard_bar(' +
      formBar +
      ')',
    'панель ввода в шторке',
    'Input,Action',
    'Sheet<String>',
  ],
  'AccessoryBar::toolbar': [
    'AccessoryBar::toolbar("Вставить", [ActionItem::new("photo", "Фото", "photo".into()).symbol(Icon::Photo)]).into()',
    'keyboard toolbar|кнопки ввода',
    'Action',
  ],
  'AccessoryBar::search': [
    'AccessoryBar::search(Search::new("Поиск", "", "query".into()), ActionItem::new("close", "Закрыть", "close".into())).into()',
    'search accessory|панель поиска',
    'Input,Action',
  ],
  'AccessoryBar::find': [findBar + '.into()', 'find navigator|поиск в тексте|совпадения', 'Input,Action'],
  'AccessoryBar::replacement': [
    findBar +
      '.replacement(Search::new("Чем заменить", "", "with".into()), ActionItem::new("replace", "Заменить", "replace".into())).into()',
    'find and replace|поиск и замена|заменить совпадение',
    'Input,Action',
  ],
  'AccessoryBar::url': [
    'AccessoryBar::url(Search::new("Ссылка", "", "url".into()).submit("apply".into()), ActionItem::new("close", "Закрыть", "close".into())).into()',
    'address bar|ввод ссылки',
    'Input,Action',
  ],
  'AccessoryBar::find_options': [
    findBar +
      '.find_options("Параметры", [ActionItem::new("words", "Целые слова", "words".into()).selected(true)]).into()',
    'поиск целых слов|параметры поиска',
    'Input,Action',
  ],
  'AccessoryBar::form': [
    'Page::new("Профиль", ' + profileFields + ').keyboard_bar(' + formBar + ')',
    'field navigation|между полями|следующее поле',
    'Input,Action',
    'Page<String>',
  ],
  'BottomToolbar::new': bottomTools(bottomCommands, 'BottomAppBar|группы команд внизу', 'Action,Input'),
  'BottomToolbar::leading': bottomTools(
    'leading(View::icon_button("Назад", Icon::Back, "back".into()))',
    'начало нижней панели',
  ),
  'BottomToolbar::center': bottomTools(
    'center(Search::new("Поиск", "", "find".into()))',
    'нижний поиск|нижний индикатор страниц',
    'Input',
  ),
  'BottomToolbar::trailing': bottomTools(
    'trailing(View::icon_button("Добавить", Icon::Plus, "add".into()))',
    'конец нижней панели',
  ),
  'Page::inline_title': [
    'Page::new("Разговор", View::text("Сегодня")).inline_title()',
    'navigationBarTitleDisplayMode|закрепить заголовок',
    undefined,
    'Page<String>',
  ],
  'Page::sidebar_style': [
    'Page::new("", View::column([SidebarRow::new("Входящие", "inbox".into()).into()])).sidebar_style(SidebarStyle::Standard)',
    'SidebarStyle|плавающая боковая панель|боковая колонка',
    'Action',
    'Page<String>',
  ],
  'ToolbarItem::text': [
    'Page::new("", View::text("Список")).toolbar([ToolbarItem::text(Placement::Navigation, "Править", "edit".into())])',
    'текстовая кнопка панели|текст команды',
    'Action',
    'Page<String>',
  ],
  'Page::toolbar': [toolbarPage, 'панель страницы', 'Action', 'Page<String>'],
  'Page::title_display_mode': [
    'Page::new("Сегодня", View::text("Планы")).title_display_mode(TitleDisplayMode::InlineLarge)',
    'TitleDisplayMode|inlineLarge|большой закреплённый заголовок',
    undefined,
    'Page<String>',
  ],
  'Page::background': [
    'Page::new("Документ", View::text("Текст")).background(ColorRole::Panel)',
    'фон экрана|фон страницы|page background',
    undefined,
    'Page<String>',
  ],
  'Page::scroll_edge_effect': [
    'Page::new("Фотографии", View::text("Альбомы")).scroll_edge_effect(ScrollEdge::Top, ScrollEdgeEffect::Soft(44)).scroll_edge_effect(ScrollEdge::Bottom, ScrollEdgeEffect::Hard(24))',
    'ScrollEdgeEffect|scrollEdgeEffectStyle|размытие при прокрутке|край прокрутки',
    undefined,
    'Page<String>',
  ],
  'Page::subtitle': [
    'Page::new("Задачи", View::text("Список")).inline_title().subtitle("На сегодня")',
    'navigationSubtitle|подзаголовок экрана|две строки',
    undefined,
    'Page<String>',
  ],
  'Tabs::new': [tabs, 'TabView|вкладки', 'Action', 'Tabs<String>'],
  'Tab::new': [tab, 'пункт панели вкладок', 'Action', 'Tab<String>'],
  'Tab::role': [
    'Tab::new("search", "Поиск", Icon::Search, "search".into()).role(TabRole::Search)',
    'TabRole|Search Role|Prominent Tab|отдельная вкладка поиска',
    'Action',
    'Tab<String>',
  ],
  'Tabs::minimized': [tabs + '.minimized(true)', 'Minimized|свернуть вкладки', 'Action', 'Tabs<String>'],
  'Tabs::top_bar_on_wide': [
    tabs + '.top_bar_on_wide(true)',
    'верхняя панель вкладок|iPad tabs',
    'Action',
    'Tabs<String>',
  ],
  'Tabs::sidebar_button': [
    tabs + '.sidebar_button("Папки", "folders".into())',
    'кнопка боковой панели|sidebar toggle',
    'Action',
    'Tabs<String>',
  ],
  'Tabs::minimize_behavior': [
    tabs + '.minimize_behavior(TabBarMinimizeBehavior::OnScrollDown)',
    'tabBarMinimizeBehavior|свернуть при прокрутке',
    'Action',
    'Tabs<String>',
  ],
  'Tab::indicator': [
    tab + '.indicator("Есть новые сообщения")',
    'точка на вкладке|непрочитанное',
    'Action',
    'Tab<String>',
  ],
  'Tabs::bottom_bar': [
    tabs + '.bottom_bar(TabBar::new().button_size(64).gap(12))',
    'BottomNavigationBar|панель вкладок',
    'Action',
    'Tabs<String>',
  ],
  'TabBar::new': [
    tabs + '.bottom_bar(TabBar::new())',
    'TabBar|NavigationBar|нижние вкладки',
    'Action',
    'Tabs<String>',
  ],
  'TabBar::button_size': tabBar('button_size(64)', 'размер кнопки вкладки'),
  'TabBar::icon_size': tabBar('icon_size(24)', 'размер иконки вкладки'),
  'TabBar::gap': tabBar('gap(12)', 'расстояние между вкладками'),
  'TabBar::padding': tabBar('padding(12)', 'поля панели вкладок'),
  'TabBar::labels': tabBar('labels(true)', 'подписи вкладок'),
  'TabBar::blur': tabBar('blur(true)', 'размытие панели вкладок'),
  'Alert::new': alert('', 'Alert|предупреждение'),
  'Alert::field': alert(
    '.field(FormField::new("Имя", "", "edit".into()).clear_button("Очистить имя")).confirm("Сохранить", "save".into())',
    'поле диалога|alert text field',
    'Input,Action',
  ),
  'Alert::confirm': alert('.confirm("Сохранить", "save".into())', 'подтверждение'),
  'Alert::primary': alert(
    '.primary(AlertAction::new("Сохранить", "save".into()).disabled(true))',
    'главная кнопка диалога',
  ),
  'Alert::destructive': alert('.destructive("Удалить", "delete".into())', 'подтверждение удаления'),
  'Alert::dismiss_label': alert('.dismiss_label("Закрыть")', 'закрыть диалог'),
  'Alert::presentation_side': alert('.presentation_side(WindowSide::Right)', 'сторона диалога Duo'),
  'Alert::action_anchor': alert(
    '.actions([' + erase + ']).action_anchor("edit")',
    'точка привязки действий|anchored action sheet',
  ),
  'Alert::actions': alert(
    '.actions([' + erase + ', AlertAction::new("В архив", "archive".into())])',
    'confirmationDialog|список действий',
  ),
  'AlertAction::new': [
    'AlertAction::new("Сохранить", "save".into())',
    'команда диалога',
    'Action',
    'AlertAction<String>',
  ],
  'AlertAction::destructive': [erase, 'опасная команда диалога', 'Action', 'AlertAction<String>'],
  'AlertAction::disabled': [
    'AlertAction::new("Сохранить", "save".into()).disabled(true)',
    'недоступная команда диалога',
    'Action',
    'AlertAction<String>',
  ],
  'Sheet::presentation_detent': sheet(
    '',
    'SheetDetent|presentationDetents|fullScreenCover|UISheetPresentationController|Sheet - iPhone|Small Detent|Full Screen|высота шторки',
  ),
  popover_anchor: [
    'View::button("Правка", "open".into()).popover_anchor("editor")',
    'sourceView|источник всплывающей панели',
    'Action',
  ],
  'Sheet::popover': sheet(
    '.popover(Popover::new("editor").arrow(PopoverEdge::Top, PopoverAlignment::Center))',
    'popover|всплывающая панель|привязка к кнопке',
  ),
  'Popover::new': ['Popover::new("editor")', 'точка привязки панели', undefined, 'Popover'],
  'Popover::arrow': [
    'Popover::new("editor").arrow(PopoverEdge::Leading, PopoverAlignment::Start)',
    'arrowEdge|сторона указателя',
    undefined,
    'Popover',
  ],
  'Popover::width': [
    'Popover::new("editor").width(320)',
    'ширина всплывающей панели',
    undefined,
    'Popover',
  ],
  'Popover::height': [
    'Popover::new("editor").height(220)',
    'высота всплывающей панели',
    undefined,
    'Popover',
  ],
  'Sheet::sheet': sheet(
    '.sheet(Sheet::new("city", "Город", View::text("Выбор города"), "return".into(), "apply".into()).presentation_detent(SheetDetent::Large))',
    'nested sheet|stacked sheets|вложенная шторка',
  ),
  'Sheet::presentation_side': sheet('.presentation_side(WindowSide::Left)', 'folded sheet|сторона шторки'),
  'Sheet::subtitle': sheet('.subtitle("Шаг 1 из 3")', 'подзаголовок шторки'),
  'Sheet::title_display_mode': sheet(
    '.title_display_mode(TitleDisplayMode::InlineLarge)',
    'заголовок шторки',
  ),
  'Sheet::symbols': sheet('.symbols(Icon::Close, Icon::Done)', 'значки шторки'),
  'Sheet::confirmation_prominent': sheet(
    '.labels("Закрыть", "Поделиться").symbols(Icon::Close, Icon::Share).confirmation_prominent(false)',
    'стиль подтверждения',
  ),
  'Sheet::background_dimmed': sheet('.background_dimmed(false)', 'inspector|шторка без затемнения'),
  'Sheet::navigation': sheet('.navigation("Назад", Icon::Back, "previous".into())', 'навигация шторки'),
  'Sheet::accessory': sheet('.accessory("Справка", Icon::Document, "help".into())', 'команда шторки'),
  'TabBar::selection_glass': tabBar(
    'selection_glass(Glass::regular().capsule().tint(ColorRole::Accent))',
    'стеклянный индикатор|выделение вкладки',
  ),
  'TabBar::colors': tabBar(
    'colors(ColorRole::Panel, ColorRole::Accent, ColorRole::Muted)',
    'цвета вкладок',
  ),
  heading: ['View::heading("Профиль")', 'заголовок|Headline'],
  button: [button, 'кнопка', 'Action'],
  toggle_button: ['View::toggle_button("Важное", true, "pin".into())', 'выбор кнопкой', 'Action'],
  navigation_link: [
    'View::navigation_link("Настройки", false, "settings".into())',
    'NavigationLink|SwiftUI.NavigationLink|навигация|ссылка',
    'Action',
  ],
  field: ['View::field("Имя", "", "name".into())', 'TextField|поле ввода', 'Input'],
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
  'FormField::field_style': form(
    'field_style(FieldStyle::Filled)',
    'fieldStyle|FieldStyle|OutlinedTextField|FilledTextField|плавающая подпись|заливка поля',
  ),
  'FormField::placeholder': form('placeholder("Иван")', 'placeholder|hintText|плейсхолдер'),
  'FormField::clear_button': form(
    'clear_button("Очистить имя")',
    'clearButton|clearButtonMode|очистка поля',
  ),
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
  'Search::toolbar_on_wide': [
    'Page::new("Документы", View::text("Договоры"))' + wideSearch,
    'searchToolbar|toolbarOnWide|поиск на панели|поиск под вкладками',
    'Input',
    'Page<String>',
  ],
  'Search::leading_action': [
    'Search::new("Поиск", "", "query".into()).leading_action("Папки", Icon::Sidebar, "folders".into()).into()',
    'searchLeadingAction|leadingAction|кнопка перед поиском|открыть папки из поиска',
    'Input,Action',
  ],
  'Search::accessory': [
    'Search::new("Поиск", "", "query".into()).accessory("Фильтры", Icon::Filter, "filters".into()).into()',
    'searchAccessory|searchTextField|кнопка поиска|фильтры поиска',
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
  'ColorPanel::new': colorPanel('', 'ColorPanel|сетка цветов|палитра'),
  'ColorPanel::opacity': colorPanel(
    '.opacity("Непрозрачность", 75, "alpha".into())',
    'непрозрачность цвета',
  ),
  'ColorPanel::mode_labels': colorPanel(
    '.mode_labels("Сетка", "Спектр", "Ползунки")',
    'названия режимов палитры',
  ),
  'ColorPanel::swatches': colorPanel('.swatches([0x0088ff, 0x34c759])', 'образцы цветов|swatches'),
  'ColorPanel::save_action': colorPanel(
    '.save_action("Сохранить цвет", "save".into())',
    'сохранить цвет',
    'Input,Action',
  ),
  color_well: [
    'View::color_well("Оттенок", None, "tint".into()).control_size(ControlSize::Small)',
    'colorWell|палитра|выбор оттенка',
    'Input',
  ],
  picker: ['View::picker(' + options + ')', 'DropdownButton|DropdownMenu|выпадающий список|выбор', 'Input'],
  section_index: [
    'View::list([View::button("Анна", "anna".into()), View::button("Борис", "boris".into())]).section_index("Имена", [("А", 0), ("Б", 1)])',
    'IndexBar|алфавитный указатель|индекс разделов',
    'Action',
  ],
  page_control: [
    'View::page_control("Слайды", 0, 6, "slide".into())',
    'UIPageControl|Page Control|индикатор страниц|точки страниц',
    'Input',
  ],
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
  content_button: [
    'View::content_button(' + label + '.leading(View::icon(Icon::Photo)), "open".into())',
    'кнопка с содержимым|custom button',
    'Action',
  ],
  content_row: control(
    '.leading(View::icon(Icon::Photo)).trailing(View::badge(2)).selected(true)',
    'строка с аватаром|custom row',
  ),
  'ControlLabel::new': control('', 'ControlLabel|содержимое кнопки'),
  'ControlLabel::leading': control('.leading(View::icon(Icon::Person))', 'leadingContent|слева от подписи'),
  'ControlLabel::trailing': control('.trailing(View::badge("99+"))', 'справа от подписи'),
  'ControlLabel::selected': control('.selected(true)', 'текущая строка'),
  'Symbol::asset': [
    'Page::new("Фото", View::text("Пусто")).toolbar([ToolbarItem::new(Placement::Primary, "Отправить", Symbol::asset("send"), "send".into())])',
    'локальная иконка|монохромный значок|asset icon',
    'Action',
    'Page<String>',
  ],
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
  'RowLabel::accessory': [
    'View::navigation_row(RowLabel::new("Альбом").value("Избранное").accessory(Icon::Star), "open".into())',
    'accessoryView|trailingIcon|значок справа|аксессуар строки',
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
  'ActionItem::swipe_tint': command(
    'symbol(Icon::Pin).swipe(SwipeEdge::Leading).swipe_tint(SwipeTint::Warning)',
    'SwipeTint|цвет действия свайпа',
  ),
  anchored_menu: anchoredMenu(preview + accessory, 'меню с превью|меню по ключу|context menu preview'),
  'MenuPanel::new': anchoredMenu('', 'MenuPanel|панель контекстного меню'),
  'MenuPanel::alignment': anchoredMenu(
    preview + '.alignment(MenuAlignment::Trailing)',
    'MenuAlignment|отдельное превью меню',
  ),
  'ActionItem::menu_style': menuStyle('.subtitle("Только здесь")', 'оформление действия'),
  'MenuAction::menu_style': [
    'View::menu("Документ", [MenuAction::new("Удалить", "delete".into()).destructive().menu_style(MenuStyle::new().section("Файл"))])',
    'оформление команды меню',
    'Action',
  ],
  'MenuStyle::new': menuStyle('', 'MenuStyle|оформление меню'),
  'MenuStyle::control_group': menuStyle('.control_group()', 'горизонтальная группа действий'),
  'MenuStyle::initially_expanded': menuStyle(
    '.submenu("Порядок").initially_expanded(true)',
    'раскрыть подменю при открытии',
  ),
  'MenuStyle::submenu': menuStyle(
    '.submenu(RowLabel::new("Порядок").symbol(Icon::Sort))',
    'подменю|submenu',
  ),
  'MenuStyle::subtitle': menuStyle('.subtitle("Только здесь")', 'описание пункта меню'),
  'MenuStyle::section': menuStyle('.section("Маршрут")', 'заголовок группы меню'),
  'MenuStyle::separator': menuStyle('.separator()', 'разделитель пунктов меню'),
  'MenuPanel::preview': anchoredMenu(preview, 'предпросмотр меню'),
  'MenuPanel::accessory': anchoredMenu(accessory, 'реакции|полоса действий'),
  edit_menu: [
    'View::edit_menu("Команды выделения", [' +
      pin +
      ', ActionItem::new("hide", "Скрыть", "hide".into())]).key("trip")',
    'EditMenu|меню правки|команды выделения',
    'Action',
  ],
  'ActionItem::quick_action': [
    pin + '.symbol(Icon::Pin).quick_action().key("trip")',
    'QuickAction|быстрое действие|значок над подписью',
    'Action',
  ],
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
  'Calendar::new': calendar('', 'CalendarView|MonthCalendar|календарь на месяц'),
  'Calendar::style': calendar('.style(CalendarStyle::Compact)', 'CompactDatePicker|компактный календарь'),
  'Calendar::first_weekday': calendar('.first_weekday(Weekday::Monday)', 'firstWeekday|первый день недели'),
  'Calendar::today': calendar('.today("2026-04-01")', 'текущая дата'),
  'Calendar::date_range': calendar('.date_range("2026-04-01", "2026-04-30")', 'диапазон календаря'),
  'Calendar::time': calendar('.time("Время", "09:41", "time".into())', 'календарь с часами'),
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
  empty_state_style: [
    'View::empty_state("Избранное", "Добавьте запись", Icon::Star, Some(("Добавить", "add".into()))).empty_state_style(EmptyStateStyle::SymbolInCircle)',
    'EmptyStateStyle|пустой экран|круглый символ',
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
  mesh_gradient: ['View::mesh_gradient(160, [0x291a63, 0x0088ff, 0xf45a97, 0xffc07a], false)', 'градиент'],
  glass_effect: glass(
    'regular().capsule().interactive(true)',
    'LiquidGlass|жидкое стекло|стекло|glassmorphism',
  ),
  'Glass::regular': glass('regular()', 'Glass|матовое стекло'),
  'Glass::clear': glass('clear()', 'Liquid Glass - Clear|прозрачное стекло'),
  'Glass::prominent': [
    'View::icon_button("Готово", Icon::Done, "done".into()).glass_effect(Glass::prominent().interactive(true))',
    'Glass Prominent|glassProminent|акцентное стекло',
    'Action',
  ],
  'Glass::interactive': glass('regular().interactive(true)', 'блик при касании'),
  'Glass::size': glass('regular().size(ControlSize::Small)', 'размер материала'),
  'Glass::active': glass('regular().size(ControlSize::Small).active(false)', 'неактивное стекло'),
  'Glass::tint': glass('regular().tint(ColorRole::Accent)', 'тонировка стекла'),
  'Glass::radius': glass('regular().radius(18)', 'радиус стекла'),
  'Glass::capsule': glass('regular().capsule()', 'стеклянная капсула'),
  'Glass::refraction': glass('clear().refraction(75)', 'преломление'),
  progress: ['View::progress("Загрузка", 3, 10)', 'ProgressView|LinearProgressIndicator|прогресс'],
  stepper: ['View::stepper("Количество", 1, 0..=10, "count".into())', 'шаговый ввод', 'Input'],
  step: [
    'View::stepper("Интервал", 10, 0..=60, "minutes".into()).step(5)',
    'stepSize|шаг значения',
    'Input',
  ],
  slider: ['View::slider("Громкость", 5, 0..=10, "volume".into())', 'ползунок', 'Input'],
  slider_ticks: [
    'View::slider("Уровень", 50, 0..=100, "level".into()).step(25).slider_ticks(true)',
    'tickMarks|steps|деления ползунка',
    'Input',
  ],
  slider_symbols: [
    'View::slider("Масштаб", 2, 0..=4, "zoom".into()).slider_symbols("−", Icon::Plus)',
    'minimumValueImage|maximumValueImage|значки ползунка',
    'Input',
  ],
  copyable_text: ['View::copyable_text("Текст", ' + copy + ')', 'копировать текст'],
  code: ['View::code("let x = 1;")', 'код'],
  copyable_code: ['View::copyable_code("let x = 1;", ' + copy + ')', 'копировать код'],
  'SidebarSplit::new': pair(
    '',
    'NavigationSplitView|ListDetailPaneScaffold|две колонки|окно с боковой панелью',
  ),
  'SidebarSplit::show_detail': pair('.show_detail(true)', 'показать детали|компактный переход'),
  'SidebarSplit::back_label': pair('.back_label("К альбомам")', 'подпись назад'),
  'SidebarSplit::sidebar_width': pair('.sidebar_width(320)', 'ширина боковой панели'),
  'SidebarSplit::windowed': pair('.windowed(true)', 'углы окна'),
  'SidebarSplit::active': pair('.active(false)', 'активность окна|controlActiveState'),
  'SidebarRow::new': sidebar('', 'SidebarRow|пункт боковой панели'),
  'SidebarRow::selected': sidebar('.selected(true)', 'активный пункт боковой панели'),
  'SidebarRow::indent_level': sidebar('.indent_level(1)', 'уровень вложенности'),
  'SidebarRow::disclosure': sidebar(
    '.disclosure("Список альбомов", false, "expand".into())',
    'раскрытие строки',
    'Action,Toggle',
  ),
  sidebar_section: [
    'View::sidebar_section("Медиатека", 4, false, "library".into(), [SidebarRow::new("Фото", "photos".into()).into()])',
    'группа боковой панели|раздел с раскрытием',
    'Toggle',
  ],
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
  card_style: [horizontalCard, 'cardStyle|стиль карточки', 'Action'],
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
  'Page::when': [
    'Page::new("Документы", View::text("Содержимое")).when(true, |page| page.overlay(View::text("Правка")))',
    'условие страницы|условное изменение страницы',
    undefined,
    'Page<String>',
  ],
  'Page::when_some': [
    'Page::new("Документы", View::text("Содержимое")).when_some(Some("Черновик"), |page, title| page.overlay(View::text(title)))',
    'условие страницы по значению|необязательное значение страницы|ifLet страницы',
    undefined,
    'Page<String>',
  ],
  'Page::modifier': [
    'Page::new("Документы", View::text("Содержимое")).modifier(|page| page.overlay(View::text("Правка")))',
    'модификатор страницы|ViewModifier страницы',
    undefined,
    'Page<String>',
  ],
  'Scene::when': [
    'Scene::from(Page::new("Документы", View::text("Содержимое"))).when(true, |scene| scene.theme(Theme::hig()))',
    'условие сцены|условное изменение сцены',
    undefined,
    'Scene<String>',
  ],
  'Scene::when_some': [
    'Scene::from(Page::new("Документы", View::text("Содержимое"))).when_some(Some(Theme::hig()), |scene, theme| scene.theme(theme))',
    'условие сцены по значению|необязательное значение сцены|ifLet сцены',
    undefined,
    'Scene<String>',
  ],
  'Scene::modifier': [
    'Scene::from(Page::new("Документы", View::text("Содержимое"))).modifier(|scene| scene.theme(Theme::hig()))',
    'модификатор сцены|ViewModifier сцены',
    undefined,
    'Scene<String>',
  ],
  'Stack::when': [
    stack + '.when(true, |stack| stack.back_label("К списку"))',
    'условие стека|условное изменение стека',
    undefined,
    'Stack<String>',
  ],
  'Stack::when_some': [
    stack + '.when_some(Some("К списку"), |stack, label| stack.back_label(label))',
    'условие стека по значению|необязательное значение стека|ifLet стека',
    undefined,
    'Stack<String>',
  ],
  'Stack::modifier': [
    stack + '.modifier(|stack| stack.back_label("К списку"))',
    'модификатор стека|ViewModifier стека',
    undefined,
    'Stack<String>',
  ],
  'Stack::back_label': [
    stack + '.back_label("К списку")',
    'backLabel|подпись назад|подпись кнопки назад',
    undefined,
    'Stack<String>',
  ],
  style: [title + '.style("subtitle")', 'css|стиль'],
  theme: [box + '.theme(Theme::material3())', 'тема'],
  'Theme::kit_colors': [box + '.theme(Theme::hig().kit_colors())', 'kitColors|iOS Kit colors|цвета макета'],
  button_style: [
    button + '.button_style(ButtonStyle::Tinted)',
    'стиль кнопки|ElevatedButton|ButtonStyle::Elevated',
  ],
  button_role: [
    'View::button("Удалить", "delete".into()).button_role(ButtonRole::Destructive).button_style(ButtonStyle::Bordered)',
    'buttonRole|ButtonRole|роль кнопки|деструктивное действие',
    'Action',
  ],
  value_label_hidden: [
    'View::stepper("Гостей 2", 2, 1..=8, "guests".into()).value_label_hidden(true)',
    'valueLabelHidden|скрыть значение|счётчик без числа',
    'Input',
  ],
  labels_hidden: [
    'View::switch("Уведомления", true, "notify".into()).labels_hidden(true)',
    'labelsHidden|showLabel|скрыть подписи|без подписи',
    'Toggle',
  ],
  control_size: [
    button + '.control_size(ControlSize::Small)',
    'controlSize|ControlSize|ExtraSmall|ExtraLarge|размер кнопки|размер сегментов|размер индикатора',
  ],
  disabled: [button + '.disabled(true)', 'блокировка|недоступно|отключить'],
  map: ['View::button("Сохранить", 1).map(|id| id.to_string())', 'события'],
  lazy_list: [
    'View::lazy_list("Строки", 56, 100, ListRange::default(), "range".into(), |i| View::text(i.to_string()).key(i))',
    'LazyColumn|LazyVStack|ListView.builder|ленивый список',
    'Input',
  ],
  anchored_list: history(
    '.follow_end()',
    'scrollPosition|maintainVisibleContentPosition|место чтения|история сообщений',
  ),
  'ListAnchor::new': history('', 'ListAnchor|якорь списка'),
  'ListAnchor::follow_end': history('.follow_end()', 'followEnd|автопрокрутка|к последней записи'),
  component: ['View::component("title", || View::text("Заголовок"))', 'компонент'],
  component_with: ['View::component_with("detail", 1, || View::text("Детали"))', 'компонент с версией'],
  select: [
    '{ let profile = State::new((String::from("Анна"), true)); View::select("online", || profile.get().1, |&online| View::text(if online { "В сети" } else { "Не в сети" })) }',
    'selector|derivedStateOf|реактивность|часть состояния|точечное обновление',
  ],
  select_with: [
    '{ let title = State::new(String::from("Открыть")); let id = State::new(String::from("first")); let revision = id.get().clone(); View::select_with("action", revision.clone(), || title.get().clone(), move |text| View::button(text.as_str(), revision)) }',
    'selectWith|селектор с ревизией|селектор с версией|ревизия селектора|внешние аргументы селектора',
  ],
  document_editor: [document, 'документ|редактор', 'Input'],
  focus_editor: [document + '.focus_editor()', 'фокус редактора'],
  read_only_editor: [document + '.read_only_editor(true)', 'только чтение'],
}

// The interaction targets the label and stable option key in this exact
// expression. Only offer it when the vendored TestApp exposes the method.
const interactions = {
  'Glass::prominent': 'app.tap("Готово")?;',
  'FormSection::new': 'app.tap("Избранное")?;',
  'FormSection::header_style': 'app.tap("Избранное")?;',
  'FormSection::supertitle': 'app.tap("Избранное")?;',
  'FormSection::subtitle': 'app.tap("Избранное")?;',
  'FormSection::header_action': 'app.tap("Изменить")?;',
  'FormSection::footer': 'app.tap("Избранное")?;',
  'BottomToolbar::new': 'app.tap("Добавить")?;',
  'Page::keyboard_bar': 'app.fill("Город", "Лима")?;',
  'Sheet::keyboard_bar': 'app.fill("Город", "Лима")?;',
  'AccessoryBar::form': 'app.tap("Готово")?;',
  'AccessoryBar::toolbar': 'app.tap("Фото")?;',
  'AccessoryBar::search': 'app.fill("Поиск", "дом")?;',
  'AccessoryBar::url': 'app.submit("Ссылка")?;',
  'AccessoryBar::find': 'app.submit("Найти")?;',
  'AccessoryBar::replacement': 'app.submit("Чем заменить")?;',
  'AccessoryBar::find_options': 'app.tap("Целые слова")?;',
  'BottomToolbar::leading': 'app.tap("Назад")?;',
  'BottomToolbar::center': 'app.fill("Поиск", "текст")?;',
  'BottomToolbar::trailing': 'app.tap("Добавить")?;',
  'Alert::new': 'app.tap("OK")?;',
  'Alert::presentation_side': 'app.tap("OK")?;',
  'Alert::action_anchor': 'app.tap("Удалить")?;',
  'Alert::field': 'app.fill("Имя", "Анна")?;',
  'Alert::confirm': 'app.tap("Сохранить")?;',
  'Alert::actions': 'app.tap("В архив")?;',
  'Alert::dismiss_label': 'app.tap("Закрыть")?;',
  'GrowingEditor::new': 'app.fill("Сообщение", "Привет")?;',
  'GrowingEditor::submit': 'app.submit("Сообщение")?;',
  'Page::bottom_bar': 'app.fill("Сообщение", "Привет")?;',
  rich_text: 'app.tap("@Аня")?;',
  'TextRun::label': 'app.tap("Профиль Анны")?;',
  content_row: 'app.tap("Поездка")?;',
  content_button: 'app.tap("Поездка")?;',
  anchored_menu: tapPin,
  edit_menu: tapPin,
  'MenuPanel::alignment': tapPin,
  'ActionItem::menu_style': tapPin,
  'MenuStyle::new': tapPin,
  'MenuStyle::control_group': tapPin,
  'MenuStyle::initially_expanded': tapPin,
  'MenuStyle::submenu': tapPin,
  'MenuStyle::subtitle': tapPin,
  'MenuStyle::section': tapPin,
  'MenuStyle::separator': tapPin,
  'MenuPanel::accessory': 'app.tap("Нравится")?;',
  search_field: 'app.fill("Фильтр", "Чай")?;',
  'Search::toolbar_on_wide': 'app.fill("Поиск", "Договор")?;',
  'Search::leading_action': 'app.tap("Папки")?;',
  'Search::accessory': 'app.tap("Фильтры")?;',
  'RowLabel::accessory': 'app.tap("Альбом")?;',
  value_label_hidden: 'app.increment("Гостей 2")?;',
  labels_hidden: 'app.set_checked("Уведомления", false)?;',
  button_role: 'app.tap("Удалить")?;',
  slider_ticks: 'app.set_slider("Уровень", 75)?;',
  slider_symbols: 'app.set_slider("Масштаб", 3)?;',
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
  'ActionItem::swipe_tint': tapPin,
  'ActionItem::menu_item': tapPin,
  'ActionItem::button': tapPin,
  'ActionItem::quick_action': tapPin,
  snackbar: 'app.tap(sloy::testing::Target::action("undo"))?;',
  refreshable: 'app.tap(sloy::testing::Target::action("refresh"))?;',
  'ActionItem::toolbar': 'app.tap(sloy::testing::Target::toolbar_action("pin"))?;',
  'ActionItem::shortcut': tapPin,
  card_style: 'app.tap("Открыть")?;',
  test_id: 'app.tap(sloy::testing::Target::id("profile.save"))?;',
  popover_anchor: 'app.tap("Правка")?;',
  button: 'app.tap("Готово")?;',
  glass_effect: 'app.tap("Готово")?;',
  toggle_button: 'app.tap("Важное")?;',
  navigation_link: 'app.tap("Настройки")?;',
  'ui::navigation_link': 'app.tap("Настройки")?;',
  field: 'app.fill("Имя", "Ирина")?;',
  submit_field: 'app.submit("Запрос")?;',
  form_field: 'app.fill("Почта", "hello@example.com")?;',
  'FormField::max_length': 'app.fill("Имя", "Анна")?;',
  'FormField::field_style': 'app.fill("Имя", "Анна")?;',
  'FormField::read_only': 'assert!(app.control("Имя")?.read_only);',
  'FormField::submit_label': 'app.submit("Имя")?;',
  toggle: 'app.set_checked("Выполнено", true)?;',
  switch: 'app.set_checked("Уведомления", false)?;',
  text_editor: 'app.fill("Описание", "Новый текст")?;',
  picker: 'app.choose("Период", "week")?;',
  'Calendar::new': 'app.set_date("Дата", "2026-04-21")?;',
  'Calendar::style': 'app.set_date("Дата", "2026-04-21")?;',
  'Calendar::first_weekday': 'app.set_date("Дата", "2026-04-21")?;',
  'Calendar::today': 'app.set_date("Дата", "2026-04-21")?;',
  'Calendar::date_range': 'app.set_date("Дата", "2026-04-21")?;',
  'Calendar::time': 'app.set_date("Время", "09:45")?;',
  date_picker: 'app.set_date("Дата", "2027-01-02")?;',
  time_picker: 'app.set_date("Начало", "09:45")?;',
  date_input: 'app.set_date("Начало", "2027-01-01T10:30")?;',
  color_picker: 'app.set_color("Цвет", 0xaf52de)?;',
  'ColorPanel::new': 'app.set_color("Цвета", 0x0088ff)?;',
  'ColorPanel::opacity': 'app.set_slider("Непрозрачность", 50)?;',
  'ColorPanel::mode_labels': 'app.set_color("Цвета", 0x0088ff)?;',
  'ColorPanel::swatches': 'app.set_color("Цвета", 0x0088ff)?;',
  'ColorPanel::save_action': 'app.tap("Сохранить цвет")?;',
  color_well: 'app.set_color("Оттенок", 0x0088ff)?;',
  page_control: 'app.set_slider("Слайды", 2)?;',
  section_index: 'app.tap("Борис")?;',
  segmented: 'app.choose("Период", "week")?;',
  radio_group: 'app.choose("Доставка", "courier")?;',
  icon_button: 'app.tap("Поделиться")?;',
  toggle_icon_button: 'app.tap("Избранное")?;',
  filter_chips: 'app.set_checked("Горячее", true)?;',
  empty_state: 'app.tap("Добавить")?;',
  empty_state_style: 'app.tap("Добавить")?;',
  notice: 'app.tap("Повторить")?;',
  destination: 'app.tap("Профиль")?;',
  'SidebarSplit::new': 'app.tap("Альбомы")?;',
  'SidebarSplit::show_detail': 'app.tap("Закрыть")?;',
  'SidebarSplit::back_label': 'app.tap("Альбомы")?;',
  'SidebarSplit::sidebar_width': 'app.tap("Альбомы")?;',
  'SidebarSplit::windowed': 'app.tap("Альбомы")?;',
  'SidebarSplit::active': 'app.tap("Альбомы")?;',
  'SidebarRow::new': 'app.tap("Альбомы")?;',
  'SidebarRow::selected': 'app.tap("Альбомы")?;',
  'SidebarRow::indent_level': 'app.tap("Альбомы")?;',
  'SidebarRow::disclosure': 'app.set_checked("Список альбомов", true)?;',
  sidebar_section: 'app.set_checked("Медиатека", true)?;',
  'Page::sidebar_style': 'app.tap("Входящие")?;',
  'ToolbarItem::text': 'app.tap("Править")?;',
  'Page::toolbar': 'app.tap("Добавить")?;',
  disclosure: 'app.set_checked("Подробнее", true)?;',
  disabled: 'assert!(!app.control("Готово")?.enabled);',
}

// Profiles are determined from the installed declarations, including when
// invoked from a newer SDK next to an older generated project.
const replacements = {
  glass_effect: 'surface',
  rich_text: 'text',
  content_button: 'button',
  content_row: 'button',
  'GrowingEditor::new': 'text_editor',
  action_row: 'button',
  navigation_row: 'navigation_link',
  switch_row: 'switch',
  check_row: 'toggle',
  info_row: 'labeled',
  radio_group: 'picker',
  segmented: 'picker',
  page_control: 'slider',
  icon_button: 'button',
  toggle_icon_button: 'toggle_button',
  form_field: 'field',
  'FormField::field_style': 'field',
  document_editor: 'text_editor',
  destination: 'navigation_link',
  activity_indicator: 'progress',
  notice: 'text',
  label: 'text',
  date_picker: 'field',
  time_picker: 'field',
  avatar_image: 'image',
  'FormSection::new': 'section',
  'FormSection::footer': 'section',
  'FormSection::header_action': 'section',
}

// Exact names from the inspected Assets. Keep these in the agent, outside
// the application bundle. A symbol only participates if its Rust declaration
// exists in this project's selected profile.
const apple = {
  button: ['UIButton', 'Button - Content Area'],
  switch: ['UISwitch', 'Toggle - Switch'],
  segmented: ['UISegmentedControl', 'Segmented Control'],
  slider: ['UISlider', 'Sliders'],
  stepper: ['UIStepper', 'Stepper'],
  'Calendar::new': ['UICalendarView', 'Date and time - Pickers'],
  date_picker: ['UIDatePicker', 'Date and time - Collapsed'],
  color_well: ['UIColorWell', 'Picker Button'],
  'ColorPanel::new': ['UIColorPickerViewController', 'Color Picker - iPhone', 'Color Picker - iPad'],
  picker: [null, 'Popup Button'],
  form_field: ['UITextField', 'Text Field', 'Text Field · List'],
  search_field: ['UISearchBar', 'Sidebar Search Field'],
  progress: ['UIProgressView', 'Progress Bar - Determinate Linear'],
  activity_indicator: ['UIActivityIndicatorView', 'Progress Bar - Indeterminate Circular ("Spinner")'],
  page_control: ['UIPageControl', 'Page Control'],
  section_index: [null, 'Index Bar'],
  section: [null, 'Section Title · List'],
  'FormSection::header_action': [null, 'Header'],
  'FormSection::footer': [null, 'Grouped Table Footer'],
  info_row: ['UITableViewCell', 'Row'],
  action_row: [null, 'Row - Button'],
  'SidebarSplit::new': ['UISplitViewController', 'Window with Sidebar'],
  'SidebarSplit::active': [null, 'BG'],
  'SidebarRow::new': [null, 'Sidebar Row'],
  'Page::sidebar_style': [null, 'Sidebar'],
  'Page::scroll_edge_effect': [null, 'Scroll Edge Effect - Soft', 'Scroll Edge Effect - Hard'],
  sidebar_section: [null, 'Section Header'],
  swipe_actions: ['UISwipeActionsConfiguration', 'Row with Swipe Actions'],
  menu: ['UIMenu', 'Menu'],
  edit_menu: ['UIEditMenuInteraction', 'Edit Menu'],
  'ActionItem::menu_item': ['UIAction', 'Menu Items', 'Menu Items - iPad'],
  'ActionItem::quick_action': [null, 'Quick Action'],
  'MenuStyle::submenu': [null, 'Menu Items - Submenus', 'Menu Items - Submenus - iPad'],
  'MenuStyle::separator': [null, 'Separator', 'Separator - iPad'],
  'MenuStyle::section': [null, 'Section Title'],
  context_menu: ['UIContextMenuInteraction', 'Context Menu'],
  'Alert::new': ['UIAlertController', 'Alert'],
  'Alert::actions': ['UIAlertController.Style.actionSheet', 'Action Sheet'],
  'Sheet::popover': ['UIPopoverPresentationController', 'Popovers (iPad Only)'],
  'Sheet::presentation_detent': [
    'UISheetPresentationController',
    'Sheet - iPhone',
    'Sheet - iPad',
    'Grabber',
  ],
  'Sheet::presentation_side': [
    null,
    'iPhone Duo/Sheets/Inner - Portrait',
    'iPhone Duo/Sheets/Outer - Portrait',
    'iPhone Duo/Sheets/Inner - Landscape',
    'iPhone Duo/Sheets/Outer - Landscape',
    'iPhone Duo/Sheets/Inner - Portrait - Folded',
    'iPhone Duo/Sheets/Inner - Landscape - Folded',
  ],
  'ActionItem::toolbar': ['UIBarButtonItem', 'Toolbar - Top - iPhone', 'Toolbar - Top - iPhone Duo'],
  'Page::toolbar': [null, 'Toolbar - Top - iPad'],
  'BottomToolbar::new': ['UIToolbar', 'Toolbar - Bottom - iPhone', 'Toolbar - Bottom - iPad'],
  'AccessoryBar::toolbar': ['UIResponder.inputAccessoryView', 'Accessory Bar - iPhone/Toolbar'],
  'AccessoryBar::search': [null, 'Accessory Bar - iPhone/Search'],
  'AccessoryBar::url': [null, 'Accessory Bar - iPhone/URL'],
  'AccessoryBar::find': ['UIFindInteraction', 'Accessory Bar - iPhone/Find'],
  'AccessoryBar::replacement': [null, 'Accessory Bar - iPhone/Find and Replace'],
  'AccessoryBar::form': [null, 'Accessory Bar - iPhone/Web Form'],
  'Tabs::new': ['UITabBar', 'Tab Bar - iPhone', 'Tab Bar - iPhone Duo'],
  'Tabs::top_bar_on_wide': [null, 'Tab Bar - iPad'],
  empty_state_style: ['UIContentUnavailableConfiguration', 'Empty States'],
  'Glass::regular': [
    'UIGlassEffect',
    'Liquid Glass - Regular - Medium',
    'Liquid Glass - Regular - Small',
    'Liquid Glass - Regular - Large',
  ],
  'Glass::clear': [null, 'Liquid Glass - Clear'],
  glass_effect: [null, 'Button - Liquid Glass - Text'],
  'Glass::prominent': [null, 'Button - Liquid Glass - Symbol'],
}

// Published Material component names, not aliases for Rust diagnostics.
// Keep variants distinct: a range slider and an input chip, for example,
// cannot be expressed by the single-value slider and filter chips.
const material = [
  ['Button', 'button'],
  ['Button - outline', 'button_style', { variant: 'ButtonStyle::Bordered' }],
  ['Button - elevated', 'button_style', { variant: 'ButtonStyle::Elevated' }],
  ['Button - text', 'button_style', { variant: 'ButtonStyle::Plain' }],
  ['Button - tonal', 'button_style', { variant: 'ButtonStyle::Tinted' }],
  ['Toggle button', 'toggle_button'],
  ['Toggle button - outline', 'toggle_button', { variant: 'ButtonStyle::Bordered' }],
  ['Toggle button - elevated', 'toggle_button', { variant: 'ButtonStyle::Elevated' }],
  ['Icon button - standard', 'icon_button'],
  ['Icon button - outline', 'icon_button', { variant: 'ButtonStyle::Bordered' }],
  ['Icon button togglable - outline', 'toggle_icon_button', { variant: 'ButtonStyle::Bordered' }],
  ['Switch', 'switch'],
  ['Checkboxes', 'toggle'],
  ['Segmented button', 'segmented'],
  ['Standard slider', 'slider'],
  ['Text field', 'form_field'],
  ['Search bar', 'search_field'],
  ['Linear-determinate progress indicator', 'progress'],
  ['List', 'list'],
  ['List item', 'info_row'],
  ['Building Blocks / Section header', 'section'],
  ['Building blocks/Leading element', 'ControlLabel::leading'],
  ['Building blocks/Trailing element', 'ControlLabel::trailing'],
  ['Horizontal/Full-width', 'divider'],
  ['Stacked card', 'card'],
  [
    'Horizontal card',
    'card',
    {
      recipe: 'card_style',
      requires: ['View::row', 'View::column', 'View::button', 'View::card_style', 'CardStyle::Elevated'],
    },
  ],
  ['Chip groups', 'filter_chips'],
  ['Filter chip', 'filter_chips'],
  ['Badges', 'badge'],
  ['Menu', 'menu'],
  ['Menu item', 'ActionItem::menu_item'],
  ['Basic dialog', 'Alert::new'],
  ['Bottom sheet', 'Sheet::presentation_detent'],
  ['Snackbar', 'snackbar'],
  ['Toolbar', 'BottomToolbar::new'],
  ['App bar', 'Page::toolbar'],
  [
    'Bottom app bar',
    'BottomToolbar::new',
    {
      requires: ['Page::bottom_bar'],
      example:
        'Page::new("Документ", View::text("Текст")).bottom_bar(BottomToolbar::new("Просмотр").' +
        bottomCommands +
        ')',
      exampleType: 'Page<String>',
    },
  ],
  ['Tabs', 'Tabs::new'],
  ['Navigation Bar: Vertical items', 'Tabs::new'],
  ['Navigation Bar: Horizontal items', 'Tabs::new'],
  ['Navigation Rail', 'Tabs::new'],
  [
    'Navigation Drawer',
    'SidebarSplit::new',
    {
      requires: [
        'View::column',
        'Page::sidebar_style',
        'SidebarStyle::Standard',
        'SidebarRow::new',
        'SidebarRow::selected',
      ],
      example:
        'SidebarSplit::new(Page::new("Медиатека", View::column([' +
        'SidebarRow::new("Фото", "photos".into()).selected(true).into(), ' +
        'SidebarRow::new("Альбомы", "albums".into()).into()])).sidebar_style(SidebarStyle::Standard), ' +
        'Page::new("Фото", View::text("Нет снимков")), "back".into())',
    },
  ],
  ['Building Blocks/Navigation bars/Vertical nav item', 'Tab::new'],
  ['Building Blocks/Navigation bars/Horizontal nav item', 'Tab::new'],
]

function materialAsset(query) {
  const raw = query.trim().toLowerCase().replace(/\s+/gu, ' ')
  const path = raw.replace(/^figma[./: ]+/u, '')
  const asset = path.replace(/^(?:material ?3(?: design kit)?|m3)[./: ]+/u, '')
  const match = material.find(([component]) => component.toLowerCase() === asset)
  if (!match) return
  const [component, name, options] = match
  // Keep existing unqualified Apple matches (Text Field and Menu) and
  // ordinary Sloy method names. A library qualifier always wins.
  if (asset === path && apple[name]?.slice(1).some(n => n.toLowerCase() === asset)) return
  if (asset === raw && (name === raw || asset === 'toolbar')) return
  return { name, ...options, design: { library: 'Material 3 Design Kit', components: [component] } }
}

const styleOwners = {
  liststyle: 'list_style',
  cardstyle: 'card_style',
  buttonstyle: 'button_style',
  controlsize: 'control_size',
  fieldstyle: 'FormField::field_style',
}
// Framework aliases describe a particular style, not a Figma component.
const styleAliases = {
  elevatedbutton: 'ButtonStyle::Elevated',
  outlinedbutton: 'ButtonStyle::Bordered',
  textbutton: 'ButtonStyle::Plain',
  filledbutton: 'ButtonStyle::Prominent',
  filledtextfield: 'FieldStyle::Filled',
  outlinedtextfield: 'FieldStyle::Outlined',
}
function styleVariant(query) {
  let variant = query.trim().replace(/^(?:sloy::)?(?:prelude::)?/i, '')
  const alias = variant.replace(/^(?:flutter|compose|jetpack compose)(?:[.:]+|\s+)/iu, '').toLowerCase()
  if (Object.hasOwn(styleAliases, alias)) variant = styleAliases[alias]
  if (/^(?:InsetGrouped|FullWidth)$/i.test(variant)) variant = 'ListStyle::' + variant
  if (/^Extra(?:Small|Large)$/i.test(variant)) variant = 'ControlSize::' + variant
  const match = /^(\w+)::\w+$/.exec(variant)
  if (!match || !Object.hasOwn(styleOwners, match[1].toLowerCase())) return
  return { name: styleOwners[match[1].toLowerCase()], variant }
}

function designFor(name) {
  if (!Object.hasOwn(apple, name)) return
  const [uikit, ...components] = apple[name]
  return { library: 'iOS and iPadOS 27', components, ...(uikit && { uikit }) }
}

function normalize(text) {
  const qualified = text
    .toLowerCase()
    .trim()
    .replace(/^sloy::/, '')
  const namespace = qualified.startsWith('ui::') ? 'ui:' : ''
  const bare = namespace ? qualified.slice(4) : qualified
  return (
    namespace +
    bare
      .replace(/^(?:swiftui|uikit|flutter|compose|jetpack compose|sloy)(?:[.:]+|\s+)/u, '')
      .replace(/^(?:figma[./: ]+)?ios and ipados 27[./: ]+/u, 'figma.')
      .replace(/^(?:prelude::)?view[.:]+/, '')
      .replace(/ё/g, 'е')
      .replace(/[\s._:()"/-]+/gu, '')
  )
}
const uiMacros = new Set(['vstack!', 'hstack!', 'zstack!', 'children!', 'navigation_stack!'])
// SwiftUI alias keys whose legacy Rust equivalent otherwise sorts first.
const leadingSymbols = new Map([
  ['navigationlink', ['ui::navigation_link']],
  ['navigationstack', ['navigation_stack!']],
  ['navigationtitle', ['View::navigation_title', 'Page::navigation_title']],
  ['sheetispresented', ['Page::sheet_if', 'Scene::sheet_if', 'Stack::sheet_if']],
  ['sheetitem', ['Page::sheet_item', 'Scene::sheet_item', 'Stack::sheet_item']],
])
function rank(name, aliases, term) {
  const id = normalize(name)
  const requested = uiMacros.has(name) && term.startsWith('ui:') ? term.slice(3) : term
  if (id === requested) return 0
  const tags = aliases.split('|').filter(Boolean).map(normalize)
  if (tags.includes(requested)) return 1
  if (id.startsWith(requested)) return 2
  if (tags.some(tag => tag.startsWith(requested))) return 3
  if (id.includes(requested) || tags.some(tag => tag.includes(requested))) return 4
  return Infinity
}
function members(root, profile, kind, application = false, request) {
  const result = new Map()
  const declarations = scan(root, profile)
  const methods = new Set(declarations.map(d => d.symbol))
  const hasToolbar = methods.has('Page::toolbar') && methods.has('ToolbarItem::new')
  const hasWideSearch =
    methods.has('Page::searchable') && methods.has('Search::new') && methods.has('Search::toolbar_on_wide')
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
    if ((name === 'Binding' || name === 'State::binding') && !methods.has('ui::text_field')) continue
    const selected = request?.name === name ? request : undefined
    if (selected?.requires?.some(symbol => !methods.has(symbol))) continue
    if (name === 'button_style' && !methods.has('View::button')) continue
    if (name === 'FormField::field_style' && !methods.has('FormField::new')) continue
    if (name === 'Page::toolbar' && !hasToolbar) continue
    if (name === 'Search::toolbar_on_wide' && !hasWideSearch) continue
    const recipe = selected?.recipe ?? name
    const [base, aliases = '', baseEvents, baseType] = Object.hasOwn(entries, recipe) ? entries[recipe] : []
    const exampleType = selected?.exampleType ?? baseType
    let example = selected?.example ?? base
    if (name === 'Binding') example = bindingExample(methods.has('bindings!'))
    if (name === 'navigation_stack!') example = navigationStack(methods.has('View::navigation_title'))
    let events = name === 'button_style' ? 'Action' : baseEvents
    // Moving the search field requires a toolbar with an actual command.
    const ipadToolbar = name === 'Page::toolbar' && !selected?.design
    if ((ipadToolbar || name === 'Search::toolbar_on_wide') && hasToolbar && hasWideSearch) {
      example = toolbarPage + wideSearch
      events = 'Action,Input'
    } else if (name === 'Search::toolbar_on_wide') {
      example += ' /* В этом профиле нет панели команд. Поиск остаётся над содержимым. */'
    }
    if (selected?.variant) {
      const requested = selected.variant.toLowerCase()
      const variant = declarations.find(d => d.symbol.toLowerCase() === requested)?.symbol
      if (!variant || !example) continue
      const owner = variant.split('::')[0]
      if (styleOwners[owner.toLowerCase()] === name) {
        example = example.replace(new RegExp(owner + '::\\w+'), variant)
      } else {
        if (!methods.has('View::button_style')) continue
        example += '.button_style(' + variant + ')'
      }
    }
    // An alternative in a compact profile is a different control. It
    // must not inherit the requested asset or advertise the other kit.
    const design = request?.design ? selected?.design : designFor(name)
    const control = recipe === 'button_style' ? 'button' : recipe
    const test = application && Object.hasOwn(interactions, control) && interactions[control]
    const method = test && 'testing::TestApp::' + /app\.(\w+)\(/.exec(test)[1]
    const target = test && /Target::\w+/.exec(test)?.[0]
    result.set(name, {
      aliases: design
        ? [aliases, design.uikit, ...design.components, ...design.components.map(n => 'Figma.' + n)].join(
            '|',
          )
        : aliases,
      item: {
        ...item,
        kind: type,
        ...(design && { design }),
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
      /^no (method|variant, associated function, or constant|variant or associated item|function or associated item) named \x60(\w+)\x60 found for (?:enum|struct|type) \x60(?:sloy::)?(\w+)(?:<[^\x60]*>)?\x60/.exec(
        issue.message,
      )
    if (!match) continue
    const type = match[1] === 'method' ? 'modifier' : 'view'
    const term = normalize(match[2])
    const style = styleVariant(match[2])
    available ??= members(root, profile)
    all ??= profile === 'full' ? available : members(root, 'full')
    // Keep a constructor diagnostic on the original receiver while using
    // the same styled expression as the corresponding modifier lookup.
    const member =
      style && type === 'view'
        ? { button_style: 'button', 'FormField::field_style': 'form_field' }[style.name]
        : style?.name
    const hits = [...all].filter(
      ([name, { aliases, item }]) =>
        item.kind === type &&
        item.symbol.startsWith(match[3] + '::') &&
        (style ? name === member : rank(name, aliases, term) <= 1),
    )
    if (hits.length !== 1) continue
    const [name, { item }] = hits[0]
    const candidate = available.get(name) ?? available.get(replacements[name])
    if (!candidate || !candidate.item.example) continue
    const { symbol, file, line } = candidate.item
    const example = style
      ? members(root, profile, undefined, false, style).get(style.name)?.item.example
      : candidate.item.example
    if (!example) continue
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

export function lookupUi({
  root,
  profile = 'full',
  query = '',
  kind,
  limit,
  offset = 0,
  application = true,
}) {
  if (!Number.isSafeInteger(offset) || offset < 0)
    throw new RangeError('offset должен быть целым числом от 0')
  const request = query && (materialAsset(query) ?? styleVariant(query))
  const index = (profile, tests = false) => members(root, profile, kind, tests, request)
  const available = index(profile, application && !!query)
  if (!query) {
    if (offset) throw new RangeError('offset доступен только с поисковым запросом')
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
  const exactRaw = query
    .trim()
    .toLowerCase()
    .replace(/^sloy::/, '')
    .replace(/^(?:prelude::)?/, '')
  const leading = exactRaw.includes('::') || exactRaw.endsWith('!') ? undefined : leadingSymbols.get(term)
  const byRank = (a, b) => {
    if (leading) {
      const indexA = leading.indexOf(a.item.symbol)
      const indexB = leading.indexOf(b.item.symbol)
      if (indexA >= 0 !== indexB >= 0) return indexA >= 0 ? -1 : 1
      if (indexA >= 0 && indexA !== indexB) return indexA - indexB
    }
    return a.score - b.score || a.item.symbol.localeCompare(b.item.symbol, 'en')
  }
  // The native toolbar alias names a page command. Stack can build a
  // Page toolbar without ActionItem. Neither is a search placement hint.
  let exact = request?.name
  if (term === 'toolbar' && kind !== 'view')
    exact = available.has('ActionItem::toolbar') ? 'ActionItem::toolbar' : 'Page::toolbar'
  const scoreFor = (name, aliases) => (exact ? (name === exact ? 0 : Infinity) : rank(name, aliases, term))
  const matches = []
  for (const [name, { aliases, item }] of available) {
    const score = scoreFor(name, aliases)
    if (Number.isFinite(score)) matches.push({ score, item })
  }
  matches.sort(byRank)
  result.total = matches.length
  result.items = matches.slice(offset, offset + (limit ?? 8)).map(match => match.item)
  if (profile !== 'full' && (!matches.length || matches[0].score > 1)) {
    const missing = [...index('full')]
      .filter(([name, { aliases }]) => !available.has(name) && scoreFor(name, aliases) <= 1)
      .map(([name, { aliases, item }]) => ({ name, score: scoreFor(name, aliases), item }))
      .sort(byRank)[0]
    if (missing) {
      const { name, item } = missing
      const profiles = ['full']
      for (const compact of ['stack', 'stack-images'])
        if (profile !== compact && index(compact).has(name)) profiles.push(compact)
      result.unavailable = { symbol: item.symbol, profiles }
      const fallback = available.get(replacements[name])
      if (fallback) result.alternative = fallback.item
    }
  }
  return result
}
