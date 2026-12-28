# Sloy

Декларативный UI-фреймворк на Rust и WebAssembly для устанавливаемых веб-приложений. Модель, события и структура экрана описываются на Rust. Веб-слой `@sloy/ui` связывает их с DOM, сохраняет фокус и прокрутку, обрабатывает жесты и размещает команды с учётом размера окна.

**Выпуск 0.2 · Alpha 2** · [Скачать SDK](https://github.com/mnshkv/sloy/releases/download/v0.2.0-alpha.2/sloy-sdk.zip) · [Скачать каталог](https://github.com/mnshkv/sloy/releases/download/v0.2.0-alpha.2/sloy-catalog.zip) · [Все файлы выпуска](https://github.com/mnshkv/sloy/releases/tag/v0.2.0-alpha.2)

Готовые облегчённые проекты [Page](https://github.com/mnshkv/sloy/releases/download/v0.2.0-alpha.2/sloy-page.zip) и [Stack](https://github.com/mnshkv/sloy/releases/download/v0.2.0-alpha.2/sloy-stack.zip) можно скачать отдельно. [Как обновиться с Alpha 1](docs/SDK.md#обновление-модели-и-хоста)

[Первое приложение](docs/APPLICATIONS.md) · [Руководство](docs/FRAMEWORK.md) · [Компоненты](docs/COMPONENTS.md) · [Оформление](docs/THEMING.md) · [Системные API и графика](docs/PLATFORM.md) · [Документы](docs/DOCUMENTS.md) · [CLI и SDK](docs/SDK.md)

## Открыть каталог

Если у вас есть `sloy-sdk.zip` или `sloy-catalog.zip`, распакуйте архив и откройте `catalog.html` в браузере. В каталоге 45 интерактивных примеров с исходным кодом. Страница содержит сам модуль Wasm и работает без сети и сервера.

Для разработки из исходников понадобятся Node.js 22.13 или новее, npm и Rust через rustup. Версию Rust и цель `wasm32-unknown-unknown` задаёт [rust-toolchain.toml](rust-toolchain.toml).

```sh
git clone --branch v0.2.0-alpha.2 https://github.com/mnshkv/sloy.git
cd sloy
npm ci
npm run dev
```

Откройте адрес Vite. В [каталоге](examples/catalog/lib.rs) выберите компонент, измените значение и посмотрите, какое событие получит модель. Пример и его исходный код берутся из одного выражения Rust. При сохранении файла Rust сервер пересобирает Wasm. Ошибки компиляции выводятся поверх работающей версии.

В [примере «Приглашение»](docs/PLATFORM.md) можно собрать экран с переключением тем, анимированным фоном, выбором обложки из камеры или медиатеки и системным меню отправки. Для этого достаточно Rust и параметра `--shaders` при создании проекта. Без параметра фон остаётся статичным, код WebGL в приложение не включается.

## Настроить внешний вид

В разделе «Компоновка» откройте `Card`. В одном примере можно сравнить перенос карточки из SwiftUI, Jetpack Compose и Flutter в Rust. [Таблица соответствий и порядок модификаторов](docs/COMPONENTS.md#компоновка-и-перенос-компонентов).

В каталоге откройте «Оформление» или нажмите ◐. Здесь можно примерить HIG и Material 3, пять вариантов кнопки и выбрать размеры, затем скопировать код на Rust. В SDK есть автономный `themes.html` с выбором своих цветов для светлого и тёмного режима. После `npm run build` оба HTML-файла доступны в `examples/catalog/dist`.

Тему можно задать для всего приложения (`scene.theme("material3")`), части экрана (`view.theme("hig")`) или отдельного элемента. Для кнопки с `.style("save")` напишите правило `[data-sl-style="save"]` в `theme.css`. [Пример экрана и список переменных](docs/THEMING.md).

## Создать проект

Распакуйте `sloy-sdk.zip` и откройте терминал в каталоге `sloy-sdk`. Из исходников те же команды работают в корне репозитория после `npm ci`.

```sh
npm run new -- ../MyApp --name "Мой проект" --theme material3
cd ../MyApp
npm ci
npm run add -- screen user_profile --title "Профиль"
npm run add -- component profile_card
npm test
npm run dev
```

В шаблоне `app` новый экран автоматически появляется в списке на главной странице. Используйте `crate::components::profile_card::view("Анна")` в `src/screens/user_profile.rs`. [Пошаговый пример](docs/APPLICATIONS.md) показывает, как собрать приложение на Rust, сохранить настройки и проверить его без браузера.

| Шаблон | С чего начать |
| --- | --- |
| [app](templates/project/lib.rs) | `npm run new` создаёт чистый проект с `Application`, типизированными маршрутами и генераторами экранов и компонентов |
| [tabs](templates/tabs/src/lib.rs) | Вкладки с отдельными путями, запрос JSON, избранное в IndexedDB, поиск, отправка, счётчик на иконке и управление экраном |
| [minimal](templates/minimal/lib.rs) | Один экран, `State<i32>`, индикатор прогресса, пошаговый ввод и сохранение значения |
| [stack](templates/app/src/lib.rs) | Список, переход к форме, отмена свайпом и сохранение. Используется по умолчанию в `npm run create` |
| [split](templates/split/lib.rs) | Три колонки, поле поиска, фильтр и выбор раздела. На узком экране колонки открываются по очереди |
| [notes](templates/notebook/lib.rs) | Документы, папки, поиск, вложения, корзина и автономная работа. Экраны и действия написаны на Rust |

Параметр `--theme` необязателен. Доступны `hig` и `material3`. Каталог проекта должен быть новым. Генератор копирует библиотеки в `vendor`. После создания проекта исходный репозиторий ему не нужен. При разработке экран доступен во вкладке. Команда `npm run build` создаёт в `dist` версию для установки как PWA. В обычной вкладке этой версии открывается инструкция по установке. Для локальной проверки выполните `npm run serve`.

## Облегчённые проекты

Выберите веб-слой под навигацию приложения. Во всех вариантах работают Rust, Wasm, хранение данных на устройстве и обе темы.

| Для чего | Создание проекта | Веб-слой |
| --- | --- | --- |
| Один экран с формой, поиском или списком | `npm run create -- ../Counter --compact` | [Page](packages/sloy/README.md#одна-страница) |
| Переходы к деталям, жест возврата и панель команд Duo | `npm run create -- ../Trips --stack --compact` | [Stack](packages/sloy/README.md#стек-экранов) |
| Вкладки, несколько колонок, модальные окна или редактор документов | [Шаблоны](docs/SDK.md#создать-первый-проект) без `--compact` | Полный `@sloy/ui` |

В любом созданном проекте выполните `npm run build`, затем `npm run size`. Отчёт показывает размер всех файлов публикации в байтах до и после gzip. Можно [задать лимит для CI](docs/SDK.md#проверить-размер-сборки).

## Приложение с вкладками

```sh
npm run create -- ../Agenda --template tabs --theme material3
cd ../Agenda
npm ci
npm run dev
```

Откройте выступление, добавьте его в план и переключитесь между вкладками. [Экраны](templates/tabs/src/screens.rs) задают назначение кнопок. Sloy выбирает нижнюю или боковую навигацию по доступной области. В [модели](templates/tabs/src/lib.rs) подставьте URL своего API вместо локального `sessions.json`. [Тесты](templates/tabs/src/tests.rs) работают без сети и таймеров браузера.

## Приложение с документами

```sh
npm run create -- ../MyNotes --template notes --theme hig --name "Заметки"
cd ../MyNotes
npm ci
npm run dev
```

В [screens.rs](templates/notebook/screens.rs) собраны три колонки, панель команд и редактор. В [library.rs](templates/notebook/library.rs) описаны данные и фильтры. В [lib.rs](templates/notebook/lib.rs) находятся действия и тесты. Проект запускается через общий загрузчик Sloy. Весь прикладной код этого шаблона можно менять на Rust.

На телефоне при повторном запуске сначала читается индекс. При открытии документа загружаются его блоки. Пока пользователь печатает, браузер сохраняет курсор и обрабатывает составной ввод. Rust подтверждает изменения, а Sloy записывает изменённые блоки и метаданные в IndexedDB. [Минимальный редактор, границы хранения и замеры](docs/DOCUMENTS.md).

Ранний прототип [apps/notes](https://github.com/mnshkv/sloy/tree/v0.2.0-alpha.2/apps/notes) использует собственные TypeScript, CSS и сторонний редактор. У шаблона `notes` отдельное хранилище. Он запускается без зависимостей прототипа. Автоматического переноса пользовательских данных между ними нет.

## Как обновляется экран

В [минимальном проекте](templates/minimal/lib.rs) поле `count` хранится в `State<i32>`. Обработчик `UiEvent::Input` обновляет число. В `body` экран подписывается на прочитанное значение.

```rust
let counter = View::component("counter", || {
    let n = *self.count.get();
    View::list([
        View::progress("Прогресс", n as u32, 10),
        View::stepper("Значение", n, 0..=10, Action::Set),
        View::button("Сбросить", Action::Reset),
    ])
});
Page::new("Мой проект", counter).into()
```

При `sloy::export!(Local<Model>, reactive)` фреймворк отслеживает чтения состояния. Если браузер уже применил эту часть сцены и значения совпадают, Rust пропускает её построение и отправляет ссылку на предыдущую версию. Если компонент зависит от обычных аргументов, используйте `View::component_with`. [Правила обновления и ключей](docs/COMPONENTS.md#состояние-и-идентичность).

## Из чего состоит Sloy

- [Библиотека Rust](crates/sloy) содержит `UiApp`, `State`, `View`, страницы, навигацию, локальные снимки и протокол Wasm.
- [Веб-слой](packages/sloy) выпускается как ESM с типами TypeScript, стилями и сборщиком автономного режима. У него нет внешних зависимостей во время выполнения.
- [CLI](scripts/sloy.mjs) проверяет окружение и создаёт самостоятельные проекты. [Шаблоны](templates) содержат сборку и сервер разработки.
- [Каталог](examples/catalog), [минимальный обработчик событий](examples/counter) и [пример с длинными списками](examples/packing) служат для проверки публичных API.

## Сравнение веб-приложений

[Стенд Atlas](https://github.com/mnshkv/sloy/tree/v0.2.0-alpha.2/benchmarks/web) воспроизводит один экран на Sloy, React с TypeScript, Expo Web и Flutter Web. Зависимости стенда устанавливаются отдельно от SDK.

В [сравнении с React](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/benchmarks/web/reports/alpha-2-runtime/RESULTS.md) приложение Atlas после gzip занимает **147,6 КБ с Page, 158,1 КБ со Stack и 164,8 КБ с React и TypeScript**. Полный Sloy занимает 174,1 КБ. Во всех сборках учтён один и тот же шрифт.

В двух прогонах на Mac с Apple M3 от нажатия до расчёта макета у Page была ниже медиана в одних и тех же 12 из 16 сравнений с React. До проверки состояния после кадра в последнем прогоне результат равный, по восемь выигрышей. [Как считали и что повторилось](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/benchmarks/web/reports/alpha-2-runtime/RESULTS.md#какие-результаты-повторились). [Разбор по действиям в WebKit и Chromium](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/benchmarks/web/reports/alpha-2-runtime/response-details.md).

Для приложения с одним экраном есть [пример на 10 000 строк](docs/FRAMEWORK.md#приложение-на-10-000-строк). Для переходов между экранами и панели команд подойдёт `--stack --compact`. Для вкладок и редактора документов нужен полный хост. [Ранее опубликованная серия](https://github.com/mnshkv/sloy/tree/v0.2.0-alpha.2/benchmarks/web/reports/2026-12-27) включает Expo и две сборки Flutter.

## Сборка и тесты

Для тестов браузеров один раз выполните `npx playwright install webkit chromium`. Для проверки Rust установите `rustup component add rustfmt clippy`.

| Команда из корня | Что проверяет или создаёт |
| --- | --- |
| `npm run build:ui` и `npm run doctor` | ESM в `packages/sloy/lib` и диагностика инструментов |
| `npm run build` и `npm run serve` | Сборка библиотек и примеров, локальный каталог |
| `npm run lint` и `npm run format:check` | TypeScript, rustfmt, Clippy и Prettier |
| `npm test` | Rust, сборка, совпадение полных и реактивных сцен, WebKit и Chromium |
| `npm run test:sdk` | Шесть проектов во временной папке, примеры из руководств, пересборка, обновление и автономный запуск |
| `npm run bench:ui -- 1000 40` | Замеры работы со списками и навигацией после `npm run build` |
| `npm run bench:shaders -- 240` | Интервалы между кадрами, время JavaScript и объём отрисовки четырёх вариантов фона после `npm run build:ui` |
| `npm run bench:documents -- 10000 1000 40` | Ввод, сохранение, поиск, переходы, обмен с Wasm и количество элементов DOM на большой библиотеке |
| `npm run bundle` | SDK, исходники, шесть шаблонов и два облегчённых проекта, каталог, два пакета TGZ и контрольные суммы в `artifacts/next` |
| `npm run verify:bundle` | Установка CLI из архива и повторная сборка исходников и шаблонов вне репозитория |

Для упаковки нужны `zip` и `unzip`, для проверки архивов также `tar`. Изолированные исходники и SDK не включают зависимости [дополнительного примера интеграции](https://github.com/mnshkv/sloy/tree/v0.2.0-alpha.2/apps/notes).

[Как собирается и проверяется выпуск](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/INFRASTRUCTURE.md) · [Что изменилось в Alpha 2](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/releases/v0.2.0-alpha.2.md)

## Статус

Это предварительный выпуск 0.2. API и формат обмена могут измениться. Используйте библиотеку Rust и веб-слой одной версии. Полноэкранная сцена рассчитана на одно окно документа. Доступную для ввода область определяет браузер. Приложение не может занять системную полосу, которую ОС исключила из окна.
