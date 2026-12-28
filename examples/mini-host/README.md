# Sloy Mini Host

Два минимальных контейнера открывают одну production-сборку Tabs. В примере используется протокол v1, `appId = agenda` и два тестовых профиля `account_A` и `account_B`. Каждый запуск получает новый WebView. Данные IndexedDB остаются в постоянном хранилище WebView.

## Проверить протокол локально

Из корня репозитория запустите одну из команд. Для обеих проверок сразу опустите последний аргумент.

```sh
bash examples/mini-host/protocol/check.sh jvm
bash examples/mini-host/protocol/check.sh swift
```

Для JVM нужны JDK 21, установленные исходники Android SDK 36.1 и `kotlinc` 2.x. Вместо отдельного компилятора можно использовать встроенный в Gradle 9.8.1. Скрипт ищет его в `GRADLE_HOME` и локальном кэше Gradle Wrapper. Укажите `ANDROID_HOME` для своего SDK или `ANDROID_SOURCES` для папки с исходниками, например `$ANDROID_HOME/sources/android-36.1`.

Скрипт собирает тот же `Protocol.kt`, что и приложение, вместе с исходными Java-классами Android `JsonReader` и `org.json`. Для Swift нужны `swiftc` 6 и Foundation. Команда компилирует `ios/Host/Protocol.swift` в обычный исполняемый файл. Обе проверки удаляют временные файлы при выходе. Команды обходятся без сети, сервера, установки приложения и устройств.

В [общем сценарии](protocol/v1.txt) строки `in` и `out` проверяют сообщения с обеих сторон. `drop` проверяет, что некорректный или устаревший пакет оставляет состояние и текущую команду прежними. `blocked` проверяет отказ от второй команды. `max` и `over` проверяют предел в 8192 байта. В сценарии есть повторные ответы, ошибка записи при паузе и закрытии, повтор сохранения и смена профиля. Проверки WebView, отправителя и системных жестов требуют отдельного запуска.

## Подготовить миниапп

Понадобятся Node.js, Rust и цель `wasm32-unknown-unknown`. В корне исходников Sloy сначала выполните `npm ci --ignore-scripts`. В распакованном `sloy-sdk` генератор уже готов. В обоих вариантах создайте проект в новой временной папке.

```sh
work=$(mktemp -d)
npm run create -- "$work/Agenda" --template tabs --target embedded
(cd "$work/Agenda" && npm ci --ignore-scripts && npm run build)
mkdir -p "$work/www/apps/agenda"
cp -R "$work/Agenda/dist" "$work/www/apps/agenda/v3"
PORT=41863 node scripts/serve.mjs "$work/www"
```

Оставьте сервер открытым. Он слушает только loopback. Для этой проверки нужны файлы из `dist`. В `npm run dev:mock` есть собственный имитатор контейнера.

| Сборка | Точка входа |
| --- | --- |
| iOS Simulator, Debug | `http://127.0.0.1:41863/apps/agenda/v3/` |
| Android Emulator, Debug | `http://10.0.2.2:41863/apps/agenda/v3/` |
| Обе платформы, Release | `https://mini.example.invalid/apps/agenda/v3/` |

## iOS

Понадобятся Xcode и XcodeGen. В этом примере минимальная цель — iOS 16.4. Из корня репозитория выполните следующие команды.

```sh
cd examples/mini-host/ios
xcodegen generate
open MiniHost.xcodeproj
```

В Xcode выберите схему `MiniHost`, симулятор iPhone и Run. Для сборки без запуска используйте команды из папки `ios`.

```sh
xcodebuild -project MiniHost.xcodeproj -scheme MiniHost -configuration Debug \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$PWD/build" build
xcodebuild -project MiniHost.xcodeproj -scheme MiniHost -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath "$PWD/build" \
  CODE_SIGNING_ALLOWED=NO build
```

Отладочное приложение находится в `build/Build/Products/Debug-iphonesimulator/MiniHost.app`. [WKScriptMessageHandlerWithReply](https://developer.apple.com/documentation/webkit/wkscriptmessagehandlerwithreply) подтверждает приём сообщения от миниаппа. В обратную сторону `callAsyncJavaScript` передаёт строку аргументом функции `window.sloyReceive`. На корне свайп от левого края принадлежит контейнеру, внутри стека — Sloy. История браузера не участвует.

В разметке панель контейнера привязана к безопасной области сверху. Ограничения WKWebView заданы до нижнего и боковых краёв. Фактическая ширина на Duo зависит от области, которую iOS выделяет окну. Сохраните `viewport-fit=cover` в HTML. Sloy читает отступы в CSS через `env(safe-area-inset-*)`. В альбомной ориентации UIKit дополнительно защищает общую для обеих сторон ширину выреза iPhone.

## Android

Установите JDK 21, Gradle 9.8.1 и Android SDK Platform 37. Укажите `ANDROID_HOME`. В примере используются AGP 9.4.1, minSdk 26 и AndroidX WebKit 1.14.0. Страница требует современного System WebView. Если [WebMessageListener](https://developer.android.com/reference/androidx/webkit/WebViewCompat.WebMessageListener) недоступен, приложение покажет ошибку до навигации.

```sh
cd examples/mini-host/android
gradle :app:assembleDebug :app:assembleRelease
```

Откройте `android` в Android Studio, выберите установленный Gradle, конфигурацию `app` и запустите её на эмуляторе. Готовый отладочный APK находится в `app/build/outputs/apk/debug/app-debug.apk`. Для команд используется `JavaScriptReplyProxy` текущего документа. Системный Back подключён через `OnBackPressedDispatcher`. Если открыта программная клавиатура, первый возврат скрывает её.

## Проверить на каждой платформе

1. При старте открывается профиль A. В «Меню → Диагностика» запишите версию ОС и WebView или WebKit. У первого запуска `ready = 1`. Сравните счётчики сообщений до и после отметки в списке без смены экрана. Они должны остаться прежними.
2. Откройте карточку. Нажмите «Назад» или системный Back на Android. Должен открыться список, профиль остаётся активным. Если на экране есть вложенный диалог, один Back закрывает только верхний уровень.
3. Выберите тему в меню. Сверните и верните приложение. Сверьте позицию, ввод и отметки. Счётчики `suspend` и `resume` учитывают подтверждённые команды, `ready` остаётся прежним.
4. На корне нажмите «Меню → Сменить на B». Проверьте чистый профиль и вернитесь в A, чтобы увидеть сохранённую отметку. Дождитесь `closed` перед каждым переключением. В Debug после каждого нового `ready` фильтр повторно получает реальный пакет предыдущего документа с его прежним идентификатором владельца. В диагностике растёт «Старый документ». Тест воспроизводит позднюю доставку на входе нативного фильтра и не удерживает прежний WebView.
5. В Debug выберите «Меню → Проверить канал», подождите секунду и откройте диагностику. Дочерний `iframe` того же origin отправляет `hello`, главная страница пытается перейти на `https://foreign.example.invalid/`. Счётчики «Фрейм» и «Навигация» должны вырасти. Список, профиль и число `ready` остаются прежними. В Release сценарий `probe.js` исключён.
6. Нажмите «Закрыть» на внутреннем маршруте. При `blocked` приложение остаётся на экране. На корне нажмите «Назад». После `unhandled` контейнер попросит `close`, затем покажет «Открыть» только после `closed`.

Пока команда выполняется, второй Back игнорируется. После 5 секунд без ответа в меню доступна «Повторить команду» с теми же `id` и содержимым. Тайм-аут не разрешает выход. Ошибка записи сохраняет текущий WebView. Используйте «Повторить сохранение» (`retry`), затем заново запросите закрытие. «Сохранить» отправляет `flush`.

## Доверенный сервер и Release

`mini.example.invalid` — заведомо нерабочая заглушка. Перед запуском Release замените её на один выделенный HTTPS-origin в `ios/Host/Document.swift` и `android/app/src/release/res/values/endpoint.xml`. Разместите файлы на указанном пути без редиректа. У сервера должен быть действующий TLS-сертификат. Для физического устройства потребуется собственная подпись приложения. Готовые ключи и профили в исходники не входят.

Контейнер регистрирует обработчик до загрузки, затем проверяет текущий WebView, главный фрейм, origin, документ, `sid` и структуру пакета. Вторичная навигация заблокирована. Для нового контента используйте новый документ. `scope` разделяет ключи хранилища, но код в том же origin может прочитать записи другого профиля. Используйте отдельный origin для каждого доверенного владельца контента. Не отправляйте через канал пароли, токены и профили пользователей.
