# @sloy/ui

Браузерная часть Sloy для приложений на Rust и WebAssembly. ESM без зависимостей во время выполнения. Требуется современный браузер с WebAssembly, ES2022, ResizeObserver и поддержкой элемента `<dialog>`.

```ts
import '@sloy/ui/base.css'
import '@sloy/ui/themes.css'
import { bindAppearance, mountScene } from '@sloy/ui'

const appearance = bindAppearance()

const scene = await mountScene(document.querySelector('main')!, './app.wasm', 'Start')
// При отключении контейнера вызывайте scene.dispose() и appearance.dispose().
```

Если приложению нужны только компоненты `Scene`, вместо `@sloy/ui/base.css` можно подключить `@sloy/ui/scenes.css`. Останутся вкладки, разделённые колонки, панели команд, диалоги, `textEditor` для обычного текста и экран установки PWA. Импорты JavaScript и палитр те же. Для `documentEditor()` и отдельного окна `toolSurface()` используйте `base.css`.

В полном профиле `FormField<M>` с `kind: 'formField'` поддерживает постоянную подпись `label`, назначение ввода `purpose`, подсказку `hint`, ошибку `error`, `placeholder`, `disabled` и `required`. Текст приходит через `input`, Enter вызывает заданное действие `submit`. Перед сохранением проверьте строку в модели.

- `watchDisplay(settings => …)` сообщает о настройках темы, контраста, движения, экономии трафика и состоянии модуля градиентов. Вызовите возвращённую функцию для отписки. В Rust используйте `cx.watch_display` и `cx.cancel`.
- `mountApplication` обрабатывает `cx.pick_photo` из Rust. Для предпросмотра передайте временный URL в `View::image`. При удалении фото вызовите `cx.release_photo` с тем же ключом. После закрытия приложения URL становится недоступен.
- Компоненты `image` и `avatar` принимают URL, а `images` в параметрах хоста позволяет связать имя из Rust с файлом сборщика. Для анимации `meshGradient` подключите `enableMeshGradients()` из `@sloy/ui/shaders` и вызовите `dispose()` при завершении. [Системные команды и ограничения графики](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/PLATFORM.md).
- Для собственного экрана с готовой навигацией и панелями можно подключить только `@sloy/ui/shell.css`. Для `View` подключите `@sloy/ui/base.css`, он включает стили оболочки.
- Необязательный `@sloy/ui/themes.css` добавляет палитры `hig` и `material3`. `bindAppearance()` синхронизирует светлый и тёмный режимы с системой и цветом PWA. `createThemeScope(element)` управляет палитрой отдельного поддерева. Своё оформление подключайте последним. [Примеры и переменные](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/THEMING.md).
- Для `sloy::app!(Model)` используйте `launchApp(mountApplication, { key: 'my-app.v1' })`. При ручном запуске вызовите `await mountApplication(root, module, undefined, { key: 'my-app.v1' })`. Загрузчик передаёт в Rust локальные записи и состояние окна. При завершении вызовите `await app.dispose()`, чтобы отключить обработчики и отменить запросы. [Образец и тесты](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/APPLICATIONS.md).
- `mountScene` монтирует Rust-модель `UiApp`. Для `sloy::Local<T>` используйте `mountLocal` с уникальным `key` и версией схемы.
- Шаблон заранее запрашивает локальный `app.wasm` в режиме установленной PWA. Для своего HTML добавьте `<link rel="preload" as="fetch" href="./app.wasm" media="(display-mode: standalone)" data-sloy-wasm>` и передайте этот же адрес при запуске.
- `compileModule(url)` позволяет загружать Wasm параллельно с интерфейсом. Передайте готовый модуль в `mount`, `mountScene`, `mountLocal`, `mountRecords` или `connect`. Каждый вызов создаёт независимую модель.
- `connect<Event, Frame>` даёт функцию синхронной отправки событий после загрузки модуля. Рендерить кадры можно через `createScene` или собственным кодом.
- В `Scene` выберите страницу, стек экранов, вкладки или колонки. `Alert` добавляет предупреждение, в том числе над открытой формой. `Sheet` добавляет форму с редактированием до подтверждения. Для стандартного ввода есть поле, текстовая область, выбор значения, флажок и переключатель.
- Для страницы с поиском укажите `search` и пометьте выбранный `navigationLink`. В собственных панелях используйте `bindSearch`. События составного ввода отправляются только после выбора кандидата.
- `NavigationSplitView` размещает три живых колонки, `Toolbar` размещает команды с приоритетами, `SectionList` сохраняет строки со стабильными ключами.
- `sheet` поддерживает свайп вниз за заголовок и проверку `beforeDismiss`. Для разметки и просмотра документов есть `toolSurface` с собственной адаптивной панелью. В `perform` можно дождаться завершения сохранения перед закрытием окна.
- `requireStandalone` выбирает запуск установленного приложения или экран установки. `watchReleases` предлагает обновление после успешной установки. Для подготовки кэша вызовите `buildOffline('dist')` из `@sloy/ui/offline` под Node.js после сборки.

Снимки `mountLocal` предназначены для небольших несекретных данных. Для больших документов и вложений есть `mountRecords(root, source, initial, { key, onStorageError })` и `sloy::Stored<T>`. Коллекции, абзацы и двоичные данные хранятся в IndexedDB. После записи доступны `flush()`, `retry()` и `dispose()`. Для редактора без хранилища подключите `{ editor: documentEditor() }` к `mountScene` или `createView`. [Руководство по документам](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/DOCUMENTS.md).

Для длинных секций с одинаковыми строками укажите `window: {rowHeight: 56}` в настройках `SectionList`. Для строк разной высоты задайте `window: {rowHeight: 72, measureRows: true}`. Браузер уточняет исходную оценку в 72 пикселя при появлении и изменении строк. Корень списка должен прокручиваться. По умолчанию окно применяется с 64 строк и оставляет 6 дополнительных строк с каждой стороны. Храните изменения в модели. Для перехода по ключу используйте `list.reveal(key)`. Функция `release(node)` освобождает ресурсы при уходе строки. При завершении работы вызовите `list.clear()`.

В версии 0.2 доступны `segmented`, `slider`, `stepper`, `progress`, `labeled`, `disclosure`, `destination`, `code` и `transition`. Для управляемых форм `createView` передаёт в обработчик `{ input: [on, text] }`, `{ toggle: [on, bool] }` или `{ action: on }`. Ползунок и пошаговый ввод передают строковое значение числа. Примените модель после обработки события.

Режим `sloy::export!(MyApp, reactive)` передаёт через Wasm только изменившиеся компоненты и остальную структуру сцены. Имена компонентов должны быть уникальны в области ближайшего наблюдаемого родителя. При работе с `mountLocal` версия локального снимка подтверждается только после успешной записи.

В Rust можно включить `sloy::export!(MyApp, retained)` и `UiApp::body_with` для повторного использования частей сцены. Среда `mountScene` или `mountLocal` сама сообщает сохранённые версии. Обычный `connect` и модули без `send_retained` по-прежнему работают с полными кадрами.

## Одна страница

Для небольших приложений на `UiApp` можно подключить `@sloy/ui/page` и `@sloy/ui/page.css`. Используйте сборщик с удалением неиспользуемого кода, например Vite из SDK. Распространяется тот же пакет с полным API. При прямой загрузке модулей ESM без сборки браузер может запросить дополнительные модули.

```ts
import '@sloy/ui/page.css'
import '@sloy/ui/page-themes.css'
import { launchApp, mountLocal } from '@sloy/ui/page'

await launchApp(mountLocal, { key: 'counter.v1', development: import.meta.env.DEV })
```

Точка входа экспортирует `launchApp`, `mount`, `createView`, `createScene`, `mountScene` и `mountLocal` с тем же протоколом Wasm. Типы `View`, `Page` и `Scene` отражают ограничения. Обозначения в таблице относятся к объектам TypeScript.

| Назначение | Поддерживается |
| --- | --- |
| Экран | Одна сцена `page` или `themed` с `page`, поиск, `onAppear`, адаптация к размеру окна и клавиатуре |
| Компоновка | `row`, `column`, `list`, `zStack`, `grid`, `padding`, `spacer`, `section`, `lazyList`, `styled`, `keyed` |
| Содержимое | `heading`, `text`, `labeled`, `progress` |
| Действия и ввод | `button`, `navigationLink`, `field`, `textEditor`, `picker`, `toggle`, `switch`, `slider`, `stepper` |

В `page-themes.css` доступны обе палитры и оформление всех элементов Page. Ранее подключённый файл `@sloy/ui/themes.css` также подходит. Чтобы сократить объём загрузки в существующем проекте, замените только импорт тем.

`navigationLink` отправляет событие модели. Если оно должно открыть другую страницу, используйте стек.

## Стек экранов

`@sloy/ui/stack` поддерживает отдельную страницу и путь `Stack`. На каждой странице доступны все компоненты из таблицы, поиск и панель команд с автоматическим меню для лишних действий. У страниц в пути должны быть стабильные идентификаторы. Прокрутка и фокус восстанавливаются при возвращении. Боковая панель Duo меняет сторону вместе с окном.

```ts
import '@sloy/ui/stack.css'
import '@sloy/ui/stack-themes.css'
import { launchApp, mountLocal } from '@sloy/ui/stack'

await launchApp(mountLocal, { key: 'trips.v1', development: import.meta.env.DEV })
```

В Rust для такого проекта подходят `Page`, `Stack` и `ToolbarItem`. [Пример с двумя экранами](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/templates/app/src/lib.rs). При переходе с `page` замените импорты JavaScript, стилей компонентов и тем, как в примере. В компактном проекте SDK добавьте `features = ["stack"]` к зависимости `sloy` в `Cargo.toml`, сохранив `default-features = false`. Сохраните ключ и схему хранилища, если нужны данные прежней версии.

### Данные и изображения в Stack

Для `sloy::app!` импортируйте `mountApplication` из `@sloy/ui/stack`. В него входят HTTP, таймеры, IndexedDB и наблюдение за окружением. Вариант `@sloy/ui/stack-images` с `@sloy/ui/stack-images.css` и прежними `stack-themes.css` добавляет `View::image` на любой глубине дерева. Замените `stack` на `stack-images` в списке флагов Cargo. Передавайте URL или имя из параметра `images` и задавайте высоту и описание.

Обычные Page и Stack сохраняют прежний набор компонентов. Выбор фотографий и платформенные команды в компактном `mountApplication` возвращают `unavailable`. Включите полный профиль, если приложение зависит от этих функций.

## Полная библиотека

Для нескольких колонок, вкладок, отдельных меню, модальных окон, аватаров и шейдеров подключите `@sloy/ui` и `@sloy/ui/scenes.css`. Для `toolSurface` и редактора документов замените `scenes.css` на `base.css`. При использовании встроенных тем замените `page-themes.css` или `stack-themes.css` на `@sloy/ui/themes.css`. Если проект создан генератором в режиме `--compact`, включите возможности Cargo по умолчанию для `sloy`, убрав `default-features = false` из `Cargo.toml`, и выполните `npm pkg delete sloy.compact`. Редактор документов дополнительно требует `editor: documentEditor()` в параметрах `launchApp` при использовании `mountLocal`. В `mountRecords` редактор встроен. [Примеры на Rust и TypeScript](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/DOCUMENTS.md). Если Rust передал неподдерживаемый элемент, веб-слой сообщит его тип и нужный импорт.

## Миниаппы

В `@sloy/ui/host` доступны `startWeb`, `startEmbedded`, `startTelegram`, `startIframe`, `startMiniApp`, `createMiniAppHost`, `webViewTransport` и `iframeTransport`. Первый аргумент начальной функции — `mountLocal`, `mountRecords` или `mountApplication` из нужного профиля. Владелец ждёт `session.ready`, передаёт системный Back в `session.handleBack()` и дожидается `closed` от `session.close()` перед выходом. Встроенное приложение читает данные только после получения контекста контейнера. См. `docs/MINIAPPS.md` в SDK.

## Лицензия

Sloy использует условия MIT с дополнительным ограничением для Anthropic в отношении Claude. Разработчикам разрешены Claude Code и Claude API. Сохраняйте полный текст `LICENSE` из комплекта поставки.
