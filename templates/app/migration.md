# Как прочитать старую запись после обновления

В ранней версии карточка содержала только заголовок. В новой её можно закрепить. Сохраним прежний ключ базы и ключ записи. При первом запуске допишем версию и новый флаг. Следующие запуски не должны повторно записывать карточку. Если её сохранила более новая версия приложения, остановим запуск до первой записи.

Скопируйте блок в `tests/migration.rs` и выполните `node agent.mjs test migrate_cards --json`. Для запуска экрана в отдельном проекте с `Application` перенесите блок в `src/lib.rs` и добавьте `sloy::app!(Cards);`.

```rust
use sloy::prelude::*;

#[derive(Clone, Default, Deserialize, Serialize)]
pub struct Card {
    title: String,
    #[serde(default)]
    schema: u32,
    #[serde(default)]
    pinned: bool,
}

#[derive(Default)]
pub struct Cards {
    card: Card,
}

#[derive(Deserialize, Serialize)]
pub enum Action {
    Pin,
}

impl Application for Cards {
    type Action = Action;
    type Record = Card;

    fn start(&mut self, rows: Records<Card>, cx: &mut Context<Self>) -> AppResult {
        let Some((_, mut card)) = rows.into_iter().find(|(key, _)| key == "card") else {
            self.card = Card { title: "Новая карточка".into(), schema: 1, pinned: false };
            return Ok(());
        };
        match card.schema {
            0 => {
                card.schema = 1;
                cx.records.put("card", card.clone());
            }
            1 => {}
            _ => return Err("Откройте карточку в более новой версии".into()),
        }
        self.card = card;
        Ok(())
    }

    fn update(&mut self, event: UiEvent<Action>, cx: &mut Context<Self>) -> AppResult {
        if let UiEvent::Toggle(Action::Pin, pinned) = event {
            self.card.pinned = pinned;
            cx.records.put("card", self.card.clone());
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        Page::new("Карточка", View::column([
            View::text(&self.card.title),
            View::switch_row("Закрепить", self.card.pinned, Action::Pin),
        ])).into()
    }
}

#[test]
fn migrate_cards() -> AppResult {
    use sloy::testing::StorageSnapshot;
    #[derive(Serialize)]
    struct OldCard { title: String }

    let env = Environment::default();
    let mut original = StorageSnapshot::new();
    original.put("", "card", OldCard { title: "Билеты".into() })?;
    let mut app = original.open::<Cards>(env)?;
    assert_eq!(app.model().card.title, "Билеты");
    assert!(!app.model().card.pinned);
    assert_eq!(app.records("")?[0].1.schema, 1);
    app.restart()?;
    assert!(app.frame().changes.is_empty());
    app.set_checked("Закрепить", true)?;
    let reopened = app.snapshot()?.open::<Cards>(env)?;
    assert!(reopened.model().card.pinned);
    assert_eq!(reopened.model().card.title, "Билеты");
    assert!(!original.open::<Cards>(env)?.model().card.pinned);

    let mut future = app.snapshot()?.clone();
    future.put("", "card", Card { schema: 2, ..app.model().card.clone() })?;
    assert!(future.open::<Cards>(env).is_err());
    Ok(())
}
```

`StorageSnapshot::put` принимает любое значение с `Serialize`. Вместо ручной подготовки данных можно сохранить `let before = old.snapshot()?.clone();` у предыдущей модели, запущенной через `TestApp::with_storage`. Вызов `before.open::<Cards>(env)?` создаёт независимую копию. Снимок хранит записи в памяти теста. Файлы, состояние экрана и выполняющиеся запросы в него не попадают.

Пустое имя коллекции означает индекс запуска. Именованные коллекции проверяйте отдельно через `app.records("items")?` и `app.loaded` по запросу модели. Если одни записи имеют разные форматы, опишите для них общий тип с явным признаком версии. Ошибка декодирования записи индекса возникает до `start`.

Проверьте чтение на реальных данных в тестовой базе. Старый клиент при сохранении может потерять незнакомые поля. Откат SDK не восстанавливает прежнюю схему. Для изменений с потерей данных заранее предусмотрите резервную копию и порядок восстановления. [Обычный запуск и перезапуск](records.md).
