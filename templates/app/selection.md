# Выбор нескольких записей

Пример для полного профиля с `Application`. Скопируйте блок в `tests/selection.rs` и выполните `node agent.mjs test select_messages --json`. Чтобы увидеть экран в отдельном учебном проекте, поместите этот же блок в `src/lib.rs` и добавьте в конце `sloy::app!(Inbox);`.

```rust
use sloy::prelude::*;

const MESSAGES: [(u32, &str, bool); 3] = [
    (17, "Билеты", true),
    (42, "Карта", false),
    (58, "Бронь", true),
];

#[derive(Default)]
pub struct Inbox {
    selected: MultiSelection<u32>,
    read: MultiSelection<u32>,
    starred: bool,
}

#[derive(Deserialize, Serialize)]
pub enum Action {
    Starred,
    Select(u32),
    AllVisible,
    MarkRead,
}

impl Inbox {
    fn visible(&self) -> impl Iterator<Item = (u32, &'static str)> + '_ {
        MESSAGES
            .into_iter()
            .filter(|(_, _, star)| !self.starred || *star)
            .map(|(id, title, _)| (id, title))
    }
}

impl Application for Inbox {
    type Record = ();
    type Action = Action;

    fn update(&mut self, event: UiEvent<Action>, _: &mut Context<Self>) -> AppResult {
        match event {
            UiEvent::Toggle(Action::Starred, value) => self.starred = value,
            UiEvent::Toggle(Action::Select(id), value) => {
                if self.visible().any(|(key, _)| key == id) {
                    self.selected.set(id, value);
                }
            }
            UiEvent::Toggle(Action::AllVisible, value) => {
                let ids: Vec<_> = self.visible().map(|(id, _)| id).collect();
                self.selected.set_all(ids, value);
            }
            UiEvent::Action(Action::MarkRead) => {
                self.read.set_all(self.selected.iter().copied(), true);
                self.selected.clear();
            }
            _ => {}
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        let state = self.selected.state(self.visible().map(|(id, _)| id));
        let mut rows = vec![
            View::switch_row("Только избранное", self.starred, Action::Starred),
            View::check_row("Выбрать видимые", state, Action::AllVisible)
                .disabled(self.visible().next().is_none())
                .test_id("messages.all"),
        ];
        for (id, title) in self.visible() {
            let status = if self.read.contains(&id) { "Прочитано" } else { "Новое" };
            let label = RowLabel::new(title).subtitle(status);
            rows.push(
                View::check_row(label, self.selected.contains(&id), Action::Select(id)).key(id),
            );
        }
        let read = ActionItem::new("read", "Прочитать выбранные", Action::MarkRead)
            .disabled(self.selected.is_empty())
            .button();
        Page::new("Письма", View::column([
            View::list(rows),
            View::text(format!("Всего выбрано — {}", self.selected.len())),
            read,
        ])).into()
    }
}

#[test]
fn select_messages() -> AppResult {
    use sloy::testing::{Target, TestApp};
    let mut app = TestApp::<Inbox>::start()?;
    let all = Target::id("messages.all");
    let read = Target::action("read");
    let map = Target::within("42", "Карта");
    assert!(!app.control(read)?.enabled);
    app.set_checked(map, true)?;
    assert!(app.control(all)?.indeterminate);
    assert_eq!(app.control(all)?.checked, None);
    app.set_checked("Только избранное", true)?;
    assert_eq!(app.control(all)?.checked, Some(false));
    app.set_checked(all, true)?;
    assert_eq!(app.model().selected.len(), 3);
    app.set_checked("Бронь", false)?;
    assert!(app.control(all)?.indeterminate);
    app.set_checked(all, false)?;
    assert_eq!(app.model().selected.len(), 1);
    app.set_checked("Билеты", true)?;
    app.tap(read)?;
    assert!(app.model().read.contains(&17));
    assert!(app.model().read.contains(&42));
    assert!(!app.model().read.contains(&58));
    assert_eq!(app.control(all)?.checked, Some(false));
    assert!(!app.control(read)?.enabled);
    Ok(())
}
```

Групповой флажок действует на текущий фильтр. Счётчик и кнопка учитывают все выбранные письма, в том числе скрытые. В длинном списке передавайте в `state` и `set_all` ключи всех подходящих записей, включая строки за пределами окна прокрутки. При удалении записей убирайте их из выбора через `retain`. Идентификатором служит ключ данных. Порядок строк может меняться.

При нажатии на флажок в состоянии `CheckState::Mixed` браузер передаёт `true`. Программно в тесте можно задать и `false`. В этом примере хранение ограничено временем работы приложения. Для сохранения прочитанных записей см. [хранилище](records.md).
