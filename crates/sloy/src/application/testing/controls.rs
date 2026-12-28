//! Resolve the active model projection without starting a browser or
//! serializing a whole scene. Only the selected binding crosses the codec.
use super::Target;
use crate::{Page, Scene, View};

#[derive(Copy, Clone, PartialEq, Eq)]
pub(super) enum Kind {
    Inspect,
    Button,
    Field,
    Check,
    Choice,
}

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Self::Inspect => "control",
            Self::Button => "button",
            Self::Field => "field",
            Self::Check => "toggle",
            Self::Choice => "choice",
        }
    }
}

pub(super) enum Options<'a> {
    Pairs(&'a [(String, String)]),
    #[cfg(feature = "extended-ui")]
    Radios(&'a [crate::RadioOption]),
}

impl Options<'_> {
    pub(super) fn validate(&self, requested: &str) -> Result<(), String> {
        let mut disabled = None;
        let mut seen = std::collections::BTreeSet::new();
        let mut visit = |value, blocked| {
            if !seen.insert(value) {
                return Err(format!("Duplicate option value {value:?}"));
            }
            if value == requested {
                disabled = Some(blocked);
            }
            Ok(())
        };
        match self {
            Self::Pairs(items) => {
                for (value, _) in *items {
                    visit(value.as_str(), false)?;
                }
            }
            #[cfg(feature = "extended-ui")]
            Self::Radios(items) => {
                for item in *items {
                    visit(item.value.as_str(), item.disabled)?;
                }
            }
        }
        match disabled {
            Some(false) => Ok(()),
            Some(true) => Err(format!("Disabled option {requested:?}")),
            None => Err(format!("Unknown option {requested:?}")),
        }
    }
}

pub(super) enum Binding<'a, M> {
    Tap(&'a M, Option<bool>),
    Field {
        on: &'a M,
        submit: Option<&'a M>,
        #[cfg(feature = "extended-ui")]
        error: Option<&'a str>,
    },
    Check(&'a M, bool),
    Choice {
        on: &'a M,
        value: &'a str,
        options: Options<'a>,
    },
}
impl<M> Binding<'_, M> {
    pub(super) fn action(&self) -> &M {
        match self {
            Self::Tap(on, _)
            | Self::Check(on, _)
            | Self::Field { on, .. }
            | Self::Choice { on, .. } => on,
        }
    }
    fn kind(&self) -> Kind {
        match self {
            Self::Tap(..) => Kind::Button,
            Self::Field { .. } => Kind::Field,
            Self::Check(..) => Kind::Check,
            Self::Choice { .. } => Kind::Choice,
        }
    }
}

struct Find<'a, 'q, M> {
    target: Target<'q>,
    kind: Kind,
    matched: Option<(Binding<'a, M>, bool)>,
    ambiguous: bool,
    disabled: bool,
    examples: Vec<&'a str>,
}

pub(super) fn find<'a, M>(
    scene: &'a Scene<M>,
    kind: Kind,
    target: Target<'_>,
) -> Result<(Binding<'a, M>, bool), String> {
    let mut query = Find {
        target,
        kind,
        matched: None,
        ambiguous: false,
        disabled: false,
        examples: Vec::new(),
    };
    query.scene(scene);
    let describe = || match target.key {
        Some(key) => format!("{} {:?} under key {:?}", kind.name(), target.label, key),
        None => format!("{} {:?}", kind.name(), target.label),
    };
    if query.ambiguous {
        return Err(format!(
            "Ambiguous {}. Use Target::within with a unique view key.",
            describe()
        ));
    }
    match query.matched {
        None => Err(format!(
            "No {} in the active scene. Available labels: {:?}",
            describe(),
            query.examples
        )),
        Some((_, true)) if kind != Kind::Inspect => Err(format!("Disabled {}", describe())),
        Some(found) => Ok(found),
    }
}

impl<'a, M> Find<'a, '_, M> {
    fn candidate(&mut self, label: &'a str, binding: Binding<'a, M>, disabled: bool) {
        if self.target.key.is_some() || (self.kind != Kind::Inspect && self.kind != binding.kind())
        {
            return;
        }
        if label == self.target.label {
            if self.matched.is_some() {
                self.ambiguous = true;
            } else {
                self.matched = Some((binding, self.disabled || disabled));
            }
        } else if self.examples.len() < 6 && label.len() <= 128 {
            self.examples.push(label);
        }
    }
    fn tap(&mut self, label: &'a str, on: &'a M) {
        self.candidate(label, Binding::Tap(on, None), false);
    }
    fn field(&mut self, label: &'a str, on: &'a M, submit: &'a Option<M>) {
        self.candidate(
            label,
            Binding::Field {
                on,
                submit: submit.as_ref(),
                #[cfg(feature = "extended-ui")]
                error: None,
            },
            false,
        );
    }
    fn scene(&mut self, scene: &'a Scene<M>) {
        match scene {
            Scene::Themed { base, .. } => self.scene(base),
            Scene::Page(page) => self.page(page),
            #[cfg(feature = "stack")]
            Scene::Stack(stack) => self.stack(stack),
            #[cfg(feature = "extended-ui")]
            Scene::Split(split) => self.page(match split.current {
                crate::Column::Sidebar => &split.sidebar,
                crate::Column::Content => &split.content,
                crate::Column::Detail => &split.detail,
            }),
            #[cfg(feature = "extended-ui")]
            Scene::Tabs(tabs) => {
                for tab in &tabs.items {
                    self.tap(&tab.label, &tab.on);
                }
                match &tabs.content {
                    crate::TabContent::Page(page) => self.page(page),
                    crate::TabContent::Stack(stack) => self.stack(stack),
                }
            }
            #[cfg(feature = "extended-ui")]
            Scene::Presented { sheet, .. } => {
                self.tap(&sheet.cancel_label, &sheet.cancel);
                self.candidate(
                    &sheet.confirm_label,
                    Binding::Tap(&sheet.confirm, None),
                    sheet.disabled,
                );
                self.view(&sheet.body);
            }
            #[cfg(feature = "extended-ui")]
            Scene::Alert { alert, .. } => {
                let fallback = if let Some(action) = &alert.action {
                    self.tap(&action.label, &action.on);
                    "Отмена"
                } else {
                    "OK"
                };
                self.tap(
                    alert.dismiss_label.as_deref().unwrap_or(fallback),
                    &alert.dismiss,
                );
            }
        }
    }
    #[cfg(feature = "stack")]
    fn stack(&mut self, stack: &'a crate::Stack<M>) {
        if stack.can_go_back() {
            self.tap(&stack.back_label, &stack.back);
        }
        self.page(stack.current());
    }
    fn page(&mut self, page: &'a Page<M>) {
        if let Some(search) = &page.search {
            self.field(&search.label, &search.on, &search.submit);
        }
        #[cfg(feature = "stack")]
        for item in &page.toolbar {
            if item.when_editing != Some(true) && !item.menu_only && !item.collapsed_only {
                self.candidate(&item.label, Binding::Tap(&item.on, None), item.disabled);
            }
        }
        self.view(&page.body);
        if let Some(overlay) = &page.overlay {
            self.view(overlay);
        }
    }
    fn view(&mut self, view: &'a View<M>) {
        use View::*;
        match view {
            Keyed { key, body } => {
                let previous = self.target.key;
                if previous == Some(key.as_str()) {
                    self.target.key = None;
                }
                self.view(body);
                self.target.key = previous;
            }
            Styled { style, body } => {
                let previous = self.disabled;
                self.disabled |= style.disabled == Some(true);
                self.view(body);
                self.disabled = previous;
            }
            Padding { body, .. }
            | Retained {
                body: Some(body), ..
            } => self.view(body),
            #[cfg(feature = "extended-ui")]
            Transition { body, .. } => self.view(body),
            Overlay { body, layer, .. } => {
                self.view(body);
                if let Some(layer) = layer {
                    self.view(layer);
                }
            }
            Column { children }
            | Row { children }
            | Card { children }
            | AdaptiveStack { children, .. }
            | Scroll { children, .. }
            | ZStack { children, .. }
            | Grid { children, .. }
            | List { children }
            | WindowedList { children, .. }
            | LazyList { children, .. }
            | Section { children, .. } => {
                for child in children {
                    self.view(child);
                }
            }
            Button { text, on } | NavigationLink { text, on, .. } => self.tap(text, on),
            ToggleButton { text, on, pressed } => {
                self.candidate(text, Binding::Tap(on, Some(*pressed)), false);
            }
            #[cfg(feature = "extended-ui")]
            IconButton {
                label, on, pressed, ..
            } => {
                self.candidate(label, Binding::Tap(on, *pressed), false);
            }
            Picker {
                label,
                value,
                options,
                on,
            } => self.candidate(
                label,
                Binding::Choice {
                    on,
                    value,
                    options: Options::Pairs(options),
                },
                false,
            ),
            #[cfg(feature = "extended-ui")]
            Segmented {
                label,
                value,
                options,
                on,
            } => self.candidate(
                label,
                Binding::Choice {
                    on,
                    value,
                    options: Options::Pairs(options),
                },
                false,
            ),
            #[cfg(feature = "extended-ui")]
            RadioGroup {
                label,
                value,
                options,
                on,
            } => self.candidate(
                label,
                Binding::Choice {
                    on,
                    value,
                    options: Options::Radios(options),
                },
                false,
            ),
            Field {
                label, on, submit, ..
            } => self.field(label, on, submit),
            TextEditor { label, on, .. } => self.candidate(
                label,
                Binding::Field {
                    on,
                    submit: None,
                    #[cfg(feature = "extended-ui")]
                    error: None,
                },
                false,
            ),
            Toggle { label, on, checked } | Switch { label, on, checked } => {
                self.candidate(label, Binding::Check(on, *checked), false)
            }
            #[cfg(feature = "extended-ui")]
            FormField(field) => self.candidate(
                &field.label,
                Binding::Field {
                    on: &field.on,
                    submit: field.submit.as_ref(),
                    error: Some(field.error.as_str()),
                },
                field.disabled,
            ),
            #[cfg(feature = "extended-ui")]
            Destination { title, on, .. } => self.tap(title, on),
            #[cfg(feature = "extended-ui")]
            EmptyState {
                action: Some((label, on)),
                ..
            }
            | Notice {
                action: Some((label, on)),
                ..
            } => self.tap(label, on),
            #[cfg(feature = "extended-ui")]
            Disclosure {
                expanded,
                children,
                label,
                on,
            } => {
                self.candidate(label, Binding::Check(on, *expanded), false);
                if *expanded {
                    for child in children {
                        self.view(child);
                    }
                }
            }
            #[cfg(feature = "extended-ui")]
            FilterChips { items, .. } => {
                for item in items {
                    self.candidate(
                        &item.label,
                        Binding::Check(&item.on, item.selected),
                        item.disabled,
                    );
                }
            }
            _ => {}
        }
    }
}
