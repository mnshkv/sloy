use super::*;
fn folder(id: &str, parent: Option<&str>) -> Folder {
    Folder {
        id: id.into(),
        name: id.into(),
        parent: parent.map(Into::into),
        order: 1,
        rule: None,
    }
}
fn note(id: &str) -> Note {
    Note {
        id: id.into(),
        folder: "inbox".into(),
        title: "Поездка в Орёл".into(),
        text: "#лето #Юг-2026".into(),
        ..Note::default()
    }
}
fn app() -> Notes {
    let mut app = Notes::default();
    app.update(Message::Load {
        notes: vec![note("1"), note("2")],
        folders: vec![folder("inbox", None)],
        now: 0,
    })
    .unwrap();
    app
}
fn query() -> Query {
    Query {
        folder: "all".into(),
        ..Query::default()
    }
}
#[test]
fn switching_documents_does_not_stack_list_and_editor_routes() {
    let mut a = app();
    for _ in 0..20 {
        a.update(Message::Navigate {
            to: Some(Screen::Editor),
        })
        .unwrap();
    }
    for expected in [Screen::List, Screen::Folders, Screen::Folders] {
        let frame = a.update(Message::Navigate { to: None }).unwrap();
        assert!(matches!(frame, Frame::Route(screen) if screen == expected));
    }
}
#[test]
fn russian_case_insensitive_search_and_pins() {
    let mut a = app();
    a.batch(vec!["2".into()], Operation::Pin(true), 1).unwrap();
    let result = a.list(Query {
        search: "ЮГ орел".into(),
        ..query()
    });
    assert_eq!(result.sections[0].items, ["2"]);
    assert_eq!(result.tags["юг-2026"], 2);
    assert_eq!(
        a.list(Query {
            search: "отель".into(),
            ..query()
        })
        .total,
        0
    );
}
#[test]
fn private_text_cannot_match() {
    let mut a = app();
    let mut n = note("2");
    n.locked = true;
    n.keywords = "test".into();
    n.preview = Some("secret".into());
    let p = a.edit(n).unwrap();
    assert!(p.notes[0].text.is_empty());
    assert!(p.notes[0].preview.is_none());
    assert_eq!(
        a.list(Query {
            search: "лето".into(),
            ..query()
        })
        .total,
        1
    );
    assert_eq!(
        a.list(Query {
            search: "test".into(),
            include_files: true,
            ..query()
        })
        .total,
        0
    );
}
#[test]
fn smart_filter_all_or_any() {
    let a = app();
    for (any, total) in [(true, 2), (false, 0)] {
        let rule = Rule {
            any,
            filters: vec!["pinned".into()],
            tags: vec!["лето".into()],
            ..Rule::default()
        };
        assert_eq!(a.list(Query { rule, ..query() }).total, total);
    }
}
#[test]
fn batch_is_atomic_and_purge_requires_trash() {
    let mut a = app();
    assert!(
        a.batch(vec!["1".into(), "9".into()], Operation::Delete, 4)
            .is_err()
    );
    assert!(a.batch(vec!["1".into()], Operation::Purge, 4).is_err());
    assert_eq!(a.list(query()).total, 2);
    a.batch(vec!["1".into()], Operation::Delete, 4).unwrap();
    assert_eq!(a.list(query()).total, 1);
    a.batch(vec!["1".into()], Operation::Restore, 4).unwrap();
    assert_eq!(a.list(query()).total, 2);
}
#[test]
fn trash_retention() {
    let mut n = note("1");
    n.deleted = Some(10);
    for (now, count) in [(30 * DAY + 9, 0), (30 * DAY + 10, 1)] {
        let Frame::Patch(p) = app()
            .update(Message::Load {
                notes: vec![n.clone()],
                folders: vec![],
                now,
            })
            .unwrap()
        else {
            panic!()
        };
        assert_eq!(p.removed.len(), count);
    }
}
#[test]
fn nested_folders_reject_cycles_and_restore_to_inbox() {
    let mut a = app();
    a.update(Message::Folder {
        folder: folder("A", None),
    })
    .unwrap();
    a.update(Message::Folder {
        folder: folder("B", Some("A")),
    })
    .unwrap();
    assert!(
        a.update(Message::Folder {
            folder: folder("A", Some("B"))
        })
        .is_err()
    );
    a.batch(vec!["1".into()], Operation::Move("B".into()), 1)
        .unwrap();
    a.update(Message::DeleteFolder {
        id: "A".into(),
        now: 100,
    })
    .unwrap();
    assert!(!a.folders.contains_key("B"));
    let p = a.batch(vec!["1".into()], Operation::Restore, 200).unwrap();
    assert_eq!(p.notes[0].folder, "inbox");
}

#[test]
fn indexed_titles_keep_unicode_order_ties_and_group_counts_after_edits() {
    let mut a = app();
    for (id, title, text) in [
        ("1", "Ёлка", "#Юг #ёлка"),
        ("2", "елка", "#Юг #Ёлка"),
        ("3", "İstanbul", "море"),
        ("4", "ёж\nстрока", "#юг"),
        ("5", "ёж\nвторая", "лес"),
    ] {
        a.edit(Note {
            title: title.into(),
            text: text.into(),
            ..note(id)
        })
        .unwrap();
    }
    let mut smart = folder("south", None);
    smart.rule = Some(Rule {
        tags: vec!["юг".into()],
        ..Rule::default()
    });
    a.update(Message::Folder { folder: smart }).unwrap();
    let sorted = |app: &Notes, ascending| {
        app.list(Query {
            sort: "title".into(),
            ascending,
            ..query()
        })
    };
    let result = sorted(&a, true);
    assert_eq!(result.sections[0].items, ["3", "5", "4", "1", "2"]);
    assert_eq!(result.tags["юг"], 3);
    assert_eq!(result.tags["ёлка"], 2);
    assert_eq!(result.counts["south"], 3);
    assert_eq!(result.counts["inbox"], 5);
    assert_eq!(
        sorted(&a, false).sections[0].items,
        ["1", "2", "4", "5", "3"]
    );
    let mut updated = a.data["1"].note.clone();
    updated.title = "Яблоня".into();
    a.edit(updated).unwrap();
    a.batch(vec!["2".into()], Operation::Pin(true), 2).unwrap();
    a.batch(vec!["4".into()], Operation::Delete, 3).unwrap();
    let result = sorted(&a, true);
    assert_eq!(result.sections[0].items, ["2"]);
    assert_eq!(result.sections[1].items, ["3", "5", "1"]);
    assert_eq!(result.counts["all"], 4);
    assert_eq!(result.counts["south"], 2);
    assert_eq!(result.counts["trash"], 1);
    assert_eq!(result.tags["юг"], 2);
}
