# Sloy · приложение через агента

Сначала выясни, работаешь ли ты с SDK, исходниками фреймворка или уже созданным приложением. Не создавай второй проект поверх первого.

## Создание проекта

1. В SDK или в корне репозитория выполни `node scripts/sloy.mjs agent context --json` и `node scripts/sloy.mjs doctor --json`. В исходном репозитории при отсутствии готовой библиотеки UI выполни `npm ci` и `npm run build:ui`. Распакованный SDK уже содержит UI.
2. Для собственного приложения с экранами и данными начни с `new`. Для прямой ссылки укажи `--target web`. Для установки с главного экрана подходит `pwa`, для интеграции с нативным контейнером `embedded`. Выбери подходящий шаблон по задаче. В `new` и `create` начальные шаблоны разные.
3. В свободной папке проверь план через `node scripts/sloy.mjs new ../MyApp --target web --dry-run --json`. Для создания повтори без `--dry-run`. Генератор не устанавливает зависимости. Не удаляй каталог, если он уже существует.
4. Перейди в созданную папку. Прочитай её `AGENTS.md` и выполни `node agent.mjs context --json`. Работай с моделью Rust и локальными определениями API этого проекта. Начни с одного работающего пользовательского пути и сценария его проверки.

## Ориентиры

- В `Application` проверь `TRACK_VIEW`. Если он включён, храни меняющиеся входы в `State` или вызывай `cx.invalidate_view()` после записи обычных полей. Выделяй независимые части экрана через `self.region`, а в `View::select` выбирай небольшое значение по устойчивому ключу. Пример с тестом есть в `templates/app/reactivity.md`, в проекте с `Application` он доступен через `node agent.mjs ui View::select --json`.

- Для длинной ленты и ввода в соседней колонке есть шаблон `--template conversation`. В `templates/app/conversation.md` описаны `ListRange::anchored`, `Page::bottom_bar` и проверка через `TestApp`. В созданном проекте с `Application` открой `docs/conversation.md`. Хост сам обрабатывает клавиатуру и жест удержания.

- Для перехода с Alpha 3–6 запусти в новом SDK `node scripts/sloy.mjs upgrade ../MyApp --dry-run --json`. Сверь `migrationChain`, `userDiffs`, `conflicts` и `preserved`, для обновления повтори без `--dry-run`. Сохраняй `upgrade.sloy.json` до проверки сборки. Для отката есть `--rollback`. Данные приложения и их схему проверяй отдельно.
- `node scripts/sloy.mjs agent ui --json` перечисляет представления и модификаторы. Запрос `node scripts/sloy.mjs agent ui HStack --json` показывает пример Rust. В созданном проекте используй `node agent.mjs ui`, чтобы учесть местную версию и профиль.
- `node scripts/sloy.mjs agent api View::button --json` ищет в установленной версии Rust. Добавь `--profile page`, если выбираешь компактный Page.
- `docs/APPLICATIONS.md` описывает модель, эффекты и тесты. `docs/MINIAPPS.md` описывает сеансы, Back и хранение данных.
- В существующем приложении используй `node agent.mjs check --json`, `npm test` и `npm run build`. Не выдавай успешную компиляцию за проверку интерфейса на устройстве.
- Если в `commands.verify` есть команда `node agent.mjs verify --json`, она объединяет проверку компиляторов, тесты Rust, `npm run build` и проверку файлов в `dist/`. Дополнительные сценарии `npm test` запускай отдельно.
- В исходном репозитории фреймворка локально проверяй только затронутые сценарии. Посмотри план через `npm run test:changed -- --dry-run`, затем выполни `npm run test:changed`. При посторонних изменениях передай свои пути явно, например `npm run test:changed -- crates/sloy/src/state.rs tests/reactivity.spec.ts`. Для путей без соответствия выбери ближайший тест вручную. При добавлении файлов проверь переносимость в `scripts/bundle.mjs`.
- Полный функциональный прогон выполняет GitHub Actions для `next`, `main` и pull request. Локально весь набор и замеры производительности запускай только по отдельной просьбе. См. `docs/CHECKS.md`.
