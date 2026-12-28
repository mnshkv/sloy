use super::*;

pub fn view(model: &Model, retained: &Retained) -> Scene<Action> {
    let mut stack = Stack::new("catalog", list(model, retained), Action::Back);
    if let Some(card) = &model.card {
        stack = stack.push(format!("product-{}", card.id), detail(model, card));
    }
    stack.into()
}

fn message(error: &HttpError) -> String {
    match error {
        HttpError::Network => "Нет связи с сервером".into(),
        HttpError::Status(code) => format!("Ошибка сервера · {code}"),
        HttpError::Timeout => "Сервер долго не отвечает".into(),
        HttpError::TooLarge => "Ответ сервера слишком большой".into(),
        _ => "Неверный ответ сервера".into(),
    }
}

fn status(text: impl Into<String>) -> View<Action> {
    View::text(text).style("status").key("status")
}

fn retry() -> View<Action> {
    View::button("Повторить", Action::Refresh).key("retry")
}

fn list(model: &Model, retained: &Retained) -> Page<Action> {
    let feed = &model.feed;
    let mut content = Vec::new();
    if !model.online {
        content.push(status(
            if feed.visible().any(|index| feed.item(index).is_some()) {
                "Без сети · Сохранённая копия"
            } else {
                "Без сети · Нет сохранённой страницы"
            },
        ));
    } else if let Some(error) = feed.failed.values().next() {
        let mut text = message(error);
        if feed.visible().any(|index| feed.item(index).is_some()) {
            text.push_str(" · Сохранённая копия");
        }
        content.push(status(text));
        content.push(retry());
    } else if feed.total.is_none() {
        content.push(status(if feed.query.is_empty() {
            "Загружаем каталог…"
        } else {
            "Поиск…"
        }));
    } else if feed.pending.contains_key(&0) && feed.batch(0).is_some() {
        content.push(status("Обновляем каталог…"));
    }

    if let Some(total) = feed.total {
        if total == 0 {
            content.push(View::heading("Ничего не найдено"));
            if !feed.query.is_empty() {
                content.push(View::button("Сбросить поиск", Action::Clear));
            }
        } else {
            let rows = View::lazy_list(
                "",
                72,
                total,
                feed.range,
                Action::Window(feed.generation),
                |index| row(model, index, retained),
            );
            content.push(rows.key(format!("results-{}", feed.generation)));
        }
    }

    Page::new("Каталог", View::column(content))
        .searchable(
            Search::new("Поиск по каталогу", &model.search, Action::Search).submit(Action::Submit),
        )
        .toolbar([ToolbarItem::new(
            Placement::Primary,
            "Обновить",
            Icon::Refresh,
            Action::Refresh,
        )])
}

fn favorite(id: u32, saved: Option<bool>) -> View<Action> {
    match saved {
        Some(saved) => View::toggle_button(
            format!("В избранное · {id:05}"),
            saved,
            Action::Favorite(id),
        )
        .style("favorite"),
        None => View::text("…").style("favorite-pending"),
    }
}

fn row(model: &Model, index: usize, retained: &Retained) -> View<Action> {
    let Some(item) = model.feed.item(index) else {
        let text = if !model.online {
            "Нет сохранённой страницы"
        } else if model.feed.failed.contains_key(&(index / LIMIT * LIMIT)) {
            "Страница не загружена"
        } else {
            "Загрузка…"
        };
        return View::text(text)
            .style("placeholder")
            .key(format!("slot-{index}"));
    };
    let saved = model.cache.favorite(item.id);
    let build = || {
        View::row([
            View::navigation_link(&item.title, false, Action::Open(item.id)).style("product-title"),
            favorite(item.id, saved),
        ])
        .style("product")
        .key(item.id)
    };
    // Favorites are independent, unlike a single-selection list. Only
    // acknowledge complete rows. The initial pending state is short-lived.
    let Some(pressed) = saved else {
        return build();
    };
    let version = model.feed.row_version * 2 + u64::from(pressed);
    retained.view(&format!("p{}", item.id), version, build)
}

fn detail(model: &Model, card: &Card) -> Page<Action> {
    let item = card
        .detail
        .as_ref()
        .map(|detail| &detail.product)
        .or_else(|| model.feed.product(card.id));
    let title = item
        .map(|item| item.title.clone())
        .unwrap_or_else(|| format!("Товар {:05}", card.id));
    let mut content = Vec::new();
    let removed = card.failure == Some(HttpError::Status(404));
    if removed {
        content.push(status("Товар больше недоступен"));
        content.push(retry());
    } else {
        if !model.online {
            content.push(status(if card.detail.is_some() {
                "Без сети · Сохранённая копия"
            } else if card.stage == ReadStage::Complete {
                "Без сети · Карточка не сохранена"
            } else {
                "Проверяем сохранённую копию…"
            }));
        } else if let Some(error) = &card.failure {
            let mut text = message(error);
            if card.detail.is_some() {
                text.push_str(" · Сохранённая копия");
            }
            content.push(status(text));
            content.push(retry());
        } else if card.loading {
            content.push(status(if card.detail.is_some() {
                "Сохранённая копия · Обновляем…"
            } else {
                "Загружаем карточку…"
            }));
        }
        #[cfg(feature = "photos")]
        if let Some(detail) = &card.detail {
            content.push(View::image(&detail.image, &title, 228, ImageFit::Cover).style("photo"));
        }
        if let Some(item) = item {
            content.push(
                View::text(format!("{} ₽", item.price))
                    .text_style(TextStyle::Headline)
                    .style("price"),
            );
        }
        if let Some(detail) = &card.detail {
            content.push(View::text(&detail.description).style("description"));
        }
        let saved = if card.stage == ReadStage::Favorites {
            None
        } else {
            model.cache.favorite(card.id)
        };
        content.push(favorite(card.id, saved).key("favorite"));
    }
    Page::new(title, View::column(content).gap(18))
}
