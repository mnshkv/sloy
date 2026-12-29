# Компоненты Sloy 0.2

В приложении выполните `node agent.mjs ui --json`, а в SDK или исходниках фреймворка — `node scripts/sloy.mjs agent ui --json`. Список строится по локальному Rust API с учётом профиля проекта. Запрос `node agent.mjs ui HStack --json` найдёт `View::row`. Для поиска по назначению подходят запросы `карточка` и `цвет текста`. Уточните область через `--kind view` или `--kind modifier`.

## События

`View<M>` описывает интерфейс. Тип `M` задаёт допустимые действия. События `UiEvent<M>` принимает `Application::update` или `UiApp::handle`. Из поля ввода приходит строка, из переключателя приходит логическое значение. Модель проверяет полученные данные и возвращает актуальное состояние через `view` или `body`.

| Компонент | Вызов Rust | Результат |
| --- | --- | --- |
| PageControl | `View::page_control(label, index, pages, on)` | `Input(on, index)` с индексом от нуля в виде строки. Касание, клавиатура и RTL. Полный профиль |
| Segmented | `View::segmented(label, value, options, on)` | `Input(on, key)`. В группе работают стрелки, Home и End |
| RadioGroup | `View::radio_group(label, value, options, on)` | `Input(on, key)`. Один вариант из нескольких с пояснениями и недоступными пунктами. Полный профиль |
| FilterChips | `View::filter_chips(label, items)` | `Toggle(on, bool)` при выборе или снятии. Для каждой кнопки задайте `FilterChip::new(id, label, selected, on)` с уникальным непустым ключом |
| Picker | `View::picker(label, value, options, on)` | `Input(on, key)` из системного списка |
| Toggle | `View::toggle(label, checked, on)` | `Toggle(on, bool)` от флажка |
| Switch | `View::switch(label, checked, on)` | `Toggle(on, bool)` от переключателя |
| Field | `View::submit_field(label, value, edit, submit)` | `Input(edit, text)` и `Action(submit)` по Enter. Для ввода без подтверждения есть `field` |
| SearchField | `View::search_field(label, query, edit).on_submit(find)` | Встроенный поиск с очисткой и отдельной командой по Enter. Все профили Alpha 5 |
| FormField | `FormField::new(label, value, edit).clear_button("Очистить имя").submit(save).into()` | Поле с постоянной подписью, настройкой клавиатуры и ошибкой. Полный профиль |
| DatePicker | `View::date_picker(label, value, on).date_range(min, max)` | `Input(on, "YYYY-MM-DD")`. Дата календаря без пересчёта в UTC |
| TimePicker | `View::time_picker(label, value, on)` | Локальное время в `Input(on, "HH:MM")`. Для даты и времени вместе используйте `date_input(DateMode::DatetimeLocal, …)` |
| TextEditor | `View::text_editor(label, value, edit)` | `Input(edit, text)` с переносами строк |
| DocumentEditor | `View::document_editor(collection, label, &doc, edit)` | `Input(edit, patch)`. Передайте изменение в `Document::apply` или `apply_stored` |
| ColorPicker | `View::color_picker(label, 0x0088ff, on)` | `Input(on, "#0088ff")` при выборе цвета или полном вводе HEX |
| Slider | `View::slider(label, n, 0..=10, on)` | `Input(on, text)`. Преобразуйте текст в `i32` |
| Stepper | `View::stepper(label, n, 0..=10, on)` | `Input(on, text)` со следующим допустимым значением |
| Button | `View::button(label, on)` | `Action(on)`. Вариант меняется через `.button_style(ButtonStyle::Prominent)` |
| ToggleButton | `View::toggle_button(label, pressed, on)` | `Action(on)`. Храните состояние в модели и оставляйте подпись постоянной. В обычном и компактном веб-слоях кнопка передаёт `aria-pressed` |
| Icon | `View::icon(Icon::Star)` | Декоративный символ рядом с подписью. Полный профиль |
| IconButton | `View::icon_button(label, Icon::Share, on)` | `Action(on)`. Укажите доступное название. Полный профиль |
| ToggleIconButton | `View::toggle_icon_button(label, Icon::Star, pressed, on)` | `Action(on)`. Состояние нажатия задаёт модель. Полный профиль |
| Menu | `View::menu(label, [MenuAction::new(title, on)])` | `Action(on)` от выбранной команды. Можно задать значок, выделение и недоступность |
| Alert | `scene.alert(Alert::new(id, title, message, cancel).confirm(label, on))` | При закрытии приходит действие отмены. Для удаления используйте `.destructive(label, on)` |
| Theme | `view.theme("hig")` | Меняет оформление группы вместе с дочерними элементами |
| Label | `View::label(text, Icon::Star)` | Значок с подписью |
| Image | `View::image(source, alt, height, ImageFit::Cover)` | Зарезервированная рамка, отложенная загрузка, текст при ошибке. `ImageFit::Contain` показывает изображение целиком |
| Avatar | `View::avatar(name, size)` и `View::avatar_image(name, source, size)` | Инициалы по имени и последнему слову. Фотография заменяет их после загрузки |
| EmptyState | `View::empty_state(title, detail, symbol, action)` | Внутри списка показывает компактное сообщение. Для целой страницы используйте `.empty_state_style(EmptyStateStyle::LargeSymbol)`, `SymbolInCircle` или `TitleAndSubtitle`. Тогда кнопка остаётся у нижнего края и прокручивается вместе с длинным текстом. Цвет задаёт `ColorRole::Accent` |
| Notice | `View::notice(text, symbol, action)` | Сообщение с ролью `status` и необязательной кнопкой, например для повтора запроса |
| MeshGradient | `View::mesh_gradient(height, colors, animated)` | Декоративный фон из четырёх цветов. Движение включается в [настройках сборки](PLATFORM.md#анимация-градиента) |
| Glass | `.glass_effect(Glass::regular().capsule().interactive(true))` | [Жидкое стекло](PLATFORM.md#жидкое-стекло) под обычным элементом. На фото и градиентах доступно преломление с `--shaders`. Передайте `None` для отключения |
| Badge | `View::badge(n)` | Небольшой счётчик. У вкладок есть `tab.badge(n)` |
| ActivityIndicator | `View::activity_indicator(label)` | Индикатор ожидания с доступным названием и учётом сокращения движения |
| Progress | `View::progress(label, n, total)` | Значение от нуля до `total`. Нулевой предел включает неопределённый прогресс |
| Labeled | `View::labeled(label, value)` | Подпись и значение в одной строке |
| Disclosure | `View::disclosure(title, open, on, children)` | `Toggle(on, bool)`. Скрытые элементы остаются смонтированы и исключаются из фокуса |
| LazyList | `View::lazy_list(title, 56, count, range, on, build)` | В Rust создаются строки запрошенного диапазона и отдельно строка с фокусом |
| MeasuredList | `View::lazy_list(title, RowHeight::estimated(72), count, range, on, build)` | Высота строк уточняется после переноса текста, раскрытия или изменения ширины |
| Windowed | `View::windowed_list(title, 56, rows)` | DOM содержит видимый диапазон, соседние строки и строку с фокусом |
| CopyableText | `View::copyable_text(text, [copy, done, selected])` | Обычный текст с переносами. При запрете записи в буфер выделяет содержимое для ручного копирования |
| Code | `View::code(text)` или `View::copyable_code(text, [copy, done, selected])` | Выделяемый текст с переносами. Во втором варианте у кнопки копирования три подписи для разных состояний |
| Motion | `view.transition(Transition::Slide, value)` | Мягкое появление при изменении значения. Также доступны `Fade` и `Scale` |
| Destination | `View::destination(title, detail, symbol, selected, on)` | `Action(on)`. На широком экране отмечает выбранную строку |
| NavigationLink | `View::navigation_link(title, selected, on)` | `Action(on)` для перехода без подписи и значка |
| Tabs | `Tabs::new(selected, items, content)` | `Action(on)` от одной из видимых вкладок. Внутри можно разместить `Page` или `Stack` |
| Modal | `scene.sheet(Sheet::new(id, title, body, cancel, confirm))` | Действия подтверждения и отмены, отдельные события полей формы |
| Sheet – iPhone, iPad, Duo | `sheet.presentation_detent(SheetDetent::Medium)` | Доступны `Medium` и `Large`. Для высоты по содержимому передайте `None` |
| Вложенная форма | `parent.sheet(child)` | Действия получает верхняя форма. При возврате сохраните `id` родителя |

`options` содержит пары `(key, label)`. Ключи должны быть уникальными. С шагом по умолчанию у ползунка и счётчика доступны обе границы целочисленного диапазона. Значение из DOM проверяйте в Rust, даже когда браузер ограничивает ввод. `windowed_list` подходит для фиксированной высоты строки в CSS-пикселях. Для многострочных подписей используйте `View::section`.

### Ползунок и счётчик с общим шагом

Во всех профилях Alpha 5 модификатор `.step(n)` задаёт шаг от нижней границы. Элементы можно связать с одним числом в модели.

```rust
use sloy::View;

fn interval(minutes: i32) -> View<&'static str> {
    View::adaptive_stack(480, [
        View::slider("Интервал", minutes, 0..=60, "minutes").step(5),
        View::stepper("Минуты", minutes, 0..=60, "minutes").step(5),
    ])
}
```

Для `0..=10` и шага 3 доступны 0, 3, 6 и 9. Интерфейс показывает ближайшее значение, при равном расстоянии выбирает большее. Отрисовка не меняет модель. При единственном допустимом значении управление отключается. Шаг по умолчанию равен 1, вызов `.step(0)` восстанавливает его. Оба элемента отправляют десятичную строку через `UiEvent::Input`.

`Sheet::presentation_detent` задаёт исходную высоту шторки. Модель может менять её с тем же `id`, сохраняя поле, фокус и выделение текста. При появлении клавиатуры форма укладывается в доступное место. Свайп за заголовок вызывает штатную отмену с учётом `interactive_dismiss_disabled` и `confirm_discard`.

В HIG шторка с заданной высотой на внешнем дисплее Duo ставит команды у края окна, на внутреннем дисплее переносит их к заголовку. На широком экране iPad форма открывается по центру. Для действия из одной из двух панелей на раскрытом Duo укажите `presentation_side(WindowSide::Left)` или `Right`. Стороны физические и сохраняются при смене направления текста. Если браузер уже выделил приложению одну половину, шторка остаётся внутри неё. Без явного выбора в общем окне используется центр.

`Scene::sheet` заменяет корневую форму. `Sheet::sheet` открывает форму поверх текущей. Для возврата уберите дочернюю форму из модели, сохранив родителя и его данные. `TestApp`, Back и Escape учитывают верхнюю форму и диалог поверх неё.

```rust
use sloy::prelude::*;

fn edit_profile(picking: bool) -> Sheet<String> {
    let editor = Sheet::new("profile", "Профиль",
        View::button("Выбрать город", "choose".into()), "cancel".into(), "save".into())
        .presentation_detent(SheetDetent::Large)
        .subtitle("Личные данные")
        .labels("Отменить правки", "Сохранить")
        .symbols(Icon::Close, Icon::Done)
        .accessory("Справка", Icon::Document, "help".into());
    if picking {
        editor.sheet(Sheet::new("city", "Город", View::text("Москва"),
            "back".into(), "apply".into()).presentation_detent(SheetDetent::Medium))
    } else {
        editor
    }
}
```

`navigation` и `accessory` отправляют отдельные действия без отправки формы. `confirmation_prominent(false)` задаёт нейтральное оформление основной кнопки со значком. У опасной команды остаётся видимая текстовая подпись. Для голосового управления указывайте осмысленные локализованные `labels` даже при использовании значков.

`View::page_control("Фото", index, count, "select")` связывает индикатор с моделью. В обработчике `UiEvent::Input("select", value)` разберите `value.parse::<u16>()`, проверьте границы и обновите индекс вместе с содержимым. При пустой коллекции индикатор скрыт, для одной страницы он недоступен. Большие коллекции показывают до девяти точек. В тесте `app.set_slider("Фото", 2)?` выбирает третью страницу. В компактном профиле доступен `View::slider`.

`FormField::clear_button` принимает локализованное имя действия. Очистка заполненного поля кнопкой или клавишей Escape отправляет один `Input(edit, "")` и сохраняет фокус. Пустое имя отключает кнопку. Поля только для чтения, отключённые поля и незавершённый ввод с IME защищены от очистки. Значения и ошибки по-прежнему определяет модель.

При обновлении с Alpha 4 вызовы `View::slider` и `View::stepper` сохраняются. Если вы создавали варианты `View::Slider` и `View::Stepper` вручную, добавьте `step: 1`. В шаблонах сопоставления можно опустить новые поля через `..`. Для `FormField` используйте `FormField::new`, чтобы получить значения новых настроек по умолчанию.

### Строки настроек

В полном профиле Alpha 5 одна строка отвечает за одно действие. В `View::info_row` можно показать версию или статус. Кнопка `View::action_row` и переход `View::navigation_row` передают `UiEvent::Action`. Переход отмечен стрелкой, а маршрут выбирает модель. В `View::switch_row` нажатие по заголовку или пояснению переключает тот же системный флажок и отправляет `UiEvent::Toggle`.

```rust
use sloy::prelude::*;

fn settings<M>(theme: &str, sync: bool, appearance: M, toggle: M, export: M) -> View<M> {
    View::section("Настройки", [
        View::navigation_row(
            RowLabel::new("Оформление").symbol(Icon::Palette).value(theme),
            appearance,
        ).test_id("settings.theme"),
        View::switch_row(
            RowLabel::new("Синхронизация").subtitle("Только по Wi-Fi"),
            sync, toggle,
        ),
        View::action_row(RowLabel::new("Экспорт").symbol(Icon::Share), export),
        View::info_row(RowLabel::new("Версия").value("1.0")),
    ])
}
```

Вместо `RowLabel` можно передать строку, например `View::navigation_row("Профиль", open)`. Заголовок задаёт доступное имя. Пояснение и значение читаются как описание. Кнопку с меняющимся значением легко найти через `app.tap("Оформление")?` или `app.tap(sloy::testing::Target::id("settings.theme"))?`. У информационной строки нет действия. Для длинных текстов используйте обычный список или строки с измеряемой высотой.

### Выбор нескольких записей

В полном профиле используйте `View::check_row` с обычной строкой или `RowLabel`. Вся строка служит одной кнопкой флажка. Нажатие пробела или касание передаёт `UiEvent::Toggle`. Для отдельной записи достаточно `bool`. У общего флажка три состояния — `CheckState::Unchecked`, `Mixed` и `Checked`.

```rust
use sloy::prelude::*;

fn select_visible(selected: &MultiSelection<u32>, visible: &[u32]) -> View<String> {
    View::check_row("Выбрать видимые", selected.state(visible), "all".into())
        .disabled(visible.is_empty())
}
```

Храните в `MultiSelection` постоянные ключи записей. Метод `set(id, value)` меняет одну запись. Для группы используйте `set_all(visible.iter().copied(), value)`. Он возвращает количество изменённых ключей. При фильтрации скрытые записи сохраняют выбор. Если групповая команда применяется ко всему выбору, покажите его общий размер через `len()`. Метод `iter()` возвращает ключи в порядке сортировки ключа.

У пустой группы `state` возвращает `Unchecked`. У частично выбранной группы первое нажатие запрашивает `true`. Для состояния флажка в тесте прочитайте `app.control("Выбрать видимые")?.indeterminate`. В компактном профиле для каждой записи можно использовать `View::toggle` с булевым значением.

[Пример с фильтром и общей командой](../templates/app/selection.md) проверяет работу со скрытыми записями. Для выбора одной строки в кэшируемой коллекции по индексу есть отдельный `Retained::selection`.

### Выбор одного значения

```rust
use sloy::prelude::*;

fn delivery<M>(selected: &str, change: M) -> View<M> {
    View::radio_group("Доставка", selected, [
        RadioOption::new("pickup", "Самовывоз").detail("Сегодня"),
        RadioOption::new("courier", "Курьер").detail("Завтра"),
        RadioOption::new("mail", "Почта").disabled(true),
    ], change)
}
```

Значение `"pickup"` остаётся тем же при переводе подписи или перестановке строк. Для короткого списка достаточно пар `[("pickup", "Самовывоз"), ("courier", "Курьер")]`. Клавиша Tab входит в группу, стрелки пропускают недоступные строки, Home и End переходят к первому и последнему доступному пункту. В теме HIG отметка стоит после подписи, в Material 3 перед ней. В компактных профилях для выбора значения используйте `View::picker`.

## Изображения и состояния коллекции

Положите файл в `public` и передайте относительный путь. В проекте, который устанавливается под префиксом URL, начальный `./` сохраняет этот префикс. В `View::image` высота от 1 до 4096 пикселей, ширина берётся из контейнера. Размер аватара — от 16 до 512 пикселей. При пустом `alt` изображение исключается из дерева доступности.

```rust
View::column([
    View::image("./coast.webp", "Закат над заливом", 196, ImageFit::Cover),
    View::row([
        View::avatar_image("Лиза Ким", "./liza.webp", 52),
        View::text("Ведущая экскурсии"),
    ]).align(Align::Center),
])
```

Передавайте адрес, чтобы байты изображения оставались вне модели. Для файлов из сборщика задайте `images: { "coast.webp": url }` в параметрах `launchApp`, `mountScene` или `createView`. Ключ должен точно совпадать с первым аргументом `image`. Неизменный адрес сохраняет загруженный элемент при обновлении подписи и размера. Удалённые файлы браузер загружает по сети. Для гарантированной работы без сети положите ресурсы в собственную сборку.

Для `FilterChip` можно вызвать `.disabled(true)`. Сохраняйте выбранные ключи в своей модели. Порядок и текст кнопок могут меняться. У `EmptyState` и `Notice` последний параметр принимает `None` или `Some(("Повторить", Action::Retry))`. [Пример с фильтрацией и повтором запроса](../templates/tabs/src/screens.rs).

## Слой над прокручиваемой страницей

`Page::overlay` подходит для временной кнопки, подсказки или карточки предпросмотра. Слой занимает область прокрутки между краями страницы и панелью команд. Он остаётся на экране при прокрутке и движется вместе со страницей при возврате. Вне содержимого слоя доступны элементы страницы. Для подтверждений и блокирующих форм используйте `alert` или `sheet`.

```rust
let page = Page::new("Чтение", article);
let page = if self.can_undo {
    page.overlay(View::button("Отменить удаление", Action::Undo))
} else {
    page
};
```

Передайте страницу без `overlay`, чтобы убрать кнопку. Область прокрутки и поля под ней сохранят своё состояние. Новый вызов `.overlay(…)` заменяет предыдущий слой. Для нескольких элементов сгруппируйте их в `View::column` или `View::zstack`. Имена `Retained` должны быть уникальны во всей сцене, включая слой.

Слой доступен в Page, Stack и полной сборке. При обновлении подключите соответствующие стили SDK. В TypeScript у страницы появилось необязательное поле `overlay?: View<M>`. В Rust при создании структуры напрямую добавьте `overlay: None`. Вызов `Page::new` остаётся прежним.

В стеке с вертикальной панелью Duo прокручиваемая часть и слой движутся вместе. Если задать их дочернему элементу `position: fixed`, его границы отсчитываются от области содержимого даже после завершения перехода. Для элемента поверх всей сцены, включая панель, используйте отдельный диалог или меню. У пользовательских панелей `navigationContent` без `.sl-page` сохраняется прежняя раскладка.

## Поиск внутри компонента

В Alpha 5 поместите `View::search_field` в карточку, форму или боковую панель. Для закреплённой строки всей страницы используйте `Page::searchable`. Оба поиска могут работать одновременно. Храните их запросы отдельно и обновляйте список результатов в модели.

```rust
use sloy::View;

fn city_filter(query: &str) -> View<&'static str> {
    View::search_field("Город", query, "edit")
        .test_id("city-filter")
        .on_submit("find")
}
```

Действие `Input("edit", текст)` приходит после подтверждения варианта ввода. Крестик и Escape очищают запрос, повторный Escape снимает фокус. Enter завершает ввод и вызывает `Action("find")`, если действие задано. Подпись кнопки очистки меняется через `clearSearchLabel` в параметрах хоста.

`.on_submit(action)` также работает на `View::field` и преобразованном в `View` поле `FormField`. Последний вызов заменяет команду. Модификатор проходит через обёртки одного поля и действует на основной элемент под `overlay`. Он не выбирает поле среди нескольких и не перехватывает перенос строки в многострочном редакторе.

## Поле с проверкой ввода

В полном профиле используйте `FormField`, если подпись должна оставаться видимой при вводе. На странице и в модальном окне модель задаёт одно и то же правило проверки для кнопки и Enter.

```rust
use sloy::{FieldPurpose, FormField, SubmitLabel, View};

fn seat(number: &str, submitted: bool) -> View<&'static str> {
    let valid = number.len() == 3 && number.bytes().all(|b| b.is_ascii_digit());
    FormField::new("Номер места", number, "change")
        .purpose(FieldPurpose::Number)
        .placeholder("007")
        .max_length(3)
        .submit_label(SubmitLabel::Done)
        .hint("Номер указан на билете")
        .required(true)
        .error(if submitted && !valid { "Введите три цифры" } else { "" })
        .submit("save")
        .into()
}
```

Значение передаётся строкой в `UiEvent::Input`. `FieldPurpose` задаёт браузеру подсказку для клавиатуры и автозаполнения. Доступны `Text`, `Name`, `Email`, `Phone`, `Url`, `Number`, `Decimal`, `Username`, `Password`, `NewPassword` и `OneTimeCode`. У числовых полей остаются ведущие нули. В режиме пароля введённые символы скрыты на экране. Не записывайте пароли в хранилище модели, примеры или журналы событий.

`required(true)` добавляет видимую отметку и `aria-required`. Решение о сохранении принимает модель. Непустое сообщение `error` заменяет подсказку и выставляет `aria-invalid`. Подпись связана с полем через `label`, а пояснение через `aria-describedby`. Для временной блокировки используйте `.disabled(true)`. Если список полей меняется, задайте ключ каждому полю. В облегчённых Page и Stack используйте `View::field` либо `View::submit_field`.

### Клавиатура и ограничения в Alpha 5

```rust
use sloy::prelude::*;

fn recipient(name: &str, confirmed: bool) -> View<&'static str> {
    FormField::new("Получатель", name, "edit")
        .purpose(FieldPurpose::Name)
        .capitalization(TextCapitalization::Words)
        .autocorrect(false)
        .read_only(confirmed)
        .submit_label(SubmitLabel::Next)
        .submit("next")
        .into()
}
```

- `submit_label` предлагает клавиатуре подпись Enter, Done, Go, Next, Previous, Search или Send. Решение о виде клавиши принимает система. Привяжите команду через `.submit(action)`. Перевод фокуса и переход к следующему шагу требуют отдельного действия.
- `capitalization` принимает `None`, `Sentences`, `Words` и `Characters`. Для `Text` и `Name` можно задать автокоррекцию. Для остальных назначений обе подсказки отключены. Модель получает введённый текст без преобразований со стороны Sloy.
- `max_length(n)` ограничивает новый ввод в единицах UTF-16. Например, `A😀` занимает три единицы. Значение из модели сохраняется целиком, даже когда лимит уменьшился. Проверяйте данные также в Rust. В `TestApp` попытка `fill` со слишком длинной строкой вернёт ошибку без текста ввода.
- `read_only(true)` разрешает фокус, выделение и команду по Enter. Правка недоступна. `disabled(true)` запрещает и редактирование, и отправку. Состояние доступно через `app.control(...)?` и `app.controls()?`.

### Перевод фокуса

В Alpha 5 модификатор `.request_focus(token)` работает во всех профилях. Например, при получении команды `"next"` увеличьте номер запроса в модели и передайте его второму полю.

```rust
use sloy::prelude::*;

fn address(name: &str, city: &str, city_request: Option<u32>) -> View<&'static str> {
    View::column([
        View::from(FormField::new("Имя", name, "name")
            .submit_label(SubmitLabel::Next)
            .submit("next")),
        View::search_field("Город", city, "city")
            .when_some(city_request, View::request_focus),
    ])
}
```

Задавайте запрос конкретному полю или кнопке. Если вокруг элемента есть отступы или рамка, хост фокусирует первый вложенный элемент управления. Запрос исполняется после установки представления или изменения токена. Пока элемент смонтирован, повторный кадр с тем же токеном сохраняет выбор пользователя. Пустой токен отменяет отложенный запрос. Снятие модификатора оставляет текущий фокус на месте. Для скрытого или отключённого элемента повторите запрос с новым токеном, когда он станет доступен.

На мобильных устройствах открытие экранной клавиатуры зависит от браузера. Фокус, клавиатуру и прокрутку проверяйте в интерфейсе. `TestApp` проверяет команды, которые меняют модель.

## Переходы, формы и команды

У вкладки есть стабильный ключ, подпись, символ и собственное действие. Храните выбранный ключ и пути `Navigation` у модели. В `Tabs::new` передавайте содержимое активного раздела. Вкладки располагаются снизу на телефоне, вдоль края в широком окне и в общей боковой полосе на Duo. Стрелки перемещаются по оси панели, а Home и End выбирают первый и последний разделы. [Пример трёх вкладок](APPLICATIONS.md#данные-вкладки-и-поиск).

В `scene.sheet(form).alert(prompt)` закрытие предупреждения оставляет форму и её черновик на экране. После обработки события верните сцену без предупреждения. Стабильный `id` сохраняет открытый диалог, смена `id` заменяет его. Для меню `MenuAction::new(label, on)` поддерживает `.symbol(Icon::Star)`, `.selected(true)`, `.disabled(true)` и `.destructive()`.

В полях даты и времени браузер выбирает локализованный интерфейс. При очистке поля модель получает пустую строку. Указывайте границы в том же формате, что и значение, и проверяйте их в модели перед сохранением.

## Действия и жесты

В полном профиле Alpha 6 задайте команду через `ActionItem::new(id, label, on)`. Её можно показать сразу в нескольких местах. Каждое срабатывание отправляет в модель одно событие `UiEvent::Action(on)`.

```rust
use sloy::prelude::*;

fn routes(pinned: bool) -> Page<&'static str> {
    let pin = ActionItem::new("pin", "В избранном", "pin")
        .symbol(Icon::Pin)
        .selected(pinned)
        .shortcut(Shortcut::primary('k').shift())
        .swipe(SwipeEdge::Leading);
    let archive = ActionItem::new("archive", "В архив", "archive")
        .symbol(Icon::Folder);
    let row = View::button("До моря", "open")
        .key("trip")
        .context_menu("Действия маршрута", [pin.clone()])
        .swipe_actions("Действия маршрута", SwipeEdge::Trailing, [archive]);
    Page::new("Маршруты", View::list([row]))
        .toolbar([pin.toolbar(Placement::Primary)])
}
```

Нажатие на «До моря» открывает маршрут. Обе команды доступны через соседнюю кнопку с многоточием, правую кнопку мыши, долгое нажатие, клавишу меню или Shift+F10. Стрелки, Home и End выбирают доступный пункт. Escape закрывает меню. Поля ввода сохраняют системные жесты и сочетания клавиш.

| Настройка | Поведение |
| --- | --- |
| `.context_menu(label, items)` | Добавляет именованную группу к представлению. Соседние вызовы объединяются в порядке объявления, последняя подпись задаёт имя меню. |
| `.swipe_actions(label, edge, items)` | Показывает группу при свайпе и дублирует её в меню. Для разных краёв в одной группе укажите `.swipe(edge)` у отдельных команд. |
| `SwipeEdge::Leading` и `Trailing` | Начало и конец строки. При письме слева направо движение вправо открывает начало строки. В RTL края зеркальны. |
| `.shortcut(Shortcut::primary('k').shift())` | Command на устройствах Apple, Control на остальных. Выберите одну букву или цифру. Можно добавить `.shift()` и `.alt()`. Некоторые сочетания перехватывает ОС или браузер. |
| `.selected(bool)` и `.disabled(bool)` | Модель задаёт состояние выбора и доступность во всех местах показа. |
| `.destructive()` | Выделяет опасное действие цветом. Подтверждение задайте в модели через `scene.alert(...)`. |
| `.menu_item()` | Позволяет передать команду в обычное меню через `View::menu("Ещё", [pin.clone().menu_item()])`. Сохраняет идентификатор и сочетание клавиш. |
| `.toolbar(placement)` | Переносит событие и его идентификатор в `Page::toolbar`. Команда без значка доступна в «Ещё». Для нескольких мест показа клонируйте команду или создавайте её функцией. |

Для запуска действия после свайпа нажмите его кнопку. При нехватке места весь набор доступен в меню. Свайп от края экрана остаётся за навигацией. Прокрутка, второй палец, смена размеров окна и отмена касания прерывают жест. «Назад» сначала закрывает открытые действия, затем возвращает на предыдущий экран.

Сочетание действует в строке с фокусом, затем на странице. Совпадение с отключённой или неоднозначной командой строки блокирует одноимённое сочетание страницы. При открытом модальном окне команды под ним недоступны. Пока фокус не установлен, команда страницы работает при единственном активном владельце сочетаний. Повторы клавиши и составной ввод игнорируются.

Используйте стабильный ключ строки и уникальные в группе непустые идентификаторы команд. Меняйте подпись при переводе, сохраняя идентификатор. [Полный пример с подтверждением и тестом](../templates/app/actions.md) в проекте с `Application` лежит в `docs/actions.md`.

### Разделы и подменю

В полном профиле `MenuStyle` задаёт представление обычной команды. `ActionItem::menu_style` работает в контекстном меню и сохраняется при вызове `.menu_item()`. Для отдельного пункта доступен `MenuAction::menu_style`. Пользователь выбирает команду в меню или вызывает её с клавиатуры, а модель получает одно действие с тем же идентификатором.

```rust
use sloy::prelude::*;

fn sort_menu(by_date: bool) -> View<&'static str> {
    let order = MenuStyle::new().submenu(RowLabel::new("Порядок").symbol(Icon::Sort));
    View::menu("Параметры", [
        ActionItem::new("pin", "Закрепить", "pin").symbol(Icon::Pin)
            .menu_style(MenuStyle::new().control_group()).menu_item(),
        ActionItem::new("share", "Поделиться", "share").symbol(Icon::Share)
            .menu_style(MenuStyle::new().control_group()).menu_item(),
        MenuAction::new("По дате", "date").selected(by_date)
            .menu_style(order.clone().section("Сортировка").subtitle("Сначала новые")),
        MenuAction::new("По названию", "title").selected(!by_date).menu_style(order),
    ]).control_size(ControlSize::Small)
}
```

Соседние команды с одинаковым путём объединяются. Повторите `.submenu(...)` для каждого уровня. Укажите `.initially_expanded(true)` на одной команде, чтобы при открытии восстановить путь до неё. Это сохраняет запрет на выбор отключённых действий. Стрелка в сторону чтения открывает уровень. Обратная стрелка, Escape или системная кнопка «Назад» возвращают на уровень выше. `.separator()` добавляет разделитель без заголовка. Обычные строки HIG имеют высоту от 44 точек, компактные через `ControlSize::Small` от 40. Длинные названия переносятся.

Чтобы разместить превью и меню раздельно, добавьте `.alignment(MenuAlignment::Leading)` или `Trailing` к `MenuPanel::new().preview(view)`. В широком окне команды займут место сбоку от превью, в узком — под ним. Оба блока остаются внутри одного модального окна.

### Кнопка и отмена

У команды `ActionItem` есть метод `.button()` для обычной кнопки с подписью и необязательным значком. Идентификатор, состояние выбора, запрет нажатия и клавиши сохраняются. Сочетание действует при фокусе на кнопке. Свайп относится к строке.

```rust
use sloy::prelude::*;

fn archive(archived: bool) -> Page<&'static str> {
    let save = ActionItem::new("archive", "В архив", "archive")
        .symbol(Icon::Folder)
        .disabled(archived);
    let page = Page::new("Маршруты", save.button());
    if archived {
        page.overlay(View::snackbar(
            "Маршрут перемещён в архив",
            ActionItem::new("undo", "Вернуть", "restore"),
        ))
    } else {
        page
    }
}
```

`View::snackbar` показывает короткое сообщение и одну кнопку. В `Page::overlay` оно закрепляется у нижнего края содержимого над панелью. Сообщение не перехватывает фокус. Оно исчезает, когда модель перестаёт его возвращать. Обработчик `restore` должен сам восстановить данные. В тесте вызовите `app.tap(Target::action("undo"))?`. [Пример с подтверждением и отменой](../templates/app/actions.md).

### Обновление списка

В полном профиле оберните содержимое страницы в `.refreshable(загрузка, команда)`. У начала списка потяните содержимое вниз и отпустите. Кнопка «Обновить» запускает то же действие с клавиатуры, мышью и при касании. На пустом экране жест работает и на свободном месте под кнопкой.

```rust
use sloy::prelude::*;

fn feed(loading: bool, rows: Vec<View<String>>) -> View<String> {
    View::list(rows).refreshable(
        loading,
        ActionItem::new("refresh", "Обновить", "load".into()),
    )
}
```

Модель владеет флагом загрузки. Пока он выставлен, индикатор активен, повторный запуск заблокирован, фокус остаётся на кнопке. Снимите флаг и при успехе, и при ошибке. Прокрутка из середины списка, жест у края для перехода назад и отменённое касание не запускают запрос. Во вложенных списках жест принадлежит ближайшему `refreshable`.

[Рабочий пример](../templates/app/refresh.md) связывает `cx.request_json`, обработку ошибки, повтор и тест через `Target::action("refresh")`.

## Команды и ввод

`Icon` задаёт системную роль рисунка у `View::destination` или `ToolbarItem::new`. Например, `Icon::Back`, `Icon::Share` и `Icon::Compose`. Можно передать собственный текстовый символ. У команды всегда должна быть читаемая подпись.

- `.when_editing(true)` показывает команду при фокусе в поле или редакторе. `.when_editing(false)` показывает её при чтении. Остальные команды доступны в обоих состояниях.
- `.editor_command(EditorCommand::Checklist)` применяет действие к текущему выделению. `.destructive()` помечает опасное действие и в панели, и в меню. Подтверждение удаления определяет приложение.
- `.on_appear(action)` у страницы подходит для отложенной загрузки видимой колонки. `.read_only_editor(true)` позволяет показать удалённую запись для чтения. Правила изменения данных также проверяйте в модели.

[Документы, поиск и локальное хранение](DOCUMENTS.md) содержат полноценный пример редактора.

## Компоновка и перенос компонентов

В каталоге найдите `Card` по названию или введите в поиск SwiftUI, Jetpack Compose либо Flutter. У карточки один параметр состояния и одно действие. Нажмите «+1» и смените язык в разделе «Код компонента». Счётчик сохраняется. В примере работает тот же Rust-код, который выводится для копирования. Остальные вкладки показывают соответствующий исходный код для платформенных проектов. Для переноса интерфейса перенесите данные, действия и порядок модификаторов. Сборка Sloy принимает Rust. Swift, Kotlin и Dart остаются в своих инструментах.

| Задача | SwiftUI | Compose | Flutter | Sloy |
| --- | --- | --- | --- | --- |
| Строка и столбец | HStack, VStack | Row, Column | Row, Column | `View::row`, `View::column` |
| Наложение по краю | ZStack | Box | Stack, AlignmentDirectional | `View::zstack(Anchor::TopEnd, children)` |
| Сетка с минимальной шириной | LazyVGrid | LazyVerticalGrid | GridView | `View::grid(112, children)` |
| Оставить свободное место | Spacer | Spacer с weight | Spacer | `View::spacer()` |
| Занять долю пространства | frame, layoutPriority | weight | Expanded, Flexible | `.weight(2)` |
| Расстояние и отступ | spacing, padding | spacedBy, padding | SizedBox, Padding | `.gap(12)`, `.padding(16)` |
| Задать границы | frame | size | SizedBox | `.frame(72, 48)`, `.max_width(320)` |

Пример строки для повторного использования в разных экранах

```rust
use sloy::{Align, ButtonStyle, Surface, View};

pub fn item<M>(name: &str, open: M) -> View<M> {
    View::row([
        View::text(name).weight(1),
        View::button("Открыть", open).button_style(ButtonStyle::Tinted),
    ])
    .align(Align::Center)
    .gap(12)
    .wrap(false)
    .padding(16)
    .surface(Surface::Panel)
    .corner_radius(20)
}
```

Родитель задаёт доступную ширину, поэтому сетка перестраивается при изменении размера панели. Она создаёт все ячейки. `windowed_list` ограничивает число элементов в DOM. Для больших наборов данных используйте `lazy_list`, который также ограничивает работу Rust и передачу данных в браузер. В строке `.align` управляет поперечной осью, `.justify` распределяет оставшееся место вдоль главной оси. Учитывается направление текста. Дочерний `.weight(n)` получает долю свободного места. `.width` и `.height` задают размеры текущего узла, `.frame` добавляет рамку с центрированием. `.padding(16).surface(Surface::Tint)` окрашивает и отступ. При обратном порядке окрашен только внутренний блок. Простые размеры, типографика и цвет меняют существующий узел. Границы `.frame` и `.padding` создают дополнительные узлы.

### Карточки, перенос строк и прокрутка

В каждом профиле `View::card` группирует содержимое по вертикали и берёт отступы, фон и скругление из темы. `View::flow` переносит элементы на следующую строку, когда заканчивается место в родительской панели. Для одной строки с горизонтальной прокруткой выберите `Axis::Horizontal`.

```rust
use sloy::prelude::*;

fn status_panel<M>(title: &str, history: Vec<View<M>>, saving: bool) -> View<M> {
    View::card([
        View::text(title).text_style(TextStyle::Headline).line_limit(2),
        View::flow([View::text("Команда"), View::text("На этой неделе")]).gap(8),
        View::divider(),
        View::scroll("Обновления", Axis::Vertical, history).max_height(240),
    ])
    .gap(12)
    .border(1, ColorRole::Divider)
    .shadow(Shadow::Small)
    .disabled(saving)
}
```

Горизонтальный разделитель растягивается по ширине группы, а `View::vertical_divider()` по высоте строки. Для вертикальной прокрутки укажите высоту или верхний предел. Задайте каждой области своё понятное имя. Она получает фокус с клавиатуры, а вложенный виртуальный список отслеживает её прокрутку независимо от соседей. В длинном списке с фиксированной высотой строки задайте её с учётом отступов и кнопок.

`.disabled(true)` блокирует действия во всём поддереве, в том числе в строках, которые появятся при прокрутке. Вложенный `.disabled(false)` сохраняет запрет родителя. При разблокировке группы отдельные ограничения остаются в силе. Проверяйте допустимость действия и в обработчике модели.

### Строка или колонка по ширине панели

В Alpha 5 `View::adaptive_stack(460, children)` размещает поля рядом при доступной ширине от 460 CSS-пикселей. В более узкой панели каждое поле занимает отдельную строку. Ширина окна и модель могут оставаться прежними. При изменении ширины браузер сохраняет те же элементы, фокус и выделение. Порядок обхода по Tab совпадает с порядком в массиве.

```rust
use sloy::prelude::*;

fn address<M>(city: &str, zip: &str, edit_city: M, edit_zip: M) -> View<M> {
    View::adaptive_stack(460, [
        View::field("Город", city, edit_city).weight(2),
        View::field("Индекс", zip, edit_zip),
    ])
    .gap(12)
    .padding_horizontal(16)
}
```

По умолчанию элементы выровнены по верхнему краю и сохраняют собственную высоту. Чтобы растянуть их до высоты строки, используйте `.align(Align::Stretch)`. За перенос отвечает порог `adaptive_stack`. Модификатор `.wrap()` на саму группу не влияет.

Положительный вес делит свободное место после вычета внутренних отступов и границ. Значение по умолчанию равно единице. Вложенные группы выбирают раскладку независимо. В браузерах без CSS `sign()` поля остаются в колонке. Для многоколоночных коллекций с переменным числом ячеек в строке используйте `View::grid`.

### Собственные модификаторы

Повторяющееся оформление можно вынести в функцию или тип с `ViewModifier<M>`. В проекте `app` команда `node add.mjs modifier subtitle --dry-run --json` покажет изменения. Для создания повторите её без `--dry-run`. Модуль появится в `src/components`.

```rust
use sloy::prelude::*;

struct Subtitle;

impl<M> ViewModifier<M> for Subtitle {
    fn body(self, view: View<M>) -> View<M> {
        view.text_style(TextStyle::Caption)
            .foreground(ColorRole::Muted)
            .text_align(TextAlign::Start)
    }
}

fn summary<M>(text: &str, lines: Option<u16>, important: bool) -> View<M> {
    View::text(text)
        .modifier(Subtitle)
        .when_some(lines, View::line_limit)
        .when(important, |v| v.font_weight(FontWeight::Semibold))
}
```

`.when` и `.when_some` вызывают преобразование только при выполнении условия. Сам вызов не создаёт дополнительного элемента. На одном уровне последний модификатор одного и того же свойства заменяет предыдущий. `.padding`, `.frame` и `.overlay` задают новую границу оформления.

| Свойство | Как его использовать |
| --- | --- |
| Текст | `.line_limit(2)` визуально ограничивает текст или заголовок, сохраняя строку целиком. Ноль снимает ограничение. У `.text_align` значения `Start` и `End` зависят от направления письма |
| Начертание | `.italic(true)`, `.underline(true)` и `.strikethrough(true)` можно совмещать. Для цен, часов и счётчиков `.monospaced_digits(true)` включает цифры одинаковой ширины, если шрифт их поддерживает |
| Размещение | `.align_self(Align::End)` выравнивает один элемент по поперечной оси родителя. `.padding_horizontal(16)` и `.padding_vertical(8)` добавляют отступы по выбранной оси |
| Цвет | `.foreground(ColorRole::OnAccent).background(ColorRole::Accent)` задаёт цвет текста и фона отдельно. `.surface(Surface::Accent)` сразу выбирает пару из темы |
| Размеры | `.min_width(120).max_width(320)` и `.min_height(44).max_height(240)` задают ограничения. У `.aspect_ratio(16, 9)` оставьте один размер автоматическим. Ноль на любой оси снимает пропорцию |
| Края | `.border(1, ColorRole::Outline)`, `.corner_radius(16)` и `.clipped(true)` задают обводку, скругление и обрезку. На прокручиваемой области обрезка отключит прокрутку |
| Тень и прозрачность | `.shadow(Shadow::Medium)` принимает `None`, `Small`, `Medium`, `Large`. У `.opacity(0.7)` диапазон от 0 до 1. Прозрачность не отключает нажатия |

### Слой на отдельной вьюхе

```rust
use sloy::prelude::*;

fn inbox<M>(count: usize, open: M) -> View<M> {
    let badge = (count > 0).then(|| View::badge(count).padding(4));
    View::button("Входящие", open)
        .key("inbox")
        .width(180)
        .overlay(Anchor::TopEnd, badge)
}
```

В этом примере полного профиля размер задаёт кнопка, а счётчик пропускает нажатия к ней. Слой также может содержать отдельное действие. Для скрытия передайте `None`, сохранив вызов `.overlay`, чтобы фокус и состояние основной вьюхи сохранились. Якоря `Start` и `End` зеркально меняются в RTL. В `View::zstack` на размер влияют все слои. Для действия, которое остаётся на месте при прокрутке страницы, используйте `Page::overlay`.

### Карточка поверх списка

Для предпросмотра поверх страницы используйте `Page::overlay`. Sloy изолирует область прокрутки страницы, чтобы её строки даже с высоким `z-index` оставались под карточкой. Если вы размещаете несколько групп внутри самой страницы, для каждой можно явно задать `.isolation(true)`. В TypeScript задайте `layout: { isolation: true }` в стиле контейнера.

```rust
let items = View::column(rows).gap(8).isolation(true);
let content = View::zstack(Anchor::TopStart, [items, card]);
```

Модификатор устанавливает CSS `isolation: isolate` на существующем элементе. Он сохраняет размеры, фокус и обработчики. Содержимое за пределами группы остаётся видимым. Браузер сам выбирает, выделять ли группе отдельный слой. Не изолируйте каждую строку. Если всплывающее меню должно перекрывать соседние панели, разместите его выше этой границы. Для явного `isolation: auto` передайте `false`. Снятие модификатора возвращает исходное значение и приоритет встроенного стиля.

Полезные ссылки для переноса — [стеки SwiftUI](https://developer.apple.com/documentation/swiftui/building-layouts-with-stack-views), [модификаторы Compose](https://developer.android.com/develop/ui/compose/modifiers) и [ограничения Flutter](https://docs.flutter.dev/ui/layout/constraints).

## Оформление

В каталоге откройте «Оформление», измените палитру и размеры, затем раскройте «Код для проекта». Для быстрой проверки своих цветов откройте `themes.html` из SDK. [Темы, кнопки и CSS](THEMING.md) можно менять независимо от событий модели. Внутри `.style("save")` передаётся одно имя. Ему соответствует селектор `[data-sl-style="save"]` в CSS.

## Состояние и идентичность

`State<T>` принадлежит модели и живёт между событиями. Создайте его один раз при инициализации, затем изменяйте из `handle`. Чтения из `body` сами по себе не создают подписку. Границу задаёт `View::component`.

```rust
let value = View::component("amount", || {
    View::stepper("Количество", *self.amount.get(), 0..=10, Action::Set)
});
```

1. Включите `sloy::export!(Model, reactive)` или `sloy::export!(sloy::Local<Model>, reactive)`. При использовании `mountScene` или `mountLocal` первый вызов строит весь экран.
2. Вызов `get()` возвращает ссылку без клонирования и регистрирует чтение в текущем компоненте. После следующего построения остаются только зависимости той ветки, которая действительно выполнилась.
3. `set(value)` возвращает `false` для равного значения. `update(|v| ...)` разрешает менять коллекцию на месте и всегда помечает её изменённой. `revision()` возвращает краткоживущую версию для сравнения в этой модели.
4. После события фреймворк снова вызывает `body`. Если веб-слой подтвердил предыдущую версию, а зависимости компонента остались прежними, вызов замыкания пропускается. Браузер повторно использует уже построенное поддерево. Ошибка применения кадра не подтверждает новую версию.
5. Новый `State` с тем же значением имеет собственную идентичность. При удалении состояния его зависимости становятся недействительными. Вложенное чтение учитывается и внешним компонентом.

Задавайте уникальный идентификатор каждого компонента в области ближайшего внешнего `component`. На верхнем уровне эта область охватывает всю сцену, включая все страницы и колонки. Обычные `column` и `list` не создают отдельную область. Для перестановки строк применяйте `.key(id)` с устойчивым ключом среди соседей. Позиция в изменяемой коллекции обычно не подходит.

### Внешние аргументы

Внешнее значение, вычисленное до входа в замыкание, не отслеживается автоматически. Передайте его версию явно. Учитывайте аргументы обработчиков, даже если текст кнопки тот же.

```rust
let id = self.selected_id;
let panel = View::component_with("detail", id, || {
    View::button("Открыть", Action::Open(id))
});
```

Изменение второго аргумента приводит к новому построению при сохранении ключа. Если внутри замыкания нет ни `State`, ни меняющейся версии, Sloy считает его результат постоянным, пока он присутствует и подтверждён. Родитель, который можно пропустить, тоже должен зависеть от меняющихся внешних аргументов. Побочные эффекты выполняйте в обработчике события.

### Переиспользуемые представления

`View::map` меняет тип действий дерева, включая подтверждение поля, события дочерних элементов и вложенные списки. Так можно переиспользовать панель независимо от типа событий экрана.

```rust
fn controls(n: i32) -> View<Edit> {
    View::column([
        View::stepper("Количество", n, 0..=10, Edit::Set),
        View::button("Сбросить", Edit::Reset),
    ])
}
let view: View<Action> = controls(*self.amount.get()).map(Action::Edit);
```

Для этого фрагмента определите `enum Edit { Set, Reset }` и `enum Action { Edit(Edit) }` с сериализацией Serde. На входе `handle` получите `UiEvent::Input(Action::Edit(Edit::Set), text)` или `UiEvent::Action(Action::Edit(Edit::Reset))`. Полный рабочий пример есть в [каталоге](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/examples/catalog/lib.rs).

В обратную сторону `event.filter_map(|action| match action { Action::Edit(edit) => Some(edit), _ => None })` извлекает `Option<UiEvent<Edit>>`. Тип события, введённая строка и состояние переключателя сохраняются.

## Переходы и доступность

Переходы экрана задаются через `Stack` или `Split`. Для анимации отдельного значения оставьте ключ узла прежним и изменяйте второй аргумент `transition`. Рантайм прерывает предыдущую анимацию и пропускает движение при системной настройке уменьшения движения. Ввод с незавершённой композицией остаётся в браузере до подтверждения.

Для команд задайте роль `Placement`, название для вспомогательных технологий и значок. Размер окна и доступные отступы определяют сторону панели. Обработчик приложения получает то же действие в любом расположении. [Подробности о навигации, хранении и обмене](FRAMEWORK.md).

## История и поле ввода

Ветка разработки после Alpha 6. Полный пример с `Application::update` и тестом ответа находится в [руководстве для проекта](../templates/app/conversation.md). Готовый шаблон `conversation` связывает эти компоненты в [двух колонках](../templates/conversation/src/screens.rs). Для поиска по API используйте `node agent.mjs ui "место чтения" --json`.

```rust
use sloy::prelude::*;

pub fn chat(records: &[(u64, String)], range: ListRange, draft: &str) -> Page<String> {
    let history = View::anchored_list(
        "",
        ListAnchor::new("studio").follow_end(),
        RowHeight::estimated(74),
        records.len(),
        range,
        "window".into(),
        |i| {
            let (id, text) = &records[i];
            let author = TextRun::new("Анна ").mark(Mark::Bold).action("profile".into());
            let time = View::text("12:30").text_style(TextStyle::Caption);
            View::rich_text([author, TextRun::new(text)], time)
                .padding(12)
                .surface(Surface::Panel)
                .anchored_menu(
                    *id,
                    format!("Запись {id}"),
                    [ActionItem::new("reply", "Ответить", format!("reply/{id}"))],
                    MenuPanel::new().preview(View::text(text))
                        .accessory(View::button("Нравится", format!("like/{id}"))),
                )
        },
    ).list_style(ListStyle::Plain);
    Page::new("Мастерская", history)
        .inline_title()
        .bottom_bar(GrowingEditor::new("Сообщение", draft, "draft".into())
            .height(24, 128)
            .submit("send".into())
            .on_replace("replace".into())
            .on_paste_files("files".into()))
}
```

При `Input("window", data)` обновите диапазон через `ListRange::anchored(&data, count, locate)`. Функция `locate` находит индекс **в текущем наборе**. Хост запрашивает ключи, когда не находит видимую строку в полученном диапазоне. Один `ListAnchor` относится к одному списку в области прокрутки. Уникальный ключ `anchored_menu` одновременно служит ключом строки. С обычным меню задайте `.key(id)` явно.

`Page::inline_title` оставляет заголовок над прокручиваемым содержимым. По горизонтали он делит место с командами, при боковой панели получает отдельную строку. `Page::bottom_bar` занимает ширину колонки и передаёт оставшуюся высоту списку через разметку страницы. Файл `docs/conversation.md` в приложении с `Application` объясняет срок жизни URL вложения и координаты замены текста в UTF-16.

У `View::rich_text` последнее представление переносится на свою строку, если текст занимает всё место. В качестве последнего аргумента можно передать `None`, а статус поместить рядом с реакциями в `View::flow` с модификатором `push_to_end()`. Для ссылки используйте `TextRun::link`, для перехода внутри приложения — `TextRun::action`. Назначьте фрагменту `label`, если его видимого текста недостаточно.

### Произвольные подписи и нижние вкладки

```rust
use sloy::prelude::*;

pub fn inbox() -> Tabs<String> {
    let label = ControlLabel::new("Разработка, три новых", View::text("Разработка").line_limit(1))
        .leading(View::icon(Symbol::asset("team")))
        .trailing(View::badge(3))
        .selected(true);
    let row = View::content_row(label, "open".into());
    let items = [
        Tab::new("inbox", "Входящие", Icon::List, "inbox".into()).indicator("Новые сообщения"),
        Tab::new("saved", "Избранное", Icon::Bookmark, "saved".into()),
    ];
    Tabs::new("inbox", items, Page::new("Входящие", View::list([row])))
        .bottom_bar(TabBar::new().button_size(64).gap(12).padding(12).icon_size(24).blur(true))
}
```

В `View::content_button` и `View::content_row` область нажатия и доступное имя принадлежат одной кнопке. Вложенные элементы подписи служат оформлением. `selected` задаёт нажатое состояние кнопки или текущую строку. Значок `team` укажите в параметрах хоста через `icons: { team: new URL('./team.svg', import.meta.url).href }`. Путь должен вести к файлу приложения. Маска принимает текущий цвет. При передаче `Split` во вкладку храните её выбранную колонку и данные в модели. Хост сохраняет посещённые панели, фокус и прокрутку при изменении ширины.

## Списки с загрузкой по мере прокрутки

`.section_index("Имена", [("А", 0), ("Б", 42), ("В", 125)])` добавляет алфавитный указатель. Передайте его непосредственно списку, колонке разделов, `windowed_list` или `lazy_list`. Число указывает на позицию от начала всей коллекции, даже если сейчас загружен только фрагмент. При фильтрации пересчитайте метки и позиции. Указатель занимает свободную высоту страницы и сам управляет прокруткой. Внутри другого контейнера задайте ему высоту.

```rust
use sloy::prelude::*;

fn contacts() -> View<usize> {
    let rows = ["Анна", "Артём", "Борис", "Вера"];
    View::windowed_list("", 52, rows.into_iter().enumerate()
        .map(|(id, name)| View::button(name, id).key(id)))
        .section_index("Имена", [("А", 0), ("Б", 2), ("В", 3)])
}
```

Переход работает при касании, при движении пальца и с клавиатуры. Можно нажать первую букву, стрелки, `Home` или `End`. Скринридер получает один регулятор с текущей меткой. При недостатке высоты визуальный ряд сокращается, все метки остаются доступны. Пустой набор скрывает указатель.

Для `lazy_list` сохраните в модели `range: sloy::ListRange` с начальным значением `Default::default()`. В обработчике `UiEvent::Input(Action::Range, payload)` присвойте `self.range = sloy::ListRange::parse(&payload)?`. При смене поиска можно сбросить диапазон в начальное состояние. Отдавайте стабильный ключ записи через `.key(id)`. Полный пример есть в каталоге в разделе LazyList.

```rust
View::lazy_list("Записи", 68, data.len(), self.range, Action::Range, |i| {
    let item = &data[i];
    View::button(&item.title, Action::Open(item.id)).key(item.id)
})
```

Первые 32 строки доступны сразу. Затем Sloy запрашивает с запасом видимую часть и отдельно активное поле за её пределами. Прокрутка в пределах уже полученной порции не вызывает Rust. Число во втором аргументе задаёт фиксированную высоту от 44 CSS-пикселей. Суммарная высота списка ограничена максимальным размером элемента в браузере. Фильтрацию и сортировку выполняйте при изменении данных или запроса, не внутри функции построения строки.

Для предварительной загрузки данных используйте `range.indices(count)`. Итератор ограничивает диапазон размером набора, затем возвращает индекс строки с фокусом, если она находится вне видимой части. Для запроса данных и построения вьюх используйте один и тот же порядок записей.

### Строки разной высоты

Для сообщений, анонсов и раскрывающихся карточек передайте `sloy::RowHeight::estimated(72)` вместо числа. В `windowed_list` список целиком собирается в Rust. В `lazy_list` функция строит только запрошенный диапазон. В обоих случаях браузер монтирует видимую часть, небольшой запас и активное поле вне окна.

```rust
View::lazy_list(
    "Сообщения",
    sloy::RowHeight::estimated(72),
    messages.len(),
    self.range,
    Action::Range,
    |i| View::text(&messages[i].text).key(messages[i].id),
)
```

Выберите оценку, близкую к типичной высоте строки с отступами. Браузер измеряет строки при появлении и изменении размера. При росте текста выше окна сохраняется положение первой видимой строки. В конце прокрутки сохраняется нижний край. Размер ползунка может уточняться по мере чтения. Поиск браузера охватывает только строки в документе. Для сквозного поиска используйте поиск по данным или обычную `View::section`.

В TypeScript для `section` и `lazyList` укажите `rowHeight: 72, measureRows: true`. Для `SectionList` те же параметры задаются внутри `window`. У каждой строки должен быть стабильный ключ. Состояние раскрытия и черновики сохраняйте в модели.

В каталоге выберите `MeasuredList` с 10 000 записей. Его исходный код доступен в разделе «Код на Rust» под списком. Нажмите «Запись 2», измените ширину окна и прокрутите список до конца.
