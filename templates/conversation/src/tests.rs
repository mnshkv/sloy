use super::*;
use sloy::testing::{Target, TestApp, ViewUpdate};

#[test]
fn track_draft_and_bookmarks() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    app.input(
        Action::Window(Room::Studio),
        r#"{"start":9980,"end":10000,"anchors":["9981"]}"#,
    )?;
    app.track_updates()?;
    app.fill("Сообщение", "З")?;
    assert_eq!(
        app.view_update(),
        Some(&ViewUpdate::Regions(vec![
            "preview-studio".into(),
            "composer-studio".into()
        ]))
    );
    app.fill("Сообщение", "Завтра")?;
    assert_eq!(
        app.view_update(),
        Some(&ViewUpdate::Regions(vec!["composer-studio".into()]))
    );
    app.action(Action::Bookmark(9998))?;
    assert_eq!(app.view_update(), Some(&ViewUpdate::Scene));
    app.action(Action::Bookmark(10000))?;
    assert_eq!(
        app.view_update(),
        Some(&ViewUpdate::Regions(vec!["studio".into()]))
    );
    assert!(app.control("Отправить")?.enabled);
    app.tap("Отправить")?;
    assert!(!app.control("Отправить")?.enabled);
    Ok(())
}

#[test]
fn send_draft_preserves_the_other_conversation_and_submits_once() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    app.fill("Сообщение", "Вечером")?;
    app.action(Action::Select(Room::Trip))?;
    app.fill("Сообщение", "В восемь")?;
    app.action(Action::Select(Room::Studio))?;
    app.tap("Добавить пример вложения")?;
    app.tap("Отправить")?;
    app.action(Action::Send)?;
    let studio = app.model().studio.history.get();
    assert_eq!(studio.ids.len(), 10_001);
    assert_eq!(studio.sent[&10_001], "Вложение · Образец.txt\nВечером");
    assert_eq!(app.model().trip.draft.get().text, "В восемь");
    Ok(())
}
#[test]
fn recover_anchor_after_two_edits_and_act_on_that_exact_record() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    app.tap("Обновить историю")?;
    app.input(
        Action::Window(Room::Studio),
        r#"{"start":4990,"end":5010,"anchors":["5000"]}"#,
    )?;
    let data = app.model().studio.history.get();
    assert_eq!(data.ids.len(), 10_051);
    assert_eq!(data.index(5000), Some(5049));
    app.tap(Target::action_in("5000", "reply"))?;
    assert_eq!(app.model().studio.draft.get().quote, Some(5000));
    app.tap(Target::action_in("5000", "remove"))?;
    assert_eq!(app.model().studio.draft.get().quote, None);
    Ok(())
}
