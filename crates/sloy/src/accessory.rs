use crate::{ActionItem, Search, View};
use serde::Serialize;

/// A compact command group, a search session or a field navigator.
/// Use `Page::keyboard_bar` or `Sheet::keyboard_bar` for contextual commands.
/// Use `Page::bottom_bar` when the bar itself contains the active search field.
///
/// ```
/// use sloy::prelude::*;
/// let page = Page::new("Compose", View::field("Subject", "", "subject"))
///     .keyboard_bar(AccessoryBar::toolbar("Insert", [
///         ActionItem::new("photo", "Photo", "photo").symbol(Icon::Photo),
///         ActionItem::new("file", "File", "file").symbol(Icon::Attach),
///     ]));
/// ```
#[derive(Debug, Serialize)]
pub struct AccessoryBar<M> {
    #[serde(flatten)]
    pub(crate) layout: AccessoryLayout<M>,
    pub(crate) items: Vec<ActionItem<M>>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "style", rename_all = "camelCase")]
pub(crate) enum AccessoryLayout<M> {
    Toolbar {
        label: String,
    },
    Search {
        search: Search<M>,
    },
    Url {
        search: Search<M>,
    },
    Find {
        search: Search<M>,
        status: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        options: Option<(String, Vec<ActionItem<M>>)>,
        #[serde(skip_serializing_if = "Option::is_none")]
        replacement: Option<Box<(Search<M>, ActionItem<M>)>>,
    },
    Form {
        title: String,
        previous: String,
        next: String,
    },
}

impl<M> AccessoryBar<M> {
    /// One or more application commands. Stable IDs preserve keyboard focus
    /// when commands move. A long group scrolls horizontally.
    pub fn toolbar(
        label: impl Into<String>,
        items: impl IntoIterator<Item = ActionItem<M>>,
    ) -> Self {
        Self {
            layout: AccessoryLayout::Toolbar {
                label: label.into(),
            },
            items: items.into_iter().collect(),
        }
    }

    /// Search and a separate Close command. A search accessory, if present,
    /// is replaced by the Clear button once text has been entered.
    pub fn search(search: Search<M>, close: ActionItem<M>) -> Self {
        Self {
            layout: AccessoryLayout::Search { search },
            items: vec![close],
        }
    }

    /// Edit a link with URL keyboard hints. Input is preserved verbatim.
    /// Return sends the optional submit action and never opens a URL by itself.
    pub fn url(search: Search<M>, close: ActionItem<M>) -> Self {
        Self {
            layout: AccessoryLayout::Url { search },
            items: vec![close],
        }
    }

    /// Search within content. The application supplies a localized status
    /// such as "3 of 6", computes matches and disables unavailable actions.
    /// Return selects the next result unless `Search::submit` overrides it.
    pub fn find(
        search: Search<M>,
        status: impl Into<String>,
        previous: ActionItem<M>,
        next: ActionItem<M>,
        done: ActionItem<M>,
    ) -> Self {
        Self {
            layout: AccessoryLayout::Find {
                search,
                status: status.into(),
                options: None,
                replacement: None,
            },
            items: vec![previous, next, done],
        }
    }

    /// Add a search menu before the query in a Find bar. Choices use the
    /// same IDs, selection state, shortcuts and events as a context menu.
    pub fn find_options(
        mut self,
        label: impl Into<String>,
        choices: impl IntoIterator<Item = ActionItem<M>>,
    ) -> Self {
        if let AccessoryLayout::Find { options, .. } = &mut self.layout {
            *options = Some((label.into(), choices.into_iter().collect()));
        }
        self
    }

    /// Add a separate replacement binding and command to a Find bar.
    /// The application edits the document. An empty replacement can delete
    /// the match. Return follows the command's enabled state unless the
    /// binding supplies an explicit submit action.
    pub fn replacement(mut self, field: Search<M>, replace: ActionItem<M>) -> Self {
        if let AccessoryLayout::Find { replacement, .. } = &mut self.layout {
            *replacement = Some(Box::new((field, replace)));
        }
        self
    }

    /// Move focus between editable fields in this page or sheet without
    /// sending their values to the model again. The optional visible title
    /// describes this form. Pass an empty string to omit it.
    pub fn form(
        title: impl Into<String>,
        previous: impl Into<String>,
        next: impl Into<String>,
        done: ActionItem<M>,
    ) -> Self {
        Self {
            layout: AccessoryLayout::Form {
                title: title.into(),
                previous: previous.into(),
                next: next.into(),
            },
            items: vec![done],
        }
    }
}

impl<M> From<AccessoryBar<M>> for View<M> {
    fn from(value: AccessoryBar<M>) -> Self {
        Self::AccessoryBar(Box::new(value))
    }
}

impl<M: serde::Serialize> crate::wire_out::Wire for AccessoryBar<M> {
    fn write_wire(&self, w: &mut crate::wire_out::Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> AccessoryBar<M> {
    pub(crate) fn write_fields(&self, w: &mut crate::wire_out::Writer<'_>) {
        use crate::wire_out::k;
        self.layout.write_fields(w);
        w.field_val(k!("items"), &self.items);
    }
}

impl<M: serde::Serialize> crate::wire_out::Wire for AccessoryLayout<M> {
    fn write_wire(&self, w: &mut crate::wire_out::Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> AccessoryLayout<M> {
    pub(crate) fn write_fields(&self, w: &mut crate::wire_out::Writer<'_>) {
        use crate::wire_out::k;
        w.key(k!("style"));
        match self {
            Self::Toolbar { label } => {
                w.str_val("toolbar");
                w.field_str(k!("label"), label);
            }
            Self::Search { search } => {
                w.str_val("search");
                w.field_val(k!("search"), search);
            }
            Self::Url { search } => {
                w.str_val("url");
                w.field_val(k!("search"), search);
            }
            Self::Find {
                search,
                status,
                options,
                replacement,
            } => {
                w.str_val("find");
                w.field_val(k!("search"), search);
                w.field_str(k!("status"), status);
                w.field_opt_val(k!("options"), options.as_ref());
                w.field_opt_val(k!("replacement"), replacement.as_deref());
            }
            Self::Form {
                title,
                previous,
                next,
            } => {
                w.str_val("form");
                w.field_str(k!("title"), title);
                w.field_str(k!("previous"), previous);
                w.field_str(k!("next"), next);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::prelude::*;
    use crate::testing::{Target, TestApp};
    use serde_json::to_value;

    #[test]
    fn bars_map_their_own_bindings_and_preserve_stable_ids() {
        let bar = AccessoryBar::find(
            Search::new("Find", "", 1)
                .submit(2)
                .accessory("Tags", Icon::Tag, 3),
            "0 results",
            ActionItem::new("prev", "Previous", 4).disabled(true),
            ActionItem::new("next", "Next", 5),
            ActionItem::new("done", "Done", 6),
        )
        .find_options("Scope", [ActionItem::new("word", "Word", 7).selected(true)])
        .replacement(
            Search::new("Replacement", "", 9).submit(10),
            ActionItem::new("replace", "Replace", 11),
        );
        let page = Page::new("Draft", View::field("Text", "", 0))
            .bottom_bar(bar)
            .keyboard_bar(AccessoryBar::toolbar(
                "Insert",
                [ActionItem::new("tag", "Tag", 8)],
            ))
            .map(|m| m + 100);
        let wire = to_value(page).unwrap();
        let find = &wire["bottomBar"];
        assert_eq!(find["kind"], "accessoryBar");
        assert_eq!(find["style"], "find");
        assert_eq!(find["search"]["on"], 101);
        assert_eq!(find["search"]["submit"], 102);
        assert_eq!(find["search"]["accessory"][2], 103);
        assert_eq!(find["replacement"][0]["on"], 109);
        assert_eq!(find["replacement"][0]["submit"], 110);
        assert_eq!(find["replacement"][1]["on"], 111);
        assert_eq!(find["items"][0]["disabled"], true);
        assert_eq!(find["items"][1]["on"], 105);
        assert_eq!(find["items"][2]["id"], "done");
        assert_eq!(find["options"][1][0]["on"], 107);
        assert_eq!(wire["keyboardBar"]["items"][0]["on"], 108);
        let sheet = Sheet::new(
            "form",
            "Form",
            View::field("Name", "", "name"),
            "back",
            "save",
        )
        .keyboard_bar(AccessoryBar::form(
            "",
            "Previous",
            "Next",
            ActionItem::new("done", "Done", "end"),
        ));
        let wire = to_value(sheet).unwrap();
        assert_eq!(wire["keyboardBar"]["style"], "form");
        assert_eq!(wire["keyboardBar"]["items"][0]["on"], "end");
    }

    #[test]
    fn find_submits_the_current_enabled_action_and_exposes_options() -> AppResult {
        #[derive(Default)]
        struct Document {
            query: String,
            replacement: String,
            events: Vec<String>,
        }
        impl Application for Document {
            type Record = ();
            type Action = String;
            fn view(&self) -> Scene<String> {
                let mut query = Search::new("Find", self.query.clone(), "query");
                if self.query == "custom" {
                    query = query.submit("specific");
                }
                Page::new("Text", View::text("Body"))
                    .bottom_bar(
                        AccessoryBar::find(
                            query,
                            "",
                            ActionItem::new("prev", "Previous", "back"),
                            ActionItem::new("next", "Next", "forward")
                                .disabled(self.query.is_empty()),
                            ActionItem::new("end", "Done", "end"),
                        )
                        .find_options("Scope", [ActionItem::new("words", "Words", "words")])
                        .replacement(
                            Search::new("With", self.replacement.clone(), "replacement"),
                            ActionItem::new("replace", "Replace", "replace")
                                .disabled(self.query.is_empty()),
                        ),
                    )
                    .keyboard_bar(AccessoryBar::toolbar(
                        "Insert",
                        [ActionItem::new("link", "Link", "insert")],
                    ))
                    .map(String::from)
                    .into()
            }
            fn update(&mut self, event: UiEvent<String>, _: &mut Context<Self>) -> AppResult {
                match event {
                    UiEvent::Input(on, value) if on == "replacement" => self.replacement = value,
                    UiEvent::Input(_, query) => self.query = query,
                    UiEvent::Action(action) => self.events.push(action),
                    _ => unreachable!(),
                }
                Ok(())
            }
        }
        let mut app = TestApp::<Document>::start()?;
        assert!(app.submit("Find").is_err());
        assert!(app.submit("With").is_err());
        assert!(app.tap("Replace").is_err());
        app.fill("With", "word")?;
        assert_eq!(app.model().replacement, "word");
        app.fill("Find", "term")?;
        app.submit("Find")?;
        app.submit("With")?;
        app.fill("With", "")?;
        app.tap(Target::action("replace"))?;
        assert_eq!(app.model().query, "term");
        app.tap(Target::action("words"))?;
        app.tap(Target::action("link"))?;
        app.fill("Find", "custom")?;
        app.submit("Find")?;
        app.tap("Done")?;
        assert_eq!(
            app.model().events,
            [
                "forward", "replace", "replace", "words", "insert", "specific", "end"
            ]
        );
        Ok(())
    }
}
