#[cfg(feature = "stack")]
use crate::ToolbarItem;
use crate::view::RowTuple;
use crate::{Page, Search, UiEvent, View};

#[cfg(feature = "extended-ui")]
impl<M> crate::MenuAction<M> {
    fn map_with<N>(self, f: &mut impl FnMut(M) -> N) -> crate::MenuAction<N> {
        crate::MenuAction {
            menu_style: self.menu_style,
            id: self.id,
            shortcut: self.shortcut,
            label: self.label,
            on: f(self.on),
            symbol: self.symbol,
            selected: self.selected,
            disabled: self.disabled,
            destructive: self.destructive,
        }
    }
}

impl<M> Search<M> {
    fn map_with<N>(self, f: &mut impl FnMut(M) -> N) -> Search<N> {
        Search {
            label: self.label,
            value: self.value,
            toolbar_on_wide: self.toolbar_on_wide,
            on: f(self.on),
            submit: self.submit.map(&mut *f),
            leading_action: self
                .leading_action
                .map(|(label, symbol, on)| (label, symbol, f(on))),
            accessory: self
                .accessory
                .map(|(label, symbol, on)| (label, symbol, f(on))),
        }
    }
}

impl<M> Page<M> {
    /// Lift all actions from a reusable screen, including its overlay, toolbar,
    /// search bindings and appearance hook, into the application's enum.
    pub fn map<N>(self, mut f: impl FnMut(M) -> N) -> Page<N> {
        Page {
            title: self.title,
            #[cfg(feature = "extended-ui")]
            inline_title: self.inline_title,
            #[cfg(feature = "extended-ui")]
            title_display_mode: self.title_display_mode,
            #[cfg(feature = "extended-ui")]
            sidebar_style: self.sidebar_style,
            #[cfg(feature = "extended-ui")]
            background: self.background,
            #[cfg(feature = "extended-ui")]
            top_edge: self.top_edge,
            #[cfg(feature = "extended-ui")]
            bottom_edge: self.bottom_edge,
            #[cfg(feature = "extended-ui")]
            subtitle: self.subtitle,
            body: self.body.map_with(&mut f),
            overlay: self.overlay.map(|view| Box::new(view.map_with(&mut f))),
            #[cfg(feature = "extended-ui")]
            bottom_bar: self.bottom_bar.map(|view| Box::new(view.map_with(&mut f))),
            #[cfg(feature = "extended-ui")]
            keyboard_bar: self
                .keyboard_bar
                .map(|view| Box::new(view.map_with(&mut f))),
            #[cfg(feature = "stack")]
            toolbar: self
                .toolbar
                .into_iter()
                .map(|t| ToolbarItem {
                    #[cfg(feature = "extended-ui")]
                    id: t.id,
                    #[cfg(feature = "extended-ui")]
                    shortcut: t.shortcut,
                    #[cfg(feature = "extended-ui")]
                    selected: t.selected,
                    label: t.label,
                    symbol: t.symbol,
                    placement: t.placement,
                    on: f(t.on),
                    group: t.group,
                    priority: t.priority,
                    disabled: t.disabled,
                    collapsed_only: t.collapsed_only,
                    menu_only: t.menu_only,
                    #[cfg(feature = "extended-ui")]
                    editor_command: t.editor_command,
                    when_editing: t.when_editing,
                    destructive: t.destructive,
                })
                .collect(),
            search: self.search.map(|search| Box::new(search.map_with(&mut f))),
            on_appear: self.on_appear.map(|m| Box::new(f(*m))),
        }
    }
}

impl<M> UiEvent<M> {
    /// Route an event back to a child without decoding its field or toggle
    /// again. Return None for actions owned by another part of the parent.
    pub fn filter_map<N>(self, extract: impl FnOnce(M) -> Option<N>) -> Option<UiEvent<N>> {
        Some(match self {
            UiEvent::Action(action) => UiEvent::Action(extract(action)?),
            UiEvent::Input(action, text) => UiEvent::Input(extract(action)?, text),
            UiEvent::Toggle(action, value) => UiEvent::Toggle(extract(action)?, value),
        })
    }
}

impl<M> View<M> {
    /// Embed a component that has its own action enum in a parent model.
    /// Map inside the tracked builder if the mapping captures changing data.
    pub fn map<N>(self, mut convert: impl FnMut(M) -> N) -> View<N> {
        self.map_with(&mut convert)
    }

    fn map_with<N, F: FnMut(M) -> N>(self, f: &mut F) -> View<N> {
        use View::*;
        let children_of =
            |items: Vec<Self>, f: &mut F| items.into_iter().map(|v| v.map_with(f)).collect();
        match self {
            Column { children } => Column {
                children: children_of(children, f),
            },
            Row { children } => Row {
                children: children_of(children, f),
            },
            #[cfg(feature = "extended-ui")]
            BottomToolbar(bar) => BottomToolbar(Box::new(crate::BottomToolbar {
                label: bar.label,
                leading: children_of(bar.leading, f),
                center: children_of(bar.center, f),
                trailing: children_of(bar.trailing, f),
            })),
            #[cfg(feature = "extended-ui")]
            AccessoryBar(bar) => {
                use crate::accessory::AccessoryLayout::*;
                AccessoryBar(Box::new(crate::AccessoryBar {
                    layout: match bar.layout {
                        Toolbar { label } => Toolbar { label },
                        Search { search } => Search {
                            search: search.map_with(f),
                        },
                        Url { search } => Url {
                            search: search.map_with(f),
                        },
                        Find {
                            search,
                            status,
                            options,
                            replacement,
                        } => Find {
                            search: search.map_with(f),
                            status,
                            replacement: replacement.map(|pair| {
                                let (field, action) = *pair;
                                Box::new((field.map_with(f), action.map(&mut *f)))
                            }),
                            options: options.map(|(label, choices)| {
                                (
                                    label,
                                    choices.into_iter().map(|item| item.map(&mut *f)).collect(),
                                )
                            }),
                        },
                        Form {
                            title,
                            previous,
                            next,
                        } => Form {
                            title,
                            previous,
                            next,
                        },
                    },
                    items: bar
                        .items
                        .into_iter()
                        .map(|item| item.map(&mut *f))
                        .collect(),
                }))
            }
            Card { children } => Card {
                children: children_of(children, f),
            },
            AdaptiveStack {
                breakpoint,
                children,
            } => AdaptiveStack {
                breakpoint,
                children: children_of(children, f),
            },
            Divider { axis } => Divider { axis },
            Scroll {
                label,
                axis,
                children,
            } => Scroll {
                label,
                axis,
                children: children_of(children, f),
            },
            ZStack { anchor, children } => ZStack {
                anchor,
                children: children_of(children, f),
            },
            Overlay {
                anchor,
                body,
                layer,
            } => Overlay {
                anchor,
                body: Box::new(body.map_with(f)),
                layer: layer.map(|item| Box::new(item.map_with(f))),
            },
            Grid {
                min_cell_width,
                children,
            } => Grid {
                min_cell_width,
                children: children_of(children, f),
            },
            Spacer => Spacer,
            Padding { insets, body } => Padding {
                insets,
                body: Box::new(body.map_with(f)),
            },
            List { children } => List {
                children: children_of(children, f),
            },
            #[cfg(feature = "extended-ui")]
            IndexedList {
                label,
                entries,
                body,
            } => IndexedList {
                label,
                entries,
                body: Box::new(body.map_with(f)),
            },
            Section { title, children } => Section {
                title,
                children: children_of(children, f),
            },
            #[cfg(feature = "extended-ui")]
            FormSection(group) => FormSection(Box::new(crate::FormSection {
                title: group.title,
                header_style: group.header_style,
                supertitle: group.supertitle,
                subtitle: group.subtitle,
                header_action: group.header_action.map(|(label, on)| (label, f(on))),
                footer: group.footer,
                row_height: group.row_height,
                children: children_of(group.children, f),
            })),
            LazyList {
                title,
                #[cfg(feature = "extended-ui")]
                scroll_anchor,
                row_height,
                count,
                start,
                focus,
                on,
                children,
            } => LazyList {
                title,
                #[cfg(feature = "extended-ui")]
                scroll_anchor,
                row_height,
                count,
                start,
                focus,
                on: f(on),
                children: children_of(children, f),
            },
            WindowedList {
                title,
                row_height,
                children,
            } => WindowedList {
                title,
                row_height,
                children: children_of(children, f),
            },
            Heading { text } => Heading { text },
            Text { text } => Text { text },
            #[cfg(feature = "extended-ui")]
            RichText { runs, trailing } => RichText {
                runs: runs.into_iter().map(|run| run.map(f)).collect(),
                trailing: trailing.map(|view| Box::new(view.map_with(f))),
            },
            Button { text, on } => Button { text, on: f(on) },
            ToggleButton { text, pressed, on } => ToggleButton {
                text,
                pressed,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            FilterChips { label, items } => FilterChips {
                label,
                items: items
                    .into_iter()
                    .map(|chip| crate::FilterChip {
                        id: chip.id,
                        label: chip.label,
                        selected: chip.selected,
                        on: f(chip.on),
                        disabled: chip.disabled,
                    })
                    .collect(),
            },
            #[cfg(feature = "extended-ui")]
            EmptyState {
                title,
                detail,
                symbol,
                action,
            } => EmptyState {
                title,
                detail,
                symbol,
                action: action.map(|(label, on)| (label, f(on))),
            },
            #[cfg(feature = "extended-ui")]
            Notice {
                text,
                symbol,
                action,
            } => Notice {
                text,
                symbol,
                action: action.map(|(label, on)| (label, f(on))),
            },
            NavigationLink { text, selected, on } => NavigationLink {
                text,
                selected,
                on: f(on),
            },
            SearchField(search) => SearchField(Box::new(search.map_with(f))),
            PageSearch { search, body } => PageSearch {
                search: Box::new(search.map_with(f)),
                body: Box::new(body.map_with(f)),
            },
            Field {
                label,
                value,
                on,
                submit,
            } => Field {
                label,
                value,
                on: f(on),
                submit: submit.map(f),
            },
            #[cfg(feature = "extended-ui")]
            FormField(field) => field.map(f).into(),
            #[cfg(feature = "extended-ui")]
            GrowingEditor(field) => field.map(f).into(),
            #[cfg(feature = "extended-ui")]
            InfoRow(label) => InfoRow(label),
            #[cfg(feature = "extended-ui")]
            ContentButton { content, row, on } => ContentButton {
                content: Box::new(crate::ControlLabel {
                    label: content.label,
                    body: content.body.map_with(f),
                    leading: content.leading.map(|v| Box::new(v.map_with(f))),
                    trailing: content.trailing.map(|v| Box::new(v.map_with(f))),
                    selected: content.selected,
                }),
                row,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            ActionRow {
                label,
                navigation,
                on,
            } => ActionRow {
                label,
                navigation,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            SwitchRow { label, checked, on } => SwitchRow {
                label,
                checked,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            CheckRow { label, state, on } => CheckRow {
                label,
                state,
                on: f(on),
            },
            TextEditor { label, value, on } => TextEditor {
                label,
                value,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            DocumentEditor {
                collection,
                label,
                blocks,
                autofocus,
                read_only,
                on,
            } => DocumentEditor {
                collection,
                label,
                blocks,
                autofocus,
                read_only,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            ColorPanel(panel) => ColorPanel(Box::new(panel.map(f))),
            #[cfg(feature = "extended-ui")]
            ColorPicker { label, value, on } => ColorPicker {
                label,
                value,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            ColorWell { label, value, on } => ColorWell {
                label,
                value,
                on: f(on),
            },
            Picker {
                label,
                value,
                options,
                on,
            } => Picker {
                label,
                value,
                options,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            PageControl {
                label,
                value,
                pages,
                on,
            } => PageControl {
                label,
                value,
                pages,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            Segmented {
                label,
                value,
                options,
                on,
            } => Segmented {
                label,
                value,
                options,
                on: f(on),
            },
            Toggle { label, checked, on } => Toggle {
                label,
                checked,
                on: f(on),
            },
            Switch { label, checked, on } => Switch {
                label,
                checked,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            RadioGroup {
                label,
                value,
                options,
                on,
            } => RadioGroup {
                label,
                value,
                options,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            Icon { symbol } => Icon { symbol },
            #[cfg(feature = "extended-ui")]
            IconButton {
                label,
                symbol,
                pressed,
                on,
            } => IconButton {
                label,
                symbol,
                pressed,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            Label { text, symbol } => Label { text, symbol },
            #[cfg(feature = "extended-ui")]
            Badge { text } => Badge { text },
            #[cfg(feature = "extended-ui")]
            ActivityIndicator { label } => ActivityIndicator { label },
            #[cfg(feature = "extended-ui")]
            Calendar(cal) => Calendar(Box::new(cal.map(f))),
            #[cfg(feature = "extended-ui")]
            DatePicker {
                label,
                value,
                mode,
                min,
                max,
                on,
            } => DatePicker {
                label,
                value,
                mode,
                min,
                max,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            Menu { label, items } => Menu {
                label,
                items: items.into_iter().map(|item| item.map_with(f)).collect(),
            },
            #[cfg(feature = "extended-ui")]
            EditMenu { label, items } => EditMenu {
                label,
                items: items.into_iter().map(|item| item.map_with(f)).collect(),
            },
            #[cfg(feature = "extended-ui")]
            ActionButton { item } => ActionButton {
                item: Box::new(item.map(f)),
            },
            #[cfg(feature = "extended-ui")]
            QuickAction { item } => QuickAction {
                item: Box::new(item.map(f)),
            },
            #[cfg(feature = "extended-ui")]
            Snackbar { message, item } => Snackbar {
                message,
                item: Box::new(item.map(f)),
            },
            #[cfg(feature = "extended-ui")]
            Refreshable {
                refreshing,
                item,
                body,
            } => Refreshable {
                refreshing,
                item: Box::new(item.map(&mut *f)),
                body: Box::new(body.map_with(f)),
            },
            #[cfg(feature = "extended-ui")]
            Actions {
                label,
                items,
                panel,
                body,
            } => Actions {
                label,
                items: items.into_iter().map(|item| item.map(&mut *f)).collect(),
                panel: panel.map(|slots| {
                    Box::new(crate::MenuPanel {
                        alignment: slots.alignment,
                        preview: slots.preview.map(|view| view.map_with(f)),
                        accessory: slots.accessory.map(|view| view.map_with(f)),
                    })
                }),
                body: Box::new(body.map_with(f)),
            },
            Labeled { label, value } => Labeled { label, value },
            #[cfg(any(feature = "extended-ui", feature = "stack-images"))]
            Image {
                source,
                alt,
                height,
                fit,
            } => Image {
                source,
                alt,
                height,
                fit,
            },
            #[cfg(feature = "extended-ui")]
            Avatar { name, size, source } => Avatar { name, size, source },
            #[cfg(feature = "extended-ui")]
            Glass { material, body } => Glass {
                material,
                body: Box::new(body.map_with(f)),
            },
            #[cfg(feature = "extended-ui")]
            MeshGradient {
                height,
                colors,
                animated,
            } => MeshGradient {
                height,
                colors,
                animated,
            },
            Progress {
                label,
                value,
                total,
            } => Progress {
                label,
                value,
                total,
            },
            Stepper {
                label,
                value,
                min,
                max,
                step,
                on,
            } => Stepper {
                label,
                value,
                min,
                max,
                step,
                on: f(on),
            },
            Slider {
                label,
                value,
                min,
                max,
                step,
                symbols,
                ticks,
                on,
            } => Slider {
                label,
                value,
                min,
                max,
                step,
                symbols,
                ticks,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            CopyableText { text, copy } => CopyableText { text, copy },
            #[cfg(feature = "extended-ui")]
            Code { text, copy } => Code { text, copy },
            #[cfg(feature = "extended-ui")]
            Destination {
                selected,
                title,
                detail,
                symbol,
                on,
            } => Destination {
                selected,
                title,
                detail,
                symbol,
                on: f(on),
            },
            #[cfg(feature = "extended-ui")]
            SidebarRow(row) => SidebarRow(Box::new(crate::SidebarRow {
                label: row.label,
                on: f(row.on),
                selected: row.selected,
                indent_level: row.indent_level,
                disclosure: row.disclosure.map(|(name, open, msg)| (name, open, f(msg))),
            })),
            #[cfg(feature = "extended-ui")]
            Disclosure {
                label,
                sidebar_detail,
                expanded,
                on,
                children,
            } => Disclosure {
                label,
                sidebar_detail,
                expanded,
                on: f(on),
                children: children_of(children, f),
            },
            #[cfg(feature = "extended-ui")]
            Transition {
                effect,
                value,
                body,
            } => Transition {
                effect,
                value,
                body: Box::new(body.map_with(f)),
            },
            Styled { style, body } => Styled {
                style,
                body: Box::new(body.map_with(f)),
            },
            Keyed { key, body } => Keyed {
                key,
                body: Box::new(body.map_with(f)),
            },
            PlainRow(row) => PlainRow(match row {
                RowTuple::Text(key, text) => RowTuple::Text(key, text),
                RowTuple::Button(key, text, on) => RowTuple::Button(key, text, f(on)),
                RowTuple::Toggle(key, text, on, pressed) => {
                    RowTuple::Toggle(key, text, f(on), pressed)
                }
            }),
            RowChanges { changes } => RowChanges {
                changes: changes
                    .into_iter()
                    .map(|(index, row)| (index, row.map_with(f)))
                    .collect(),
            },
            Retained {
                name,
                version,
                body,
            } => {
                crate::state::root::mapped(&name);
                Retained {
                    name,
                    version,
                    body: body.map(|v| Box::new(v.map_with(f))),
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    #[cfg(feature = "extended-ui")]
    use crate::Transition;
    use crate::{Page, Scene, Search, View as V};
    use serde_json::json;

    #[test]
    fn focus_requests_do_not_replace_identity_or_test_hooks() {
        let field = V::field("Name", "", "edit")
            .key("recipient")
            .request_focus(1)
            .test_id("name")
            .request_focus(3);
        let mapped = serde_json::to_value(field.map(|event| (1, event))).unwrap();
        assert_eq!(mapped["key"], "recipient");
        assert_eq!(
            mapped["body"]["style"],
            json!({"testId":"name","requestFocus":"3"})
        );
        let cleared = V::field("Name", "", "edit")
            .request_focus(9)
            .request_focus(" ");
        assert!(
            serde_json::to_value(cleared).unwrap()["style"]
                .get("requestFocus")
                .is_none()
        );
    }

    #[test]
    fn steps_survive_decoration_and_mapping_and_default_to_the_original_wire() {
        let controls = V::row([
            V::slider("Volume", 4, -2..=10, "volume")
                .padding(4)
                .step(3)
                .step(5),
            V::stepper("Amount", 8, 1..=10, "amount").step(3),
            V::slider("Unit", 4, 0..=8, "unit").step(5).step(0),
        ]);
        let wire = serde_json::to_value(controls.map(|action| (1, action))).unwrap();
        let items = &wire["children"];
        assert_eq!(items[0]["body"]["step"], 5);
        assert_eq!(items[0]["body"]["value"], 4);
        assert_eq!(items[1]["step"], 3);
        assert_eq!(items[1]["on"], json!([1, "amount"]));
        assert!(items[2].get("step").is_none());
    }

    #[test]
    fn return_targets_the_decorated_field_and_leaves_other_bindings_alone() {
        let view = V::search_field("Filter", "abc", "type")
            .on_submit("old")
            .key("filter")
            .padding(6)
            .overlay(
                crate::Anchor::End,
                V::field("Other", "", "edit").on_submit("other"),
            )
            .on_submit("go");
        let node = serde_json::to_value(view.map(|msg| (42, msg))).unwrap();
        assert_eq!(node["key"], "filter");
        assert_eq!(
            node["body"]["body"]["body"],
            json!({
                "kind":"searchField", "label":"Filter", "value":"abc",
                "on":[42,"type"], "submit":[42,"go"]
            })
        );
        assert_eq!(node["body"]["layer"]["submit"], json!([42, "other"]));

        let group = V::row([V::field("A", "", "a"), V::field("B", "", "b")]).on_submit("ambiguous");
        let group = serde_json::to_value(group).unwrap();
        assert!(group["children"][0]["submit"].is_null());
        assert!(group["children"][1]["submit"].is_null());
    }

    #[test]
    fn page_actions_and_search_are_mapped_in_every_profile() {
        let page = Page::new(
            "Draft",
            V::column([
                V::submit_field("Title", "", "type", "submit").key("field"),
                V::toggle_button("Pin", false, "pin"),
            ]),
        )
        .searchable(
            Search::new("Find", "word", "query")
                .toolbar_on_wide(true)
                .submit("open")
                .leading_action("Folders", crate::Icon::Sidebar, "folders")
                .accessory("Filter", crate::Icon::Filter, "filter"),
        )
        .on_appear("show");
        let first = serde_json::to_value(&page).unwrap();
        assert!(first.get("overlay").is_none());
        assert!(first.get("subtitle").is_none());
        assert!(first.get("titleDisplayMode").is_none());
        assert!(first.get("topEdge").is_none() && first.get("bottomEdge").is_none());
        #[cfg(feature = "extended-ui")]
        let page = page
            .inline_title()
            .title_display_mode(crate::TitleDisplayMode::InlineLeading)
            .scroll_edge_effect(crate::ScrollEdge::Both, crate::ScrollEdgeEffect::Soft(36))
            .scroll_edge_effect(crate::ScrollEdge::Bottom, crate::ScrollEdgeEffect::Hard(18))
            .subtitle("Private")
            .bottom_bar(
                crate::BottomToolbar::new("Tools")
                    .leading(V::icon_button("Back", crate::Icon::Back, "back"))
                    .center(Search::new("Query", "", "find"))
                    .trailing(V::icon_button("Close", crate::Icon::Close, "close")),
            );
        let page = page
            .overlay(V::button("Undo", "discard"))
            .overlay(V::button("Undo", "undo"));
        let scene = Scene::from(page.map(|action| (42, action))).theme("hig");
        let frame = serde_json::to_value(scene).unwrap();
        let screen = &frame["base"];
        assert_eq!(screen["kind"], "page");
        #[cfg(feature = "extended-ui")]
        {
            assert_eq!(screen["titleDisplayMode"], "inlineLeading");
            assert_eq!(screen["topEdge"], json!({"style":"soft","height":36}));
            assert_eq!(screen["bottomEdge"], json!({"style":"hard","height":18}));
            assert_eq!(screen["subtitle"], "Private");
            assert!(screen.get("inlineTitle").is_none());
            let tools = &screen["bottomBar"];
            assert_eq!(tools["kind"], "bottomToolbar");
            assert_eq!(tools["leading"][0]["on"], json!([42, "back"]));
            assert_eq!(tools["center"][0]["on"], json!([42, "find"]));
            assert_eq!(tools["trailing"][0]["on"], json!([42, "close"]));
        }
        assert_eq!(screen.get("toolbar").is_some(), cfg!(feature = "stack"));
        assert_eq!(screen["overlay"]["on"], json!([42, "undo"]));
        assert_eq!(screen["onAppear"], json!([42, "show"]));
        assert_eq!(screen["search"]["on"], json!([42, "query"]));
        assert_eq!(screen["search"]["toolbarOnWide"], true);
        let ordinary = serde_json::to_value(Search::new("Find", "", 0)).unwrap();
        assert!(ordinary.get("toolbarOnWide").is_none());
        assert!(ordinary.get("leadingAction").is_none());
        assert_eq!(screen["search"]["submit"], json!([42, "open"]));
        assert_eq!(
            screen["search"]["leadingAction"],
            json!(["Folders", {"icon":"sidebar"}, [42, "folders"]])
        );
        assert_eq!(
            screen["search"]["accessory"],
            json!(["Filter", {"icon":"filter"}, [42, "filter"]])
        );
        let rows = &screen["body"]["children"];
        assert_eq!(rows[0]["body"]["submit"], json!([42, "submit"]));
        assert_eq!(rows[1]["on"], json!([42, "pin"]));
    }

    #[cfg(feature = "extended-ui")]
    #[test]
    fn form_fields_map_both_bindings_and_preserve_string_values() {
        use crate::{FieldPurpose, FormField};
        let plain: V<_> = FormField::new("Name", "", "type").into();
        assert_eq!(
            serde_json::to_value(plain).unwrap(),
            json!({"kind":"formField","label":"Name","value":"","on":"type","purpose":"text"})
        );
        let field: V<_> = FormField::new("Code", "007", "type")
            .purpose(FieldPurpose::OneTimeCode)
            .placeholder("000")
            .clear_button("Clear code")
            .hint("From your email")
            .required(true)
            .max_length(6)
            .read_only(true)
            .submit_label(crate::SubmitLabel::Go)
            .autocorrect(false)
            .capitalization(crate::TextCapitalization::None)
            .error("Expired")
            .disabled(true)
            .submit("verify")
            .into();
        assert_eq!(
            serde_json::to_value(field.map(|msg| (42, msg))).unwrap(),
            json!({
                "kind": "formField", "label": "Code", "value": "007",
                "on": [42, "type"], "submit": [42, "verify"], "purpose": "oneTimeCode",
                "placeholder": "000", "clearButton": "Clear code", "hint": "From your email", "error": "Expired",
                "maxLength": 6, "readOnly": true, "submitLabel": "go",
                "autocorrect": false, "capitalization": "none",
                "required": true, "disabled": true
            })
        );
    }

    #[cfg(feature = "extended-ui")]
    #[test]
    fn page_control_clamps_indexes_and_maps_input() {
        for (pages, value) in [(0, 0), (1, 0), (7, 6), (99, 8)] {
            let view: V<_> = V::page_control("Steps", 8, pages, "go").map(|m| ("deck", m));
            assert_eq!(
                serde_json::to_value(view).unwrap(),
                json!({
                    "kind": "pageControl", "label": "Steps", "pages": pages,
                    "value": value, "on": ["deck","go"]
                })
            );
        }
    }

    #[cfg(feature = "extended-ui")]
    #[test]
    fn composing_preserves_structure_and_maps_every_action() {
        let child = V::disclosure(
            "More",
            true,
            "open",
            [
                V::submit_field("Name", "", "type", "submit").key("field"),
                V::stepper("Count", -10, 0..=3, "set"),
                V::slider("Count", 20, 0..=3, "set"),
                V::segmented("Size", "s", [("s", "Small"), ("l", "Large")], "choose"),
                V::progress("Result", 10, 3),
                V::toggle_button("Pin", false, "pin"),
            ],
        )
        .transition(Transition::Slide, 7);
        let view = serde_json::to_value(child.map(|e| (42, e))).unwrap();
        assert_eq!(view["effect"], "slide");
        assert_eq!(view["body"]["on"], json!([42, "open"]));
        let children = &view["body"]["children"];
        assert_eq!(children[0]["key"], "field");
        assert_eq!(children[0]["body"]["on"], json!([42, "type"]));
        assert_eq!(children[0]["body"]["submit"], json!([42, "submit"]));
        assert_eq!(children[1]["value"], 0);
        assert_eq!(children[2]["value"], 3);
        assert_eq!(children[3]["on"], json!([42, "choose"]));
        assert_eq!(children[4]["value"], 3);
        assert_eq!(
            children[5],
            json!({"kind": "button", "text": "Pin", "pressed": false, "on": [42, "pin"]})
        );
    }
}
