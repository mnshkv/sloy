# Обновление списка с сохранением данных при ошибке

Пример для полного профиля с моделью `Application`. Поместите блок в `tests/refresh.rs` и запустите `node agent.mjs test refresh_feed --json`. Тест отвечает на запросы локально.

```rust
use sloy::prelude::*;

#[derive(Default)]
pub struct Feed {
    routes: Vec<String>,
    loading: bool,
    failed: bool,
}

#[derive(Deserialize, Serialize)]
pub enum Action {
    Refresh,
    Loaded(Result<Vec<String>, HttpError>),
}

impl Application for Feed {
    type Record = ();
    type Action = Action;

    fn update(&mut self, event: UiEvent<Action>, cx: &mut Context<Self>) -> AppResult {
        match event {
            UiEvent::Action(Action::Refresh) if !self.loading => {
                self.loading = true;
                self.failed = false;
                cx.request_json("routes", Request::get("./routes.json"), Action::Loaded);
            }
            UiEvent::Action(Action::Loaded(response)) => {
                self.loading = false;
                match response {
                    Ok(routes) => self.routes = routes,
                    Err(_) => self.failed = true,
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        let mut rows = Vec::new();
        if self.failed {
            rows.push(View::notice("Не удалось обновить список", Icon::Refresh, None));
        } else if self.routes.is_empty() && !self.loading {
            rows.push(View::text("Нет маршрутов"));
        }
        rows.extend(self.routes.iter().map(View::text));
        let label = if self.failed { "Повторить" } else { "Обновить" };
        let reload = ActionItem::new("refresh", label, Action::Refresh);
        Page::new("Маршруты", View::list(rows).refreshable(self.loading, reload)).into()
    }
}

#[test]
fn refresh_feed() -> AppResult {
    use sloy::testing::{Target, TestApp};
    let mut app = TestApp::<Feed>::start()?;
    let refresh = Target::action("refresh");
    app.tap(refresh)?;
    assert!(!app.control(refresh)?.enabled);
    assert!(app.tap(refresh).is_err());
    app.reply_json("routes", &["До моря"])?;
    assert!(app.control(refresh)?.enabled);
    app.tap(refresh)?;
    app.fail("routes", HttpError::Timeout)?;
    assert_eq!(app.model().routes, ["До моря"]);
    app.tap("Повторить")?;
    app.reply_json("routes", &["В горы"])?;
    assert_eq!(app.model().routes, ["В горы"]);
    assert!(!app.model().failed);
    Ok(())
}
```

## Проверка в браузере

В отдельном учебном проекте поместите этот код в `src/lib.rs` и добавьте `sloy::app!(Feed);` в конце. Создайте `public/routes.json` с содержимым `["До моря", "В горы"]`. Запустите `npm run dev`. Нажмите «Обновить» или потяните содержимое вниз в начале списка и отпустите. В режиме разработки измените JSON на некорректный, повторите загрузку и проверьте, что прежние строки остались на экране. Исправьте JSON и нажмите «Повторить».

`refreshable` передаёт одну команду после отпускания или активации кнопки. Модель выставляет и снимает флаг загрузки. В ней же можно отменить запрос через `cx.cancel("routes")` при закрытии экрана. Сохраните прежние строки, если они нужны при ошибке. Для восстановления после перезапуска используйте [хранилище](records.md). В опубликованной PWA файлы сборки доступны из офлайн-кэша. Для динамических данных подключите собственный API.
