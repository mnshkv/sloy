# sloy

Небольшая библиотека Rust для приложений, которые собираются в `wasm32-unknown-unknown`. Код приложения и тесты работают на обычном Rust без DOM.

Возможности Cargo соответствуют веб-слоям SDK. По умолчанию включён `extended-ui`. Он включает `stack`. При `default-features = false` доступны только страницы без панели команд. Для минимального стека добавьте `features = ["stack"]`. Отключённые варианты `View` и `Scene` не попадают в модуль Wasm. Использование неподдерживаемого компонента в модели приводит к ошибке компиляции.

В проектах с `default-features = false`, созданных до появления этих возможностей, включите `extended-ui` для сохранения прежнего набора компонентов. В пределах одной сборки Cargo объединяет возможности зависимостей. Сравнивайте размеры приложений, собирая каждое отдельно.

Для проекта с несколькими экранами подключите `use sloy::prelude::*;` и реализуйте `Application` с методами `update` и `view`. Для запуска используйте `sloy::app!(Model)` и веб-слой `mountApplication`. В `Context` доступны хранилище, HTTP, таймеры и состояние окна. Для проверки без сети есть `sloy::testing::TestApp`. [Полный пример приложения](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/APPLICATIONS.md).

Команды `cx.share`, `cx.copy_text`, `cx.set_badge` и `cx.keep_screen_awake` возвращают в модель `PlatformResult` через обработчик. [Пример и условия работы](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/PLATFORM.md). Для изображений предусмотрены `View::image` и `View::avatar_image`. `View::mesh_gradient` работает с CSS и необязательным модулем анимации в веб-слое.

Для компактной модели без этих возможностей в `Cargo.toml` приложения укажите `crate-type = ["cdylib", "rlib"]`. Реализуйте `UiApp` для модели с `Default`. Метод `handle` принимает `UiEvent<Action>`, метод `body` возвращает `Scene<Action>`. Добавьте в корень библиотеки `sloy::export!(MyApp)` и загрузите модуль через `mountScene` из `@sloy/ui`.

Если данные легко помещаются в маленький JSON, можно добавить `LocalState`, экспортировать `sloy::Local<MyApp>` и подключить `mountLocal`. Снимок сохраняется в открытом виде. Для коллекции документов используйте `RecordState`, `Stored<MyApp>` и `mountRecords`. `Changes` описывает выборку коллекции и отдельные изменения. `Document::apply_stored` применяет правку и ставит изменённые блоки в очередь. [Пример редактора на Rust](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/DOCUMENTS.md).

Для модели с наблюдаемым состоянием выберите `sloy::export!(MyApp, reactive)`. Прочитайте `self.count.get()` внутри `View::component("counter", || ...)`. После `self.count.set(n)` компонент заново строится при изменении значения или при отсутствии подтверждённой версии. `update` всегда отмечает состояние изменённым. Дополнительные аргументы учитывайте через `View::component_with(id, revision, build)`. Идентификаторы должны быть уникальны в области ближайшего внешнего компонента. Для самостоятельного компонента с собственным типом действий используйте `child.map(Action::Child)`.

Поддерживаются `Page`, `Stack`, `Tabs`, `Split`, `Sheet`, `Alert`, `MenuAction`, `ToolbarItem`, `View::column`, `row`, `grid`, `zstack`, `spacer`, `section`, `list`, `navigation_link`, `heading`, `text`, `field`, `submit_field`, `text_editor`, `document_editor`, `color_picker`, `picker`, `button`, `toggle`, `switch`, `segmented`, `stepper`, `slider`, `progress`, `labeled`, `disclosure`, `destination`, `code` и `copyable_code`. Для подвижных элементов списка задавайте `.key(id)`. Ключ должен быть уникальным внутри родителя. Модель передаёт роли команд. Направление панели, доступная высота, анимация и жесты обрабатываются браузерным слоем.

Для темы сцены используйте `scene.theme(Theme::material3().radius(16))`. Для отдельной группы есть `view.theme("hig")`. Кнопка `View::button("Сохранить", action).button_style(ButtonStyle::Prominent).style("save")` получает селектор `[data-sl-style="save"]`. Имена палитр определяются в CSS. [Пример оформления](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/THEMING.md).

Для поиска в колонке используйте `Page::searchable(Search::new("Поиск", &self.query, Action::Query))`. Модель получает строку в `UiEvent::Input`. Кнопку возврата к списку можно пометить `.collapsed_only()`, тогда она исчезнет при размещении колонок рядом.

Для формы с изменениями добавьте `.confirm_discard("Правки будут потеряны.")` при построении `Sheet`. Если жест закрытия и Escape не подходят, укажите `.interactive_dismiss_disabled(true)`. Кнопка отмены остаётся доступна.

Для большой секции с одинаковой высотой строк есть `View::windowed_list("Список", 56, items)`. Число задаёт высоту одной строки в CSS-пикселях. Чтобы ограничить построение и объём обмена с Wasm, используйте `View::lazy_list` с `ListRange`. Для строк переменной высоты передайте `RowHeight::estimated(72)` вместо фиксированного числа. В `windowed_list` и `lazy_list` Sloy измерит видимые строки и уточнит положение остальных. Поля для частой фильтрации можно хранить как `SearchKey`. Примените один `TextQuery` ко всем ключам.

Чтобы при вводе текста не строить неизменившиеся части экрана заново, включите `sloy::export!(MyApp, retained)` и реализуйте `UiApp::body_with`. Вызов `retained.view("items", version, || self.items_view())` пропустит вычисление, когда браузер уже применил эту версию. Используйте уникальное имя в сцене и меняйте версию при любом изменении данных или привязанных действий. В `body` вызовите `self.body_with(&sloy::Retained::default())` для полного кадра.

У `sloy::Local<MyApp>` дополнительный метод `LocalState::snapshot_version` позволяет возвращать версию сохраняемых данных. Обновляйте её при каждой записи и восстановлении. Без этого метода снимок передаётся при каждом событии.

## Лицензия

Sloy использует условия MIT с дополнительным ограничением для Anthropic в отношении Claude. Разработчикам разрешены Claude Code и Claude API. Сохраняйте полный текст `LICENSE` из комплекта поставки.
