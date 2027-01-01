# Как менять оформление в Sloy

Для всего приложения задайте `scene.theme(...)`, для группы используйте `view.theme(...)`. Если нужно изменить только одну кнопку или поле, дайте ему имя через `.style("save")` и задайте свойства в `theme.css`. Эти модификаторы сохраняют ключи элементов, обработчики событий и фокус.

## Подобрать оформление без сборки

Откройте `themes.html` из `sloy-sdk.zip` или `sloy-catalog.zip` прямо в браузере. В исходниках файл появляется в `examples/catalog/dist` после `npm run build`. Он работает без сервера и подключения к сети.

1. Выберите HIG или Material 3. У каждой темы свои цвета, заголовки, интервалы и размеры. Нажмите на компоненты в примере, измените вид кнопки и подвигайте ползунки.
2. Укажите роль и выберите цвет из палитры или введите шесть цифр HEX. Готовый цвет задаёт пару для обоих режимов. «Тёмная» переключает редактируемый режим для ручного ввода. При смене темы сохраняются заданные вручную пары цветов, а размеры меняются вместе с темой. Стрелка рядом с HEX возвращает выбранной роли системное значение.
3. Вкладка `Rust` выдаёт готовый модуль. Сохраните его в `src/design.rs` и добавьте `mod design;` в `src/lib.rs`. Примените `scene.theme(design::theme())` к экрану или вызовите `design::action(Action::Save)` для отдельной кнопки. Вместо `Action::Save` передайте действие своей модели.
4. Модуль Rust включает все выбранные цвета. Если проще хранить настройки в CSS, вставьте содержимое вкладки `theme.css` в конец одноимённого файла проекта. Встроенные модификаторы Rust имеют приоритет над правилами CSS на том же элементе.

В живом каталоге (`catalog.html` из SDK или `npm run dev` в корне исходников) откройте «Оформление» в боковой колонке или нажмите ◐ на панели. Выберите тему, вариант кнопки и размеры. В разделе «Свои цвета» доступны оба режима и выбор системного цвета по имени. «Готово» применит их в каталоге до перезагрузки, «Отмена» вернёт предыдущий вид. Раскройте «Код для проекта» для копирования модуля Rust. Если запись в буфер недоступна, код можно выделить и скопировать системной командой. В каталоге и автономном примере изменения хранятся в памяти.

## Начать с готовой темы

```sh
npm run new -- ../MyApp --theme material3
```

Варианты `--theme` работают со всеми [шаблонами](FRAMEWORK.md#создать-проект). Генератор устанавливает `data-sl-theme` в `index.html` и начальный цвет запуска в манифесте PWA. По умолчанию используется HIG. Изменение имени темы в `package.json` само по себе не меняет интерфейс.

Выберите тему по библиотеке макета. Обе работают на одной модели Rust и поддерживают светлый и тёмный режимы.

| Макет в Figma | Параметр генератора | Тема в Rust | Оформление |
| --- | --- | --- | --- |
| iOS and iPadOS 27 | `--theme hig` | `Theme::hig()` | Системный синий, сгруппированные строки, базовая область нажатия 44 |
| Material 3 Design Kit | `--theme material3` | `Theme::material3()` | Тональные поверхности, контуры, базовая область нажатия 48 |

В шаблонах стили уже подключены. При ручном подключении соблюдайте порядок в `main.ts`.

```ts
import '@sloy/ui/base.css'
import '@sloy/ui/themes.css'
import './theme.css'
import { bindAppearance } from '@sloy/ui'

const appearance = bindAppearance()
```

Для приложения на `Scene` без `documentEditor()` и `toolSurface()` можно заменить `@sloy/ui/base.css` на `@sloy/ui/scenes.css`. Импорт `@sloy/ui/themes.css` оставьте после него.

В компактных шаблонах для Page используйте `@sloy/ui/page.css` и `@sloy/ui/page-themes.css`, для Stack — `@sloy/ui/stack.css` и `@sloy/ui/stack-themes.css`. Оба варианта содержат HIG и Material 3, поддерживают смену палитры и оформление отдельных групп. Используйте один файл тем для всего приложения. Полный `@sloy/ui/themes.css` совместим со всеми вариантами.

`bindAppearance()` следует за системной настройкой. Для ручного режима есть `appearance.setMode('dark')`, `'light'` или `'system'`. Свойство `data-theme` выбирает светлые или тёмные цвета, `data-sl-theme` задаёт палитру. При смене палитры и режима обновляется значение `meta[name="theme-color"]` без условия `media`. После замены CSS во время работы вызовите `appearance.refresh()`. При размонтировании своего хоста вызовите `appearance.dispose()`. Манифест установленного приложения остаётся статическим.

## Смена темы во время ввода

Храните выбор темы и черновик в разных полях одной модели. При `UiEvent::Input` от `"edit"` обновляйте черновик, при `UiEvent::Toggle` от `"theme"` меняйте только флаг. Следующий вызов `view` или `body` передаст новую тему в ту же сцену.

```rust
use sloy::{Page, Scene, Theme, View};

pub fn profile(draft: &str, material: bool) -> Scene<String> {
    let theme = if material { Theme::material3() } else { Theme::hig() };
    let content = View::column([
        View::field("Имя", draft, "edit".into()).key("name"),
        View::switch("Material 3", material, "theme".into()).key("theme"),
    ]);
    Scene::from(Page::new("Профиль", content)).theme(theme)
}
```

Оставьте тип поля, его родителя и ключ прежними. Тогда хост обновит оформление существующего поля и сохранит выделение при смене темы. Повторно вызывать `mountApplication` или `mountLocal` не нужно. Для проверки введите имя, переключите тему и продолжите ввод.

## Сцена, группа и кнопка

Этот модуль можно сохранить в `src/design.rs`. Внутри `UiApp::body` верните `design::screen(Action::Save)` и передайте своё действие сохранения.

```rust
use sloy::{ButtonStyle, Page, Scene, Theme, View};

pub fn screen<M>(save: M) -> Scene<M> {
    let form = View::column([
        View::heading("Профиль"),
        View::list([
            View::labeled("Видимость", "Только я"),
            View::labeled("Язык", "Русский"),
        ]).theme("hig"),
        View::button("Сохранить", save)
            .button_style(ButtonStyle::Prominent)
            .style("save"),
    ]);
    let theme = Theme::material3().radius(18).spacing(14).control_height(48);
    Scene::from(Page::new("Настройки", form)).theme(theme)
}
```

Весь экран и модальные формы получают `material3`. У списка собственная тема `hig`. Для изменения одной кнопки добавьте в конец `theme.css` следующие правила.

```css
[data-sl-style="save"] {
  --sl-button-fill: light-dark(#143581, #b0c8ff);
  --sl-button-ink: light-dark(#fff, #0a193e);
  --sl-button-radius: 10px;
  --sl-button-weight: 700;
}
```

`.style("save")` ставит атрибут `data-sl-style="save"` на существующий корневой элемент представления. Имя можно повторять на разных экранах. Для идентичности строки используйте отдельный `.key(id)`. При повторном вызове одного модификатора действует его последнее значение. Порядок `.style`, `.theme` и `.button_style` можно менять.

`ButtonStyle` задаёт оформление кнопки. `Prominent` подходит для основного действия, `Tinted` для действия с цветным фоном, `Bordered` для кнопки в рамке, `Plain` для текста без заливки, `Destructive` для удаления. В Material 3 вариант `Elevated` добавляет тень, в HIG используется обычная кнопка. Действие и подтверждение удаления определяет модель. Кнопки без модификатора сохраняют привычный вид, в том числе вид строки внутри списка.

## Свои цвета в Rust

По умолчанию HIG усиливает контраст небольших надписей. В светлой теме для второстепенного текста (`--sl-muted`) Sloy повышает непрозрачность с 60% до 75%. Для сверки с макетом можно явно выбрать `Theme::hig().kit_colors()`. Цвета текста и заливки из набора Apple могут снизить контраст. При `prefers-contrast: more` или `forced-colors: active` этот режим отключается. Заданные приложением пары цветов имеют приоритет над цветами набора. В Material 3 вызов `.kit_colors()` ничего не меняет.

Для замены одного цвета достаточно `Theme::hig().accent(0x00448c, 0x91c7ff)`. Первое число задаёт светлый режим, второе тёмный. Sloy использует младшие 24 бита каждого числа как sRGB. Если текст на собственном акценте не задан, фреймворк выбирает чёрный или белый в зависимости от контраста.

```rust
use sloy::{ColorRole, Theme, colors};

pub fn personal() -> Theme {
    Theme::hig()
        .color_pair(ColorRole::Accent, colors::hig::YELLOW)
        .color(ColorRole::Panel, 0xfffef7, 0x201e1b)
}
```

`colors::hig` содержит 18 пар системных цветов iOS. `colors::material3` содержит 31 пару ролей для базовой схемы Material 3. Например, `colors::material3::TERTIARY` можно использовать в любой теме. Роли `Accent`, `OnAccent`, `Background`, `Panel`, `Text`, `Muted`, `Divider`, `Outline`, `Danger`, `OnDanger`, `SecondaryContainer` и `OnSecondaryContainer` применяются ко всему поддереву. Локальная именованная тема начинает свою схему заново. Два режима проверяйте отдельно.

Цвета HIG взяты из [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/color/). Для акцента используются #0088FF и #0091FF. Для небольших надписей Sloy повышает контраст смешиванием с цветом текста. При системном повышенном контрасте загружаются альтернативные оттенки. Тема Material 3 использует [палитру AndroidX](https://github.com/androidx/androidx/blob/androidx-main/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/PaletteTokens.kt) и роли [светлой](https://github.com/androidx/androidx/blob/androidx-main/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/ColorLightTokens.kt) и [тёмной](https://github.com/androidx/androidx/blob/androidx-main/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/ColorDarkTokens.kt) схем. Primary соответствует #6750A4 и #D0BCFF. Это реализации Sloy на веб-платформе. Возможности платформенного динамического цвета из обоев устройства здесь не используются.

## Размер контрола

`View::button("Готово", save).control_size(ControlSize::Small)` выбирает вариант компонента. Кнопки и горизонтальные ползунки Material 3 дополнительно принимают `ControlSize::ExtraSmall` и `ControlSize::ExtraLarge`. Если у компонента нет крайних размеров, используются `Small` и `Large` соответственно. Смена размера сохраняет идентичность и фокус. Значения ниже соответствуют базовому масштабу текста. Параметр `Theme::control_height` задаёт минимальную область взаимодействия отдельно от видимой заливки.

| Компонент | ExtraSmall | Small | Medium | Large | ExtraLarge | Без модификатора |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| HIG Button – Content Area, высота | 28 | 28 | 34 | 50 | 50 | 50 |
| HIG Segmented Control, высота | 32 | 32 | 32 | 50 | 50 | 32 |
| HIG ActivityIndicator, диаметр | 14 | 14 | 20 | 35 | 35 | 20 |
| HIG Color Picker, диаметр | 28 | 28 | 36 | 36 | 36 | 36 |
| Material 3 Button, высота заливки | 32 | 40 | 56 | 96 | 136 | 40 |
| Material 3 Standard slider, толщина дорожки | 16 | 24 | 40 | 56 | 96 | 16 |

У кнопок Material 3 размеров `ExtraSmall` и `Small` область нажатия остаётся высотой от 48 CSS-пикселей.

Для полей ввода и обычных строк HIG минимальная высота равна 52 точкам, для строк с подзаголовком — 68. Длинный текст может увеличить высоту. Виртуальный список с фиксированной высотой сохраняет размеры из модели. Для переменного текста включите измерение строк.

## Своя палитра в CSS

Выберите имя, например `ocean`, и добавьте в `theme.css` правила для него. Подключите палитру через `scene.theme("ocean")` или `view.theme("ocean")`. Её можно использовать без встроенных тем. Селектор с `:root` задаёт нужный приоритет в тёмном режиме. Второй селектор позволяет применить те же значения к части дерева.

```css
:root[data-sl-theme="ocean"],
[data-sl-theme="ocean"] {
  --sl-accent: light-dark(#124d9e, #a0ceff);
  --sl-on-accent: light-dark(#fff, #0a2245);
  --sl-bright: light-dark(#b3dcff, #86bcff);
  --sl-on-bright: #091c36;
  --sl-panel: light-dark(#fff, #192739);
  --sl-soft: light-dark(#eff6fc, #101c2c);
  --sl-text: light-dark(#111b30, #f1f5fc);
  --sl-muted: light-dark(#435671, #b4c3db);
  --sl-line: light-dark(#d1def0, #34475e);
  --sl-heading-font: Georgia, serif;
  --sl-radius: 12px;
  --sl-spacing: 16px;
  --sl-control-height: 48px;
}
```

`Theme::default().radius(12)` меняет размер с наследованием окружающей палитры. Метрики указываются в CSS-пикселях. Для `radius` действует диапазон 0–48, для `spacing` 0–64, для `control_height` 44–88. У строк фиксированной высоты в `windowed_list` согласуйте размер строки с содержимым и шрифтом. Геометрию боковой панели определяет доступная область устройства.

| Что изменить | Переменные CSS |
| --- | --- |
| Действия и надписи на цветном фоне | `--sl-accent`, `--sl-on-accent`, `--sl-bright`, `--sl-on-bright`, `--sl-danger`, `--sl-on-danger` |
| Текст и поверхности | `--sl-text`, `--sl-muted`, `--sl-panel`, `--sl-soft`, `--sl-glass`, `--sl-line`, `--sl-hover` |
| Контур, активная вкладка и тональные кнопки | `--sl-outline`, `--sl-secondary`, `--sl-on-secondary` |
| Типографика | `--sl-font`, `--sl-font-size` на корне документа, `--sl-heading-font` |
| Форма и интервалы | `--sl-radius`, `--sl-control-radius`, `--sl-control-height`, `--sl-spacing`, `--sl-row-spacing` |
| Кнопки | `--sl-button-fill`, `--sl-button-ink`, `--sl-button-radius`, `--sl-button-weight`, `--sl-button-padding` |
| Группы строк | `--sl-group-radius`, `--sl-group-inset`, `--sl-group-shadow` |
| Панель команд и всплывающие окна | `--sl-toolbar-fill`, `--sl-toolbar-radius`, `--sl-surface-radius` |

Для собственного хоста на TypeScript есть `createThemeScope(element)`. Вызов `scope.update({ name: 'material3', radius: 12 })` применяет параметры. `scope.dispose()` возвращает прежние значения атрибута и встроенных размеров. В `mountApplication`, `mountScene`, `mountRecords` и `mountLocal` это уже делает сцена.

## От макета к компоненту

Веб-темы Sloy сверялись с Apple UI 27 и Material 3 Design Kit в WebKit и Chromium, известные отличия собраны в [задаче №1](https://github.com/mnshkv/sloy/issues/1). Атрибуты языка `lang` и направление `dir` влияют на интервал текста. Для известных языков смена `dir` сохраняет интервал, а RTL без известного `lang` и связанные письменности из списка CSS получают естественный интервал. В HIG видимая часть кнопки может быть меньше области нажатия, например у кнопки Sidebar в Tab Bar iPad. После RC 1 исправлены трекинг в RTL, оптика нажатого ползунка, нажатые слои Material 3 в RTL и затемнение при принудительных цветах. После RC 2 исправлены дробный размер нажатой ручки Switch, ручка шторки HIG в WebKit, X индикатора Material 3, смещение счётчика вкладок и промежутки недели календаря HIG. Content Area, свёрнутые даты и время сохраняют естественный трекинг SF: глифы совпадают с эталонными PNG, а целые слои Figma не подгоняются. После `6e06521` это распространено на заголовки, подзаголовки, секции, поля, поиск, шторки, меню и алерты: естественные стили SF не получают лишний трекинг, а отличия макета (Search, меню, вложенные заголовки и действия секций, accessory bar, Extra Prominent) компенсируются через контейнерные style-запросы и общий языковой gate. Трекинг стеклянных подписей, Popup Button и нижней панели, а также цвета вкладок используют те же контейнерные style-запросы: Safari 27.2 не применяет `if()`, и на симуляторе iPhone Duo с iOS 27.2 новые значения тоже применяются (Large Title на Duo 0,02 px, Search 0,35 px, Extra Prominent −0,16 px). На физическом устройстве проверьте длинные подписи, увеличенный шрифт, обе стороны Duo и клавиатуру.

В SDK найдите компонент по имени из Assets, затем проверьте сигнатуру в своём профиле. В созданном приложении используйте `node agent.mjs ui` и `node agent.mjs api` без указания профиля.

```sh
node scripts/sloy.mjs agent ui "Figma.Button - Content Area" --json
node scripts/sloy.mjs agent ui "iOS and iPadOS 27/Text Field · List" --json
node scripts/sloy.mjs agent ui "Material 3 Design Kit/Button - outline" --json
node scripts/sloy.mjs agent ui "Figma.Material 3 Design Kit/Text field" --profile page --json
node scripts/sloy.mjs agent api View::button_style --profile page --json
```

Поле `design.library` указывает библиотеку совпавшего компонента. Для общих имён `Text Field` и `Menu` префикс `Figma.` сохраняет привязку Apple. Чтобы выбрать Material, добавьте `Material 3 Design Kit/`. Запрос `Row` находит контейнер `View::row`, а `Figma.Row` — строку Apple.

Для имён из Flutter и Compose используйте запросы без `Figma.`. Например, `ElevatedButton` покажет `.button_style(ButtonStyle::Elevated)`, а `OutlinedTextField` — `.field_style(FieldStyle::Outlined)`.

- **Готовый компонент.** `Standard slider` соответствует `View::slider`. В полном профиле `Filter chip` входит в `View::filter_chips`, а `Basic dialog` создаётся через `Alert::new`.
- **Вариант компонента.** Для `Button - outline` пример использует `.button_style(ButtonStyle::Bordered)`. Для `Navigation Bar: Vertical items`, `Navigation Bar: Horizontal items` и `Navigation Rail` используйте `Tabs::new`. Хост выбирает расположение по доступному месту.
- **Ограничение профиля.** В `page`, `stack` и `stack-images` вместо `FormField::new` доступно простое `View::field`. В ответе `unavailable.profiles` перечислены профили с нужным API. Поле `alternative` появляется, если в текущем профиле есть подходящая замена. Для неизвестного варианта, например `Range slider` с двумя ручками, точного соответствия нет.
- **Оформление хоста.** В HIG у `Text Selection` тема задаёт цвет выделения, а система рисует ручки. Фоновые слои `Context Menu - Dimming Overlay`, `Overlay` и `Overlay - Alerts` появляются вместе с соответствующими панелями. Отдельных конструкторов для этих слоёв нет. Модификатор `View::overlay` размещает собственное содержимое.

Для сверки размеров, состояний и цветовых ролей мы использовали [Apple Design Resources](https://developer.apple.com/design/resources/) для iOS, iPadOS и macOS 27 и [Material 3 Design Kit](https://m3.material.io/blog/material-3-figma-design-kit). В веб-приложение входят собственные представления Sloy, CSS и SVG. Файлы библиотек Figma, шрифты Apple и нативные библиотеки платформ в поставку не входят.

| Назначение | API Sloy | HIG | Material 3 |
| --- | --- | --- | --- |
| Основное действие | `View::button` | Кнопка с заливкой или оттенком | Заливка, тон, контур, текст или тень по `ButtonStyle` |
| Переключатель | `View::switch` | 64 × 28 для касаний, 54 × 24 при точном указателе и широком окне | 52 × 32 и строка высотой от 48 |
| Флажок | `View::toggle` | Системный флажок | Рисунок 18 × 18 внутри строки |
| Ввод и поиск | `View::field`, `FormField::new`, `Page::searchable` | Скруглённые поля, поиск в капсуле | У `FormField` плавающая подпись с `FieldStyle::Outlined` или `FieldStyle::Filled`, строка поиска высотой 56 |
| Список | `View::list`, `View::info_row` | Группы с разделителями | Обычные строки или отдельные сегменты при `ListStyle::InsetGrouped` |
| Карточка | `View::card` | Обычная поверхность темы | `.card_style(CardStyle::Outlined)`, `Elevated` или `Filled`. В `Horizontal card` разместите в `View::row` колонку с заголовком и подписью, а рядом кнопку |
| Меню | `View::menu` | Панель с группами команд | Меню с выделением выбранного пункта |
| Выбор | `View::segmented` | Перемещение выделения | Сегменты с общей границей и заполнением выбранного |
| Состояние | `View::progress`, `View::activity_indicator` | Линия или индикатор 20 | Линия или круговой индикатор 40 |
| Значение | `View::slider` | Бегунок 38 × 24, при нажатии 58 × 38, дорожка 6 | Ручка 4 × 44, дорожка 16 с разрывом |
| Счётчик | `View::badge`, `Tab::badge` | Системный красный | Error и On Error |
| Предупреждение | `Scene::alert` | Панель шириной до 300 | Панель шириной до 312 и отступами 24 |
| Команды | `Page::toolbar`, `BottomToolbar::new` | Группы команд сверху или снизу | Верхний `App bar`, плавающий `Toolbar` в содержимом или `Bottom app bar` через `Page::bottom_bar` |
| Основная навигация | `Tabs` | Отдельная плавающая панель высотой 62 | Нижняя панель 64 с индикатором 56 × 32 или боковая шириной 96 |

`Search::leading_action` добавляет команду в начале строки поиска в обеих темах. Она остаётся доступной при вводе. В широком окне HIG `Search::toolbar_on_wide(true)` переносит поиск на панель с командами `Page::toolbar` или под верхние вкладки. В профиле `page` нет панели команд, поэтому поиск остаётся над содержимым. Пример панели с поиском доступен по запросу `Figma.Toolbar - Top - iPad`.

В полном профиле `Navigation Drawer` — постоянная боковая панель Material 3. В `SidebarSplit::new` задайте странице меню `.sidebar_style(SidebarStyle::Standard)` и отметьте текущий пункт через `SidebarRow::selected(true)`. В узком окне страницы переходят в стек. Модальный вариант панели и расширенная `Navigation Rail` не поддерживаются.

`ListStyle::FullWidth` растягивает список до безопасных границ страницы. Модификатор `.list_row_insets(36, 16)` задаёт отступы содержимого строки и разделителя. Если значение уже есть в подписи, `.value_label_hidden(true)` скрывает повторяющееся число у ползунка, счётчика или индикатора прогресса, сохраняя его доступным для экранного диктора.

Размеры указаны в CSS-пикселях при стандартном масштабе и достаточном месте. Содержимое, системные отступы, клавиатура и переменные приложения влияют на доступный размер. На [iPhone Duo](https://developer.apple.com/design/human-interface-guidelines/designing-for-iphone-duo) панель использует внешний край окна. Если система отвела PWA только часть экрана, команды остаются внутри неё. Для двух, трёх, четырёх и пяти вкладок высота панели HIG составляет 110, 177, 210 и 260 при наличии свободного места. При нехватке высоты панель прокручивается.

В Material 3 тема выбирает светлую или тёмную схему по `color-scheme`. При `prefers-contrast: more` для встроенных ролей используются пары Light High Contrast и Dark High Contrast. Заданные вручную цвета имеют приоритет. Для собственной пары `Accent`, `Danger` или `SecondaryContainer` Sloy подбирает чёрный или белый текст отдельно в светлом и тёмном режимах. Для явного выбора задайте `OnAccent`, `OnDanger` или `OnSecondaryContainer`.

```rust
use sloy::{colors::material3, ColorRole, Theme};

pub fn meetings() -> Theme {
    Theme::material3()
        .color_pair(ColorRole::Accent, material3::TERTIARY)
        .color_pair(ColorRole::OnAccent, material3::ON_TERTIARY)
        .color_pair(ColorRole::SecondaryContainer, material3::TERTIARY_CONTAINER)
        .color_pair(ColorRole::OnSecondaryContainer, material3::ON_TERTIARY_CONTAINER)
}
```

[Панель навигации](https://developer.android.com/develop/ui/compose/components/navigation-bar) и [переключатель](https://developer.android.com/develop/ui/compose/components/switch) в Compose полезны при переносе состояния и действий. Выбор темы меняет визуальные параметры существующих элементов. За разметку, обработку жестов, доступность и сохранение значений отвечает веб-слой Sloy.
