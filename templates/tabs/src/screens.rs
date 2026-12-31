use super::*;
use sloy::ui::*;

pub fn view(model: &Model) -> Scene<Action> {
    use Section::*;
    let count = model.select_value(|app| app.bookmarks.positions.get().len());
    let mut saved = Tab::new("saved", "Мой план", Icon::Bookmark, Action::Select(Saved));
    if count > 0 {
        saved = saved.badge(count);
    }
    let tabs = [
        Tab::new(
            "agenda",
            "Программа",
            Icon::Calendar,
            Action::Select(Agenda),
        ),
        saved,
        Tab::new(
            "settings",
            "Настройки",
            Icon::Settings,
            Action::Select(Settings),
        ),
    ];
    let (id, path) = match *model.section.get() {
        Agenda => ("agenda", model.agenda.get()),
        Saved => ("saved", model.saved.get()),
        Settings => {
            let content = model.region("preferences", |app| {
                app.preferences
                    .get()
                    .content(*app.online.get())
                    .map(Action::Settings)
            });
            let page = Page::new("Настройки", content);
            return Tabs::new("settings", tabs, page).into();
        }
    };
    let stack = path.stack_indexed(Action::Back, |depth, route| match route {
        Route::List => (id.to_owned(), list(model, *model.section.get() == Saved)),
        Route::Session(id) => {
            let key = if depth == 1 {
                id.to_string()
            } else {
                format!("{id}-{depth}")
            };
            let page = detail(model, *id, &key);
            (key, page)
        }
    });
    Tabs::new(id, tabs, stack).into()
}

fn content(model: &Model, saved: bool) -> View<Action> {
    let mut content = vec![];
    if !*model.online.get() {
        content.push(View::notice("Без сети", Icon::Clock, None));
    }
    if !saved {
        match model.status.get() {
            Status::Failed(message) => content.push(View::notice(
                message,
                Icon::Refresh,
                Some(("Повторить", Action::Refresh)),
            )),
            Status::Loading => content.push(View::activity_indicator("Обновляем программу…")),
            Status::Ready => {}
        }
    }
    if saved || !model.sessions.get().is_empty() || matches!(model.status.get(), Status::Ready) {
        let id = if saved { "saved" } else { "schedule" };
        content.push(View::component(id, || rows(model, saved)));
    }
    View::column(content)
}

fn list(model: &Model, saved: bool) -> Page<Action> {
    let key = if saved {
        "plan-content"
    } else {
        "agenda-content"
    };
    let body = model.region(key, move |app| content(app, saved));
    if saved {
        Page::new("Мой план", body)
    } else {
        let page = Page::new("Программа", body).toolbar([ToolbarItem::new(
            Placement::Primary,
            "Обновить",
            Icon::Refresh,
            Action::Refresh,
        )]);
        model.search_region("agenda-search", page, |app| {
            Search::new("Тема, спикер или зал", app.query.get(), Action::Search)
                .submit(Action::ApplySearch)
        })
    }
}

pub(super) fn rows(model: &Model, saved: bool) -> View<Action> {
    let results = if saved {
        &model.bookmarks
    } else {
        &model.matches
    };
    let positions = results.positions.get();
    if positions.is_empty() {
        return if saved {
            View::empty_state(
                "План пока пуст",
                "Откройте выступление и добавьте его в план.",
                Icon::Bookmark,
                Some(("К программе", Action::Select(Section::Agenda))),
            )
        } else if model.filter.get().is_empty() {
            View::empty_state(
                "Программа",
                "В программе пока нет выступлений.",
                Icon::Calendar,
                Some(("Проверить ещё раз", Action::Refresh)),
            )
        } else {
            View::empty_state(
                "Нет результатов",
                "По вашему запросу ничего не найдено.",
                Icon::Search,
                Some(("Показать все доклады", Action::ClearSearch)),
            )
        };
    }
    let sessions = model.sessions.get();
    let favorites = model.favorites.get();
    let row = |i: usize| {
        let item = &sessions[positions[i]];
        View::destination(
            &item.title,
            format!("{} · {} · {}", item.time, item.room, item.speaker),
            if favorites.contains(&item.id) {
                Icon::Bookmark
            } else {
                Icon::Clock
            },
            false,
            Action::Open(item.id),
        )
        .key(item.id)
    };
    if positions.len() > 48 {
        View::lazy_list(
            "",
            72,
            positions.len(),
            *results.range.get(),
            Action::Window(if saved {
                Section::Saved
            } else {
                Section::Agenda
            }),
            row,
        )
    } else {
        View::list((0..positions.len()).map(row))
    }
}

fn detail(model: &Model, id: u32, key: &str) -> Page<Action> {
    let Some(item) = model.sessions.get().iter().find(|item| item.id == id) else {
        return Page::new(
            "Программа",
            text("Этого выступления больше нет в программе."),
        );
    };
    let saved = model.favorites.get().contains(&id);
    Page::new(
        &item.title,
        vstack! {
            spacing: 18;
            vstack! {
                spacing: 4;
                text(format!("{} · {}", item.time, item.room)).text_style(TextStyle::Headline),
                text(&item.speaker),
            }
            .padding(16)
            .surface(Surface::Panel)
            .corner_radius(18),
            text(&item.description),
            button(
                if saved {
                    "Убрать из плана"
                } else {
                    "Добавить в план"
                },
                Action::Save(id),
            )
            .button_style(if saved {
                ButtonStyle::Tinted
            } else {
                ButtonStyle::Prominent
            }),
            model.region(format!("awake-{key}"), |app| {
                switch("Не гасить экран", app.keep_awake.binding(Action::KeepAwake))
            }),
        },
    )
    .toolbar([ToolbarItem::new(
        Placement::Primary,
        "Поделиться",
        Icon::Share,
        Action::Share(id),
    )])
}
