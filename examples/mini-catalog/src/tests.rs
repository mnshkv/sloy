use super::*;
use serde_json::{Value, json, to_value};
use sloy::testing::TestApp;

type App = TestApp<Model>;

fn batch(total: usize, offset: usize, revision: u32) -> Batch {
    Batch {
        total,
        offset,
        revision,
        items: (offset..(offset + LIMIT).min(total))
            .map(|i| {
                let id = i as u32 + 1;
                Product {
                    id,
                    title: format!("Рюкзак {id:05}"),
                    price: 1490,
                }
            })
            .collect(),
    }
}

fn detail(id: u32, revision: u32) -> Detail {
    Detail {
        product: Product {
            id,
            title: format!("Рюкзак {id:05}"),
            price: 1490,
        },
        image: format!("/api/images/{id}.svg"),
        description: format!("Мягкая спинка · {revision}"),
        revision,
    }
}

fn changes(app: &App) -> Value {
    to_value(&app.frame().changes).unwrap()
}
fn scene(app: &App) -> String {
    serde_json::to_string(&app.frame().scene).unwrap()
}

fn loaded(total: usize) -> Result<App, String> {
    let mut app = App::start()?;
    assert_eq!(
        app.request("page/0").unwrap().url(),
        "/api/items?q=&offset=0&limit=50"
    );
    assert!(scene(&app).contains("Загружаем каталог"));
    let first = batch(total, 0, 1);
    app.reply_json("page/0", &first)?;
    assert_eq!(
        changes(&app),
        json!({"load":"favorites/0","writes":[{"put":["","first",{"first":first}]}]})
    );
    assert!(scene(&app).contains("Рюкзак 00001"));
    assert!(!scene(&app).contains("В избранное"));
    app.loaded("favorites/0", vec![])?;
    Ok(app)
}

fn window(app: &mut App, start: usize) -> AppResult {
    app.input(
        Action::Window(app.model().feed.generation),
        json!({"start":start,"end":start+32}).to_string(),
    )
}

fn open(app: &mut App, id: u32) -> AppResult {
    app.action(Action::Open(id))?;
    let group = format!("favorites/{}", (id - 1) / 100);
    assert_eq!(changes(app)["load"], group);
    app.loaded(group, vec![])?;
    assert_eq!(changes(app)["load"], format!("details/{id}"));
    Ok(())
}

fn ticket(app: &App, offset: usize) -> PageRequest {
    let feed = &app.model().feed;
    PageRequest {
        generation: feed.generation,
        sequence: feed.pending[&offset],
        offset,
    }
}

#[test]
fn a_toggle_sends_one_record_without_network() -> AppResult {
    for total in [1000, 10_000] {
        let mut app = loaded(total)?;
        app.action(Action::Favorite(1))?;
        assert_eq!(
            changes(&app),
            json!({"writes":[{"put":["favorites/0","1",{"favorite":1}]}]})
        );
        let frame = to_value(app.frame()).unwrap();
        assert!(frame.get("commands").is_none());
        assert!(app.model().feed.pending.is_empty());
        app.action(Action::Favorite(1))?;
        assert_eq!(
            changes(&app),
            json!({"writes":[{"remove":["favorites/0","1"]}]})
        );
        assert_eq!(app.model().cache.favorite(1), Some(false));
    }
    Ok(())
}

#[test]
fn a_toggle_obeys_the_wire_budget_independently_of_list_size() -> AppResult {
    let mut bytes = Vec::new();
    for total in [1000, 10_000] {
        let mut app = loaded(total)?;
        app.action(Action::Favorite(1))?;
        let size = serde_json::to_vec(app.frame()).unwrap().len();
        assert!(size <= 16 * 1024, "{size} bytes");
        bytes.push(size);
    }
    assert!(bytes[0].abs_diff(bytes[1]) <= 2);
    Ok(())
}

#[test]
fn range_deduplicates_evicts_and_restores_a_distant_page() -> AppResult {
    let mut app = loaded(10_000)?;
    window(&mut app, 36)?;
    assert_eq!(
        app.request("page/50").unwrap().url(),
        "/api/items?q=&offset=50&limit=50"
    );
    let seq = ticket(&app, 50).sequence;
    window(&mut app, 37)?;
    assert_eq!(ticket(&app, 50).sequence, seq);
    assert!(scene(&app).contains("placeholder"));
    app.reply_json("page/50", &batch(10_000, 50, 1))?;
    assert!(app.frame().changes.is_empty());
    for start in (100..9900).step_by(100) {
        window(&mut app, start)?;
        app.reply_json(&format!("page/{start}"), &batch(10_000, start, 1))?;
        app.loaded(format!("favorites/{}", start / 100), vec![])?;
        assert!(app.model().feed.pages.len() <= 2);
        assert!(app.model().cache.groups.len() <= 2);
        assert_eq!(app.model().feed.visible().count(), 32);
    }
    window(&mut app, 9968)?;
    app.reply_json("page/9950", &batch(10_000, 9950, 1))?;
    app.loaded("favorites/99", vec![])?;
    assert!(scene(&app).contains("Рюкзак 10000"));
    let range = app.model().feed.range;
    open(&mut app, 10_000)?;
    app.loaded("details/10000", vec![])?;
    app.action(Action::Back)?;
    assert_eq!(app.model().feed.range, range);
    assert!(app.model().feed.pending.is_empty());
    assert!(app.request(DETAIL).is_none());
    window(&mut app, 50)?;
    assert!(app.request("page/50").is_some());
    assert!(!app.model().feed.pages.contains_key(&9950));
    Ok(())
}

#[test]
fn old_ticket_and_older_revision_cannot_mix_two_windows() -> AppResult {
    let mut app = loaded(1000)?;
    window(&mut app, 50)?;
    let early = ticket(&app, 50);
    window(&mut app, 900)?;
    assert!(app.request("page/50").is_none());
    window(&mut app, 50)?;
    assert_ne!(ticket(&app, 50).sequence, early.sequence);
    app.action(Action::Page(early, Ok(batch(1000, 50, 9))))?;
    assert_eq!(app.model().feed.revision, 1);
    assert!(app.model().feed.item(50).is_none());
    app.reply_json("page/50", &batch(999, 50, 2))?;
    assert!(app.model().feed.item(0).is_none());
    assert_eq!(app.model().feed.item(50).unwrap().id, 51);
    window(&mut app, 0)?;
    app.reply_json("page/0", &batch(1000, 0, 1))?;
    assert!(app.model().feed.item(0).is_none());
    assert!(scene(&app).contains("Неверный ответ сервера"));
    app.action(Action::Refresh)?;
    app.reply_json("page/0", &batch(999, 0, 2))?;
    assert_eq!(app.model().feed.first.as_ref().unwrap().revision, 2);
    Ok(())
}

#[test]
fn search_debounces_escapes_and_rejects_prior_generations() -> AppResult {
    let mut app = loaded(1000)?;
    app.input(Action::Search, "Р")?;
    app.input(Action::Search, "  Рюкзак + &?  ")?;
    assert_eq!(app.delay(SEARCH), Some(Duration::from_millis(180)));
    assert!(app.request("page/0").is_none());
    app.fire(SEARCH)?;
    let previous = ticket(&app, 0);
    assert_eq!(
        app.request("page/0").unwrap().url(),
        "/api/items?q=%D0%A0%D1%8E%D0%BA%D0%B7%D0%B0%D0%BA%20%2B%20%26%3F&offset=0&limit=50"
    );
    app.input(Action::Search, "несуществующий")?;
    assert!(app.request("page/0").is_none());
    app.action(Action::Submit)?;
    assert!(app.delay(SEARCH).is_none());
    app.action(Action::Page(previous, Ok(batch(10, 0, 1))))?;
    assert_eq!(app.model().feed.total, None);
    app.reply_json("page/0", &batch(0, 0, 2))?;
    assert!(scene(&app).contains("Ничего не найдено"));
    assert!(app.frame().changes.is_empty());
    app.action(Action::Clear)?;
    assert!(scene(&app).contains("Рюкзак 00001"));
    assert_eq!(app.model().feed.total, Some(1000));
    assert!(app.request("page/0").is_some());
    Ok(())
}

#[test]
fn cache_first_rejects_corrupt_pages_and_recovers_after_http_errors() -> AppResult {
    let first = batch(1000, 0, 1);
    let mut app = App::launch(
        vec![("first".into(), Record::First(first.clone()))],
        Environment::default(),
    )?;
    assert!(scene(&app).contains("Рюкзак 00001"));
    assert!(scene(&app).contains("Обновляем каталог"));
    app.loaded("favorites/0", vec![])?;
    for mut invalid in [
        batch(1000, 50, 2),
        batch(1000, 0, 0),
        batch(10001, 0, 4),
        batch(1000, 0, 2),
    ] {
        if invalid.revision == 2 && invalid.offset == 0 {
            invalid.items[3].id = 1;
        }
        app.reply_json("page/0", &invalid)?;
        assert_eq!(app.model().feed.first.as_ref(), Some(&first));
        assert!(app.frame().changes.is_empty());
        assert!(scene(&app).contains("Неверный ответ сервера"));
        app.action(Action::Refresh)?;
    }
    for (error, label) in [
        (HttpError::Timeout, "Сервер долго не отвечает"),
        (HttpError::Status(503), "Ошибка сервера · 503"),
        (HttpError::TooLarge, "Ответ сервера слишком большой"),
        (HttpError::Network, "Нет связи с сервером"),
    ] {
        app.fail("page/0", error)?;
        assert!(scene(&app).contains(label));
        assert!(scene(&app).contains("Сохранённая копия"));
        assert!(scene(&app).contains("Повторить"));
        app.action(Action::Refresh)?;
    }
    app.reply_json("page/0", &first)?;
    assert!(
        app.frame().changes.is_empty(),
        "unchanged first page should not be rewritten"
    );
    Ok(())
}

#[test]
fn fresh_network_beats_late_cache_without_overwriting_favorites() -> AppResult {
    let mut app = loaded(1000)?;
    app.action(Action::Open(1))?;
    assert_eq!(app.request(DETAIL).unwrap().url(), "/api/items/1");
    assert_eq!(changes(&app)["load"], "favorites/0");
    app.action(Action::Favorite(1))?;
    assert!(
        app.frame().changes.is_empty(),
        "wait for the group even when opening from the list"
    );
    app.loaded("favorites/0", vec![])?;
    assert_eq!(changes(&app)["load"], "details/1");
    app.action(Action::Favorite(1))?;
    assert_eq!(changes(&app)["writes"].as_array().unwrap().len(), 1);
    app.reply_json(DETAIL, &detail(1, 2))?;
    let writes = changes(&app);
    assert_eq!(writes["writes"][0]["put"][0], "details/1");
    assert_eq!(writes["writes"][1]["put"][1], "recent");
    assert!(!writes.to_string().contains("favorites"));
    app.loaded(
        "details/1",
        vec![("1".into(), Record::Detail(detail(1, 1)))],
    )?;
    assert_eq!(
        app.model()
            .card
            .as_ref()
            .unwrap()
            .detail
            .as_ref()
            .unwrap()
            .revision,
        2
    );
    assert!(app.frame().changes.is_empty());
    assert_eq!(app.model().cache.favorite(1), Some(true));
    assert_eq!(
        scene(&app).contains("/api/images/1.svg"),
        cfg!(feature = "photos")
    );
    Ok(())
}

#[test]
fn rapid_card_changes_wait_for_the_right_collection_and_route() -> AppResult {
    let mut app = loaded(1000)?;
    app.action(Action::Open(1))?;
    let old = app.model().route;
    app.action(Action::Open(2))?;
    assert!(app.frame().changes.is_empty());
    app.loaded("favorites/0", vec![("2".into(), Record::Favorite(2))])?;
    assert_eq!(changes(&app)["load"], "favorites/0");
    assert_eq!(app.model().cache.favorite(2), Some(false));
    app.action(Action::Details(old, 1, Ok(detail(1, 9))))?;
    assert!(app.model().card.as_ref().unwrap().detail.is_none());
    app.loaded(
        "details/1",
        vec![("1".into(), Record::Detail(detail(1, 1)))],
    )?;
    assert!(app.frame().changes.is_empty());
    app.loaded("favorites/0", vec![])?;
    assert_eq!(changes(&app)["load"], "details/2");
    app.action(Action::Open(101))?;
    app.loaded(
        "details/2",
        vec![("2".into(), Record::Detail(detail(2, 1)))],
    )?;
    assert_eq!(changes(&app)["load"], "favorites/1");
    app.loaded("favorites/1", vec![])?;
    assert_eq!(changes(&app)["load"], "details/101");
    let route = app.model().route;
    app.action(Action::Back)?;
    assert!(app.request(DETAIL).is_none());
    app.loaded(
        "details/101",
        vec![("101".into(), Record::Detail(detail(101, 1)))],
    )?;
    app.action(Action::Details(route, 101, Ok(detail(101, 1))))?;
    assert!(app.model().card.is_none());
    assert!(app.model().cache.recent.is_empty());
    Ok(())
}

#[test]
fn offline_cache_and_missing_page_then_reconnect_and_tombstone() -> AppResult {
    let mut app = App::launch(
        vec![
            ("first".into(), Record::First(batch(1000, 0, 1))),
            ("recent".into(), Record::Recent(vec![1])),
            ("1".into(), Record::Favorite(1)),
        ],
        Environment {
            online: false,
            visible: true,
        },
    )?;
    assert!(app.request("page/0").is_none());
    assert!(scene(&app).contains("Сохранённая копия"));
    assert_eq!(app.model().cache.favorite(1), None);
    app.loaded("favorites/0", vec![("1".into(), Record::Favorite(1))])?;
    app.action(Action::Open(1))?;
    assert!(app.request(DETAIL).is_none());
    app.loaded("favorites/0", vec![("1".into(), Record::Favorite(1))])?;
    app.loaded(
        "details/1",
        vec![("1".into(), Record::Detail(detail(1, 1)))],
    )?;
    assert!(scene(&app).contains("Мягкая спинка"));
    assert_eq!(app.model().cache.favorite(1), Some(true));
    app.action(Action::Back)?;
    open(&mut app, 3)?;
    app.loaded("details/3", vec![])?;
    assert!(scene(&app).contains("Карточка не сохранена"));
    app.action(Action::Back)?;
    window(&mut app, 968)?;
    assert!(scene(&app).contains("Нет сохранённой страницы"));
    assert!(app.model().feed.pending.is_empty());
    window(&mut app, 0)?;
    app.loaded("favorites/0", vec![])?;
    open(&mut app, 1)?;
    app.loaded(
        "details/1",
        vec![("1".into(), Record::Detail(detail(1, 1)))],
    )?;
    app.environment(Environment::default())?;
    app.fail(DETAIL, HttpError::Network)?;
    assert!(scene(&app).contains("Мягкая спинка"));
    app.action(Action::Refresh)?;
    app.fail(DETAIL, HttpError::Status(404))?;
    assert!(!scene(&app).contains("Мягкая спинка"));
    assert!(scene(&app).contains("Товар больше недоступен"));
    assert_eq!(
        changes(&app)["writes"][0],
        json!({"remove":["details/1","1"]})
    );
    assert!(app.model().cache.recent.is_empty());
    Ok(())
}

#[test]
fn recent_cards_have_a_hard_bound_and_validation_preserves_the_last_good_copy() -> AppResult {
    let mut app = loaded(1000)?;
    for id in 1..=23 {
        open(&mut app, id)?;
        app.loaded(format!("details/{id}"), vec![])?;
        app.reply_json(DETAIL, &detail(id, 1))?;
        assert!(app.model().cache.recent.len() <= 20);
        if id > 20 {
            let old = id - 20;
            assert_eq!(
                changes(&app)["writes"][1],
                json!({"remove":[format!("details/{old}"),old.to_string()]})
            );
        }
        app.action(Action::Back)?;
    }
    open(&mut app, 23)?;
    app.loaded(
        "details/23",
        vec![("23".into(), Record::Detail(detail(23, 1)))],
    )?;
    let mut bad = detail(23, 2);
    bad.image = "https://example.invalid/product.svg".into();
    for invalid in [bad, detail(22, 2), detail(23, 0)] {
        app.reply_json(DETAIL, &invalid)?;
        assert!(app.frame().changes.is_empty());
        assert!(scene(&app).contains("Неверный ответ сервера"));
        assert!(scene(&app).contains("Мягкая спинка · 1"));
        app.action(Action::Refresh)?;
    }
    Ok(())
}

fn rows_with(app: &App, views: Value) -> Vec<Value> {
    let retained: Retained = serde_json::from_value(json!({"views":views})).unwrap();
    let scene = to_value(app.model().view_with(&retained)).unwrap();
    let list = scene["pages"][0]["page"]["body"]["children"]
        .as_array()
        .unwrap()
        .last()
        .unwrap();
    list["body"]["children"].as_array().unwrap().clone()
}

#[test]
fn acknowledged_rows_only_replace_the_toggled_product_until_an_actual_data_change() -> AppResult {
    let mut app = loaded(10_000)?;
    let first = rows_with(&app, json!({}));
    assert_eq!(first.len(), 32);
    let mut versions = json!({});
    for row in &first {
        assert_eq!(row["kind"], "retained");
        assert!(row.get("body").is_some());
        versions[row["name"].as_str().unwrap()] = row["version"].clone();
    }
    app.action(Action::Favorite(2))?;
    let toggled = rows_with(&app, versions.clone());
    assert_eq!(
        toggled
            .iter()
            .filter(|row| row.get("body").is_some())
            .count(),
        1
    );
    assert_eq!(toggled[1]["body"]["key"], "2");
    versions["p2"] = toggled[1]["version"].clone();
    app.action(Action::Refresh)?;
    app.reply_json("page/0", &batch(10_000, 0, 1))?;
    assert!(
        rows_with(&app, versions.clone())
            .iter()
            .all(|row| row.get("body").is_none())
    );
    app.action(Action::Refresh)?;
    let mut renamed = batch(10_000, 0, 2);
    renamed.items[0].title = "Новый рюкзак 00001".into();
    app.reply_json("page/0", &renamed)?;
    let updated = rows_with(&app, versions);
    assert!(updated[0]["body"].to_string().contains("Новый рюкзак"));
    assert_eq!(app.model().cache.favorite(2), Some(true));
    Ok(())
}

#[test]
fn back_during_a_cache_miss_cannot_evict_another_card() -> AppResult {
    let history: Vec<u32> = (1..=20).rev().collect();
    let mut app = App::launch(
        vec![
            ("first".into(), Record::First(batch(1000, 0, 1))),
            ("recent".into(), Record::Recent(history.clone())),
        ],
        Environment::default(),
    )?;
    app.loaded("favorites/0", vec![])?;
    open(&mut app, 21)?;
    let route = app.model().route;
    app.action(Action::Back)?;
    assert!(app.request(DETAIL).is_none());
    app.loaded(
        "details/21",
        vec![("21".into(), Record::Detail(detail(21, 1)))],
    )?;
    assert!(app.frame().changes.is_empty());
    app.action(Action::Details(route, 21, Ok(detail(21, 1))))?;
    assert!(app.frame().changes.is_empty());
    assert_eq!(app.model().cache.recent, history);

    // Reading an older cached card moves it to the front. It must survive
    // the next successful insertion, even if its HTTP request was canceled.
    open(&mut app, 1)?;
    app.loaded(
        "details/1",
        vec![("1".into(), Record::Detail(detail(1, 1)))],
    )?;
    assert_eq!(app.model().cache.recent[0], 1);
    app.action(Action::Back)?;
    open(&mut app, 21)?;
    app.reply_json(DETAIL, &detail(21, 1))?;
    assert_eq!(
        changes(&app)["writes"][1],
        json!({"remove":["details/2","2"]})
    );
    assert!(app.model().cache.recent.contains(&1));
    assert_eq!(app.model().cache.recent.len(), 20);
    Ok(())
}

#[test]
fn malformed_and_oversized_values_never_replace_good_rows_or_details() -> AppResult {
    let mut app = loaded(1000)?;
    for title in [
        "".to_owned(),
        " ".into(),
        "x".repeat(257),
        "one\ntwo".into(),
    ] {
        let mut invalid = batch(1000, 0, 2);
        invalid.items[0].title = title;
        app.action(Action::Refresh)?;
        app.reply_json("page/0", &invalid)?;
        assert_eq!(app.model().feed.first.as_ref().unwrap().revision, 1);
        assert!(app.frame().changes.is_empty());
    }
    app.action(Action::Refresh)?;
    app.reply_text("page/0", "{")?;
    assert!(scene(&app).contains("Неверный ответ сервера"));
    open(&mut app, 1)?;
    app.loaded(
        "details/1",
        vec![("1".into(), Record::Detail(detail(1, 1)))],
    )?;
    for description in ["".to_owned(), " ".into(), "x".repeat(8193)] {
        let mut invalid = detail(1, 2);
        invalid.description = description;
        app.reply_json(DETAIL, &invalid)?;
        assert!(app.frame().changes.is_empty());
        assert!(scene(&app).contains("Мягкая спинка · 1"));
        app.action(Action::Refresh)?;
    }
    Ok(())
}

#[test]
fn empty_search_keeps_a_valid_cache_and_focus_can_pin_one_distant_row() -> AppResult {
    let mut app = loaded(1000)?;
    app.input(Action::Search, "   ")?;
    app.fire(SEARCH)?;
    assert!(app.request("page/0").is_none());
    assert_eq!(app.model().feed.total, Some(1000));
    let window = |start, end| json!({"start":start,"end":end,"focus":2}).to_string();
    for invalid in [window(2, 2), window(0, 513), window(42, 40), String::new()] {
        assert!(app.input(Action::Window(0), invalid).is_err());
        assert_eq!(app.model().feed.range, ListRange::default());
    }
    app.input(Action::Window(0), window(968, 1000))?;
    app.reply_json("page/950", &batch(1000, 950, 1))?;
    assert_eq!(app.model().feed.visible().count(), 33);
    assert_eq!(app.model().feed.visible().last(), Some(2));
    assert!(scene(&app).contains("Рюкзак 00003"));
    assert!(scene(&app).contains("Рюкзак 01000"));
    assert_eq!(app.model().cache.favorite(3), Some(false));
    Ok(())
}
