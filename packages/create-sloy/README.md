# create-sloy

Мастер создаёт приложение на Rust и WebAssembly. Он содержит SDK с шаблонами, библиотеками Rust и TypeScript, каталогом компонентов и руководством.

## Создать проект

Подготовьте Node.js 22.13 или новее, npm и Rust через rustup. В терминале выполните команду для статического реестра Sloy.

```sh
npm create sloy --registry=https://mnshkv.github.io/sloy/ --yes
```

Введите путь к новой папке, выберите проект, тему и режим запуска. Нажмите Enter, чтобы принять предложенный вариант, или Ctrl+C для отмены. Папка создаётся после последнего ответа. Существующие папки и файлы остаются на месте.

Параметр `--registry` относится только к этой команде. Оставьте обычный реестр npm для установки зависимостей проекта. Если вы приняли предложенное имя папки, выполните следующие команды.

```sh
cd my-app
npm ci
npm run dev
```

## Создание проекта агентом

Из установленного пакета выполните `create-sloy Trips --target web --dry-run --json`. Проверьте шаблон, путь и режим в `project`, затем повторите команду без `--dry-run`. Обе команды пропускают диалог. Существующая папка остаётся без изменений.

В проекте сначала прочитайте `AGENTS.md`. Команды `node agent.mjs context --json` и `node agent.mjs api View::button --json` работают до установки пакетов. После `npm ci` доступны `node agent.mjs check --json`, `npm test` и `npm run build`.

## Без диалога

```sh
npm create sloy --registry=https://mnshkv.github.io/sloy/ --yes MyApp -- --yes
npm create sloy --registry=https://mnshkv.github.io/sloy/ --yes Counter -- --compact --theme hig
npm create sloy --registry=https://mnshkv.github.io/sloy/ --yes Trips -- --stack --compact --theme material3 --name "В дорогу" --target web
npm create sloy --registry=https://mnshkv.github.io/sloy/ --yes Agenda -- --tabs --target embedded
```

Первый `--yes` разрешает npm установить мастер. После разделителя `--` идут параметры самого мастера. Второй `--yes` выбирает стандартный проект `app` с темой `hig` в режиме `pwa`. Явные параметры проекта также отключают вопросы.

- `--template app|tabs|conversation|minimal|stack|split|notes` выбирает полный шаблон. Допустима короткая запись, например `--tabs`. В локальной сборке после Alpha 6 доступен `--conversation` с двумя колонками, вводом и 10 000 сообщений в памяти.
- `--compact` выбирает облегчённый Page. Для навигации используйте `--stack --compact`.
- `--theme hig|material3` меняет тему. `--name` задаёт название в приложении.
- `--shaders` включает анимированный фон для полного профиля.
- `--target pwa|web|embedded` выбирает способ запуска. По умолчанию PWA предлагает установку во вкладке. Для прямой ссылки и обычного WebView подходит `web`. Для WebView, который передаёт приложению контекст пользователя по протоколу Sloy, выберите `embedded`.

В проекте `embedded` команда `npm run dev:mock` включает локальный имитатор WebView. В обычном `npm run dev` добавьте `?sloy-host=mock` к адресу страницы для разового запуска с имитатором. В production нужен настоящий канал WebView.

## Из локального архива

Откройте папку со скачанным архивом и укажите его имя.

```sh
npm exec --offline --yes --package=./create-sloy-0.2.0-alpha.6.tgz -- create-sloy MyApp --yes
```

Для генерации из TGZ сеть не нужна. Для `npm ci` и первой сборки потребуются сеть или заполненные кэши npm и Cargo. После установки приложение работает с библиотеками из `vendor`. Подробности есть в [руководстве SDK](https://github.com/mnshkv/sloy/blob/main/docs/SDK.md).

## Лицензия

В архиве мастера сохранён полный текст лицензии SDK в файле `LICENSE`. Прочитать его можно и из установленного пакета командой `create-sloy --license`.

```sh
npm create sloy --registry=https://mnshkv.github.io/sloy/ --yes -- --license
```
