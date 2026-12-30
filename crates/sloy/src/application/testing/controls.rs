//! Resolve the active model projection without starting a browser or
//! serializing a whole scene. Only the selected binding crosses the codec.
#[cfg(feature = "extended-ui")]
use super::ActionInfo;
use super::{ControlInfo, ControlKind as Kind, ControlRange, Selector, Target};
use crate::{Page, Scene, View};
#[cfg(feature = "extended-ui")]
use std::collections::HashSet;

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Self::Button => "button",
            Self::Field => "field",
            Self::Toggle => "toggle",
            Self::Choice => "choice",
            Self::Slider => "slider",
            Self::Stepper => "stepper",
            #[cfg(feature = "extended-ui")]
            Self::Color => "color",
            #[cfg(feature = "extended-ui")]
            Self::Date => "date or time",
        }
    }
}

impl ControlRange {
    /// Mirror the browser's reachable upper bound. Work in i64 so the
    /// difference and the rounding offset fit even for i32::MIN..=i32::MAX.
    fn project(min: i32, max: i32, step: u32, value: i32) -> (Self, i32) {
        let step = step.max(1);
        let start = i64::from(min);
        let stride = i64::from(step);
        let count = (i64::from(max.max(min)) - start) / stride;
        let last = (start + count * stride) as i32;
        let offset = i64::from(value.clamp(min, last)) - start;
        let nearest = (start + (offset + stride / 2) / stride * stride) as i32;
        (
            Self {
                min,
                max: last,
                step,
            },
            nearest,
        )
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

#[cfg(feature = "extended-ui")]
pub(super) fn valid_date(mode: crate::DateMode, value: &str) -> bool {
    use crate::DateMode::*;
    fn digits(s: &str, n: usize) -> Option<u16> {
        if s.len() != n || !s.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        s.parse().ok()
    }
    fn date(s: &str) -> Option<bool> {
        let mut parts = s.split('-');
        let y = digits(parts.next()?, 4)?;
        let m = digits(parts.next()?, 2)?;
        let d = digits(parts.next()?, 2)?;
        let leap = y.is_multiple_of(4) && (!y.is_multiple_of(100) || y.is_multiple_of(400));
        let days = match m {
            2 => 28 + u16::from(leap),
            4 | 6 | 9 | 11 => 30,
            1..=12 => 31,
            _ => return None,
        };
        Some(y > 0 && d > 0 && d <= days && parts.next().is_none())
    }
    fn time(s: &str) -> Option<bool> {
        let (h, m) = s.split_once(':')?;
        Some(digits(h, 2)? < 24 && digits(m, 2)? < 60)
    }
    match mode {
        Date => date(value) == Some(true),
        Time => time(value) == Some(true),
        DatetimeLocal => value
            .split_once('T')
            .is_some_and(|(day, clock)| date(day) == Some(true) && time(clock) == Some(true)),
    }
}

pub(super) enum Binding<'a, M> {
    Tap(&'a M, Option<bool>),
    #[cfg(feature = "extended-ui")]
    Color(&'a M, Option<u32>),
    #[cfg(feature = "extended-ui")]
    Date {
        on: &'a M,
        value: &'a str,
        mode: crate::DateMode,
        min: Option<&'a str>,
        max: Option<&'a str>,
    },
    #[cfg(feature = "extended-ui")]
    Action(&'a M, Option<bool>, ActionInfo<'a>),
    Field {
        on: &'a M,
        submit: Option<&'a M>,
        read_only: bool,
        max_length: Option<u16>,
        #[cfg(feature = "extended-ui")]
        error: Option<&'a str>,
    },
    Check(&'a M, Option<bool>),
    Number {
        kind: Kind,
        on: &'a M,
        value: i32,
        range: ControlRange,
    },
    Choice {
        on: &'a M,
        value: &'a str,
        options: Options<'a>,
    },
}
impl<M> Binding<'_, M> {
    pub(super) fn action(&self) -> &M {
        match self {
            #[cfg(feature = "extended-ui")]
            Self::Action(on, ..) | Self::Color(on, ..) | Self::Date { on, .. } => on,
            Self::Tap(on, _)
            | Self::Check(on, _)
            | Self::Number { on, .. }
            | Self::Field { on, .. }
            | Self::Choice { on, .. } => on,
        }
    }
    fn kind(&self) -> Kind {
        match self {
            Self::Tap(..) => Kind::Button,
            #[cfg(feature = "extended-ui")]
            Self::Action(..) => Kind::Button,
            #[cfg(feature = "extended-ui")]
            Self::Color(..) => Kind::Color,
            #[cfg(feature = "extended-ui")]
            Self::Date { .. } => Kind::Date,
            Self::Field { .. } => Kind::Field,
            Self::Check(..) => Kind::Toggle,
            Self::Number { kind, .. } => *kind,
            Self::Choice { .. } => Kind::Choice,
        }
    }
}

// Share the traversal between lookup and inspection. The lookup keeps a
// single borrowed binding and a few diagnostic examples, never a scene copy.
struct Walk<'a, 'q, 'v, M> {
    key: Option<&'q str>,
    test_id: Option<&'a str>,
    disabled: bool,
    error: Option<String>,
    visit: &'v mut dyn FnMut(ControlInfo<'a>, Binding<'a, M>),
}

fn project<'a, M>(
    scene: &'a Scene<M>,
    key: Option<&str>,
    mut visit: impl FnMut(ControlInfo<'a>, Binding<'a, M>),
) -> Result<(), String> {
    let mut walk = Walk {
        key,
        test_id: None,
        disabled: false,
        error: None,
        visit: &mut visit,
    };
    walk.scene(scene);
    walk.error.map_or(Ok(()), Err)
}

pub(super) fn list<M>(scene: &Scene<M>) -> Result<Vec<ControlInfo<'_>>, String> {
    let mut controls = Vec::new();
    project(scene, None, |info, _| controls.push(info))?;
    Ok(controls)
}

pub(super) fn find<'a, M>(
    scene: &'a Scene<M>,
    kind: Option<Kind>,
    target: Target<'_>,
) -> Result<(Binding<'a, M>, bool), String> {
    let mut matched = None;
    let mut ambiguous = false;
    let mut examples = Vec::new();
    let key = match target.selector {
        Selector::Within(key) => Some(key),
        #[cfg(feature = "extended-ui")]
        Selector::Action(key) => key,
        _ => None,
    };
    let mut seen_id = false;
    project(scene, key, |info, binding| {
        let name = match target.selector {
            Selector::Id => {
                let Some(id) = info.test_id else { return };
                // Enforce uniqueness even if another control has a different kind.
                if id == target.label {
                    ambiguous |= seen_id;
                    seen_id = true;
                }
                id
            }
            #[cfg(feature = "extended-ui")]
            Selector::Action(_) | Selector::ToolbarAction => {
                let Some(action) = info.action else { return };
                if matches!(target.selector, Selector::ToolbarAction) && action.placement.is_none()
                {
                    return;
                }
                action.id
            }
            _ => info.label,
        };
        if kind.is_some_and(|filter| filter != info.kind) {
            return;
        }
        if name == target.label {
            ambiguous |= matched.is_some();
            matched = Some((binding, !info.enabled));
        } else if examples.len() < 6 && name.len() <= 128 {
            examples.push(name);
        }
    })?;
    let what = kind.map_or("control", Kind::name);
    let name = target.label;
    let describe = || match target.selector {
        Selector::Within(key) => format!("{what} {name:?} under key {key:?}"),
        Selector::Id => format!("{what} with test ID {name:?}"),
        #[cfg(feature = "extended-ui")]
        Selector::Action(Some(key)) => format!("action {name:?} under key {key:?}"),
        #[cfg(feature = "extended-ui")]
        Selector::Action(None) => format!("action {name:?}"),
        #[cfg(feature = "extended-ui")]
        Selector::ToolbarAction => format!("toolbar action {name:?}"),
        Selector::Label => format!("{what} {name:?}"),
    };
    if ambiguous {
        let hint = match target.selector {
            Selector::Id => "Use a unique View::test_id for each active control.",
            #[cfg(feature = "extended-ui")]
            Selector::Action(_) => {
                "Use Target::action_in with a unique view key or Target::toolbar_action for a toolbar command."
            }
            #[cfg(feature = "extended-ui")]
            Selector::ToolbarAction => "Use a unique action ID in each active toolbar.",
            _ => "Use Target::within with a unique view key.",
        };
        return Err(format!("Ambiguous {}. {hint}", describe()));
    }
    match matched {
        None => {
            let available = match target.selector {
                Selector::Id => "test IDs",
                #[cfg(feature = "extended-ui")]
                Selector::Action(_) | Selector::ToolbarAction => "action IDs",
                _ => "labels",
            };
            Err(format!(
                "No {} in the active scene. Available {available}: {examples:?}",
                describe()
            ))
        }
        Some((_, true)) if kind.is_some() => Err(format!("Disabled {}", describe())),
        Some(found) => Ok(found),
    }
}

impl<'a, M> Walk<'a, '_, '_, M> {
    // Reject exactly the invalid command groups that would fail to render.
    // Scope uniqueness to one presentation, not to the entire view tree.
    #[cfg(feature = "extended-ui")]
    fn action(
        &mut self,
        ids: Option<&mut HashSet<&'a str>>,
        label: &'a str,
        on: &'a M,
        selected: Option<bool>,
        disabled: bool,
        info: ActionInfo<'a>,
    ) {
        if self.error.is_some() {
            return;
        }
        if info.id.trim().is_empty() || label.trim().is_empty() {
            self.error = Some("An action requires an ID and a label".into());
        } else if ids.is_some_and(|ids| !ids.insert(info.id)) {
            self.error = Some(format!("Duplicate action ID: {}", info.id));
        } else if info.shortcut.is_some_and(|s| !s.key.is_alphanumeric()) {
            self.error = Some(format!(
                "Action {:?} requires a letter or digit for its shortcut",
                info.id
            ));
        } else {
            self.candidate(label, Binding::Action(on, selected, info), disabled);
        }
    }

    fn candidate(&mut self, label: &'a str, binding: Binding<'a, M>, disabled: bool) {
        if self.key.is_some() {
            return;
        }
        let enabled = !(self.disabled || disabled);
        let (read_only, max_length) = match &binding {
            Binding::Field {
                read_only,
                max_length,
                ..
            } => (*read_only, *max_length),
            _ => (false, None),
        };
        let info = ControlInfo {
            kind: binding.kind(),
            label,
            #[cfg(feature = "extended-ui")]
            action: match &binding {
                Binding::Action(_, _, info) => Some(*info),
                _ => None,
            },
            test_id: self.test_id,
            enabled,
            read_only,
            max_length,
            range: match &binding {
                Binding::Number { range, .. } => Some(*range),
                _ => None,
            },
            can_submit: enabled
                && matches!(
                    binding,
                    Binding::Field {
                        submit: Some(_),
                        ..
                    }
                ),
        };
        (self.visit)(info, binding);
    }
    // Padding, frames and presentation wrappers still describe the same
    // control. A sibling layer or a container's children have their own IDs.
    fn child(&mut self, view: &'a View<M>) {
        let outer = self.test_id.take();
        self.view(view);
        self.test_id = outer;
    }
    fn tap(&mut self, label: &'a str, on: &'a M) {
        self.candidate(label, Binding::Tap(on, None), false);
    }
    fn search(&mut self, search: &'a crate::Search<M>) {
        self.search_with_submit(search, None);
    }
    fn search_with_submit(&mut self, search: &'a crate::Search<M>, fallback: Option<&'a M>) {
        self.field(
            &search.label,
            &search.on,
            search.submit.as_ref().or(fallback),
        );
        let outer = self.test_id.take();
        if let Some((label, _, on)) = &search.leading_action {
            self.tap(label, on);
        }
        if search.value.is_empty()
            && let Some((label, _, on)) = &search.accessory
        {
            self.tap(label, on);
        }
        self.test_id = outer;
    }
    fn field(&mut self, label: &'a str, on: &'a M, submit: Option<&'a M>) {
        self.candidate(
            label,
            Binding::Field {
                on,
                submit,
                read_only: false,
                max_length: None,
                #[cfg(feature = "extended-ui")]
                error: None,
            },
            false,
        );
    }
    #[cfg(feature = "extended-ui")]
    fn form_field(&mut self, field: &'a crate::FormField<M>) {
        self.candidate(
            &field.label,
            Binding::Field {
                on: &field.on,
                submit: field.submit.as_ref(),
                read_only: field.read_only,
                max_length: field.max_length,
                error: Some(field.error.as_str()),
            },
            field.disabled,
        )
    }
    fn scene(&mut self, scene: &'a Scene<M>) {
        match scene {
            Scene::Themed { base, .. } => self.scene(base),
            Scene::Page(page) => self.page(page),
            #[cfg(feature = "stack")]
            Scene::Stack(stack) => self.stack(stack),
            #[cfg(feature = "extended-ui")]
            Scene::SidebarSplit(pair) => self.page(pair.current()),
            #[cfg(feature = "extended-ui")]
            Scene::Split(split) => self.page(match split.current {
                crate::Column::Sidebar => &split.sidebar,
                crate::Column::Content => &split.content,
                crate::Column::Detail => &split.detail,
            }),
            #[cfg(feature = "extended-ui")]
            Scene::Tabs(tabs) => {
                if let Some((label, on)) = &tabs.sidebar_button
                    && tabs.bottom_bar.is_none()
                {
                    self.tap(label, on);
                }
                for tab in &tabs.items {
                    self.tap(&tab.label, &tab.on);
                }
                match &tabs.content {
                    crate::TabContent::Page(page) => self.page(page),
                    crate::TabContent::Stack(stack) => self.stack(stack),
                    crate::TabContent::SidebarSplit(pair) => self.page(pair.current()),
                    crate::TabContent::Split(split) => self.page(match split.current {
                        crate::Column::Sidebar => &split.sidebar,
                        crate::Column::Content => &split.content,
                        crate::Column::Detail => &split.detail,
                    }),
                }
            }
            #[cfg(feature = "extended-ui")]
            Scene::Presented { sheet, .. } => {
                let mut sheet = sheet.as_ref();
                while let Some(child) = sheet.sheet.as_deref() {
                    sheet = child;
                }
                if let Some((label, _, on)) = &sheet.navigation {
                    self.tap(label, on);
                }
                self.tap(&sheet.cancel_label, &sheet.cancel);
                if let Some((label, _, on)) = &sheet.accessory {
                    self.tap(label, on);
                }
                self.candidate(
                    &sheet.confirm_label,
                    Binding::Tap(&sheet.confirm, None),
                    sheet.disabled,
                );
                self.view(&sheet.body);
                if let Some(bar) = &sheet.keyboard_bar {
                    self.view(bar);
                }
            }
            #[cfg(feature = "extended-ui")]
            Scene::Alert { alert, .. } => {
                for field in &alert.fields {
                    self.form_field(field);
                }
                for action in alert.action.iter().chain(&alert.actions) {
                    self.candidate(
                        &action.label,
                        Binding::Tap(&action.on, None),
                        action.disabled,
                    );
                }
                let fallback = if alert.action.is_some() || !alert.actions.is_empty() {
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
        #[cfg(feature = "extended-ui")]
        let mut ids = HashSet::new();
        if let Some(search) = &page.search {
            self.search(search);
        }
        #[cfg(feature = "stack")]
        for item in &page.toolbar {
            if item.when_editing == Some(true) || item.collapsed_only {
                continue;
            }
            #[cfg(feature = "extended-ui")]
            if let Some(id) = &item.id {
                self.action(
                    Some(&mut ids),
                    &item.label,
                    &item.on,
                    item.selected,
                    item.disabled,
                    ActionInfo {
                        id,
                        destructive: item.destructive,
                        placement: Some(item.placement),
                        swipe: None,
                        shortcut: item.shortcut,
                    },
                );
                continue;
            }
            if !item.menu_only {
                self.candidate(&item.label, Binding::Tap(&item.on, None), item.disabled);
            }
        }
        self.view(&page.body);
        #[cfg(feature = "extended-ui")]
        if let Some(bar) = &page.bottom_bar {
            self.view(bar);
        }
        #[cfg(feature = "extended-ui")]
        if let Some(bar) = &page.keyboard_bar {
            self.view(bar);
        }
        if let Some(overlay) = &page.overlay {
            self.view(overlay);
        }
    }
    fn view(&mut self, view: &'a View<M>) {
        use View::*;
        match view {
            Keyed { key, body } => {
                let previous = self.key;
                if previous == Some(key.as_str()) {
                    self.key = None;
                }
                self.view(body);
                self.key = previous;
            }
            Styled { style, body } => {
                let previous = self.disabled;
                let previous_id = self.test_id;
                self.disabled |= style.disabled == Some(true);
                if let Some(id) = &style.test_id
                    && !id.trim().is_empty()
                {
                    self.test_id = Some(id);
                }
                self.view(body);
                self.test_id = previous_id;
                self.disabled = previous;
            }
            Padding { body, .. }
            | Retained {
                body: Some(body), ..
            } => self.view(body),
            #[cfg(feature = "extended-ui")]
            Transition { body, .. } | Glass { body, .. } => self.view(body),
            #[cfg(feature = "extended-ui")]
            Menu { items, label } | EditMenu { items, label } => {
                if matches!(view, EditMenu { .. }) && label.trim().is_empty() {
                    self.error
                        .get_or_insert_with(|| "An action group requires a label".into());
                    return;
                }
                let outer = self.test_id.take();
                let mut ids = HashSet::new();
                for item in items {
                    // Legacy menu choices have no stable ID. Keep the same
                    // projection for them as in earlier SDKs.
                    let Some(id) = &item.id else { continue };
                    self.action(
                        Some(&mut ids),
                        &item.label,
                        &item.on,
                        item.selected,
                        item.disabled,
                        ActionInfo {
                            id,
                            destructive: item.destructive,
                            placement: None,
                            swipe: None,
                            shortcut: item.shortcut,
                        },
                    );
                }
                self.test_id = outer;
            }
            #[cfg(feature = "extended-ui")]
            ActionButton { item }
            | QuickAction { item }
            | Snackbar { item, .. }
            | Refreshable { item, .. } => {
                let outer = self.test_id;
                let refreshing = if let Refreshable {
                    body, refreshing, ..
                } = view
                {
                    self.view(body);
                    self.test_id = None;
                    *refreshing
                } else {
                    false
                };
                self.action(
                    None,
                    &item.label,
                    &item.on,
                    item.selected,
                    item.disabled || refreshing,
                    ActionInfo {
                        id: &item.id,
                        destructive: item.destructive,
                        placement: None,
                        swipe: None,
                        shortcut: item.shortcut,
                    },
                );
                self.test_id = outer;
            }
            #[cfg(feature = "extended-ui")]
            Actions {
                label,
                body,
                items,
                panel,
            } => {
                if label.trim().is_empty() {
                    self.error
                        .get_or_insert_with(|| "An action group requires a label".into());
                    return;
                }
                self.view(body);
                // A test ID on the decorated control still names the control itself.
                let outer = self.test_id.take();
                let blocked =
                    matches!(body.as_ref(), Styled { style, .. } if style.disabled == Some(true));
                if let Some(accessory) = panel.as_ref().and_then(|panel| panel.accessory.as_ref()) {
                    let inherited = self.disabled;
                    self.disabled |= blocked;
                    self.child(accessory);
                    self.disabled = inherited;
                }
                let mut ids = HashSet::new();
                for item in items {
                    self.action(
                        Some(&mut ids),
                        &item.label,
                        &item.on,
                        item.selected,
                        blocked || item.disabled,
                        ActionInfo {
                            id: &item.id,
                            destructive: item.destructive,
                            placement: None,
                            swipe: item.swipe,
                            shortcut: item.shortcut,
                        },
                    );
                }
                self.test_id = outer;
            }
            Overlay { body, layer, .. } => {
                self.view(body);
                if let Some(layer) = layer {
                    self.child(layer);
                }
            }
            ZStack { children, .. } if children.len() == 1 => self.view(&children[0]),
            #[cfg(feature = "extended-ui")]
            FormSection(group) => {
                if let Some((label, on)) = &group.header_action {
                    self.tap(label, on);
                }
                for child in &group.children {
                    self.child(child);
                }
            }
            #[cfg(feature = "extended-ui")]
            BottomToolbar(bar) => {
                for child in bar.leading.iter().chain(&bar.center).chain(&bar.trailing) {
                    self.child(child);
                }
            }
            #[cfg(feature = "extended-ui")]
            AccessoryBar(bar) => {
                use crate::accessory::AccessoryLayout;
                let mut options = None;
                let mut replace = None;
                let valid_labels = match &bar.layout {
                    AccessoryLayout::Toolbar { label } => !label.trim().is_empty(),
                    AccessoryLayout::Search { search } | AccessoryLayout::Url { search } => {
                        !search.label.trim().is_empty()
                    }
                    AccessoryLayout::Find {
                        search,
                        options,
                        replacement,
                        ..
                    } => {
                        !search.label.trim().is_empty()
                            && replacement
                                .as_deref()
                                .is_none_or(|(field, _)| !field.label.trim().is_empty())
                            && options
                                .as_ref()
                                .is_none_or(|(label, _)| !label.trim().is_empty())
                    }
                    AccessoryLayout::Form { previous, next, .. } => {
                        !previous.trim().is_empty() && !next.trim().is_empty()
                    }
                };
                if !valid_labels {
                    self.error = Some("An accessory requires an accessible name".into());
                    return;
                }
                match &bar.layout {
                    AccessoryLayout::Search { search } | AccessoryLayout::Url { search } => {
                        self.search(search)
                    }
                    AccessoryLayout::Find {
                        search,
                        options: choices,
                        replacement,
                        ..
                    } => {
                        options = choices.as_ref().map(|(_, items)| items);
                        let next = bar.items.get(1).filter(|item| !item.disabled);
                        self.search_with_submit(search, next.map(|item| &item.on));
                        if let Some((field, command)) = replacement.as_deref() {
                            self.search_with_submit(
                                field,
                                (!command.disabled).then_some(&command.on),
                            );
                            replace = Some(command);
                        }
                    }
                    _ => {}
                }
                let outer = self.test_id.take();
                let mut ids = HashSet::new();
                for item in bar
                    .items
                    .iter()
                    .chain(options.into_iter().flatten())
                    .chain(replace)
                {
                    self.action(
                        Some(&mut ids),
                        &item.label,
                        &item.on,
                        item.selected,
                        item.disabled,
                        ActionInfo {
                            id: &item.id,
                            destructive: item.destructive,
                            placement: None,
                            swipe: None,
                            shortcut: item.shortcut,
                        },
                    );
                }
                self.test_id = outer;
            }
            #[cfg(feature = "extended-ui")]
            IndexedList { body, .. } => self.child(body),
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
                    self.child(child);
                }
            }
            Button { text, on } | NavigationLink { text, on, .. } => self.tap(text, on),
            #[cfg(feature = "extended-ui")]
            ContentButton { content, on, .. } => {
                self.candidate(&content.label, Binding::Tap(on, content.selected), false);
            }
            #[cfg(feature = "extended-ui")]
            RichText { runs, trailing } => {
                for run in runs {
                    if let Some(on) = &run.on {
                        self.tap(
                            if run.label.is_empty() {
                                &run.text
                            } else {
                                &run.label
                            },
                            on,
                        );
                    }
                }
                if let Some(end) = trailing {
                    self.child(end);
                }
            }
            ToggleButton { text, on, pressed } => {
                self.candidate(text, Binding::Tap(on, Some(*pressed)), false);
            }
            #[cfg(feature = "extended-ui")]
            IconButton {
                label, on, pressed, ..
            } => {
                self.candidate(label, Binding::Tap(on, *pressed), false);
            }
            #[cfg(feature = "extended-ui")]
            DatePicker {
                label,
                on,
                mode,
                value,
                min,
                max,
            } => {
                self.candidate(
                    label,
                    Binding::Date {
                        on,
                        value,
                        mode: *mode,
                        min: min.as_deref(),
                        max: max.as_deref(),
                    },
                    false,
                );
            }
            #[cfg(feature = "extended-ui")]
            Calendar(cal) => {
                self.candidate(
                    &cal.label,
                    Binding::Date {
                        on: &cal.on,
                        value: &cal.value,
                        mode: crate::DateMode::Date,
                        min: cal.min.as_deref(),
                        max: cal.max.as_deref(),
                    },
                    false,
                );
                if let Some((label, value, on)) = &cal.time {
                    let outer = self.test_id.take();
                    self.candidate(
                        label,
                        Binding::Date {
                            on,
                            value,
                            mode: crate::DateMode::Time,
                            min: None,
                            max: None,
                        },
                        false,
                    );
                    self.test_id = outer;
                }
            }
            #[cfg(feature = "extended-ui")]
            ColorPanel(panel) => {
                self.candidate(
                    &panel.label,
                    Binding::Color(&panel.on, Some(panel.value)),
                    false,
                );
                let outer = self.test_id.take();
                if let Some((label, value, on)) = &panel.opacity {
                    let (range, value) = ControlRange::project(0, 100, 1, i32::from(*value));
                    self.candidate(
                        label,
                        Binding::Number {
                            kind: Kind::Slider,
                            on,
                            range,
                            value,
                        },
                        false,
                    );
                }
                if let Some((label, on)) = &panel.save {
                    self.tap(label, on)
                }
                self.test_id = outer;
            }
            #[cfg(feature = "extended-ui")]
            ColorPicker { label, value, on } => {
                self.candidate(label, Binding::Color(on, Some(*value)), false)
            }
            #[cfg(feature = "extended-ui")]
            ColorWell { label, value, on } => {
                self.candidate(label, Binding::Color(on, *value), false)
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
            } => self.field(label, on, submit.as_ref()),
            SearchField(search) => self.search(search),
            PageSearch { search, body } => {
                self.view(search);
                self.view(body);
            }
            TextEditor { label, on, .. } => self.field(label, on, None),
            #[cfg(feature = "extended-ui")]
            GrowingEditor(editor) => self.field(&editor.label, &editor.on, editor.submit.as_ref()),
            #[cfg(feature = "extended-ui")]
            PageControl {
                label,
                value,
                pages,
                on,
            } => {
                if *pages > 0 {
                    let (range, value) =
                        ControlRange::project(0, i32::from(*pages - 1), 1, i32::from(*value));
                    self.candidate(
                        label,
                        Binding::Number {
                            kind: Kind::Slider,
                            on,
                            range,
                            value,
                        },
                        *pages == 1,
                    );
                }
            }
            Slider {
                label,
                on,
                value,
                min,
                max,
                step,
                ..
            }
            | Stepper {
                label,
                on,
                value,
                min,
                max,
                step,
            } => {
                let kind = if matches!(view, Slider { .. }) {
                    Kind::Slider
                } else {
                    Kind::Stepper
                };
                let (range, value) = ControlRange::project(*min, *max, *step, *value);
                self.candidate(
                    label,
                    Binding::Number {
                        kind,
                        on,
                        range,
                        value,
                    },
                    range.min == range.max,
                );
            }
            Toggle { label, on, checked } | Switch { label, on, checked } => {
                self.candidate(label, Binding::Check(on, Some(*checked)), false)
            }
            #[cfg(feature = "extended-ui")]
            ActionRow { label, on, .. } => self.tap(&label.title, on),
            #[cfg(feature = "extended-ui")]
            SwitchRow { label, checked, on } => {
                self.candidate(&label.title, Binding::Check(on, Some(*checked)), false)
            }
            #[cfg(feature = "extended-ui")]
            CheckRow { label, state, on } => {
                self.candidate(&label.title, Binding::Check(on, state.as_bool()), false)
            }
            #[cfg(feature = "extended-ui")]
            FormField(field) => self.form_field(field),
            #[cfg(feature = "extended-ui")]
            Destination { title, on, .. } => self.tap(title, on),
            #[cfg(feature = "extended-ui")]
            SidebarRow(row) => {
                self.tap(&row.label.title, &row.on);
                if let Some((label, expanded, on)) = &row.disclosure {
                    self.candidate(label, Binding::Check(on, Some(*expanded)), false);
                }
            }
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
                ..
            } => {
                self.candidate(label, Binding::Check(on, Some(*expanded)), false);
                if *expanded {
                    for child in children {
                        self.child(child);
                    }
                }
            }
            #[cfg(feature = "extended-ui")]
            FilterChips { items, .. } => {
                let outer = self.test_id.take();
                for item in items {
                    self.candidate(
                        &item.label,
                        Binding::Check(&item.on, Some(item.selected)),
                        item.disabled,
                    );
                }
                self.test_id = outer;
            }
            _ => {}
        }
    }
}
