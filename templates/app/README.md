# Приложение на Sloy

Проект самодостаточен. Подготовьте Node.js 22.13 или новее с npm и Rust через rustup. Версия Rust и цель WebAssembly зафиксированы в `rust-toolchain.toml`.

```sh
npm ci
npm run dev
```

Сервер разработки открывает приложение во вкладке, следит за Rust и веб-файлами. После изменения Rust он пересобирает Wasm и перезагружает страницу. При ошибке компиляции поверх текущего экрана появляется диагностика.

- `src/lib.rs` содержит модель, обработку событий и тесты. В шаблоне `notes` описание экранов находится в `src/screens.rs`, работа с папками, тегами и индексом в `src/library.rs`.
- `main.ts` вызывает общий загрузчик `launchApp` и задаёт ключ локального хранилища. У разных приложений на одном домене должны быть разные ключи.
- `theme.css` задаёт цвета. Название хранится в Rust, `index.html` и `public/manifest.webmanifest`.
- `vendor` содержит библиотеку Rust и готовый ESM с типами. Версия SDK и имя шаблона записаны в `package.json`.

## Экраны и данные

Имя шаблона указано в `package.json` в поле `sloy.template`. В чистом проекте `app` выполните `npm run add -- screen user_profile --title "Профиль"` и `npm run add -- component profile_card`. В новом экране можно вызвать `crate::components::profile_card::view("Анна")`. Команда добавления экрана обновляет `src/screens/mod.rs` и навигацию стартовой страницы.

В `tabs` описание экранов и настройки расположены в `src/screens.rs` и `src/settings.rs`. Данные для примера находятся в `public/sessions.json`. Оба шаблона используют `Application`, `cx.records` и `sloy::testing::TestApp`. [Примеры и пояснения](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.1/docs/APPLICATIONS.md).

## Настроить оформление

Выберите палитру в `index.html` через `<html lang="ru" data-sl-theme="material3">` или вызовите `scene.theme("material3")` в Rust. Встроены `hig` и `material3`. `.theme("hig")` у представления меняет только это поддерево. Укажите `.button_style(sloy::ButtonStyle::Prominent).style("save")` у кнопки и добавьте в `theme.css` правило для неё.

```css
[data-sl-style="save"] {
  --sl-button-radius: 12px;
  --sl-button-weight: 700;
}
```

В `themes.html` из SDK можно настроить палитру и сгенерировать Rust и CSS. [Подробное руководство](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.1/docs/THEMING.md).

## Графика и возможности устройства

Для статичного фона достаточно `View::mesh_gradient`. Чтобы разрешить движение, выполните `npm pkg set sloy.shaders=true --json` и перезапустите сборку или сервер разработки. Отключить модуль можно командой `npm pkg delete sloy.shaders`. [Пример системной отправки и графики](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.1/docs/PLATFORM.md).

## Проверить и установить

```sh
npm test
npm run build
npm run serve
```

В готовой сборке обычная вкладка показывает инструкцию по установке. Для проверки на телефоне разместите содержимое `dist` на HTTPS-сервере и добавьте приложение на экран «Домой». Запустите его с иконки. Для обновлений сохраняйте адрес и путь.

`LocalState` хранит небольшой снимок в localStorage в открытом виде. Шаблон `notes` подключает `Stored`, `RecordState` и `mountRecords`. Он хранит индекс, документы и вложения локально в IndexedDB. [Как устроены документы и поиск](https://github.com/mnshkv/sloy/blob/v0.2.0-alpha.1/docs/DOCUMENTS.md). Изменяя схему, предусмотрите чтение старых снимков. Удаление данных сайта очищает хранилище.
