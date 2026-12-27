use super::*;
use sloy::testing::TestApp;

const SESSIONS: &str = include_str!("../public/sessions.json");

#[test]
fn load_filter_and_save() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    assert_eq!(app.request("schedule").unwrap().url(), "./sessions.json");
    app.reply_text("schedule", SESSIONS)?;
    assert!(!app.model().sessions.get().is_empty());
    app.input(Action::Search, "ТИ")?;
    app.input(Action::Search, "  ТИХИЕ")?;
    assert_eq!(app.delay("filter"), Some(Duration::from_millis(140)));
    app.fire("filter")?;
    assert_eq!(app.model().filter.get(), "тихие");
    app.action(Action::Open(1))?;
    app.action(Action::Save(1))?;
    assert!(app.model().favorites.get().contains(&1));
    assert!(!app.frame().changes.is_empty());
    app.action(Action::Select(Section::Saved))?;
    app.action(Action::Select(Section::Agenda))?;
    assert!(matches!(app.model().agenda.current(), Route::Session(1)));
    Ok(())
}

#[test]
fn a_refresh_failure_does_not_destroy_local_data() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    app.reply_text("schedule", SESSIONS)?;
    let count = app.model().sessions.get().len();
    app.action(Action::Refresh)?;
    app.fail("schedule", HttpError::Status(503))?;
    assert!(matches!(app.model().status, Status::Failed(_)));
    assert_eq!(app.model().sessions.get().len(), count);
    assert!(app.frame().changes.is_empty());
    app.toggle(Action::Settings(settings::Action::AutoRefresh), true)?;
    app.environment(Environment {
        visible: false,
        online: true,
    })?;
    assert!(app.request("schedule").is_none());
    app.environment(Environment::default())?;
    assert!(app.request("schedule").is_some());
    Ok(())
}

#[test]
fn large_lists_keep_independent_windows_and_reindex_after_a_refresh() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    let mut sessions: Vec<_> = (0..2_000)
        .map(|id| Session {
            id,
            title: format!("Доклад {id}"),
            time: "12:00".into(),
            room: "A".into(),
            speaker: "Лео".into(),
            description: String::new(),
        })
        .collect();
    app.reply_json("schedule", &sessions)?;
    let range = r#"{"start":1900,"end":1912}"#;
    app.input(Action::Window(Section::Agenda), range)?;
    match screens::rows(app.model(), false) {
        View::LazyList {
            count,
            start,
            children,
            ..
        } => {
            assert_eq!((count, start, children.len()), (2_000, 1900, 12));
        }
        _ => panic!("expected a windowed result"),
    }
    app.action(Action::Open(1901))?;
    app.action(Action::Save(1901))?;
    app.action(Action::Select(Section::Saved))?;
    assert_eq!(app.model().bookmarks.positions.get(), &[1901]);
    assert_eq!(*app.model().bookmarks.range.get(), ListRange::default());
    assert_eq!(*app.model().matches.range.get(), ListRange::parse(range)?);
    app.action(Action::Select(Section::Agenda))?;
    app.action(Action::Back)?;
    app.input(Action::Search, "доклад 1901")?;
    app.fire("filter")?;
    assert_eq!(app.model().matches.positions.get(), &[1901]);
    assert_eq!(*app.model().matches.range.get(), ListRange::default());
    app.action(Action::Refresh)?;
    sessions.reverse();
    app.reply_json("schedule", &sessions)?;
    assert_eq!(app.model().matches.positions.get(), &[98]);
    assert_eq!(app.model().bookmarks.positions.get(), &[98]);
    Ok(())
}
