# Записи и перезапуск в Application

Для одного флага используйте один стабильный ключ. При открытии приложения `start` получает записи начального индекса. В обработчике действия обновите модель, затем передайте изменение через `cx.records`. Снимок всей модели сохранять не требуется.

Пример ниже самодостаточен. В проекте с `Application` его можно сохранить в отдельном файле `tests/saved.rs` и выполнить `npm test`.

```rust
use sloy::{prelude::*, testing::TestApp};

#[derive(Default)]
struct Saved {
    active: bool,
}

#[derive(Serialize, Deserialize)]
enum Action {
    Toggle,
}

impl Application for Saved {
    type Action = Action;
    type Record = bool;

    fn start(&mut self, rows: Records<bool>, _cx: &mut Context<Self>) -> AppResult {
        self.active = rows.into_iter().any(|(key, value)| key == "story-42" && value);
        Ok(())
    }

    fn update(&mut self, event: UiEvent<Action>, cx: &mut Context<Self>) -> AppResult {
        if let UiEvent::Action(Action::Toggle) = event {
            self.active = !self.active;
            if self.active {
                cx.records.put("story-42", true);
            } else {
                cx.records.remove("story-42");
            }
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        let title = if self.active { "Убрать" } else { "Сохранить" };
        Page::new("Материал", View::button(title, Action::Toggle)).into()
    }
}

#[test]
fn restores_only_saved_items() -> AppResult {
    let mut app = TestApp::<Saved>::with_storage(vec![], Environment::default())?;
    app.action(Action::Toggle)?;
    assert_eq!(app.records("")?, vec![("story-42".to_owned(), true)]);
    app.restart()?;
    assert!(app.model().active);
    app.action(Action::Toggle)?;
    app.restart()?;
    assert!(!app.model().active);
    Ok(())
}
```

`with_storage` запоминает записи успешных событий в памяти теста. `restart` создаёт модель заново и передаёт ей только начальный индекс. Для именованной коллекции используйте `cx.records.put_in` и `remove_in`, а ответ на `load` отправьте явно через `app.loaded("items", app.records("items")?)?`. Для сценариев с произвольным порядком ответов доступны `TestApp::start` и `TestApp::launch`.

Перед изменением формата сохранённых записей проверьте запуск новой модели на старых данных. [Пример миграции с StorageSnapshot](migration.md).

Тест модели не открывает браузерную базу. Отдельно проверьте повторное открытие приложения в браузере. В контейнере проверьте изоляцию аккаунтов и дождитесь ответа `closed` перед закрытием WebView.
