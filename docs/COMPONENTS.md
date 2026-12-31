# Компоненты Sloy 0.2

В приложении выполните `node agent.mjs ui --json`, а в SDK или исходниках фреймворка — `node scripts/sloy.mjs agent ui --json`. Список строится по локальному Rust API с учётом профиля проекта. Запрос `node agent.mjs ui HStack --json` найдёт `View::row`. Для поиска по назначению подходят запросы `карточка` и `цвет текста`. Уточните область через `--kind view` или `--kind modifier`.

## Экраны в стиле SwiftUI

Подключите `sloy::ui::*` рядом с `sloy::prelude::*`, чтобы описывать экраны в привычной записи. Функции и три стека `vstack!`, `hstack!` и `zstack!` возвращают обычные `View`, а `children!` возвращает `Vec<View<M>>`, поэтому с представлениями работают модификаторы, `region`, `View::select` и собственные функции.

```rust
use sloy::prelude::*;
use sloy::ui::*;

#[derive(Deserialize, Serialize)]
enum Action {
    Name,
    Notify,
    Greet,
}

fn profile(name: &State<String>, notify: &State<bool>) -> View<Action> {
    vstack! {
        spacing: 12;
        hstack! {
            alignment: Align::Center, spacing: 12;
            text("Профиль").font_weight(FontWeight::Semibold),
            spacer(),
            switch("Уведомления", notify.binding(Action::Notify)),
        },
        text_field("Имя", name.binding(Action::Name)),
        if !name.get().trim().is_empty() {
            button("Поприветствовать", Action::Greet),
        },
    }
    .padding(16)
}

#[derive(Default)]
struct Model {
    name: State<String>,
    notify: State<bool>,
}

impl Model {
    fn on_event(&mut self, event: UiEvent<Action>, cx: &mut Context<Self>) -> AppResult {
        if let UiEvent::Action(Action::Greet) = event {
            cx.toast(format!("Привет, {}!", self.name.get().trim()));
        }
        Ok(())
    }
}

impl Application for Model {
    type Action = Action;
    type Record = ();
    const TRACK_VIEW: bool = true;

    bindings! {
        update => on_event;
        Action::Name => name,
        Action::Notify => notify,
    }

    fn view(&self) -> Scene<Action> {
        let body = self.region("profile", |app| profile(&app.name, &app.notify));
        Page::new("Профиль", body).into()
    }
}

#[test]
fn profile_scenario() -> AppResult {
    use sloy::testing::{TestApp, ViewUpdate};
    let mut app = TestApp::<Model>::start()?;
    app.track_updates()?;
    app.input(Action::Name, "Ада")?;
    assert_eq!(app.view_update(), Some(&ViewUpdate::Regions(vec!["profile".into()])));
    app.set_checked("Уведомления", true)?;
    assert_eq!(app.view_update(), Some(&ViewUpdate::Regions(vec!["profile".into()])));
    app.tap("Поприветствовать")?;
    assert_eq!(app.toasts().collect::<Vec<_>>(), ["Привет, Ада!"]);
    Ok(())
}
```

Параметры `alignment` и `spacing` у `vstack!` и `hstack!`, а также `alignment` у `zstack!` необязательны, модификаторы `.gap(...)` и `.align(...)` остаются доступны. `vstack!`, `hstack!` и `zstack!` возвращают `View<M>`, а `children!` возвращает `Vec<View<M>>`.

`State::binding(action)` только объединяет `State` с действием. Зависимость читается при построении контрола, например внутри `text_field` или `switch`, а для собственного контрола вызовите `Binding::into_parts`. Без `bindings!` контрол с `.binding` по-прежнему отправляет обычный `UiEvent::Input` или `UiEvent::Toggle`, и значение записывает ручной `update` или `handle`.

Макрос `bindings!` доступен как `sloy::bindings!`, `sloy::ui::bindings!` и `bindings!` через `use sloy::ui::*;` во всех профилях. Он генерирует обязательный `update` у `Application` или `handle` у `UiApp`, поэтому второй такой метод в том же `impl` объявлять не нужно.

В `bindings! { update; Action::Name => name, Action::Notify => notify, }` каждое перечисленное действие один раз вызывает `State::set`. Подходят `Input` для `State<String>` и `State<i32>` и `Toggle` для `State<bool>`.

Строка `update => on_event;` или `handle => on_event;` передаёт остальные события вашему обработчику той же сигнатуры целиком. Без неё необработанные события возвращают `Ok(())`. Свой метод объявляйте в отдельном `impl Model`, а не внутри `impl Application` или `impl UiApp`.

Свои проверки, ограничения диапазона, преобразования и эффекты оставляйте в этом обработчике, не перечисляя действие в `bindings!`. Повторный ввод с равным значением остаётся в автоматической ветке, и свой обработчик не вызывается. Невалидный или переполняющий `i32` возвращает `Err` без изменения `State` и без вызова обработчика. Автосохранения на диск или в БД нет. Справку в созданном проекте покажет `node agent.mjs api 'bindings!' --json`.

| SwiftUI | Sloy |
| --- | --- |
| `VStack(spacing: 12) { … }.padding(16)` | `vstack! { spacing: 12; … }.padding(16)` |
| `HStack(alignment: .center, spacing: 12) { … }` | `hstack! { alignment: Align::Center, spacing: 12; … }` |
| `ZStack { … }` и `ZStack(alignment: .bottomTrailing) { … }` | `zstack! { … }` и `zstack! { alignment: Anchor::BottomEnd; … }` |
| `Spacer()`, `Text("…")`, `Button("…") { … }` | `spacer()`, `text("…")`, `button("…", Action::…)` |
| `TextField("Имя", text: $name)` | `text_field("Имя", self.name.binding(Action::Name))` |
| `TextField("Имя", text: $name).onSubmit { … }` | `submit_field("Имя", self.name.binding(Action::Name), Action::Greet)` |
| `TextEditor(text: $bio)` | `text_editor("О себе", self.bio.binding(Action::Bio))` |
| `Toggle("…", isOn: $flag)` | `toggle("…", self.flag.binding(Action::…))` для флажка и `switch("…", self.flag.binding(Action::…))` для выключателя |
| `if`, `ForEach` | `if cond { … } else { … }` и `for row in rows { … }` внутри стека или `children! { … }` для `View::list` |
| `ForEach(rows, id: \.id) { row in … }` | `for row in rows { … .key(row.id) }` |
| `NavigationStack { … }` | `navigation_stack! { path: self.path.get(), back: Action::Back, Route::Home => ("home", body.navigation_title("Домой")), Route::Detail(id) => (format!("detail-{id}"), body.navigation_title("Детали")) }` в полном профиле, `stack` и `stack-images`, в `page` один `Page` |
| `NavigationLink("Открыть", value: route)` | `sloy::ui::navigation_link("Открыть", Action::Open(route))` во всех профилях, для выделенной строки есть `View::navigation_link(…, selected, …)` |
| `.navigationTitle("Профиль")` | `.navigation_title("Профиль")` у `View` создаёт `Page`, у `Page` меняет заголовок |
| `.sheet(item: $editing) { id in … }` и `.sheet(isPresented: $open) { … }` | `stack.sheet_if(open, build)` и `stack.sheet_item(editing, build)` в полном профиле, замыкание строит `Sheet` только при показе. `scene.sheet(Sheet::new(…))` остаётся |

Обычный `text_field` при вводе шлёт `UiEvent::Input(Action::Name, text)`, а `submit_field` дополнительно по Enter шлёт `UiEvent::Action(Action::Greet)` без текста. Ввод и подтверждение можно обрабатывать разными действиями.

В `sloy::ui::*` есть также привязанные контролы.

- `search_field` и `picker` принимают `Binding` для `State<String>`, например `search_field("Поиск", self.query.binding(Action::Search))` и `picker("Раздел", self.section.binding(Action::Section), [("program", "Программа"), ("settings", "Настройки")])`, и доступны во всех профилях.
- `stepper` и `slider` принимают `Binding` для `State<i32>`, например `stepper("Гости", self.guests.binding(Action::Guests), 1..=8)` и `slider("Громкость", self.volume.binding(Action::Volume), 0..=10)`, и доступны во всех профилях.
- `date_picker("Дата", self.day.binding(Action::Day))` и `time_picker("Время", self.time.binding(Action::Time))` принимают `Binding` для `State<String>` и доступны только в полном профиле.

Числовой `Input` от `stepper` и `slider` приходит десятичной строкой. С `bindings!` для `State<i32>` макрос разбирает её сам. `View::stepper` и `View::slider` ограничивают показываемое значение, но диапазон модели из `view` макросу неизвестен. Поэтому формально допустимый `i32`, например `-7` для `0..=10`, из прямого `UiEvent::Input` будет записан. Для проверки диапазона оставьте это действие в своём обработчике и не перечисляйте его в `bindings!`. В своём обработчике строку нужно разобрать явно и записать `i32` в `State`. Обычные `View::…` и свои функции можно писать внутри макросов наравне с `text`, `button` и `text_field`. Модификаторы применяются по порядку слева направо к представлению. Учитывайте границы, `.padding(16).surface(Surface::Panel)` включает отступ в фон, тогда как `.surface(Surface::Panel).padding(16)` рисует фон внутри. Повтор одного свойства на одной границе заменяет предыдущее значение. Примеры синтаксиса покажут команды `node agent.mjs ui 'vstack!' --json` и `node agent.mjs ui Binding --json`.

### Навигация и лист

Списки, стек и формы удобно собирать по маршруту из `State<Navigation<Route>>`. Шаблон `navigation_stack!` сопоставляет `&Route` с ветками `Route::… => (ключ, Page)`, а `navigation_link` отправляет переход в модель. Заголовок задаёт `.navigation_title` у `View` или `Page`.

`navigation_link` и `.navigation_title` работают во всех профилях. Стек доступен в полном профиле, `stack` и `stack-images`, а в `page` остаётся один `Page`. Листы `.sheet_if` и `.sheet_item` доступны только в полном профиле, `scene.sheet(Sheet::new(…))` остаётся для готового листа.

У `Page`, `Stack` и `Scene` есть `.when`, `.when_some` и `.modifier` с замыканиями `FnOnce`. `.when` и `.when_some` пропускают замыкание при `false` или `None`, а `.modifier` вызывает переданное замыкание всегда. Повторяемую настройку стека удобно передавать в `.modifier` готовой функцией вида `stack -> stack`, новый тип для этого не нужен.

```rust
use sloy::prelude::*;
use sloy::ui::*;

#[derive(Debug, PartialEq, Deserialize, Serialize)]
enum Route {
    List,
    Order(u32),
}

#[derive(Deserialize, Serialize)]
enum Action {
    Open(Route),
    Back,
    Edit(u32),
    Draft,
    Cancel,
    Save,
}

#[derive(Clone, PartialEq)]
struct Order {
    id: u32,
    title: String,
}

struct Model {
    orders: State<Vec<Order>>,
    path: State<Navigation<Route>>,
    editing: State<Option<u32>>,
    draft: State<String>,
}

impl Default for Model {
    fn default() -> Self {
        Self {
            orders: State::new(vec![
                Order { id: 7, title: "Самокат".into() },
                Order { id: 9, title: "Рюкзак".into() },
            ]),
            path: State::new(Navigation::new(Route::List)),
            editing: State::new(None),
            draft: State::new(String::new()),
        }
    }
}

fn list(orders: &State<Vec<Order>>) -> Page<Action> {
    View::list(children! {
        for order in orders.get() {
            navigation_link(order.title.as_str(), Action::Open(Route::Order(order.id)))
                .key(order.id),
        }
    })
    .navigation_title("Заказы")
}

fn detail(orders: &State<Vec<Order>>, id: u32) -> Page<Action> {
    let order = orders.get().iter().find(|order| order.id == id);
    let title = order.map(|order| order.title.as_str()).unwrap_or("Заказ не найден");
    let body = vstack! {
        spacing: 12;
        text(title),
        if order.is_some() {
            button("Изменить", Action::Edit(id)),
        },
    }
    .padding(16);
    Page::new("Заказ", body)
        .when_some(order, |page, order| page.navigation_title(format!("Заказ № {}", order.id)))
}

impl Model {
    fn on_event(&mut self, event: UiEvent<Action>, _cx: &mut Context<Self>) -> AppResult {
        match event {
            UiEvent::Action(Action::Open(route)) if self.path.get().current() != &route => {
                self.path.update(|path| path.push(route));
            }
            UiEvent::Action(Action::Back) if self.path.get().can_go_back() => {
                self.path.update(|path| path.back());
            }
            UiEvent::Action(Action::Edit(id)) => {
                let title = self.orders.get().iter().find(|order| order.id == id)
                    .map(|order| order.title.clone()).unwrap_or_default();
                self.draft.set(title);
                self.editing.set(Some(id));
            }
            UiEvent::Action(Action::Cancel) => {
                self.editing.set(None);
            }
            UiEvent::Action(Action::Save) => {
                let Some(id) = *self.editing.get() else { return Ok(()) };
                let title = self.draft.get().trim().to_string();
                if !title.is_empty() {
                    let mut orders = self.orders.get().clone();
                    if let Some(order) = orders.iter_mut().find(|order| order.id == id) {
                        order.title = title;
                    }
                    self.orders.set(orders);
                }
                self.editing.set(None);
            }
            _ => {}
        }
        Ok(())
    }
}

impl Application for Model {
    type Action = Action;
    type Record = ();
    const TRACK_VIEW: bool = true;

    bindings! {
        update => on_event;
        Action::Draft => draft,
    }

    fn view(&self) -> Scene<Action> {
        let editing = *self.editing.get();
        navigation_stack! {
            path: self.path.get(),
            back: Action::Back,
            Route::List => ("list", list(&self.orders)),
            Route::Order(id) => (format!("order-{id}"), detail(&self.orders, *id)),
        }
        .when(self.path.get().can_go_back(), |stack| stack.back_label("К заказам"))
        .sheet_item(editing, |id| {
            Sheet::new(
                format!("edit-{id}"),
                "Правка заказа",
                self.region("order-draft", |app| {
                    text_field("Название", app.draft.binding(Action::Draft))
                }),
                Action::Cancel,
                Action::Save,
            )
            .labels("Отмена", "Сохранить")
        })
    }
}

#[test]
fn order_scenario() -> AppResult {
    use sloy::testing::{TestApp, ViewUpdate};
    let mut app = TestApp::<Model>::start()?;
    app.track_updates()?;
    app.tap("Самокат")?;
    assert_eq!(app.model().path.get().current(), &Route::Order(7));
    app.tap("Изменить")?;
    app.input(Action::Draft, "Велосипед")?;
    assert_eq!(
        app.view_update(),
        Some(&ViewUpdate::Regions(vec!["order-draft".into()])),
    );
    app.tap("Отмена")?;
    assert_eq!(app.model().orders.get()[0].title, "Самокат");
    assert!(app.control("Название").is_err());
    app.input(Action::Draft, "Черновик")?;
    assert_eq!(app.view_update(), Some(&ViewUpdate::Reconcile));
    assert_eq!(app.model().draft.get().as_str(), "Черновик");
    app.tap("Изменить")?;
    assert_eq!(app.model().draft.get().as_str(), "Самокат");
    app.input(Action::Draft, "Велосипед")?;
    assert_eq!(
        app.view_update(),
        Some(&ViewUpdate::Regions(vec!["order-draft".into()])),
    );
    app.tap("Сохранить")?;
    assert_eq!(app.model().orders.get()[0].title, "Велосипед");
    app.tap("К заказам")?;
    assert_eq!(app.model().path.get().current(), &Route::List);
    app.action(Action::Back)?;
    assert_eq!(app.model().path.get().current(), &Route::List);
    assert_eq!(app.view_update(), Some(&ViewUpdate::Unchanged));
    app.tap("Велосипед")?;
    assert_eq!(app.model().path.get().current(), &Route::Order(7));
    assert_eq!(app.model().orders.get()[0].title, "Велосипед");
    app.action(Action::Open(Route::Order(7)))?;
    assert_eq!(app.model().path.get().path().len(), 2);
    assert_eq!(app.view_update(), Some(&ViewUpdate::Unchanged));
    Ok(())
}
```

В модели `editing` хранит только идентификатор открытой записи, а `.sheet_item(editing, …)` строит лист лениво. Замыкание листа получает только `id`, а `.sheet_if(open, …)` не получает ничего. Отмена и подтверждение передаются в `Sheet::new` отдельными действиями `Action::Cancel` и `Action::Save`.

Пока лист скрыт, замыкание не вызывается и черновик из `State<String>` не читается. Поле в открытом листе вынесено в `self.region("order-draft", …)`, поэтому ввод в черновик обновляет только эту область и приходит как `ViewUpdate::Regions(vec!["order-draft".into()])`. После отмены регион снимается вместе с листом, и ввод в скрытый черновик приходит как `ViewUpdate::Reconcile` без пересборки сцены. Показ листа задан `State<Option<u32>>` явно, а для `bool` подойдёт `.sheet_if(open, || …)`.

Ключ в паре `(ключ, Page)` задаёт узел страницы в стеке и должен быть стабильным. Повторное открытие текущего маршрута не меняет путь. `Navigation::push` пропускает маршрут, равный текущему. В обработчике путь обновляется только при реальном изменении, а возврат только при `can_go_back()`. Цепочка `.when(self.path.get().can_go_back(), …)` меняет подпись возврата только когда возврат возможен, на корне замыкание не вызывается. Если один маршрут встречается на разной глубине, укажите после `back` строку `depth: depth,` и используйте `depth` в ключе и странице.

`bindings!` записывает в черновик только `Action::Draft`, остальные события получает `on_event` в отдельном `impl Model`. Отмена только убирает идентификатор правки. Запись меняет лишь сохранение, а при следующем открытии черновик снова берётся из записи.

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
| Calendar | `Calendar::new(label, day, on).into()` | Сетка месяца. `Input(on, "YYYY-MM-DD")` приходит только при выборе. День и время можно связать отдельно |
| DatePicker | `View::date_picker(label, value, on).date_range(min, max)` | `Input(on, "YYYY-MM-DD")`. Дата календаря без пересчёта в UTC |
| TimePicker | `View::time_picker(label, value, on)` | Локальное время в `Input(on, "HH:MM")`. Для даты и времени вместе используйте `date_input(DateMode::DatetimeLocal, …)` |
| TextEditor | `View::text_editor(label, value, edit)` | `Input(edit, text)` с переносами строк |
| DocumentEditor | `View::document_editor(collection, label, &doc, edit)` | `Input(edit, patch)`. Передайте изменение в `Document::apply` или `apply_stored` |
| ColorPanel | `ColorPanel::new(label, rgb, on).into()` | Цветная кнопка с панелью выбора. `Input(on, "#rrggbb")` и необязательная привязка прозрачности в процентах |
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
| NavigationLink | `ui::navigation_link(label, on)` и `View::navigation_link(title, selected, on)` | `Action(on)` для перехода без подписи и значка. Короткая форма передаёт `selected = false`, а `View::navigation_link` сохраняет выбранным `selected` |
| Tabs | `Tabs::new(selected, items, content)` | `Action(on)` от одной из видимых вкладок. Внутри можно разместить `Page` или `Stack` |
| Modal | `scene.sheet(Sheet::new(id, title, body, cancel, confirm))` | Действия подтверждения и отмены, отдельные события полей формы |
| Sheet – iPhone, iPad, Duo | `sheet.presentation_detent(SheetDetent::Medium)` | `Small`, `Medium`, `Large`, `FullScreen`. Для высоты по содержимому передайте `None` |
| Вложенная форма | `parent.sheet(child)` | Действия получает верхняя форма. При возврате сохраните `id` родителя |
| Popovers (iPad Only) | `sheet.popover(Popover::new("edit"))` | Пометьте исходную кнопку через `.popover_anchor("edit")` |

`options` содержит пары `(key, label)`. Ключи должны быть уникальными. С шагом по умолчанию у ползунка и счётчика доступны обе границы целочисленного диапазона. Значение из DOM проверяйте в Rust, даже когда браузер ограничивает ввод. `windowed_list` подходит для фиксированной высоты строки в CSS-пикселях. Для многострочных подписей используйте `View::section`.

### Цвет, прозрачность и сохранённая палитра

`View::color_well` открывает системное окно. `ColorPanel` открывает панель внутри приложения. На телефоне она появляется у нижней границы окна, на широком экране привязана к кнопке. Сетка содержит 120 значений sRGB из Color Picker. Та же привязка принимает точный HEX, каналы RGB, выбор в спектре и системный ввод. Если поле HEX содержит меньше шести цифр, модель сохраняет последний корректный цвет.

```rust
use sloy::prelude::*;

fn brush(rgb: u32, percent: u8, saved: &[u32]) -> View<&'static str> {
    ColorPanel::new("Цвета", rgb, "color")
        .opacity("Непрозрачность", percent, "alpha")
        .swatches(saved.iter().copied())
        .save_action("Сохранить цвет", "save")
        .mode_labels("Сетка", "Спектр", "Ползунки")
        .into()
}
```

Цвет и прозрачность обновляются сразу. При `UiEvent::Input("color", hex)` разберите строку `#rrggbb`. При `Input("alpha", percent)` проверьте целое число от 0 до 100. Если убрать `.opacity(...)`, выбор всегда непрозрачен. Крестик, Escape и «Назад» закрывают только палитру. При необходимости отмены храните черновик в модели формы до её подтверждения.

Кнопка «+» с `.save_action(...)` отправляет `Action("save")`. Добавьте текущий RGB в начало списка и верните список через `.swatches(...)`. Панель показывает первые девять образцов. Без обработчика новые цвета хранятся локально, пока компонент остаётся на экране. Без `.swatches(...)` у него есть начальный набор. Для пустой палитры передайте `.swatches([])`.

Проверки модели доступны через `app.set_color("Цвета", 0x0088ff)?;`, `app.set_slider("Непрозрачность", 50)?;` и `app.tap("Сохранить цвет")?;`.

### Календарь и местное время

`Calendar` показывает месяц прямо в форме. `.style(CalendarStyle::Compact)` открывает ту же сетку из кнопки. Язык страницы определяет подписи и первый день недели, если приложение не задало `.first_weekday(Weekday::Monday)`. Можно передать `.today("2026-04-01")` для часового пояса поездки. По умолчанию используется сегодняшний день на устройстве.

```rust
use sloy::prelude::*;

fn departure(day: &str, time: &str) -> View<&'static str> {
    Calendar::new("Отправление", day, "day")
        .style(CalendarStyle::Compact)
        .first_weekday(Weekday::Monday)
        .date_range("2026-04-01", "2026-05-31")
        .time("Время", time, "time")
        .into()
}
```

Храните день и время в модели как строки `YYYY-MM-DD` и `HH:MM`. При пустой дате сетка открывается на сегодняшнем дне в пределах диапазона. Границы включены. Перелистывание месяца и переход через заголовок меняют только положение курсора. Стрелки двигают его по дням и неделям, Page Up и Page Down по месяцам, с Shift по годам. Enter или пробел выбирает день. Если добавлено время, всплывающее окно остаётся открытым для его ввода. Для системного редактора даты есть `View::date_picker`.

Для проверки модели вызовите `app.set_date("Отправление", "2026-04-21")?;` и `app.set_date("Время", "09:41")?;`. Метод понимает также `DateMode::DatetimeLocal` со значением вида `2026-04-21T09:41`. Невозможные даты, неверные форматы и выход за границы дают ошибку до отправки `Input`.

### Поля и кнопки Material 3

В `Theme::material3()` элемент `FormField` по умолчанию получает контур и плавающую подпись. Для заливки с нижней линией задайте `.field_style(FieldStyle::Filled)`. Выбор оформления не меняет привязку ввода, позицию курсора и правила проверки. HIG сохраняет свою компоновку. В компактном профиле Page доступно обычное `View::field`.

```rust
use sloy::prelude::*;

fn editor(name: &str) -> View<String> {
    View::column([
        FormField::new("Имя", name, "edit".into())
            .field_style(FieldStyle::Filled)
            .hint("Как указано в профиле")
            .into(),
        View::button("Сохранить", "save".into())
            .button_style(ButtonStyle::Elevated)
            .control_size(ControlSize::Medium),
    ]).theme(Theme::material3())
}
```

У кнопок и горизонтальных ползунков Material 3 доступны `ControlSize::ExtraSmall`, `Small`, `Medium`, `Large` и `ExtraLarge`. На концах шкалы компоненты без дополнительных размеров используют ближайший вариант. Кнопки сохраняют область нажатия от 48 точек в Material 3, даже когда видимая часть меньше.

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

`Sheet::presentation_detent` задаёт исходную высоту шторки. При смене высоты с тем же `id` сохраняются элементы формы. При появлении клавиатуры форма укладывается в доступное место.

- `Small` показывает заголовок и команды. Нажатие на заголовок, Enter, пробел и движение вверх раскрывают форму до `Medium`. При сворачивании фокус переходит с поля на заголовок. Повторная отрисовка с тем же `id` сохраняет выбранное положение. С `autofocus()` форма сразу открывается развёрнутой.
- `Medium` и `Large` оставляют видимой часть родительского экрана на телефоне. Потяните за заголовок вниз, чтобы отменить ввод. Для раскрытой `Small` первое движение вниз сворачивает форму. Перед закрытием действуют `interactive_dismiss_disabled` и `confirm_discard`.
- `FullScreen` занимает всё доступное окно. Форма закрывается явной командой или через Back с учётом правил отмены. Свайп вниз её не закрывает.

В HIG раскрытая шторка с заданной высотой на внешнем дисплее Duo ставит команды у края окна, на внутреннем дисплее переносит их к заголовку. На широком экране iPad форма открывается по центру. Для действия из одной из двух панелей на раскрытом Duo укажите `presentation_side(WindowSide::Left)` или `Right`. Стороны физические и сохраняются при смене направления текста. Если браузер уже выделил приложению одну половину, шторка остаётся внутри неё. Без явного выбора в общем окне используется центр.

Для панели свойств в HIG добавьте к шторке `.presentation_detent(SheetDetent::Medium).background_dimmed(false)`. Фон останется видимым без затемнения. Шторка сохраняет модальность, поэтому элементы за ней не получают нажатия и фокус. По умолчанию фон затемняется.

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

### Края списка и отступы строк

Выберите `ListStyle::InsetGrouped` для отдельной группы настроек или `ListStyle::FullWidth` для непрерывного списка от края до края. Стиль можно задать списку, секции или колонке из секций в теле страницы. В HIG ширина группы на iPad ограничена 648 точками. Полноширинный список сохраняет безопасные области устройства и место для панели Duo. Обычные `Grouped` и `Plain` подходят для вложенного содержимого.

```rust
use sloy::{ListStyle, View};

fn index() -> View<String> {
    View::column([
        View::section("А", [
            View::button("Архив", "archive".into()),
            View::button("Адреса", "addresses".into()).list_row_insets(36, 16),
        ]),
        View::section("Б", [View::button("Билеты", "tickets".into())]),
    ]).list_style(ListStyle::FullWidth)
}
```

`.list_row_insets(36, 16)` отсчитывает оба расстояния от края группы, перемещая разделитель вместе со строкой. В RTL первый аргумент задаёт расстояние справа. В узкой колонке Sloy ограничивает отступ, чтобы сохранить место для действия.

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

`Search::leading_action("Папки", Icon::Sidebar, "folders")` заменяет лупу в начале строки кнопкой. Она остаётся доступной во время ввода. С другой стороны `.accessory("Фильтры", Icon::Filter, "filters")` уступает место очистке, пока запрос не пуст. Обеим кнопкам нужны непустые доступные названия. Для своих пиктограмм используйте `Symbol::asset`. В интерфейсе справа налево кнопки меняются сторонами.

Эти настройки работают и в компактном Page. В TypeScript поле `leadingAction` принимает такую же тройку, как `accessory`. При создании `Search` напрямую через литерал Rust укажите `leading_action: None` для обычной лупы или используйте `Search::new`.

В теме HIG вызов `Page::searchable(Search::new("Поиск", query, "edit").toolbar_on_wide(true))` ставит поиск рядом с командами горизонтальной панели, когда ширина содержимого страницы достигает 696 точек. Если строку занимают верхние вкладки, поле располагается под ними. На узком экране и рядом с вертикальной панелью Duo поиск остаётся над содержимым. При изменении ширины сохраняются фокус, выделение и незавершённый ввод. По умолчанию поле закрепляется в области прокрутки.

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

## Боковая панель и детали

`SidebarSplit` связывает две страницы. По умолчанию при ширине от 640 CSS-пикселей они видны рядом. В узком окне отображается страница, которую выбрала модель. Пример обработчика должен устанавливать `opened` при `Action("open")` и сбрасывать его при `Action("back")`.

```rust
use sloy::prelude::*;

fn library(opened: bool) -> Scene<&'static str> {
    let albums = Page::new(
        "Медиатека",
        SidebarRow::new("Альбомы", "open").selected(opened).into(),
    ).sidebar_style(SidebarStyle::Standard);
    let photos = Page::new("Альбомы", View::text("Поездки"));
    SidebarSplit::new(albums, photos, "back")
        .show_detail(opened)
        .back_label("Медиатека")
        .sidebar_width(320)
        .into()
}
```

На узком экране хост добавляет на страницу деталей кнопку возврата в боковую панель, если у страницы ещё нет собственной команды `Placement::Navigation`. Возврат с края экрана и команда хоста Back отправляют `back`. Корневая страница и раскрытая пара не перехватывают Back. У страниц собственная прокрутка. Изменение ширины сохраняет их узлы. Внутри `Tabs::new` можно использовать ту же пару. `TestApp` работает с компактным маршрутом, который возвращает `current()`.

Ширина панели ограничена половиной окна. Для отдельного окна можно включить `.windowed(true)`. В широком режиме это скругляет края. Состояние фона следует за фокусом окна. `.active(false)` позволяет хосту задать приглушённый фон, сохранив доступность команд. Для трёх страниц с дополнительным выдвижным меню есть `Split`.

## Переходы, формы и команды

У вкладки есть стабильный ключ, подпись, символ и собственное действие. Храните выбранный ключ и пути `Navigation` у модели. В `Tabs::new` передавайте содержимое активного раздела. Вкладки располагаются снизу на телефоне, вдоль края в широком окне и в общей боковой полосе на Duo. Стрелки перемещаются по оси панели, а Home и End выбирают первый и последний разделы. [Пример трёх вкладок](APPLICATIONS.md#данные-вкладки-и-поиск).

В `scene.sheet(form).alert(prompt)` закрытие предупреждения оставляет форму и её черновик на экране. После обработки события верните сцену без предупреждения. Стабильный `id` сохраняет открытый диалог, смена `id` заменяет его. Для меню `MenuAction::new(label, on)` поддерживает `.symbol(Icon::Star)`, `.selected(true)`, `.disabled(true)` и `.destructive()`.

В полях даты и времени браузер выбирает локализованный интерфейс. При очистке поля модель получает пустую строку. Указывайте границы в том же формате, что и значение, и проверяйте их в модели перед сохранением.

## Действия и жесты

В полном профиле задайте команду через `ActionItem::new(id, label, on)`. Её можно показать сразу в нескольких местах. Каждое срабатывание отправляет в модель одно событие `UiEvent::Action(on)`.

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
| `ActionItem::swipe_tint(SwipeTint::Accent)` | В HIG доступны `Neutral`, `Accent`, `Success` и `Warning`. Цвет независим от `selected`. Опасная команда всегда получает роль `destructive` и соответствующий цвет, если задать `.destructive()`. |
| `.value_label_hidden(true)` | Оставляет подпись и скрывает отдельное число у степпера, слайдера и индикатора прогресса. Подходит, когда текущее значение уже есть в подписи. Число остаётся доступным для экранного диктора. Вложенный `.value_label_hidden(false)` возвращает его на экран. |
| `.labels_hidden(true)` для строки со свайпом | У команд со значком останется доступное имя. Команда без значка сохранит подпись. По умолчанию HIG показывает подпись рядом со значком или под ним и учитывает ширину строки. |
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

Соседние команды с одинаковым путём объединяются. Повторите `.submenu(...)` для каждого уровня. Укажите `.initially_expanded(true)` на одной команде, чтобы при открытии восстановить путь до неё. Это сохраняет запрет на выбор отключённых действий. Стрелка в сторону чтения открывает уровень. Обратная стрелка, Escape или системная кнопка «Назад» возвращают на уровень выше. `.separator()` добавляет разделитель без заголовка. В телефонном меню HIG обычные строки имеют высоту от 44 точек, компактные через `ControlSize::Small` от 40. Длинные названия переносятся.

В широком окне HIG от 681 точки вне Duo применяется макет iPad. У отдельного меню ширина 250 точек, высота строки от 40, размер текста 15. Если сбоку хватает места и браузер поддерживает Popover API, первый уровень открывается рядом. При сужении окна команды остаются в том же меню и раскрываются под родительским пунктом.

Чтобы разместить превью и меню раздельно, добавьте `.alignment(MenuAlignment::Leading)` или `Trailing` к `MenuPanel::new().preview(view)`. В широком окне команды займут место сбоку от превью, в узком — под ним. Оба блока остаются внутри одного модального окна. По умолчанию ширина превью 351 точка. Для карточки своего размера задайте `.width(370)` или `.frame(370, 160)` на корневом представлении превью. SDK учитывает доступную ширину окна и сохраняет место под команды.

### Диалоги и привязка действий

Покажите список действий у элемента, откуда его вызвали. `.popover_anchor("document")` на представлении и `.action_anchor("document")` на диалоге используют одно имя. Поиск ограничен текущей страницей или верхней открытой формой. При отсутствии уникального видимого элемента диалог остаётся по центру. Так же ведут себя диалоги с полями ввода или отдельным подтверждением.

```rust
use sloy::prelude::*;

fn actions() -> Scene<&'static str> {
    let edit = View::button("Правка", "open").popover_anchor("document");
    let page: Scene<_> = Page::new("Документ", edit).into();
    page.alert(Alert::new("actions", "Документ", "Выберите действие", "cancel")
        .actions([AlertAction::new("Перенести", "move"),
                  AlertAction::new("Удалить", "delete").destructive()])
        .dismiss_label("Отмена")
        .action_anchor("document"))
}
```

На Duo с развёрнутым внутренним экраном укажите физическую сторону через `.presentation_side(WindowSide::Left)` или `Right`. По умолчанию диалог наследует сторону формы. `Full` центрирует его на обеих половинах. В портретном режиме внешнего экрана Sloy учитывает место для системной полосы только в пределах доступной приложению ширины.

### Команды выделения

Для выделенных объектов в приложении передайте `View::edit_menu` до трёх основных команд и остальные действия. У каждой команды есть стабильный идентификатор. Панель и раскрытое меню используют одно текущее действие и одно сочетание клавиш.

```rust
use sloy::prelude::*;

fn selection(has_destination: bool) -> View<&'static str> {
    View::edit_menu("Команды выделения", [
        ActionItem::new("pin", "Закрепить", "pin").symbol(Icon::Pin),
        ActionItem::new("move", "Перенести", "move").disabled(!has_destination),
        ActionItem::new("hide", "Скрыть", "hide"),
        ActionItem::new("remove", "Удалить", "remove")
            .destructive().menu_style(MenuStyle::new().separator()),
    ])
}
```

Панель показывает целые подписи до первого раздела или подменю. Если все команды поместились, кнопка раскрытия скрывается. При увеличении шрифта или сужении окна полный список открывается по стрелке. На широком окне первое подменю может открыться рядом. Для компактной группы с символами в раскрытом списке добавьте основным командам `.menu_style(MenuStyle::new().control_group())`.

Приложение решает, когда показать панель, и передаёт ей свои действия. Выделение текста в системных полях, меню браузера и доступ к буферу обмена остаются под управлением платформы.

### Кнопка и отмена

`ActionItem::new("pin", "Закрепить", "pin").symbol(Icon::Pin).quick_action()` помещает значок над подписью. У HIG базовый размер отдельного Quick Action составляет 70 × 57. Длинный текст переносится. Соберите группу в `View::flow`, чтобы при увеличении шрифта целая кнопка переходила на следующую строку. Внутри контекстного меню для ряда действий используйте `MenuStyle::new().control_group()`. Ширину там задаёт меню.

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

`State<T>` принадлежит модели и живёт между событиями. Создайте его один раз при инициализации, затем изменяйте из `handle` или `update`. Для компонента границу задаёт `View::component`, `View::component_with`, `View::select` или `View::select_with`. В `Application` с `TRACK_VIEW` чтения из `view` также отслеживаются.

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

### Независимые области Application

Включите `const TRACK_VIEW: bool = true;` в реализации `Application`. Состояние, прочитанное в `view`, управляет всей сценой. Состояние, прочитанное только в `self.region("counter", |app| View::text(app.count.get().to_string()))`, обновляет эту область. Если одно значение прочитали в двух областях, Sloy обновит обе. Захватывайте только стабильные данные, например ключ записи. Для меняющегося обычного поля вызовите `cx.invalidate_view()`.

Объявляйте независимые области непосредственно при построении сцены. Обёртки, стили, обычные контейнеры и слоты страницы сохраняются. Внутри области подходят `View::component` и `View::select`. Вложенная область относится к внешней границе. Изменение обычного компонента вне области вызывает корневой `view()`, поскольку его замыкание может заимствовать временные значения. [Выбор области и тест](../templates/app/reactivity.md).

### Подписка на часть состояния

Если `self.messages` хранит несколько сообщений в одном `State`, для значка достаточно числа непрочитанных.

```rust
let badge = View::select(
    "unread",
    || self.messages.get().iter().filter(|m| !m.read).count(),
    |count| View::text(format!("Непрочитанные — {count}")),
);
```

Первое замыкание выбирает значение, второе строит представление по ссылке на него. Результат выбора должен реализовывать `PartialEq + 'static`. Удобно возвращать флаг, число или небольшую структуру. Ограничение относится только к результату. Оба замыкания могут заимствовать данные модели.

При изменении источника Sloy повторит выбор, когда дойдёт до компонента. Если результат прежний и остальные зависимости актуальны, второе замыкание пропускается. При условном чтении сохраняются источники последней выполненной ветки, даже если результат равен предыдущему. Дополнительные чтения `State` во втором замыкании влияют на построение напрямую. Например, изменение темы обновит оформление значка даже при прежнем числе сообщений.

Внутри селектора читайте все меняющиеся входы из `State`. `read` и `build` — `FnOnce`: Sloy не хранит замыкания между вызовами, а переиспользует выбранное значение и построенное тело. При актуальных зависимостях Sloy может пропустить `read` и `build`. Если от внешних данных зависят действие или другие параметры `build`, используйте один из вариантов:

1. Идентификатор читается из `State` внутри `read`: верните пару `(id, value)`, тогда сравниваются оба значения и `build` получает актуальный идентификатор.
2. Идентификатор нужен только для действия и не меняет источник: прочитайте его `State` внутри `build`. Дополнительный `get()` в `build` создаёт зависимость и перестраивает тело при смене идентификатора даже при равном значении.
3. Идентификатор приходит от родителя: родитель отслеживает его (читает `State` в `view` или области) и передаёт как `revision` в `View::select_with("row", revision, read, build)`. `read` возвращает только значение, а `build` захватывает внешний идентификатор. Новая ревизия перечитывает источник и перестраивает тело даже при равном значении; прежний первый аргумент сохраняет ключ DOM, а та же ревизия — кэш выбора и тела.

`View::component_with` обновляет только собственный компонент и сам по себе не обновляет захват вложенного `View::select` или `View::select_with`. Для строки динамической коллекции захватывайте устойчивый ключ и находите запись по нему. В [примере с переключателями](../templates/app/reactivity.md) порядок фиксирован, а в [шаблоне переписки](../templates/conversation/src/screens.rs) каждое сообщение выбирает реакцию и закладку по своему идентификатору.

### Внешние аргументы

Внешнее значение, вычисленное до входа в замыкание, не отслеживается автоматически. Передайте его версию явно. Учитывайте аргументы обработчиков, даже если текст кнопки тот же.

```rust
let id = self.selected_id;
let panel = View::component_with("detail", id, || {
    View::button("Открыть", Action::Open(id))
});
```

Изменение второго аргумента приводит к новому построению при сохранении ключа. Если внутри замыкания нет ни `State`, ни меняющейся версии, Sloy считает его результат постоянным, пока он присутствует и подтверждён. Родитель, который можно пропустить, тоже должен зависеть от меняющихся внешних аргументов. Для селектора с меняющимися внешними аргументами используйте один из трёх вариантов выше. `component_with` на границе не обновляет захват вложенного `select`/`select_with` самостоятельно. Побочные эффекты выполняйте в обработчике события.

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

Полный пример с `Application::update` и тестом ответа находится в [руководстве для проекта](../templates/app/conversation.md). Готовый шаблон `conversation` связывает эти компоненты в [двух колонках](../templates/conversation/src/screens.rs). Для поиска по API используйте `node agent.mjs ui "место чтения" --json`.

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

### Края прокрутки

По умолчанию у страницы фон для сгруппированных списков. Для документа на сплошной поверхности используйте `Page::new("Документ", body).background(ColorRole::Panel)`. Роль действует на весь экран и мягкие края прокрутки, учитывает текущую тему и сохраняет фон вложенных кнопок. При смене роли текущая позиция прокрутки сохраняется.

```rust
use sloy::prelude::*;

pub fn article(body: View<String>) -> Page<String> {
    Page::new("Статья", body)
        .scroll_edge_effect(ScrollEdge::Top, ScrollEdgeEffect::Soft(44))
        .scroll_edge_effect(ScrollEdge::Bottom, ScrollEdgeEffect::Hard(24))
}
```

`Soft` даёт постепенный переход к краю, `Hard` добавляет полупрозрачный фон
с чёткой границей. Число задаёт высоту в точках. `ScrollEdge::Both` настраивает
оба края за один вызов. Нулевая высота снимает эффект. Каждый край виден,
только пока за ним есть содержимое. Высота ограничена третью доступной области.
Закреплённый поиск и панель клавиатуры остаются открытыми для нажатия.

Плавное размытие в браузере имитируют маски поверх двух слоёв.
Если движок пропускает размытие фона, остаётся градиент. При повышенном
контрасте или сниженной прозрачности остаётся только линия.
По умолчанию слой и наблюдатель прокрутки отсутствуют.

### Форма у кнопки на широком экране

```rust
use sloy::prelude::*;

pub fn edit_title(open: bool, draft: &str) -> Scene<String> {
    let button = View::button("Правка", "open".into()).popover_anchor("editor");
    let page: Scene<String> = Page::new("Книга", button).into();
    if !open { return page; }
    page.sheet(Sheet::new(
        "title", "Правка",
        View::field("Название", draft, "draft".into()),
        "cancel".into(), "save".into(),
    ).popover(
        Popover::new("editor")
            .arrow(PopoverEdge::Top, PopoverAlignment::Start)
            .width(320)
    ).presentation_detent(SheetDetent::Medium))
}
```

Показывайте форму в ответ на `open`. При `cancel` или `save` уберите её из модели.
В широком окне указатель направлен на выбранный элемент. `Top` задаёт верхний
край панели, поэтому содержимое располагается под кнопкой. Если места мало,
хост меняет сторону. `Leading` и `Trailing` учитывают направление письма.
По умолчанию высоту задаёт содержимое. Для фиксированной предпочтительной
высоты используйте `height`. Большое содержимое прокручивается внутри формы.

Выберите уникальное имя в пределах страницы или родительской шторки. Если
источник пропал, найдено несколько видимых элементов с тем же именем, окно
уже 681 CSS-пикселя или открыт Duo, та же форма остаётся обычной шторкой.
Повторное расширение окна сохраняет редактор. `TestApp` проверяет действия
формы. Привязку и положение указателя проверяйте в браузере.

### Команды над клавиатурой и поиск в документе

`Page::keyboard_bar` и `Sheet::keyboard_bar` показывают панель, пока в этой колонке
или шторке редактируют текст. Это работает и с внешней клавиатурой. Для вставки
фото или ссылки передайте `AccessoryBar::toolbar` с командами `ActionItem`.
Кнопки сохраняют выделение в поле. Саму вставку и права на доступ к данным
обрабатывает приложение.

`AccessoryBar::form` переводит фокус между доступными полями в порядке документа,
пропуская скрытые, заблокированные и доступные только для чтения. Стрелки
работают локально, а «Готово» снимает фокус и отправляет действие. Пустое
название убирает подпись над кнопками.

```rust
use sloy::prelude::*;

pub fn address(name: &str, city: &str) -> Page<String> {
    Page::new("Доставка", View::column([
        View::field("Имя", name, "name".into()),
        View::field("Город", city, "city".into()),
    ])).keyboard_bar(AccessoryBar::form(
        "Адрес", "Предыдущее поле", "Следующее поле",
        ActionItem::new("done", "Готово", "done".into()),
    ))
}

pub fn reader(text: &str, query: &str, replacement: &str, position: &str, has_matches: bool) -> Page<String> {
    Page::new("Статья", View::text(text)).bottom_bar(
        AccessoryBar::find(
            Search::new("Найти", query, "query".into()), position,
            ActionItem::new("up", "Предыдущее совпадение", "prev".into()).disabled(!has_matches),
            ActionItem::new("down", "Следующее совпадение", "next".into()).disabled(!has_matches),
            ActionItem::new("close", "Готово", "close".into()),
        ).find_options("Параметры", [
            ActionItem::new("words", "Целые слова", "words".into()).selected(false),
        ]).replacement(
            Search::new("Чем заменить", replacement, "replacement".into()),
            ActionItem::new("replace", "Заменить", "replace".into()).disabled(!has_matches),
        )
    )
}
```

Метод `replacement` добавляет отдельное поле и команду замены. Обрабатывайте
`Input("query", …)` и `Input("replacement", …)` раздельно. При нажатии Enter
во втором поле срабатывает доступная команда замены. Для отдельного действия
используйте `Search::submit`. Текст меняет сама модель. Пустая строка замены
позволяет удалить совпадение. Для поиска без замены опустите `replacement`.

Поле поиска само начинает сеанс ввода. Помещайте `AccessoryBar::search`
и `AccessoryBar::find` в `bottom_bar` или в содержимое экрана. Для ввода ссылки
подходит `AccessoryBar::url` с такой же привязкой `Search` и кнопкой закрытия.
Она переключает подсказки клавиатуры на URL, сохраняет введённый текст
и оставляет обработку адреса приложению. Модель решает,
как фильтровать данные, какую позицию показать (например, «3 из 6») и когда
закрыть панель. В `find` Enter вызывает следующее совпадение, Shift+Enter
возвращает к предыдущему. `Search::submit` заменяет действие Enter.
Escape сначала очищает запрос, затем вызывает закрытие. Пока пользователь
выбирает вариант ввода через IME, Enter остаётся у клавиатуры.
`TestApp` проверяет сообщения через `fill`, `submit` и `Target::action`.
Фокус, выделение и фактическую видимость панели проверяйте в браузере.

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
