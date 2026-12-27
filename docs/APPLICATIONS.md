# Приложение на Sloy

В шаблоне `app` достаточно Rust, чтобы описать экраны, переходы, работу с данными и тесты. Генератор подключает веб-слой, собирает модуль Wasm и готовит файлы для установки PWA. Один и тот же код представления работает в HIG и Material 3.

## Новый проект с экранами

В распакованном SDK выполните команды ниже. При работе из исходников сначала установите зависимости через `npm ci`.

```sh
npm run new -- ../Meet --name "Встречи" --theme material3
cd ../Meet
npm ci
npm run add -- screen user_profile --title "Профиль"
npm run add -- component profile_card
npm test
npm run dev
```

Откройте адрес из терминала. На главном экране появилась ссылка «Профиль». В `src/screens/user_profile.rs` замените `View::column([])` на `crate::components::profile_card::view("Анна")`. Функция компонента возвращает `View<M>` и подходит для разных типов действий.

- `src/lib.rs` хранит путь `Navigation<Route>` в модели. `Action::Open(Route::UserProfile)` добавляет экран. `Action::Back` возвращает к предыдущему экрану.
- `src/screens/mod.rs` содержит модули и вызов `sloy::routes!`. Макрос формирует тип маршрута и функции `id`, `title`, `page`. Шаблон строит ссылки из `Route::ALL`. Можно заменить главную страницу своей.
- `src/components/mod.rs` перечисляет общие представления. Компонент появляется на экране там, где вы вызвали его функцию.
- `main.ts` запускает `launchApp(mountApplication, …)`. После установки приложение открывается с домашнего экрана. В режиме разработки доступна обычная вкладка.

Команды `add` предназначены для структуры `app`. Они требуют свободное имя модуля Rust в `snake_case` и оставляют существующие файлы экранов на месте. Для добавления маршрутов сохраните метку `// sloy:routes`. В проектах со своим устройством модулей можно написать те же функции вручную.

## Полное приложение из одного файла

Для независимого примера создайте проект командой `npm run new -- ../Prefs --theme material3`. Замените `src/lib.rs` целиком. Другие файлы менять не потребуется. Пример сохраняет настройку на устройстве и проверяет переход состояния без браузера.

```rust
use sloy::prelude::*;

#[derive(Default)]
struct Model {
    reminders: bool,
}

#[derive(Serialize, Deserialize)]
enum Action {
    Reminders,
}

impl Application for Model {
    type Action = Action;
    type Record = bool;

    fn start(&mut self, rows: Records<bool>, _: &mut Context<Self>) -> AppResult {
        for (key, enabled) in rows {
            if key == "reminders" {
                self.reminders = enabled;
            }
        }
        Ok(())
    }

    fn update(&mut self, event: UiEvent<Action>, cx: &mut Context<Self>) -> AppResult {
        if let UiEvent::Toggle(Action::Reminders, enabled) = event {
            self.reminders = enabled;
            cx.records.put("reminders", enabled);
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        let body = View::section("Встречи", [
            View::switch("Напоминания", self.reminders, Action::Reminders),
            View::labeled("Состояние", if self.reminders { "Включены" } else { "Выключены" }),
        ]);
        Page::new("Настройки", body).into()
    }
}

sloy::app!(Model);

#[cfg(test)]
mod tests {
    use super::*;
    use sloy::testing::TestApp;

    #[test]
    fn remember_preference() -> AppResult {
        let mut app = TestApp::<Model>::start()?;
        app.toggle(Action::Reminders, true)?;
        assert!(app.model().reminders);
        assert!(!app.frame().changes.is_empty());
        let restored = TestApp::<Model>::launch(
            vec![("reminders".into(), true)],
            Environment::default(),
        )?;
        assert!(restored.model().reminders);
        Ok(())
    }
}
```

Запустите `npm ci`, `npm test` и `npm run dev`. Включите переключатель и перезагрузите страницу. У этого примера нет фоновой доставки уведомлений. Хранится только настройка. Для сравнения тем поменяйте `data-sl-theme="material3"` в `index.html` на `data-sl-theme="hig"`. [Настройки компонентов и цветов](THEMING.md) доступны и из Rust.

## События и состояние

`Application::start` получает записи из начальной коллекции IndexedDB. При первом запуске список пуст. Приложению без записей достаточно `type Record = ();` и реализации `update` и `view`. Загрузку дополнительных коллекций запрашивайте через `cx.records.load(name)`. Результат придёт в `loaded`. Подробности хранения, поиска и ограничений браузера есть в [руководстве по документам](DOCUMENTS.md).

После события Sloy выполняет `update` и запрашивает новое описание сцены. Возвращайте `Ok(())` после успешной обработки. `Err` отменяет подготовленные этим событием команды и записи. Изменения полей вашей модели сохраняются, поэтому проверяйте входные данные перед присваиванием. Для ожидаемой ошибки сети удобно записать статус в модель, показать действие «Повторить» и вернуть `Ok(())`.

Крупные поддеревья оборачивайте в `View::component`. Чтения `State::get` внутри его функции создают зависимости. Прочие входы передавайте через `View::component_with` как ревизию. Для ввода, который браузер уже показал и который пока не меняет другие элементы, вызовите `cx.preserve_scene()`. Веб-слой сохранит подтверждённую сцену. При первом запуске или после сброса он всё равно получит полное представление. [Правила идентичности и обновления](COMPONENTS.md).

## Данные, вкладки и поиск

```sh
npm run create -- ../Agenda --template tabs --theme material3
cd ../Agenda
npm ci
npm run dev
```

В [модели шаблона](../templates/tabs/src/lib.rs) загрузка, поиск и избранное работают с локальным примером `public/sessions.json`. Для подключения сервера укажите URL в `Model::load` и проверьте формат `Session`. При каждом успешном ответе шаблон сохраняет расписание целиком. Для большого изменяемого набора используйте `put_in` и `remove_in` по идентификатору записи. Отдельные коллекции можно читать по запросу.

- `cx.request_json("schedule", Request::get("./sessions.json"), Action::Loaded)` преобразует JSON в тип, указанный у действия. Для текста и пустого ответа используйте `request_text`. У действий, которые создаёт только Rust, можно указать `#[serde(skip)]`.
- `Request` поддерживает `get`, `post`, `put`, `patch` и `delete`. Заголовок добавляет `.header(name, value)`, а `.json(&data)?` сериализует тело. Работают HTTP и HTTPS с обычными ограничениями браузера и CORS. Ключи доступа к серверу нельзя хранить в клиентском модуле.
- По умолчанию запрос ограничен 15 секундами. В шаблоне задано 8 секунд. Веб-слой читает до 4 МиБ тела ответа после распаковки. Модель получает `HttpError::Network`, `Timeout`, `Status(code)`, `InvalidRequest`, `TooLarge` или `InvalidJson`.
- `cx.after("filter", Duration::from_millis(140), Action::ApplySearch)` откладывает фильтрацию. Таймеры и запросы используют общее пространство ключей. Новая задача с тем же ключом заменяет предыдущую. Устаревший ответ игнорируется. Доступны `cx.pending(key)` и `cx.cancel(key)`.
- `cx.environment()` содержит видимость окна и признак подключения браузера. Последний не гарантирует доступность вашего сервера. При изменениях вызывается `environment_changed`. После `dispose()` веб-слой отменяет задачи и удаляет подписки.
- В тесте `TestApp` вызовите `reply_json`, `reply_text`, `fail` или `fire` по ключу, чтобы передать ответ или запустить таймер. [Тесты шаблона](../templates/tabs/src/tests.rs) проверяют ошибки, сохранность данных и фильтрацию без ожиданий и реальной сети.

В [описании экранов](../templates/tabs/src/screens.rs) каждый раздел хранит собственный путь. `Tabs::new(selected, items, content)` принимает идентификатор активной вкладки, набор `Tab` и только её `Page` или `Stack`. Каждая вкладка должна иметь уникальный непустой идентификатор. Веб-слой создаёт содержимое при первом посещении. При переключении он сохраняет прокрутку и отключает обработку возврата у скрытого раздела. При удалении вкладки освобождаются её элементы.

Пути к объектам с параметрами удобно описывать через обычный `enum` и `Navigation::stack`. Возвращайте стабильный идентификатор для каждой позиции в пути. У [настроек](../templates/tabs/src/settings.rs) собственный тип событий. `page.map(Action::Settings)` передаёт их родителю, а `UiEvent::filter_map` позволяет направить событие дочерней модели вместе со значением поля или переключателя.

Для длинных списков шаблон хранит позиции отфильтрованных элементов. При прокрутке браузер передаёт диапазон, модель проверяет его через `ListRange::parse` и строит с помощью `View::lazy_list` только запрошенные строки и строку с фокусом. При смене фильтра сбрасывайте диапазон. Команда `npm run test:wire` из корня репозитория проверяет размер данных между Wasm и веб-слоем.
