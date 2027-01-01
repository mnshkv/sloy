# Миниаппы в браузере и WebView

Один Rust-код можно открыть по ссылке, встроить в приложение или установить на экран «Домой». Режим выбирается при создании проекта. У ранних проектов без поля `sloy.target` остаётся поведение PWA.

## Выбор режима

| Цель | Где использовать | Вход в production | Обновление |
| --- | --- | --- | --- |
| `pwa` по умолчанию | Устанавливаемое приложение | Во вкладке открывается установка, из иконки запускается приложение | Service Worker, проверка версии и сохранение до перезагрузки |
| `web` | Ссылка или WebView без интеграции | Сразу открывается интерфейс | Сервер выдаёт согласованную версию при навигации |
| `embedded` | WKWebView или Android WebView с каналом Sloy | После проверки контекста владельца | Контейнер меняет версию при следующем безопасном входе |

Установите Node.js с npm и Rust через rustup. Команды работают из распакованного SDK. В исходном репозитории или архиве исходников сначала выполните `npm ci` и `npm run build:ui`. Для каждого примера выберите свободное имя папки.

```sh
npm run doctor
npm run create -- ../Trips --stack --compact --target web
npm run create -- ../Agenda --template tabs --target embedded
npm run new -- ../Survey --target embedded
npm run create -- ../Offline --stack --compact
```

`new` и `create` принимают один `--target`. Вызов генератора из JavaScript выглядит как `createApp('../Trips', { template: 'stack', compact: true, target: 'web' })` после импорта из `./scripts/new.mjs`. Тема, рендерер и хранилище выбираются отдельно. У `--stack` остаётся полный профиль, у `--stack --compact` сокращённый. `--compact` доступен у `minimal` и `stack` без `--shaders`.

### По ссылке

```sh
cd ../Trips
npm ci
npm run build
npm run serve
```

Откройте адрес из терминала. Добавьте пункт, отметьте его и обновите страницу. Прямые сборки загружают Wasm без условия standalone. В `dist` нет манифеста установки, значков PWA, `sw.js` и `release.json`. Сохраняются пользовательские ресурсы, палитра и относительные пути.

### Внутри приложения

```sh
cd ../Agenda
npm ci
npm run dev:mock
```

Откройте «Тихие интерфейсы», нажмите «Добавить в план», вернитесь и закройте миниапп через панель имитатора. После повторного входа проверьте вкладку «Мой план». В обычном `npm run dev` можно открыть страницу с `?sloy-host=mock`. Имитатор существует только на dev-сервере. Сборка `npm run build` требует настоящего канала, в том числе с этим параметром.

[Примеры для обеих платформ](../examples/mini-host/README.md) показывают весь путь от размещения `dist` под `/apps/agenda/v3/` до смены аккаунта. В production задайте собственный доверенный HTTPS-origin. Локальные адреса предназначены для Debug. Установка PWA внутри WebView не требуется.

### Telegram Mini Apps

В Telegram-клиенте приложение открывается через `window.Telegram.WebApp`. Подключите `telegram-web-app.js` до входного модуля (или разрешите контейнеру предоставить этот объект) и вызовите `startTelegram`.

```html
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<script type="module" src="./main.ts"></script>
```

```ts
import '@sloy/ui/base.css'
import '@sloy/ui/themes.css'
import { mountLocal } from '@sloy/ui'
import { startTelegram } from '@sloy/ui/host'

const session = startTelegram<string>(mountLocal, {
  root: document.getElementById('app')!,
  source: './app.wasm',
  initial: 'Start',
  key: 'agenda.v1',
  appId: 'agenda',
  route: startParam => (startParam === 'product_7' ? { name: 'product', id: '7' } : undefined),
  mapRoute: route => `${route.name}:${route.id ?? ''}`,
})
await session.ready
```

`telegramLaunch()` возвращает `initData`, `user`, `receiver`, `chat`, `startParam`, `platform`, `version` и `colorScheme` из запуска. `initData` подписан Telegram, но проверять его нужно на сервере приложения: клиентские поля можно использовать только для интерфейса. Не передавайте токены и пароли в хранилище миниаппа.

Адаптер синхронизирует `colorScheme` и событие `themeChanged` с темой Sloy, а `safeAreaInset` и `contentSafeAreaInset` — с `--sl-host-safe-top`/`--sl-host-safe-bottom`, откуда их читают `--sl-safe` и `--sl-bottom`. `BackButton` показывается только при `canGoBack`; на корне нажатие обрабатывает `session.close()` и затем вызывает `WebApp.close()`. События `deactivated`/`activated` приостанавливают ввод и обновляют сцену. По умолчанию вызывается `expand()`, а `verticalSwipes: false` отключает вертикальные свайпы Telegram на время сессии. `telegramScope()` по умолчанию строит непрозрачный ключ из `appId` и идентификатора пользователя Telegram; можно передать собственный непрозрачный `scope`. Вне Telegram или при неверном `scope` сессия завершается кодами `host_timeout`/`invalid_message`.

### Веб-хост и iframe

Для встраивания на веб-странице миниапп и родитель используют один и тот же протокол v1 поверх `postMessage`. Миниапп указывает точный origin родителя:

```ts
import { mountLocal } from '@sloy/ui'
import { startIframe } from '@sloy/ui/host'

const session = startIframe<string>(mountLocal, {
  root: document.getElementById('app')!,
  source: './app.wasm',
  initial: 'Start',
  key: 'agenda.v1',
  parentOrigin: 'https://host.example',
})
await session.ready
```

Родитель создаёт хост до установки `iframe.src`, передаёт контекст и управляет миниаппом:

```ts
import { createMiniAppHost } from '@sloy/ui/host'

const iframe = document.querySelector('iframe')!
const host = createMiniAppHost({
  iframe,
  origin: 'https://apps.example',
  appId: 'agenda',
  scope: 'account_A',
  appearance: 'light',
  route: { name: 'product', id: '7' },
  timeout: 5000,
  onNavigation: canGoBack => console.log('Back available:', canGoBack),
  onError: code => console.error('Mini app:', code),
})
iframe.src = 'https://apps.example/apps/agenda/v3/'
await host.ready
await host.setAppearance('dark')
await host.back()
await host.close()
host.dispose()
```

Обе стороны проверяют `event.source === iframe.contentWindow`/`window.parent` и точный origin; сообщения с чужим источником или origin игнорируются. `iframeOrigin` не принимает `*`, `null`, не-HTTP(S) схемы и обычный HTTP вне loopback (`localhost`, `127.0.0.1`, `[::1]`); для production нужен HTTPS. Вложенный iframe не может пользоваться нативным `webViewTransport`, а `startEmbedded` по-прежнему отклоняет запуск не в главном фрейме. Неверный `parentOrigin` или запуск `startIframe` вне iframe отклоняют `session.ready` с `invalid_message`. Для кросс-доменного iframe нужны HTTPS, заголовок `Content-Security-Policy: frame-ancestors` на стороне миниаппа и при необходимости `sandbox="allow-scripts allow-same-origin"`. Ответы и команды ограничены 8192 байтами UTF-8, как в протоколе v1. `timeout` ограничивает ожидание `init`/`ready` и команд (по умолчанию 15000 мс); `0` отключает тайм-аут.

### Один вход для всех контейнеров

`startMiniApp` выбирает транспорт автоматически: Telegram WebApp, затем нативный мост Sloy (`window.sloyHost`/WKWebView), затем iframe с указанным `parentOrigin`, иначе обычная веб-страница. Явный `host: 'telegram' | 'webview' | 'iframe' | 'web'` фиксирует режим. Для Telegram укажите стабильный `appId`, для iframe — `parentOrigin`. `scope`, `route`, `expand`, `safeArea` и `verticalSwipes` относятся к Telegram-адаптеру; в WebView и iframe `appId`, `scope`, `appearance` и начальный `route` приходят от контейнера в сообщении `init`, а `mapRoute` применяется в любом режиме. Внутри iframe без `parentOrigin` автоматический режим запускает обычную веб-страницу без изоляции по `appId`/`scope`; если это не нужно, укажите `parentOrigin`, `host: 'iframe'` или явно `host: 'web'`.

Импорт `startMiniApp` подключает все адаптеры. Если контейнер известен заранее, импортируйте конкретный запуск: в замере минифицированной сборки входа `@sloy/ui/host` код с `startWeb` занимает 4,1 КБ gzip, со `startEmbedded` — 5,5 КБ, со `startMiniApp` — 7,0 КБ. Неиспользуемые адаптеры при импорте только `startWeb` или `startEmbedded` в бандл не попадают.

```ts
import { mountLocal } from '@sloy/ui'
import { startMiniApp } from '@sloy/ui/host'

const session = startMiniApp<string>(mountLocal, {
  root: document.getElementById('app')!,
  source: './app.wasm',
  initial: 'Start',
  key: 'agenda.v1',
  appId: 'agenda',
  parentOrigin: 'https://host.example',
  mapRoute: route => `${route.name}:${route.id ?? ''}`,
})
await session.ready
```

## Вход и жизненный цикл

`@sloy/ui/host` принимает функцию монтажа нужного профиля. Можно передать `mountLocal` для маленького снимка, `mountRecords` для документов или `mountApplication` для `Application` с HTTP и таймерами. В проекте с компактным Stack основа `main.ts` выглядит так.

```ts
import '@sloy/ui/stack.css'
import '@sloy/ui/stack-themes.css'
import './theme.css'
import { mountLocal } from '@sloy/ui/stack'
import { startEmbedded, webViewTransport } from '@sloy/ui/host'

const session = startEmbedded<string>(mountLocal, {
  root: document.getElementById('app')!,
  source: './app.wasm',
  initial: 'Start',
  key: 'trips.v1',
  transport: webViewTransport(),
})
await session.ready
```

Для веб-страницы выбирайте один статический вход и уберите `transport`. Пример для полного профиля Tabs использует точку входа приложения.

```ts
import '@sloy/ui/base.css'
import '@sloy/ui/themes.css'
import './theme.css'
import { mountApplication } from '@sloy/ui'
import { startWeb } from '@sloy/ui/host'

const session = startWeb<string>(mountApplication, {
  root: document.getElementById('app')!,
  source: './app.wasm',
  initial: 'Start',
  key: 'agenda.v1',
})
await session.ready
```

В готовом шаблоне оставьте сгенерированный `key` и блок обработки ошибки с кнопкой повтора. `startWeb` и `startEmbedded` возвращают `AppSession` сразу. На документ допускается одна сессия. Конкурентный вызов отклонит `ready` с кодом `already_active`. После ошибки запуска создайте новую сессию. `retry()` относится к хранилищу уже открытой сессии.

| API | Гарантия |
| --- | --- |
| `state` | `starting`, `active`, `suspended`, `closing`, `disposed` или `failed` |
| `ready` | Обработчики подключены, восстановленная модель и начальный маршрут применены к DOM. Загрузка данных может продолжаться |
| `canGoBack`, `handleBack()` | Текущее наличие внутреннего получателя и синхронное решение по одному действию |
| `suspend()` | Перекрывает ввод, сообщает о скрытии, ждёт записи. Модель и сетевые задачи остаются в памяти |
| `resume()` | Возвращает ввод, пересчитывает геометрию без повторного монтажа. Для Rust видимость учитывает также `document.hidden` и `pagehide` |
| `flush()`, `retry()` | Ждут хранилище и дают повторить неудавшуюся запись. Фоновый HTTP в этот барьер не входит |
| `close()` | На корне проверяет `beforeClose`, сохраняет данные и освобождает ресурсы. Результат `closed` разрешает штатный выход, `blocked` оставляет пользователя в приложении. Ошибка записи отклоняет Promise |
| `dispose()` | Принудительно завершает владение. Во время старта отменяет загрузку и отклоняет `ready` с `AbortError`. Дождитесь очистки. Подтверждения сохранения эта операция не даёт |

Сохраняйте состояние при уходе в фон. Нельзя рассчитывать, что система даст закончить асинхронную работу при уничтожении процесса. При ошибке показывайте повтор и сохраняйте открытый экран. Можно передать `images`, `editor`, `recycleRowButtons`, `onStorageError` и асинхронный `beforeClose`. Переход в back-forward cache не означает уничтожения владельца.

### Компактный стек с изображениями

Для приложения с моделью `Application` и экспортом `sloy::app!(Model)` в Rust включите `features = ["stack-images"]` при `default-features = false`. Этот вариант включает `stack`. Ключ `cover` в вызове `View::image("cover", "Берег", 228, ImageFit::Cover)` соответствует локальному файлу в `public`. Вместо ключа можно передать URL. Фиксированная высота сохраняется во время загрузки и при ошибке, а подпись доступна программе чтения с экрана.

```ts
import '@sloy/ui/stack-images.css'
import '@sloy/ui/stack-themes.css'
import { mountApplication } from '@sloy/ui/stack-images'
import { startWeb } from '@sloy/ui/host'

const session = startWeb(mountApplication, {
  root: document.getElementById('app')!,
  source: './app.wasm',
  initial: 'Start',
  key: 'trips.v1',
  images: { cover: './cover.webp' },
})
await session.ready
```

Для обычного Stack без картинок импортируйте `mountApplication` из `@sloy/ui/stack`, замените `stack-images.css` на `stack.css` и удалите параметр `images`. В Cargo оставьте только флаг `stack`. Аргумент `initial` нужен для общей формы вызова. У `Application` первый кадр строит `start`.

Оба компактных варианта используют одну очередь записей с полным профилем. Поддерживаются HTTP, таймеры, отмена, уведомления, наблюдение за видимостью, доступностью сети и настройками экрана. Запросы платформы и выбора фото завершаются ошибкой `unavailable`. Для выбора фото, аватаров, вкладок, Split, модальных сцен и редактора используйте полный профиль. В `embedded` вместо `startWeb` вызовите `startEmbedded` с транспортом. Ключ и формат записей остаются прежними при смене только рендерера.

## Возврат

Сначала дайте платформе скрыть клавиатуру, если она забрала жест. Контейнер посылает один `back`. Верхнее меню, подтверждение, alert и sheet имеют приоритет над навигацией. У защищённой формы учитываются занятость и запрет интерактивного закрытия. Отмена сброса сохраняет черновик. В Tabs действует активный стек, в Split сначала закрывается наложенная боковая панель. Обычный `Page.overlay` не захватывает возврат.

- `handled` означает, что действие принято. Даже запрос подтверждения считается обработкой.
- `blocked` оставляет экран открытым, в том числе при запуске, приостановке и закрытии.
- `unhandled` означает корень. Только тогда запрашивайте `close` и ждите `closed`.

Не запускайте одновременно нативный переход и второй обработчик жеста. В режиме `embedded` Sloy отключает свой `CloseWatcher`. Ни тайм-аут, ни флаг `canGoBack: false` не подтверждают выход. Направлять контейнеру внутренние действия Rust, историю вкладки или DOM приложения не требуется.

## Протокол v1

`Transport` передаёт JSON-строку через `send(json)`. Метод `subscribe(receive)` возвращает функцию отписки. Транспорт выбирает миниапп: `webViewTransport` для WKWebView и Android, `iframeTransport` для веб-родителя, `telegramChannel`/`startTelegram` для Telegram WebApp (там вместо сообщений используется API `window.Telegram.WebApp`). Максимум 8192 байта UTF-8 на сообщение, на `init` отведено 3000 мс. Идентификаторы приложения, области и полей маршрута занимают 1–96 символов из `A–Z a–z 0–9 _ . : -`. Пример диалога с сокращённым `sid` приведён в порядке обмена.

```ts
const exchange = [
  { v: 1, sid: 's7', type: 'hello' },
  { v: 1, sid: 's7', type: 'init', appId: 'agenda', scope: 'account_A', appearance: 'system' },
  { v: 1, sid: 's7', type: 'ready', canGoBack: false },
  { v: 1, sid: 's7', type: 'navigation', canGoBack: true },
  { v: 1, sid: 's7', type: 'back', id: 1 },
  { v: 1, sid: 's7', type: 'navigation', canGoBack: false },
  { v: 1, sid: 's7', type: 'result', id: 1, value: 'handled' },
  { v: 1, sid: 's7', type: 'back', id: 2 },
  { v: 1, sid: 's7', type: 'result', id: 2, value: 'unhandled' },
  { v: 1, sid: 's7', type: 'close', id: 3 },
  { v: 1, sid: 's7', type: 'result', id: 3, value: 'closed' },
]
export const frames = exchange.map(message => JSON.stringify(message))
```

1. Миниапп подписывается, создаёт одноразовый `sid` и посылает `hello`. Контейнер проверяет текущий документ, точный origin и главный фрейм. Одного знания `sid` недостаточно.
2. Контейнер один раз отвечает `init`. В `appearance` допустимы `system`, `light` и `dark`. Палитра HIG или Material 3 настраивается независимо. Необязательный `route` имеет вид `{name: 'product', id: '42'}`. Локальная `mapRoute` проверяет известное имя и ID и возвращает действие модели или `undefined`. Оно применяется после восстановления до `ready`.
3. Миниапп подтверждает запуск одним `ready`. Сообщение `navigation` приходит только при изменении `canGoBack`. Рисование, поиск и отметка избранного остаются внутри WebView.
4. Для команд `back`, `close`, `suspend`, `resume`, `flush`, `retry` и `setAppearance` с полем `appearance` используйте возрастающий положительный целый `id`. Ждите завершения одной команды. Точный дубль разделяет текущий ответ или получает предыдущий результат. Более старый номер или другое действие с тем же номером отклоняются. Ответ содержит `type: 'result'` и `value`, для вспомогательных команд — `ok`.
5. При ошибке приходит `type: 'error'`, `code` и номер команды, если он есть. `invalid_message` и `unsupported_version` требуют проверить формат. `host_timeout` и `mount_failed` требуют заново запустить сессию. При `busy` дождитесь завершения команды. `stale_command` означает устаревший запрос. При `storage_failed` оставьте контейнер открытым, запросите `retry` и заново `close`.

На Android регистрируйте [WebViewCompat.addWebMessageListener](https://developer.android.com/reference/androidx/webkit/WebViewCompat) до навигации, проверяйте поддержку, `sourceOrigin` и `isMainFrame`, храните `JavaScriptReplyProxy` только для текущей навигации. На iOS [WKScriptMessageHandlerWithReply](https://developer.apple.com/documentation/webkit/wkscriptmessagehandlerwithreply) подтверждает приём. Входящие команды идут через `callAsyncJavaScript` с аргументом-строкой в `window.sloyReceive`. В обоих случаях порт называется `sloyHost`. Удаляйте обработчик при уничтожении, блокируйте чужие адреса и не передавайте секреты или адреса произвольных страниц.

## Данные и переход с Alpha 2

У `embedded` ключ равен `JSON.stringify(['sloy', 1, appId, scope, key])`. Выберите стабильный `appId` и непрозрачный `scope` на аккаунт. Не включайте версию сборки, временный `sid` и персональные данные. Для переключения дождитесь `closed` и начните сессию с другим `scope`. Общие старые записи не импортируются. Код того же origin может обращаться к этому хранилищу. Разным доверенным владельцам нужны разные origin. Пароли и токены сюда не помещайте.

1. Создайте рядом проект с тем же шаблоном, темой и новым `--target`. Отсутствие поля в старом проекте по-прежнему означает PWA.
2. Перенесите вместе `vendor/sloy`, `vendor/ui`, файлы блокировки, настройки Cargo и сборки. Сверьте `main.ts`, `index.html`, `package.json`, `vite.config.mjs`, `build.mjs`, CSS и `public`. Для встроенного проекта скопируйте и `mock-host.ts`. Правки только `sloy.target` недостаточно.
3. Для `web` и `pwa` с совместимой схемой сохраните исходный `key`. Если схема меняется, сначала запланируйте перенос и резервную копию. Проверьте восстановление до выкладки.
4. Разместите прямую сборку вне области старого Service Worker, при необходимости на отдельном origin. Сохраняйте согласованность HTML, JS и Wasm версионированным путём. Отдавайте `app.wasm` напрямую с типом `application/wasm`. Не удаляйте регистрации или кэши соседних приложений.
5. Соберите `npm run build` и проверьте `dist`. В репозитории `npm run test:miniapps` проверяет оба движка, отказ записи и смену аккаунтов. Для старых сценариев выполните `npm run test:sdk`.

[Справочник SDK](SDK.md) · [Приложения](APPLICATIONS.md) · [Системные API](PLATFORM.md)
