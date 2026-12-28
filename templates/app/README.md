# Приложение на Sloy

Проект самодостаточен. Подготовьте Node.js 22.13 или новее с npm и Rust через rustup. Версия Rust и цель WebAssembly зафиксированы в `rust-toolchain.toml`.

```sh
npm ci
npm run dev
```

Проверьте поле `sloy.target` в `package.json`. Если его нет, это PWA. Режим `web` открывает приложение по ссылке. В `embedded` для локальной проверки запустите `npm run dev:mock` вместо `npm run dev`. Сборка из `dist` для этой цели требует нативного контейнера Sloy. Контекст аккаунта приходит от него до первого чтения хранилища. Обновляйте `vendor/sloy` и `vendor/ui` вместе с файлами сборки, сохраняя `key` при совместимой схеме. Подробности в `docs/MINIAPPS.md` из SDK.

Сервер разработки открывает приложение во вкладке, следит за Rust и веб-файлами. После изменения Rust он пересобирает Wasm и перезагружает страницу. При ошибке компиляции поверх текущего экрана появляется диагностика.

- `src/lib.rs` содержит модель, обработку событий и тесты. В шаблоне `notes` описание экранов находится в `src/screens.rs`, работа с папками, тегами и индексом в `src/library.rs`.
- `main.ts` вызывает общий загрузчик `launchApp` и задаёт ключ локального хранилища. У разных приложений на одном домене должны быть разные ключи.
- `theme.css` задаёт цвета. Название хранится в Rust и `index.html`, а у PWA также в `public/manifest.webmanifest`.
- `vendor` содержит библиотеку Rust и готовый ESM с типами. Версия SDK и имя шаблона записаны в `package.json`.

## Экраны и данные

Имя шаблона указано в `package.json` в поле `sloy.template`. В чистом проекте `app` выполните `npm run add -- screen user_profile --title "Профиль"` и `npm run add -- component profile_card`. В новом экране можно вызвать `crate::components::profile_card::view("Анна")`. Команда добавления экрана обновляет `src/screens/mod.rs` и навигацию стартовой страницы.

В `tabs` описание экранов и настройки расположены в `src/screens.rs` и `src/settings.rs`. Данные для примера находятся в `public/sessions.json`. Оба шаблона используют `Application`, `cx.records` и `sloy::testing::TestApp`. [Примеры и пояснения](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/APPLICATIONS.md).

В варианте `--compact` доступны [формы, поиск и виртуальные списки](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/packages/sloy/README.md#одна-страница). Вариант `--stack --compact` добавляет [переходы, возврат жестом и панель команд](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/packages/sloy/README.md#стек-экранов). Для перехода с первого на второй в `main.ts` замените `@sloy/ui/page`, `@sloy/ui/page.css` и `@sloy/ui/page-themes.css` на `@sloy/ui/stack`, `@sloy/ui/stack.css` и `@sloy/ui/stack-themes.css` соответственно. В `Cargo.toml` добавьте `features = ["stack"]` в строку с зависимостью `sloy`, сохранив `default-features = false`.

В компактном Stack для `sloy::app!` доступен `mountApplication` из `@sloy/ui/stack`. Если требуется `View::image`, используйте флаг Cargo `stack-images` вместо `stack` и пути `@sloy/ui/stack-images`, `@sloy/ui/stack-images.css`. Импорт `@sloy/ui/stack-themes.css` остаётся прежним.

Для перехода с `--compact` на вкладки, диалоги, выбор фотографий и графику используйте `@sloy/ui`, `@sloy/ui/scenes.css` и `@sloy/ui/themes.css`. В `Cargo.toml` удалите `default-features = false` и `features = ["stack"]`, если они есть у зависимости `sloy`. После смены импортов выполните `npm pkg delete sloy.compact`. При совместимой схеме данных сохраните ключ хранилища.

В `[profile.release]` компактных проектов стоит `opt-level = 2` для ускорения обработки событий. Для полной библиотеки генератор выбирает `opt-level = "s"`. Чтобы сравнить размер обеих сборок на своих данных, после каждого изменения запустите `npm run build` и `npm run size`.

В `--compact` сборщик резервирует 256 КиБ линейной памяти под стек Rust. Память для данных модели растёт отдельно. Если у приложения глубокая рекурсия или крупные локальные массивы, увеличьте стек и проверьте самые тяжёлые сценарии. Команда `npm pkg set sloy.stackKiB=1024 --json` задаёт 1 МиБ для следующего `npm run build`. Чтобы вернуться к настройке профиля, выполните `npm pkg delete sloy.stackKiB`. В полном профиле размер стека по умолчанию выбирает компоновщик.

В шаблонах `minimal`, `stack` и `split` без `--compact` уже подключён `scenes.css`. Для редактора документов или отдельного окна `toolSurface()` замените этот импорт на `@sloy/ui/base.css`. В `app`, `tabs` и `notes` этот файл подключён с самого начала.

Для форматированного текста дополнительно укажите `editor: documentEditor()` в `launchApp` с `mountLocal`. Вариант `Stored` и `mountRecords` подключает редактор автоматически. [Готовые примеры](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/DOCUMENTS.md).

## Настроить оформление

Выберите палитру в `index.html` через `<html lang="ru" data-sl-theme="material3">` или вызовите `scene.theme("material3")` в Rust. Встроены `hig` и `material3`. `.theme("hig")` у представления меняет только это поддерево. Укажите `.button_style(sloy::ButtonStyle::Prominent).style("save")` у кнопки и добавьте в `theme.css` правило для неё.

```css
[data-sl-style="save"] {
  --sl-button-radius: 12px;
  --sl-button-weight: 700;
}
```

В `themes.html` из SDK можно настроить палитру и сгенерировать Rust и CSS. [Подробное руководство](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/THEMING.md).

## Графика и возможности устройства

Для статичного фона достаточно `View::mesh_gradient`. Чтобы разрешить движение, выполните `npm pkg set sloy.shaders=true --json` и перезапустите сборку или сервер разработки. Отключить модуль можно командой `npm pkg delete sloy.shaders`. [Пример системной отправки и графики](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/PLATFORM.md).

## Проверить и установить

```sh
npm test
npm run build
npm run size
npm run serve
```

Команда `npm run size` показывает размер всех файлов в `dist`, включая отложенные модули и файлы установки. Каждый файл сжимается отдельно с gzip уровня 6. Исключены `.map` и символьные ссылки. Для CI есть `npm run --silent size -- --json --max-gzip 150000`. Если суммарный размер после сжатия превысит заданный лимит в байтах, команда завершится с кодом 1.

В готовой сборке обычная вкладка показывает инструкцию по установке. Для проверки на телефоне разместите содержимое `dist` на HTTPS-сервере и добавьте приложение на экран «Домой». Запустите его с иконки. Для обновлений сохраняйте адрес и путь.

`LocalState` хранит небольшой снимок в localStorage в открытом виде. Шаблон `notes` подключает `Stored`, `RecordState` и `mountRecords`. Он хранит индекс, документы и вложения локально в IndexedDB. [Как устроены документы и поиск](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.2/docs/DOCUMENTS.md). Изменяя схему, предусмотрите чтение старых снимков. Удаление данных сайта очищает хранилище.

## Лицензия

Сохраните `vendor/ui/LICENSE`, `vendor/sloy/LICENSE` и `public/sloy-license.txt`. Условия на основе MIT ограничивают использование фреймворка компанией Anthropic для Claude. Claude Code и Claude API для разработчиков разрешены. Вы определяете лицензию своего кода.
