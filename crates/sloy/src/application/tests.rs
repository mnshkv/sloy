use super::{testing::TestApp, *};
use crate::{Page, View};
use serde_json::{json, to_value};

#[derive(Default)]
struct Model {
    number: u32,
    error: Option<HttpError>,
    photo: Option<PhotoResult>,
    display: Vec<DisplaySettings>,
}

#[derive(Serialize, Deserialize)]
enum Action {
    Read,
    Report,
    Reject,
    Save,
    Stop,
    Pick(PhotoSource),
    RemovePhoto,
    Watch,
    Display(DisplaySettings),
    #[serde(skip)]
    Picked(PhotoResult),
    #[serde(skip)]
    Result(Result<u32, HttpError>),
}

impl Application for Model {
    type Action = Action;
    type Record = u32;
    fn start(&mut self, rows: Records<u32>, cx: &mut Context<Self>) -> AppResult {
        self.number = rows.first().map_or(0, |(_, n)| *n);
        if cx.environment().online {
            cx.after("work", Duration::from_millis(120), Action::Read);
        }
        Ok(())
    }
    fn update(&mut self, event: UiEvent<Action>, cx: &mut Context<Self>) -> AppResult {
        let UiEvent::Action(action) = event else {
            return Ok(());
        };
        match action {
            Action::Read => {
                cx.request_json("work", Request::get("./item"), Action::Result);
                cx.preserve_scene();
            }
            Action::Report => {
                cx.announce("Saved");
                cx.announce(" \n ");
                cx.announce_urgent("");
                cx.announce_urgent("Session ending");
                cx.preserve_scene();
            }
            Action::Save => {
                cx.request_json("work", Request::post("./unused"), Action::Result);
                cx.request_text("work", Request::put("./item").json(&self.number)?, |_| {
                    Action::Read
                });
            }
            Action::Reject => {
                cx.cancel("work");
                cx.toast("never");
                cx.announce("never");
                cx.records.put("n", 11);
                return Err("reject".into());
            }
            Action::Pick(source) => cx.pick_photo("portrait", source, Action::Picked),
            Action::Picked(value) => self.photo = Some(value),
            Action::RemovePhoto => {
                self.photo = None;
                cx.release_photo("portrait");
            }
            Action::Watch => cx.watch_display("work", Action::Display),
            Action::Display(value) => self.display.push(value),
            Action::Stop => cx.cancel("work"),
            Action::Result(Ok(n)) => {
                self.number = n;
                cx.toast("done");
                cx.records.put("n", n);
            }
            Action::Result(Err(e)) => self.error = Some(e),
        }
        Ok(())
    }
    fn view(&self) -> Scene<Action> {
        Page::new("Demo", View::text(self.number.to_string())).into()
    }
}

#[test]
fn announcements_commit_once_without_a_new_scene_or_a_toast() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    app.track_updates()?;
    app.action(Action::Report)?;
    assert_eq!(app.view_update(), Some(&testing::ViewUpdate::Unchanged));
    assert_eq!(app.toasts().count(), 0);
    assert_eq!(
        app.announcements().cloned().collect::<Vec<_>>(),
        [
            Announcement::Polite("Saved".into()),
            Announcement::Assertive("Session ending".into()),
        ]
    );
    assert_eq!(
        to_value(app.frame()).unwrap()["commands"],
        json!([{"announce":{"polite":"Saved"}},{"announce":{"assertive":"Session ending"}}])
    );
    assert!(app.action(Action::Reject).is_err());
    app.fire("work")?;
    assert_eq!(app.announcements().count(), 0);
    Ok(())
}

#[test]
fn real_update_loop_without_browser() -> AppResult {
    let mut app = TestApp::<Model>::launch(vec![("n".into(), 5)], Environment::default())?;
    assert_eq!(app.model().number, 5);
    assert_eq!(app.delay("work"), Some(Duration::from_millis(120)));
    assert!(app.reply_text("work", "").is_err());
    app.fire("work")?;
    assert_eq!(app.request("work").unwrap().url(), "./item");
    assert!(app.fire("work").is_err());
    assert!(app.action(Action::Reject).is_err());
    app.reply_json("work", &6)?;
    assert_eq!(app.model().number, 6);
    assert_eq!(app.toasts().collect::<Vec<_>>(), ["done"]);
    assert_eq!(
        to_value(&app.frame().changes).unwrap(),
        json!({"writes":[{"put":["","n",6]}]})
    );
    assert!(app.reply_json("work", &0).is_err());
    Ok(())
}

#[test]
fn restart_keeps_successful_writes_and_environment_but_drops_old_tasks() -> AppResult {
    let mut app = TestApp::<Model>::with_storage(vec![("n".into(), 5)], Environment::default())?;
    assert_eq!(app.model().number, 5);
    app.fire("work")?;
    app.reply_json("work", &19)?;
    assert!(app.action(Action::Reject).is_err());
    app.action(Action::Read)?;
    app.environment(Environment {
        online: false,
        visible: false,
    })?;
    app.restart()?;
    assert_eq!(app.model().number, 19);
    assert!(app.request("work").is_none());
    assert!(app.delay("work").is_none());
    assert!(app.reply_json("work", &99).is_err());

    app.environment(Environment::default())?;
    app.restart()?;
    assert_eq!(app.delay("work"), Some(Duration::from_millis(120)));
    assert_eq!(app.records("")?, [("n".into(), 19)]);
    Ok(())
}

// No Clone on the model, actions or stored values.
#[derive(Default)]
struct Notebook {
    index: Records<Row>,
    loaded: Records<Row>,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
enum Row {
    Number(u32),
    #[serde(skip)]
    Unwritable,
}

#[derive(Serialize, Deserialize)]
enum Edit {
    Save,
    Delete,
    Clear,
    BlockStartup,
    Repair,
    InvalidBatch,
}

impl Application for Notebook {
    type Record = Row;
    type Action = Edit;
    fn start(&mut self, rows: Records<Row>, cx: &mut Context<Self>) -> AppResult {
        if rows.iter().any(|(key, _)| key == "broken") {
            cx.records.clear("");
            cx.records.clear("notes");
            return Err("unreadable index".into());
        }
        self.index = rows;
        if self.index.is_empty() {
            cx.records.put("id", Row::Number(1));
        }
        cx.records.load("notes");
        Ok(())
    }
    fn loaded(&mut self, name: String, rows: Records<Row>, _: &mut Context<Self>) -> AppResult {
        assert_eq!(name, "notes");
        self.loaded = rows;
        Ok(())
    }
    fn update(&mut self, event: UiEvent<Edit>, cx: &mut Context<Self>) -> AppResult {
        let UiEvent::Action(action) = event else {
            return Ok(());
        };
        match action {
            Edit::Save => {
                cx.records.put_in("notes", "id", Row::Number(2));
                cx.records.put_in("drafts", "id", Row::Number(3));
                cx.records.put_in("notes", "id", Row::Number(4));
                cx.records.keep_files("notes", vec![]);
            }
            Edit::Delete => {
                cx.records.remove("id");
                cx.records.remove_in("notes", "id");
            }
            Edit::Clear => {
                cx.records.clear("notes");
                cx.records.clear("");
                cx.records.put_in("notes", "new", Row::Number(5));
            }
            Edit::BlockStartup => {
                cx.records.put("broken", Row::Number(0));
                cx.after("repair", Duration::from_secs(1), Edit::Repair);
            }
            Edit::Repair => cx.records.remove("broken"),
            Edit::InvalidBatch => {
                cx.records.clear("notes");
                cx.records.remove("id");
                cx.records.put("broken", Row::Unwritable);
            }
        }
        Ok(())
    }
    fn view(&self) -> Scene<Edit> {
        Page::new("Notes", View::text("Notes")).into()
    }
}

#[test]
fn storage_snapshots_open_independent_models_and_keep_named_rows_lazy() -> AppResult {
    let env = Environment::default();
    let mut seed = testing::StorageSnapshot::new();
    seed.put("", "id", json!({"Number":3}))?;
    seed.put("notes", 42, json!({"Number":9}))?;
    assert!(seed.put("notes", 42, Row::Unwritable).is_err());
    let mut editor = seed.open::<Notebook>(env)?;
    assert_eq!(editor.model().index, [("id".into(), Row::Number(3))]);
    let before = editor.snapshot()?.clone();
    editor.action(Edit::Delete)?;
    assert!(editor.records("")?.is_empty());
    let mut second = before.open::<Notebook>(env)?;
    second.loaded("notes", second.records("notes")?)?;
    assert_eq!(second.model().loaded, [("42".into(), Row::Number(9))]);
    assert!(second.snapshot()?.open::<Model>(env).is_err());
    assert_eq!(second.records("")?, [("id".into(), Row::Number(3))]);
    assert_eq!(
        seed.open::<Notebook>(env)?.model().index,
        second.model().index
    );
    seed.put("notes", 42, "old format")?;
    let old = seed.open::<Notebook>(env)?;
    assert!(old.records("notes").is_err());
    assert_eq!(old.model().index, second.model().index);
    assert!(TestApp::<Notebook>::start()?.snapshot().is_err());
    Ok(())
}

#[test]
fn snapshots_use_the_bridge_decoder_and_only_new_startup_commands() -> AppResult {
    let env = Environment {
        online: false,
        visible: true,
    };
    let mut seed = testing::StorageSnapshot::new();
    seed.put("", "n", 37_u32)?;
    let app = seed.open::<Model>(Environment::default())?;
    assert!(app.delay("work").is_some());
    let reopened = app.snapshot()?.open::<Model>(env)?;
    assert_eq!(reopened.model().number, 37);
    assert!(reopened.delay("work").is_none());
    seed.put("", "n", "wrong record type")?;
    let error = seed.open::<Model>(env).err().unwrap();
    assert_eq!(
        error,
        crate::wire::from_slice::<u32>(br#""wrong record type""#).unwrap_err()
    );
    Ok(())
}

#[test]
fn storage_replays_startup_writes_and_keeps_collection_reads_explicit() -> AppResult {
    use Row::Number;
    let mut app = TestApp::<Notebook>::with_storage(vec![], Environment::default())?;
    assert!(app.model().index.is_empty());
    assert_eq!(app.records("")?, [("id".into(), Number(1))]);
    app.action(Edit::Save)?;
    app.restart()?;
    assert_eq!(app.model().index, [("id".into(), Number(1))]);
    assert!(app.model().loaded.is_empty());
    app.loaded("notes", app.records("notes")?)?;
    assert_eq!(app.model().loaded, [("id".into(), Number(4))]);
    app.action(Edit::Delete)?;
    assert!(app.records("")?.is_empty());
    assert!(app.records("notes")?.is_empty());
    app.restart()?;
    assert!(app.model().index.is_empty());
    assert!(app.model().loaded.is_empty());
    assert_eq!(app.records("")?, [("id".into(), Number(1))]);
    app.action(Edit::Save)?;
    app.action(Edit::Clear)?;
    assert!(app.records("")?.is_empty());
    assert_eq!(app.records("notes")?, [("new".into(), Number(5))]);
    assert_eq!(app.records("drafts")?, [("id".into(), Number(3))]);
    Ok(())
}

#[test]
fn failed_restart_keeps_the_current_model_tasks_and_records_for_repair() -> AppResult {
    let mut app = TestApp::<Notebook>::with_storage(vec![], Environment::default())?;
    app.action(Edit::Save)?;
    app.loaded("notes", app.records("notes")?)?;
    app.action(Edit::BlockStartup)?;
    let index = app.records("")?;
    assert_eq!(app.restart().unwrap_err(), "unreadable index");
    assert_eq!(app.records("")?, index);
    assert_eq!(app.model().loaded, app.records("notes")?);
    assert_eq!(app.model().loaded.len(), 1);
    app.fire("repair")?;
    app.restart()?;
    assert_eq!(app.model().index, [("id".into(), Row::Number(1))]);
    app.action(Edit::BlockStartup)?;
    app.action(Edit::Repair)?;
    app.restart()?;
    assert!(app.fire("repair").is_err());
    Ok(())
}

#[test]
fn storage_is_opt_in_and_serialization_failure_keeps_the_previous_batch() -> AppResult {
    let mut plain = TestApp::<Notebook>::start()?;
    plain.action(Edit::InvalidBatch)?;
    assert!(plain.restart().unwrap_err().contains("with_storage"));
    assert!(plain.records("").unwrap_err().contains("with_storage"));
    let mut app = TestApp::<Notebook>::with_storage(vec![], Environment::default())?;
    app.action(Edit::Save)?;
    assert!(app.action(Edit::InvalidBatch).is_err());
    app.restart()?;
    assert_eq!(app.model().index, [("id".into(), Row::Number(1))]);
    assert_eq!(app.records("notes")?, [("id".into(), Row::Number(4))]);
    Ok(())
}

#[test]
fn tracked_tests_keep_tasks_and_recover_after_record_errors() -> AppResult {
    use testing::ViewUpdate;
    let mut app = TestApp::<Model>::start()?;
    app.track_updates()?;
    app.fire("work")?;
    assert_eq!(app.view_update(), Some(&ViewUpdate::Unchanged));
    assert_eq!(app.request("work").unwrap().url(), "./item");
    app.reply_json("work", &7)?;
    // This model uses ordinary fields, so it projects a complete scene.
    assert_eq!(app.view_update(), Some(&ViewUpdate::Scene));
    assert_eq!(app.model().number, 7);

    let mut notes = TestApp::<Notebook>::with_storage(vec![], Environment::default())?;
    notes.track_updates()?;
    notes.action(Edit::Save)?;
    assert!(notes.action(Edit::InvalidBatch).is_err());
    assert_eq!(notes.view_update(), None);
    assert_eq!(notes.records("notes")?, [("id".into(), Row::Number(4))]);
    notes.action(Edit::Save)?;
    assert_eq!(notes.view_update(), Some(&ViewUpdate::Scene));
    Ok(())
}

#[test]
fn only_last_task_per_key_starts_and_cancel_is_final() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    app.action(Action::Save)?;
    let request = app.request("work").unwrap();
    assert_eq!(request.method(), "PUT");
    assert_eq!(request.body(), Some("0"));
    assert_eq!(request.headers()[0].1, "application/json");
    assert_eq!(app.frame().commands.len(), 2); // cancel timer, one HTTP request
    app.action(Action::Stop)?;
    assert!(app.reply_text("work", "").is_err());
    assert!(app.request("work").is_none());
    Ok(())
}

#[test]
fn wire_decodes_only_current_responses_and_skips_reprojection() {
    let mut app = Runtime::<Model>::default();
    let mut retained = Retained::default();
    let mut dispatch = |event, retained: &Retained| {
        let msg = serde_json::from_value(event).unwrap();
        to_value(app.apply(msg, retained).unwrap()).unwrap()
    };
    let first = dispatch(
        json!({"launch":[[],{"online":false,"visible":true}]}),
        &retained,
    );
    assert!(first.get("scene").is_some());
    assert!(first.get("commands").is_none());
    retained.scene = true;
    let a = dispatch(json!({"action":"Read"}), &retained);
    assert_eq!(a["unchanged"], true);
    assert!(a.get("scene").is_none());
    let b = dispatch(json!({"action":"Read"}), &retained);
    assert_eq!(b["commands"][0], json!({"cancel":1}));
    for id in [1, 3] {
        assert_eq!(
            dispatch(json!({"resolve":[id,{"text":"5"}]}), &retained),
            json!({"unchanged":true})
        );
    }
    let updated = dispatch(json!({"resolve":[2,{"text":"9"}]}), &retained);
    assert_eq!(updated["changes"]["writes"][0]["put"][2], 9);
    assert_eq!(
        dispatch(json!({"resolve":[2,{"text":"7"}]}), &retained),
        json!({"unchanged":true})
    );
    assert_eq!(app.model.number, 9);
}

#[test]
fn error_variants_and_request_validation() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    app.fire("work")?;
    app.reply_text("work", "bad json")?;
    assert_eq!(app.model().error, Some(HttpError::InvalidJson));
    app.action(Action::Read)?;
    app.fail("work", HttpError::Status(504))?;
    assert_eq!(app.model().error, Some(HttpError::Status(504)));
    assert!(Request::get("./item").json(&7).is_err());
    assert_eq!(milliseconds(Duration::ZERO), 1);
    assert_eq!(milliseconds(Duration::MAX), i32::MAX as u32);
    Ok(())
}
#[test]
fn photo_selection_is_typed_replaced_and_released_per_slot() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    app.action(Action::Pick(PhotoSource::Library))?;
    assert_eq!(app.photo_source("portrait"), Some(PhotoSource::Library));
    assert!(app.reply_platform("portrait", Ok(())).is_err());
    app.action(Action::Pick(PhotoSource::RearCamera))?;
    assert_eq!(app.photo_source("portrait"), Some(PhotoSource::RearCamera));
    let actions = to_value(&app.frame().commands).unwrap();
    assert!(actions[0]["cancel"].is_number());
    assert_eq!(actions[1]["pickPhoto"][1], "portrait");
    assert_eq!(actions[1]["pickPhoto"][2], "rearCamera");
    let value: Completion = serde_json::from_value(json!({"photo":{"Ok":{
        "name":"lake.jpg","size":4_000_000,"mime":"image/jpeg",
        "url":"blob:preview","width":2000,"height":1333
    }}}))
    .unwrap();
    let Completion::Photo(Ok(photo)) = value else {
        panic!("invalid photo result")
    };
    app.reply_photo("portrait", Ok(photo.clone()))?;
    assert_eq!(app.model().photo, Some(Ok(photo)));
    app.action(Action::Pick(PhotoSource::FrontCamera))?;
    app.reply_photo("portrait", Err(PlatformError::Cancelled))?;
    assert_eq!(app.model().photo, Some(Err(PlatformError::Cancelled)));
    app.action(Action::Pick(PhotoSource::Library))?;
    app.action(Action::RemovePhoto)?;
    assert_eq!(app.released_photos().collect::<Vec<_>>(), ["portrait"]);
    assert!(app.photo_source("portrait").is_none());
    assert!(
        app.reply_photo("portrait", Err(PlatformError::Denied))
            .is_err()
    );
    Ok(())
}

#[test]
fn display_observation_reuses_task_lifetime_across_updates_and_cancel() -> AppResult {
    let mut app = TestApp::<Model>::start()?;
    let light = DisplaySettings {
        mesh_enabled: true,
        ..Default::default()
    };
    let reduced = DisplaySettings {
        reduced_motion: true,
        ..light
    };
    assert!(light.allows_mesh_animation());
    assert!(!reduced.allows_mesh_animation());
    assert!(
        !DisplaySettings {
            save_data: true,
            ..light
        }
        .allows_mesh_animation()
    );
    assert!(!DisplaySettings::default().allows_mesh_animation());
    assert!(app.display_changed("work", light).is_err());
    app.action(Action::Watch)?;
    assert_eq!(
        to_value(&app.frame().commands).unwrap(),
        json!([{"cancel":1},{"watchDisplay":2}])
    );
    assert!(app.fire("work").is_err());
    app.display_changed("work", light)?;
    assert!(app.action(Action::Reject).is_err());
    app.display_changed("work", reduced)?;
    assert_eq!(app.model().display, [light, reduced]);
    app.action(Action::Read)?;
    assert!(app.display_changed("work", light).is_err());
    app.reply_json("work", &7)?;
    app.action(Action::Watch)?;
    app.action(Action::Stop)?;
    assert!(app.display_changed("work", light).is_err());
    Ok(())
}

#[test]
fn late_display_events_do_not_consume_another_subscription_or_request() -> AppResult {
    let mut app = Runtime::<Model>::default();
    let mut retained = Retained::default();
    let mut dispatch = |event, retained: &Retained| {
        let msg = serde_json::from_value(event).unwrap();
        to_value(app.apply(msg, retained).unwrap()).unwrap()
    };
    dispatch(
        json!({"launch":[[],{"online":false,"visible":true}]}),
        &retained,
    );
    retained.scene = true;
    dispatch(json!({"action":"Watch"}), &retained);
    dispatch(json!({"action":"Watch"}), &retained);
    for stale in [json!({"display":[1,{}]}), json!({"resolve":[2,"elapsed"]})] {
        assert_eq!(dispatch(stale, &retained), json!({"unchanged":true}));
    }
    let update = json!({"dark":true,"moreContrast":true,"reducedMotion":true,"saveData":true,"meshEnabled":true});
    dispatch(json!({"display":[2,update]}), &retained);
    dispatch(json!({"action":"Read"}), &retained);
    for id in [2, 3] {
        assert_eq!(
            dispatch(json!({"display":[id,{}]}), &retained),
            json!({"unchanged":true})
        );
    }
    dispatch(json!({"resolve":[3,{"text":"9"}]}), &retained);
    assert_eq!(app.model.number, 9);
    assert_eq!(to_value(&app.model.display).unwrap(), json!([update]));
    Ok(())
}
