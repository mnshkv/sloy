//! Pages and controls. All navigation and edits go through Action.
use super::*;

impl Model {
    pub(super) fn scene(&self, title: &str) -> Scene<Action> {
        let count = self.current().bookmarks.get().len();
        let mut saved = Tab::new("saved", "Избранное", Icon::Bookmark, Action::Saved);
        if count > 0 {
            saved = saved.indicator("Есть сохранённые записи");
        }
        let tabs = [
            Tab::new("inbox", "Разговоры", Icon::List, Action::Inbox),
            saved,
        ];
        let bar = TabBar::new()
            .button_size(64)
            .icon_size(24)
            .gap(12)
            .padding(12)
            .blur(true);
        if *self.saved.get() {
            return Tabs::new("saved", tabs, self.bookmarks())
                .bottom_bar(bar)
                .into();
        }
        let split = Split {
            sidebar: Page::new(title, View::button("Все разговоры", Action::Back)),
            content: self.rooms(),
            detail: self.detail(),
            current: *self.column.get(),
            show_sidebar: false,
            back: Action::Back,
            dismiss: Action::Back,
        };
        Tabs::new("inbox", tabs, split).bottom_bar(bar).into()
    }

    fn rooms(&self) -> Page<Action> {
        Page::new("Разговоры", self.region("rooms", Self::room_rows).gap(4))
    }

    fn room_rows(&self) -> View<Action> {
        View::column([Room::Studio, Room::Trip].map(|room| {
            let conv = match room {
                Room::Studio => &self.studio,
                Room::Trip => &self.trip,
            };
            // Subsequent keystrokes don't change the draft indicator.
            // Messages are immutable while their ids stay the same.
            let history = conv.history.get();
            View::select(
                room.id(),
                || {
                    let ids = &conv.history.get().ids;
                    (
                        ids.len(),
                        ids.last().copied(),
                        !conv.draft.get().empty(),
                        *self.room.get() == room,
                    )
                },
                |&(count, last, draft, selected)| {
                    let avatar = View::icon(if room == Room::Studio {
                        Icon::Palette
                    } else {
                        Icon::Photo
                    })
                    .frame(40, 40)
                    .surface(Surface::Tint)
                    .corner_radius(20);
                    let subtitle = if draft {
                        "Черновик"
                    } else {
                        last.map_or("Нет сообщений", |id| history.text(room, id))
                    };
                    let body = View::column([
                        View::text(room.title())
                            .font_weight(FontWeight::Semibold)
                            .line_limit(1),
                        caption(subtitle).line_limit(1),
                    ])
                    .gap(3);
                    View::content_row(
                        ControlLabel::new(room.title(), body)
                            .leading(avatar.padding(Insets::new(0, 0, 0, 8)))
                            .trailing(View::badge(count).padding(Insets::new(0, 8, 0, 0)))
                            .selected(selected),
                        Action::Select(room),
                    )
                    .min_height(60)
                    .corner_radius(14)
                },
            )
        }))
    }
    fn detail(&self) -> Page<Action> {
        let room = *self.room.get();
        let conversation = self.current();
        let back = ToolbarItem::new(Placement::Navigation, "Назад", Icon::Back, Action::Back);
        if let Some(id) = *self.thread.get() {
            let text = conversation.history.get().text(room, id);
            return Page::new(
                "Обсуждение",
                View::column([
                    caption(format!("{} · №{id}", room.title())),
                    View::text(text),
                    View::button("К разговору", Action::Back),
                ]),
            )
            .toolbar([back]);
        }
        Page::new(
            room.title(),
            self.region(room.id(), move |app| app.current().rows(room)),
        )
        .inline_title()
        .toolbar([
            back.collapsed_only(),
            ToolbarItem::new(
                Placement::Primary,
                "Обновить историю",
                Icon::Refresh,
                Action::Sync,
            ),
            ToolbarItem::new(
                Placement::Primary,
                "Входящее сообщение",
                Icon::Plus,
                Action::Incoming,
            ),
        ])
        .bottom_bar(self.region(format!("composer-{}", room.id()), move |app| {
            app.current().composer(room)
        }))
    }
    fn bookmarks(&self) -> Page<Action> {
        let room = *self.room.get();
        let history = self.current().history.get();
        let saved = self.current().bookmarks.get();
        let content = if saved.is_empty() {
            View::empty_state(
                "Избранное",
                "Удерживайте запись в разговоре, чтобы добавить её сюда.",
                Icon::Bookmark,
                Some(("К разговору", Action::Inbox)),
            )
        } else {
            View::list(
                saved
                    .iter()
                    .rev()
                    .map(|&id| View::button(history.text(room, id), Action::Discuss(id)).key(id)),
            )
        };
        Page::new(format!("Избранное · {}", room.title()), content)
    }
}

impl Conversation {
    fn rows(&self, room: Room) -> View<Action> {
        // The draft is deliberately outside this component's dependencies.
        let data = self.history.get();
        View::anchored_list(
            "",
            ListAnchor::new(room.id()).follow_end(),
            RowHeight::estimated(108),
            data.ids.len(),
            *self.range.get(),
            Action::Window(room),
            |index| {
                // Text and author are immutable for this message id.
                // Only the reaction and the bookmark can change in place.
                let id = data.ids[index];
                View::select(
                    id,
                    || {
                        let history = self.history.get();
                        (
                            history.reactions.get(&id).copied(),
                            self.bookmarks.get().contains(&id),
                        )
                    },
                    |&(reaction, saved)| data.row(room, id, reaction, saved),
                )
            },
        )
        .list_style(ListStyle::Plain)
    }
    fn composer(&self, room: Room) -> View<Action> {
        use Action::*;
        let draft = self.draft.get();
        let mut children = Vec::new();
        if let Some(id) = draft.quote {
            children.push(
                View::row([
                    caption(format!(
                        "Ответ на №{id} · {}",
                        self.history.get().text(room, id)
                    ))
                    .line_limit(1)
                    .weight(1),
                    View::icon_button("Отменить ответ", Icon::Close, ClearQuote),
                ])
                .key("quote"),
            )
        }
        if let Some(name) = &draft.attachment {
            children.push(
                View::row([
                    View::label(name, Icon::Document).line_limit(1).weight(1),
                    View::icon_button("Убрать вложение", Icon::Close, ClearAttachment),
                ])
                .key("attachment"),
            )
        }
        let editor: View<_> = GrowingEditor::new("Сообщение", &draft.text, Draft)
            .placeholder("Сообщение")
            .height(24, 128)
            .on_paste_files(Paste)
            .submit(Send)
            .into();
        children.push(
            View::row([
                View::icon_button("Добавить пример вложения", Icon::Attach, Attach)
                    .button_style(ButtonStyle::Plain),
                editor.weight(1).test_id("draft"),
                View::icon_button("Отправить", Icon::Send, Send)
                    .button_style(ButtonStyle::Prominent)
                    .disabled(draft.empty())
                    .test_id("send"),
            ])
            .align(Align::Center)
            .gap(6)
            .key("composer"),
        );
        View::column(children).gap(4)
    }
}

impl History {
    fn row(&self, room: Room, id: i64, reaction: Option<Reaction>, saved: bool) -> View<Action> {
        use Action::*;
        let author = if self.sent.contains_key(&id) {
            "Вы"
        } else if id % 2 == 0 {
            "Лена"
        } else {
            "Миша"
        };
        let text = self.text(room, id);
        let minutes = (id + 480).rem_euclid(1440);
        let status = || caption(format!("№{id} · {:02}:{:02}", minutes / 60, minutes % 60));
        let runs = [
            TextRun::new(author)
                .mark(Mark::Bold)
                .label(format!("Обсуждение записи {id}"))
                .action(Discuss(id)),
            TextRun::new(format!("\n{text}")),
        ];
        let mut content = vec![View::rich_text(runs, reaction.is_none().then(status))];
        if let Some(r) = reaction {
            content.push(View::flow([r.button(id), status().push_to_end()]).align(Align::Center))
        }
        let panel = MenuPanel::new()
            .preview(View::text(text).line_limit(3))
            .accessory(
                View::row(
                    [Reaction::Heart, Reaction::Fire, Reaction::Thanks].map(|r| r.button(id)),
                )
                .justify(Justify::Center),
            );
        View::column(content)
            .gap(4)
            .padding(12)
            .surface(if self.sent.contains_key(&id) {
                Surface::Tint
            } else {
                Surface::Panel
            })
            .corner_radius(18)
            .padding_vertical(3)
            .anchored_menu(
                id,
                format!("Действия записи {id}"),
                [
                    ActionItem::new("reply", "Ответить", Quote(id))
                        .symbol(Icon::Undo)
                        .swipe(SwipeEdge::Leading),
                    ActionItem::new("discuss", "Обсуждение", Discuss(id)).symbol(Icon::List),
                    ActionItem::new(
                        "save",
                        if saved {
                            "Из избранного"
                        } else {
                            "В избранное"
                        },
                        Bookmark(id),
                    )
                    .symbol(Icon::Bookmark)
                    .selected(saved),
                    ActionItem::new("remove", "Удалить", Remove(id))
                        .symbol(Icon::Trash)
                        .destructive()
                        .swipe(SwipeEdge::Trailing),
                ],
                panel,
            )
    }
}

impl Reaction {
    fn label(self) -> &'static str {
        match self {
            Self::Heart => "Нравится",
            Self::Fire => "Отлично",
            Self::Thanks => "Спасибо",
        }
    }
    fn emoji(self) -> &'static str {
        match self {
            Self::Heart => "💛",
            Self::Fire => "🔥",
            Self::Thanks => "🙌",
        }
    }
    fn button(self, id: i64) -> View<Action> {
        View::content_button(
            ControlLabel::new(self.label(), View::text(self.emoji())),
            Action::React(id, self),
        )
        .button_style(ButtonStyle::Plain)
    }
}

fn caption(value: impl Into<String>) -> View<Action> {
    View::text(value)
        .text_style(TextStyle::Caption)
        .foreground(ColorRole::Muted)
}
