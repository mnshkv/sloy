use super::*;
use sloy::testing::{TestApp, ViewUpdate};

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
    assert!(matches!(
        app.model().agenda.get().current(),
        Route::Session(1)
    ));
    Ok(())
}

#[test]
fn a_refresh_failure_does_not_destroy_local_data() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    app.reply_text("schedule", SESSIONS)?;
    let count = app.model().sessions.get().len();
    app.action(Action::Refresh)?;
    app.fail("schedule", HttpError::Status(503))?;
    assert!(matches!(app.model().status.get(), Status::Failed(_)));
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

#[test]
fn sharing_only_copies_on_a_second_action_and_badges_are_opt_in() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    app.reply_text("schedule", SESSIONS)?;
    app.action(Action::Save(1))?;
    assert!(app.platform("app-badge").is_none());
    app.action(Action::Share(1))?;
    let Some(PlatformRequest::Share(content)) = app.platform("share") else {
        panic!("expected a system share request")
    };
    let text = content.text.clone();
    assert!(text.contains("Тихие интерфейсы") && text.contains("Алиса Ким"));
    assert!(app.reply_text("share", "not a platform result").is_err());
    app.reply_platform("share", Err(PlatformError::Cancelled))?;
    assert!(app.model().share_fallback.get().is_none());
    app.action(Action::Share(1))?;
    app.reply_platform("share", Err(PlatformError::Unavailable))?;
    assert_eq!(
        app.model()
            .share_fallback
            .get()
            .as_ref()
            .map(|value| &value.text),
        Some(&text)
    );
    assert!(app.platform("copy").is_none());
    app.action(Action::Copy)?;
    assert_eq!(app.platform("copy"), Some(&PlatformRequest::CopyText(text)));
    app.reply_platform("copy", Err(PlatformError::Denied))?;
    assert!(
        app.model()
            .share_fallback
            .get()
            .as_ref()
            .unwrap()
            .manual_copy
    );
    app.action(Action::Copy)?;
    app.reply_platform("copy", Ok(()))?;
    assert!(app.model().share_fallback.get().is_none());
    app.action(Action::Open(1))?;
    app.action(Action::Share(1))?;
    app.action(Action::Back)?;
    assert!(app.platform("share").is_none());
    app.toggle(Action::Settings(settings::Action::AppBadge), true)?;
    assert_eq!(
        app.platform("app-badge"),
        Some(&PlatformRequest::SetBadge(1))
    );
    app.reply_platform("app-badge", Ok(()))?;
    app.action(Action::Save(1))?;
    assert_eq!(
        app.platform("app-badge"),
        Some(&PlatformRequest::SetBadge(0))
    );
    app.reply_platform("app-badge", Err(PlatformError::Unavailable))?;
    assert!(!app.model().preferences.get().badge);
    assert!(app.platform("app-badge").is_none());
    Ok(())
}

#[test]
fn screen_lock_only_lives_on_the_selected_detail() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    app.reply_text("schedule", SESSIONS)?;
    app.toggle(Action::KeepAwake, true)?;
    assert!(app.platform("reading").is_none());
    app.action(Action::Open(1))?;
    app.toggle(Action::KeepAwake, true)?;
    assert_eq!(
        app.platform("reading"),
        Some(&PlatformRequest::KeepScreenAwake)
    );
    app.reply_platform("reading", Ok(()))?;
    assert!(!*app.model().keep_awake.get());
    app.toggle(Action::KeepAwake, true)?;
    app.action(Action::Back)?;
    assert!(app.platform("reading").is_none());
    assert!(!*app.model().keep_awake.get());
    app.action(Action::Open(1))?;
    app.toggle(Action::KeepAwake, true)?;
    app.action(Action::Refresh)?;
    app.reply_text("schedule", "[]")?;
    assert!(app.platform("reading").is_none());
    assert!(!*app.model().keep_awake.get());
    Ok(())
}

#[test]
fn repeated_details_keep_unique_tracked_regions() -> AppResult {
    fn awake(app: &TestApp<Model>) -> BTreeSet<String> {
        let Some(ViewUpdate::Regions(names)) = app.view_update() else {
            panic!("expected region updates")
        };
        let names: Vec<_> = names
            .iter()
            .filter(|name| name.starts_with("awake-"))
            .collect();
        let count = names.len();
        let unique = names.into_iter().cloned().collect::<BTreeSet<_>>();
        assert_eq!(unique.len(), count, "{unique:?}");
        unique
    }

    let mut app = TestApp::<Model>::start()?;
    app.track_updates()?;
    app.reply_text("schedule", SESSIONS)?;

    app.action(Action::Open(2))?;
    app.set_checked("Не гасить экран", true)?;
    assert_eq!(awake(&app), BTreeSet::from(["awake-2".into()]));
    app.action(Action::Open(3))?;
    app.set_checked("Не гасить экран", true)?;
    let stable = awake(&app);
    assert_eq!(stable.len(), 2);
    app.action(Action::Open(2))?;
    app.set_checked("Не гасить экран", true)?;
    let repeated = awake(&app);
    assert_eq!(repeated.len(), 3);
    assert!(stable.is_subset(&repeated));

    app.action(Action::Back)?;
    assert!(matches!(
        app.model().agenda.get().current(),
        Route::Session(3)
    ));
    assert_eq!(app.model().agenda.get().path().len(), 3);
    app.set_checked("Не гасить экран", true)?;
    assert_eq!(awake(&app), stable);
    app.action(Action::Back)?;
    assert!(matches!(
        app.model().agenda.get().current(),
        Route::Session(2)
    ));
    assert_eq!(app.model().agenda.get().path().len(), 2);
    app.action(Action::Open(2))?;
    assert_eq!(app.model().agenda.get().path().len(), 2);
    app.action(Action::Open(3))?;
    assert_eq!(app.model().agenda.get().path().len(), 3);
    app.set_checked("Не гасить экран", true)?;
    assert_eq!(awake(&app), stable);
    Ok(())
}

#[test]
fn track_tabs_during_refresh() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    app.track_updates()?;
    let schedule = ViewUpdate::Regions(vec!["agenda-content".into()]);
    app.fail("schedule", HttpError::Status(503))?;
    assert_eq!(app.view_update(), Some(&schedule));
    app.tap("Повторить")?;
    assert_eq!(app.view_update(), Some(&schedule));
    app.reply_text("schedule", SESSIONS)?;
    assert_eq!(app.view_update(), Some(&schedule));

    app.input(Action::Search, "А")?;
    app.input(Action::Search, "Алиса")?;
    assert_eq!(app.view_update(), Some(&ViewUpdate::Unchanged));
    app.fire("filter")?;
    assert_eq!(
        app.view_update(),
        Some(&ViewUpdate::Regions(vec![
            "agenda-content".into(),
            "agenda-search".into()
        ]))
    );
    assert_eq!(app.model().matches.positions.get(), &[0]);
    app.tap("Тихие интерфейсы")?;
    app.set_checked("Не гасить экран", true)?;
    let reading = ViewUpdate::Regions(vec!["awake-1".into()]);
    assert_eq!(app.view_update(), Some(&reading));
    app.reply_platform("reading", Ok(()))?;
    assert_eq!(app.view_update(), Some(&reading));
    app.tap("Добавить в план")?;
    assert_eq!(app.view_update(), Some(&ViewUpdate::Scene));

    app.action(Action::Back)?;
    app.tap("Обновить")?;
    app.action(Action::Select(Section::Settings))?;
    app.fail("schedule", HttpError::Timeout)?;
    assert_eq!(app.view_update(), Some(&ViewUpdate::Unchanged));
    app.set_checked("Обновлять при возвращении", true)?;
    assert_eq!(
        app.view_update(),
        Some(&ViewUpdate::Regions(vec!["preferences".into()]))
    );
    app.action(Action::Select(Section::Agenda))?;
    assert!(app.control("Повторить")?.enabled);
    assert!(app.control("Тихие интерфейсы")?.enabled);
    Ok(())
}
