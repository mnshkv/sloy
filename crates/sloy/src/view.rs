use crate::App;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::ops::RangeInclusive;

wire_enum! {
    /// How to reveal updated content. The browser handles duration, interruption
    /// and the system motion preference, independent of Rust's update loop.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Transition {
        Fade,
        Slide,
        Scale,
    }
}

wire_enum! {
    /// How a picture uses the frame reserved while it loads.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum ImageFit {
        Cover,
        Contain,
    }
}

/// Form input is data from the host. The action identifies which binding to write.
#[derive(Deserialize, Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum UiEvent<A> {
    Action(A),
    Input(A, String),
    Toggle(A, bool),
}

/// An alternative to implementing `App` by hand. The scene is a pure projection
/// of the state *after* the event. No HTML, viewport sizes or JS APIs in Rust.
pub trait UiApp: Default {
    type Action: DeserializeOwned + Serialize;

    /// Skip body when its dependencies are unchanged. Opt in only when
    /// every variable input, including navigation and actions, uses State
    /// or is paired with a tracked revision invalidated after each write.
    /// Requires a reactive export and a host that acknowledges scene roots.
    const TRACK_VIEW: bool = false;

    /// Read derived metadata in body. Equal results keep the root intact.
    fn select_value<T: Clone + PartialEq + 'static>(&self, read: impl Fn(&Self) -> T + 'static) -> T
    where
        Self: 'static,
    {
        crate::state::root::select_value::<Self, Self::Action, T>(self, read)
    }

    /// Redraw this part of the scene independently of body. The key must
    /// be unique and the function must read the model passed to it.
    fn region(
        &self,
        id: impl ToString,
        draw: impl Fn(&Self) -> View<Self::Action> + 'static,
    ) -> View<Self::Action>
    where
        Self: 'static,
    {
        crate::state::root::region(self, id.to_string(), draw)
    }

    /// Bind a page's search independently of body. Use once per page, at
    /// the root, with a unique region id. Other hosts use Page::searchable.
    fn search_region(
        &self,
        id: impl ToString,
        page: Page<Self::Action>,
        build: impl Fn(&Self) -> Search<Self::Action> + 'static,
    ) -> Page<Self::Action>
    where
        Self: 'static,
    {
        crate::state::root::search_region(self, id.to_string(), page, build)
    }

    /// Rebuild a region only if the selected result or an input read by
    /// its builder changes. Nested regions depend on their parent.
    fn select_region<T: PartialEq + 'static>(
        &self,
        id: impl ToString,
        read: impl Fn(&Self) -> T + 'static,
        build: impl Fn(&Self, &T) -> View<Self::Action> + 'static,
    ) -> View<Self::Action>
    where
        Self: 'static,
    {
        crate::state::root::select_region(self, id.to_string(), read, build)
    }

    fn handle(&mut self, event: UiEvent<Self::Action>) -> Result<(), String>;
    fn body(&self) -> Scene<Self::Action>;
    /// Optional projection for hosts that acknowledge retained revisions.
    fn body_with(&self, _retained: &crate::Retained) -> Scene<Self::Action> {
        self.body()
    }
}

impl<T: UiApp> App for T {
    type Message = UiEvent<T::Action>;
    type Frame = Scene<T::Action>;

    fn update(&mut self, event: Self::Message) -> Result<Self::Frame, String> {
        self.handle(event)?;
        Ok(self.body())
    }
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum DateMode {
    Date,
    Time,
    DatetimeLocal,
}

/// A command in an anchored menu. Use selected for checkable options.
#[derive(Debug, Serialize)]
pub struct MenuAction<M> {
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "menuStyle", skip_serializing_if = "Option::is_none")]
    pub menu_style: Option<Box<crate::MenuStyle>>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shortcut: Option<crate::Shortcut>,
    pub label: String,
    pub on: M,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbol: Option<crate::Symbol>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub selected: Option<bool>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub disabled: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub destructive: bool,
}
impl<M> MenuAction<M> {
    pub fn new(label: impl Into<String>, on: M) -> Self {
        Self {
            #[cfg(feature = "extended-ui")]
            menu_style: None,
            #[cfg(feature = "extended-ui")]
            id: None,
            #[cfg(feature = "extended-ui")]
            shortcut: None,
            label: label.into(),
            on,
            symbol: None,
            selected: None,
            disabled: false,
            destructive: false,
        }
    }
    /// Add a subtitle, section, control group or submenu to this command.
    #[cfg(feature = "extended-ui")]
    pub fn menu_style(mut self, style: crate::MenuStyle) -> Self {
        self.menu_style = Some(Box::new(style));
        self
    }
    pub fn symbol(mut self, symbol: impl Into<crate::Symbol>) -> Self {
        self.symbol = Some(symbol.into());
        self
    }
    pub fn selected(mut self, selected: bool) -> Self {
        self.selected = Some(selected);
        self
    }
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }
    pub fn destructive(mut self) -> Self {
        self.destructive = true;
        self
    }
}

/// An independent toggle in a filter group. IDs stay stable when the
/// options are translated, sorted or filtered.
#[derive(Debug, Serialize)]
pub struct FilterChip<M> {
    pub id: String,
    pub label: String,
    pub selected: bool,
    pub on: M,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub disabled: bool,
}
impl<M> FilterChip<M> {
    pub fn new(id: impl ToString, label: impl Into<String>, selected: bool, on: M) -> Self {
        Self {
            id: id.to_string(),
            label: label.into(),
            selected,
            on,
            disabled: false,
        }
    }
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }
}

/// Children without a key use structural identity. Give siblings stable,
/// unique keys when they can be added, removed, filtered or reordered.
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum View<M> {
    Column {
        children: Vec<Self>,
    },
    Row {
        children: Vec<Self>,
    },
    #[cfg(feature = "extended-ui")]
    BottomToolbar(Box<BottomToolbar<M>>),
    #[cfg(feature = "extended-ui")]
    AccessoryBar(Box<crate::AccessoryBar<M>>),
    Card {
        children: Vec<Self>,
    },
    AdaptiveStack {
        breakpoint: u16,
        children: Vec<Self>,
    },
    Divider {
        axis: crate::Axis,
    },
    Scroll {
        label: String,
        axis: crate::Axis,
        children: Vec<Self>,
    },
    #[serde(rename = "zStack")]
    ZStack {
        anchor: crate::Anchor,
        children: Vec<Self>,
    },
    Overlay {
        anchor: crate::Anchor,
        body: Box<Self>,
        #[serde(skip_serializing_if = "Option::is_none")]
        layer: Option<Box<Self>>,
    },
    Grid {
        #[serde(rename = "minCellWidth")]
        min_cell_width: u16,
        children: Vec<Self>,
    },
    Spacer,
    Padding {
        insets: crate::Insets,
        body: Box<Self>,
    },
    List {
        children: Vec<Self>,
    },
    #[cfg(feature = "extended-ui")]
    IndexedList {
        label: String,
        entries: Vec<(String, usize)>,
        body: Box<Self>,
    },
    // Older hosts ignore rowHeight and render the entire section.
    #[serde(rename = "section")]
    WindowedList {
        title: String,
        #[serde(flatten)]
        row_height: crate::RowHeight,
        children: Vec<Self>,
    },
    LazyList {
        title: String,
        #[cfg(feature = "extended-ui")]
        #[serde(rename = "scrollAnchor", skip_serializing_if = "Option::is_none")]
        scroll_anchor: Option<Box<crate::ListAnchor>>,
        #[serde(flatten)]
        row_height: crate::RowHeight,
        count: usize,
        start: usize,
        #[serde(skip_serializing_if = "Option::is_none")]
        focus: Option<usize>,
        on: M,
        children: Vec<Self>,
    },
    Section {
        title: String,
        children: Vec<Self>,
    },
    // An older host still presents a complete, usable section.
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "section")]
    FormSection(Box<crate::FormSection<M>>),
    Heading {
        text: String,
    },
    Text {
        text: String,
    },
    #[cfg(feature = "extended-ui")]
    RichText {
        runs: Vec<crate::TextRun<M>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        trailing: Option<Box<Self>>,
    },
    Button {
        text: String,
        on: M,
    },
    // Share the button wire format, including its DOM identity, so older
    // hosts still render a working button and existing Button literals work.
    #[serde(rename = "button")]
    ToggleButton {
        text: String,
        pressed: bool,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    FilterChips {
        label: String,
        items: Vec<FilterChip<M>>,
    },
    #[cfg(feature = "extended-ui")]
    EmptyState {
        title: String,
        detail: String,
        symbol: crate::Symbol,
        #[serde(skip_serializing_if = "Option::is_none")]
        action: Option<(String, M)>,
    },
    #[cfg(feature = "extended-ui")]
    Notice {
        text: String,
        symbol: crate::Symbol,
        #[serde(skip_serializing_if = "Option::is_none")]
        action: Option<(String, M)>,
    },
    NavigationLink {
        text: String,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        selected: bool,
        on: M,
    },
    Field {
        label: String,
        value: String,
        on: M,
        submit: Option<M>,
    },
    SearchField(Box<Search<M>>),
    #[cfg(feature = "extended-ui")]
    FormField(Box<crate::FormField<M>>),
    #[cfg(feature = "extended-ui")]
    InfoRow(Box<crate::RowLabel>),
    #[cfg(feature = "extended-ui")]
    ContentButton {
        #[serde(flatten)]
        content: Box<crate::ControlLabel<M>>,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        row: bool,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    ActionRow {
        #[serde(flatten)]
        label: Box<crate::RowLabel>,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        navigation: bool,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    SwitchRow {
        #[serde(flatten)]
        label: Box<crate::RowLabel>,
        checked: bool,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    CheckRow {
        #[serde(flatten)]
        label: Box<crate::RowLabel>,
        state: crate::CheckState,
        on: M,
    },
    TextEditor {
        label: String,
        value: String,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    GrowingEditor(Box<crate::GrowingEditor<M>>),
    #[cfg(feature = "extended-ui")]
    DocumentEditor {
        collection: String,
        label: String,
        blocks: std::sync::Arc<Vec<crate::Block>>,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        autofocus: bool,
        #[serde(rename = "readOnly", skip_serializing_if = "std::ops::Not::not")]
        read_only: bool,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    ColorPanel(Box<crate::ColorPanel<M>>),
    #[cfg(feature = "extended-ui")]
    ColorPicker {
        label: String,
        value: u32,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    ColorWell {
        label: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        value: Option<u32>,
        on: M,
    },
    Picker {
        label: String,
        value: String,
        options: Vec<(String, String)>,
        on: M,
    },
    Toggle {
        label: String,
        checked: bool,
        on: M,
    },
    Switch {
        label: String,
        checked: bool,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    PageControl {
        label: String,
        value: u16,
        pages: u16,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    Segmented {
        label: String,
        value: String,
        options: Vec<(String, String)>,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    RadioGroup {
        label: String,
        value: String,
        options: Vec<crate::RadioOption>,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    Icon {
        symbol: crate::Symbol,
    },
    #[cfg(feature = "extended-ui")]
    IconButton {
        label: String,
        symbol: crate::Symbol,
        #[serde(skip_serializing_if = "Option::is_none")]
        pressed: Option<bool>,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    Label {
        text: String,
        symbol: crate::Symbol,
    },
    #[cfg(feature = "extended-ui")]
    Badge {
        text: String,
    },
    #[cfg(feature = "extended-ui")]
    ActivityIndicator {
        label: String,
    },
    #[cfg(feature = "extended-ui")]
    Calendar(Box<crate::Calendar<M>>),
    #[cfg(feature = "extended-ui")]
    DatePicker {
        label: String,
        value: String,
        mode: DateMode,
        #[serde(skip_serializing_if = "Option::is_none")]
        min: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        max: Option<String>,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    Menu {
        label: String,
        items: Vec<MenuAction<M>>,
    },
    #[cfg(feature = "extended-ui")]
    EditMenu {
        label: String,
        items: Vec<MenuAction<M>>,
    },
    #[cfg(feature = "extended-ui")]
    ActionButton {
        item: Box<crate::ActionItem<M>>,
    },
    #[cfg(feature = "extended-ui")]
    QuickAction {
        item: Box<crate::ActionItem<M>>,
    },
    #[cfg(feature = "extended-ui")]
    Snackbar {
        message: String,
        item: Box<crate::ActionItem<M>>,
    },
    #[cfg(feature = "extended-ui")]
    Refreshable {
        refreshing: bool,
        item: Box<crate::ActionItem<M>>,
        body: Box<Self>,
    },
    #[cfg(feature = "extended-ui")]
    Actions {
        label: String,
        items: Vec<crate::ActionItem<M>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        panel: Option<Box<crate::MenuPanel<M>>>,
        body: Box<Self>,
    },
    Labeled {
        label: String,
        value: String,
    },
    #[cfg(any(feature = "extended-ui", feature = "stack-images"))]
    Image {
        source: String,
        alt: String,
        height: u16,
        fit: ImageFit,
    },
    #[cfg(feature = "extended-ui")]
    Avatar {
        name: String,
        size: u16,
        #[serde(skip_serializing_if = "Option::is_none")]
        source: Option<String>,
    },
    #[cfg(feature = "extended-ui")]
    Glass {
        #[serde(skip_serializing_if = "Option::is_none")]
        material: Option<crate::Glass>,
        body: Box<Self>,
    },
    #[cfg(feature = "extended-ui")]
    MeshGradient {
        height: u16,
        colors: [u32; 4],
        animated: bool,
    },
    Progress {
        label: String,
        value: u32,
        total: u32,
    },
    Stepper {
        label: String,
        value: i32,
        min: i32,
        max: i32,
        #[serde(skip_serializing_if = "unit_step")]
        step: u32,
        on: M,
    },
    Slider {
        label: String,
        value: i32,
        min: i32,
        max: i32,
        #[serde(skip_serializing_if = "unit_step")]
        step: u32,
        #[serde(skip_serializing_if = "Option::is_none")]
        symbols: Option<Box<[crate::Symbol; 2]>>,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        ticks: bool,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    CopyableText {
        text: String,
        copy: Box<[String; 3]>,
    },
    #[cfg(feature = "extended-ui")]
    Code {
        text: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        copy: Option<Box<[String; 3]>>,
    },
    #[cfg(feature = "extended-ui")]
    Destination {
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        selected: bool,
        title: String,
        detail: String,
        symbol: crate::Symbol,
        on: M,
    },
    #[cfg(feature = "extended-ui")]
    SidebarRow(Box<crate::SidebarRow<M>>),
    #[cfg(feature = "extended-ui")]
    Disclosure {
        label: String,
        #[serde(rename = "sidebarDetail", skip_serializing_if = "Option::is_none")]
        sidebar_detail: Option<String>,
        expanded: bool,
        on: M,
        children: Vec<Self>,
    },
    #[cfg(feature = "extended-ui")]
    Transition {
        effect: Transition,
        value: String,
        body: Box<Self>,
    },
    #[doc(hidden)]
    PageSearch {
        search: Box<Self>,
        body: Box<Self>,
    },
    #[doc(hidden)]
    RowChanges {
        changes: Vec<(usize, Self)>,
    },
    #[doc(hidden)]
    Retained {
        name: String,
        version: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        body: Option<Box<Self>>,
    },
    Styled {
        style: Box<crate::ViewStyle>,
        body: Box<Self>,
    },
    Keyed {
        key: String,
        body: Box<Self>,
    },
    #[doc(hidden)]
    #[serde(untagged)]
    PlainRow(RowTuple<M>),
}

// Only emitted to a host that requested compactRows. Arity distinguishes
// a text row, a button with a null action and an unpressed toggle.
#[doc(hidden)]
#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum RowTuple<M> {
    Text(String, String),
    Button(String, String, M),
    Toggle(String, String, M, bool),
}

impl<M> View<M> {
    pub fn column(children: impl IntoIterator<Item = Self>) -> Self {
        Self::Column {
            children: children.into_iter().collect(),
        }
    }
    pub fn row(children: impl IntoIterator<Item = Self>) -> Self {
        Self::Row {
            children: children.into_iter().collect(),
        }
    }
    pub fn list(children: impl IntoIterator<Item = Self>) -> Self {
        Self::List {
            children: children.into_iter().collect(),
        }
    }
    /// Put an interactive section index beside a list, column, or section.
    /// Each pair is a localized marker and a zero-based **absolute** row
    /// index. For a column of sections the number selects a section. A lazy
    /// list requests the new range even when the target is not mounted.
    ///
    /// ```
    /// use sloy::prelude::*;
    /// let people: View<()> = View::list(["Ada", "Alex", "Bo"].map(View::text))
    ///     .section_index("Names", [("A", 0), ("B", 2)]);
    /// ```
    #[cfg(feature = "extended-ui")]
    pub fn section_index(
        self,
        label: impl Into<String>,
        entries: impl IntoIterator<Item = (impl Into<String>, usize)>,
    ) -> Self {
        Self::IndexedList {
            label: label.into(),
            entries: entries
                .into_iter()
                .map(|(text, row)| (text.into(), row))
                .collect(),
            body: Box::new(self),
        }
    }
    /// Only visible rows and a small overscan are mounted. Pass a fixed
    /// height in pixels or [crate::RowHeight::estimated] for wrapping content.
    /// Keep row data in the model and give moving rows stable keys.
    pub fn windowed_list(
        title: impl Into<String>,
        row_height: impl Into<crate::RowHeight>,
        children: impl IntoIterator<Item = Self>,
    ) -> Self {
        Self::WindowedList {
            title: title.into(),
            row_height: row_height.into(),
            children: children.into_iter().collect(),
        }
    }
    pub fn section(title: impl Into<String>, children: impl IntoIterator<Item = Self>) -> Self {
        Self::Section {
            title: title.into(),
            children: children.into_iter().collect(),
        }
    }
    pub fn text(text: impl Into<String>) -> Self {
        Self::Text { text: text.into() }
    }
    pub fn heading(text: impl Into<String>) -> Self {
        Self::Heading { text: text.into() }
    }
    pub fn button(text: impl Into<String>, on: M) -> Self {
        Self::Button {
            text: text.into(),
            on,
        }
    }
    /// A button with a persistent pressed state. Keep its accessible name
    /// stable and update `pressed` in response to `UiEvent::Action`.
    pub fn toggle_button(text: impl Into<String>, pressed: bool, on: M) -> Self {
        Self::ToggleButton {
            text: text.into(),
            pressed,
            on,
        }
    }
    /// Activate a destination in the app's own path. The current item is
    /// highlighted when the matching detail is visible beside the list.
    pub fn navigation_link(text: impl Into<String>, selected: bool, on: M) -> Self {
        Self::NavigationLink {
            text: text.into(),
            selected,
            on,
        }
    }
    pub fn field(label: impl Into<String>, value: impl Into<String>, on: M) -> Self {
        Self::Field {
            label: label.into(),
            value: value.into(),
            on,
            submit: None,
        }
    }
    /// Inline search with a clear action. For a sticky query associated with
    /// an entire page, use Page::searchable instead.
    pub fn search_field(label: impl Into<String>, value: impl Into<String>, on: M) -> Self {
        Self::SearchField(Box::new(Search::new(label, value, on)))
    }
    /// Replace the Return action of a single-line field, inline search or
    /// FormField or GrowingEditor. Plain text_editor keeps its line breaks.
    pub fn on_submit(mut self, action: M) -> Self {
        match self.control_mut() {
            Some(Self::Field { submit, .. }) => *submit = Some(action),
            Some(Self::SearchField(search)) => search.submit = Some(action),
            #[cfg(feature = "extended-ui")]
            Some(Self::FormField(field)) => field.submit = Some(action),
            #[cfg(feature = "extended-ui")]
            Some(Self::GrowingEditor(editor)) => editor.submit = Some(action),
            _ => {}
        }
        self
    }
    pub fn submit_field(
        label: impl Into<String>,
        value: impl Into<String>,
        on: M,
        submit: M,
    ) -> Self {
        Self::Field {
            label: label.into(),
            value: value.into(),
            on,
            submit: Some(submit),
        }
    }
    pub fn toggle(label: impl Into<String>, checked: bool, on: M) -> Self {
        Self::Toggle {
            label: label.into(),
            checked,
            on,
        }
    }
    /// Multi-line plain text. Return always inserts a line break.
    pub fn text_editor(label: impl Into<String>, value: impl Into<String>, on: M) -> Self {
        Self::TextEditor {
            label: label.into(),
            value: value.into(),
            on,
        }
    }
    /// An adjustable page indicator. Indexes start at zero, as in a
    /// collection. Input carries the new index as a decimal string.
    /// The host hides an empty collection and disables a single page.
    /// The application owns the displayed content and the current index.
    #[cfg(feature = "extended-ui")]
    pub fn page_control(label: impl Into<String>, value: u16, pages: u16, on: M) -> Self {
        Self::PageControl {
            label: label.into(),
            value: value.min(pages.saturating_sub(1)),
            pages,
            on,
        }
    }
    /// The swatch and exact HEX field share one value. UiEvent::Input
    /// delivers a complete lowercase #rrggbb string for either control.
    #[cfg(feature = "extended-ui")]
    pub fn color_picker(label: impl Into<String>, value: u32, on: M) -> Self {
        Self::ColorPicker {
            label: label.into(),
            value: value & 0xffffff,
            on,
        }
    }
    /// A compact, named native color input without the separate hex editor.
    /// Pass None for the unselected state. Input delivers lowercase #rrggbb.
    #[cfg(feature = "extended-ui")]
    pub fn color_well(label: impl Into<String>, value: impl Into<Option<u32>>, on: M) -> Self {
        Self::ColorWell {
            label: label.into(),
            value: value.into().map(|rgb| rgb & 0xffffff),
            on,
        }
    }
    /// Each choice is (stable value, visible label). The selected value is
    /// delivered with UiEvent::Input. Labels may change without changing data.
    pub fn picker<K: Into<String>, L: Into<String>>(
        label: impl Into<String>,
        value: impl Into<String>,
        options: impl IntoIterator<Item = (K, L)>,
        on: M,
    ) -> Self {
        Self::Picker {
            label: label.into(),
            value: value.into(),
            options: options
                .into_iter()
                .map(|(k, v)| (k.into(), v.into()))
                .collect(),
            on,
        }
    }
    /// A setting with on/off semantics. For a checklist use toggle().
    pub fn switch(label: impl Into<String>, checked: bool, on: M) -> Self {
        Self::Switch {
            label: label.into(),
            checked,
            on,
        }
    }
    /// A mutually exclusive set of short choices. Returns the stable value
    /// through UiEvent::Input, just like picker.
    #[cfg(feature = "extended-ui")]
    pub fn segmented<K: Into<String>, L: Into<String>>(
        label: impl Into<String>,
        value: impl Into<String>,
        options: impl IntoIterator<Item = (K, L)>,
        on: M,
    ) -> Self {
        Self::Segmented {
            label: label.into(),
            value: value.into(),
            options: options
                .into_iter()
                .map(|(key, title)| (key.into(), title.into()))
                .collect(),
            on,
        }
    }
    /// A single choice with visible labels and optional descriptions. Returns
    /// the unique option value through UiEvent::Input, like picker.
    ///
    /// ```
    /// use sloy::prelude::*;
    /// let delivery = View::radio_group("Delivery", "pickup", [
    ///     RadioOption::new("pickup", "Pick up").detail("Today"),
    ///     RadioOption::new("mail", "By mail").disabled(true),
    /// ], "delivery");
    /// let size = View::radio_group("Size", "s", [("s", "Small"), ("l", "Large")], "size");
    /// ```
    #[cfg(feature = "extended-ui")]
    pub fn radio_group(
        label: impl Into<String>,
        value: impl Into<String>,
        options: impl IntoIterator<Item = impl Into<crate::RadioOption>>,
        on: M,
    ) -> Self {
        Self::RadioGroup {
            label: label.into(),
            value: value.into(),
            options: options.into_iter().map(Into::into).collect(),
            on,
        }
    }
    /// Decorative icon. Use label or icon_button when the symbol conveys meaning.
    #[cfg(feature = "extended-ui")]
    pub fn icon(symbol: impl Into<crate::Symbol>) -> Self {
        Self::Icon {
            symbol: symbol.into(),
        }
    }
    /// A symbol-only button with a required accessible name.
    #[cfg(feature = "extended-ui")]
    pub fn icon_button(label: impl Into<String>, symbol: impl Into<crate::Symbol>, on: M) -> Self {
        Self::IconButton {
            label: label.into(),
            symbol: symbol.into(),
            pressed: None,
            on,
        }
    }
    /// A symbol-only button with a model-owned pressed state. Keep the label stable.
    #[cfg(feature = "extended-ui")]
    pub fn toggle_icon_button(
        label: impl Into<String>,
        symbol: impl Into<crate::Symbol>,
        pressed: bool,
        on: M,
    ) -> Self {
        Self::IconButton {
            label: label.into(),
            symbol: symbol.into(),
            pressed: Some(pressed),
            on,
        }
    }
    /// Decorative symbol and visible text, read once by screen readers.
    #[cfg(feature = "extended-ui")]
    pub fn label(text: impl Into<String>, symbol: impl Into<crate::Symbol>) -> Self {
        Self::Label {
            text: text.into(),
            symbol: symbol.into(),
        }
    }
    #[cfg(feature = "extended-ui")]
    pub fn badge(value: impl ToString) -> Self {
        Self::Badge {
            text: value.to_string(),
        }
    }
    /// Indeterminate work. Use progress for tasks with a known total.
    #[cfg(feature = "extended-ui")]
    pub fn activity_indicator(label: impl Into<String>) -> Self {
        Self::ActivityIndicator {
            label: label.into(),
        }
    }
    /// Keep local dates as YYYY-MM-DD. No UTC conversion on the bridge.
    #[cfg(feature = "extended-ui")]
    pub fn date_picker(label: impl Into<String>, value: impl Into<String>, on: M) -> Self {
        Self::date_input(DateMode::Date, label, value, on)
    }
    /// Time on a local clock (HH:MM).
    #[cfg(feature = "extended-ui")]
    pub fn time_picker(label: impl Into<String>, value: impl Into<String>, on: M) -> Self {
        Self::date_input(DateMode::Time, label, value, on)
    }
    #[cfg(feature = "extended-ui")]
    pub fn date_input(
        mode: DateMode,
        label: impl Into<String>,
        value: impl Into<String>,
        on: M,
    ) -> Self {
        Self::DatePicker {
            label: label.into(),
            value: value.into(),
            mode,
            min: None,
            max: None,
            on,
        }
    }
    // Decorations preserve the primary control as the modifier target.
    // A frame is a single-child stack. Avoid guessing in a stack of peers.
    pub(crate) fn control_mut(&mut self) -> Option<&mut Self> {
        match self {
            Self::Keyed { body, .. }
            | Self::Styled { body, .. }
            | Self::Padding { body, .. }
            | Self::Overlay { body, .. } => body.control_mut(),
            #[cfg(feature = "extended-ui")]
            Self::Transition { body, .. }
            | Self::Glass { body, .. }
            | Self::Actions { body, .. }
            | Self::Refreshable { body, .. } => body.control_mut(),
            Self::ZStack { children, .. } => match children.as_mut_slice() {
                [base] => base.control_mut(),
                _ => None,
            },
            control => Some(control),
        }
    }

    /// Supply native input limits in the same format as the value.
    #[cfg(feature = "extended-ui")]
    pub fn date_range(mut self, start: impl Into<String>, end: impl Into<String>) -> Self {
        let (min, max) = match self.control_mut() {
            Some(Self::DatePicker { min, max, .. }) => (min, max),
            Some(Self::Calendar(cal)) => (&mut cal.min, &mut cal.max),
            _ => return self,
        };
        *min = Some(start.into());
        *max = Some(end.into());
        self
    }
    /// Multiple independent selections. Each change delivers UiEvent::Toggle.
    #[cfg(feature = "extended-ui")]
    pub fn filter_chips(
        label: impl Into<String>,
        items: impl IntoIterator<Item = FilterChip<M>>,
    ) -> Self {
        Self::FilterChips {
            label: label.into(),
            items: items.into_iter().collect(),
        }
    }
    /// No results, no saved content, or an empty first launch.
    #[cfg(feature = "extended-ui")]
    pub fn empty_state(
        title: impl Into<String>,
        detail: impl Into<String>,
        symbol: impl Into<crate::Symbol>,
        action: Option<(&str, M)>,
    ) -> Self {
        Self::EmptyState {
            title: title.into(),
            detail: detail.into(),
            symbol: symbol.into(),
            action: action.map(|(title, on)| (title.to_owned(), on)),
        }
    }
    /// A persistent inline status, optionally with a recovery action.
    #[cfg(feature = "extended-ui")]
    pub fn notice(
        text: impl Into<String>,
        symbol: impl Into<crate::Symbol>,
        action: Option<(&str, M)>,
    ) -> Self {
        Self::Notice {
            text: text.into(),
            symbol: symbol.into(),
            action: action.map(|(title, on)| (title.to_owned(), on)),
        }
    }
    #[cfg(feature = "extended-ui")]
    pub fn menu(label: impl Into<String>, items: impl IntoIterator<Item = MenuAction<M>>) -> Self {
        Self::Menu {
            label: label.into(),
            items: items.into_iter().collect(),
        }
    }
    pub fn labeled(label: impl Into<String>, value: impl ToString) -> Self {
        Self::Labeled {
            label: label.into(),
            value: value.to_string(),
        }
    }
    /// A lazily loaded image. Empty alt text marks a decorative image.
    /// Use a URL so image bytes never have to cross the Wasm bridge.
    #[cfg(any(feature = "extended-ui", feature = "stack-images"))]
    pub fn image(
        source: impl Into<String>,
        alt: impl Into<String>,
        height: u16,
        fit: ImageFit,
    ) -> Self {
        Self::Image {
            source: source.into(),
            alt: alt.into(),
            height: height.clamp(1, 4096),
            fit,
        }
    }
    /// A circular monogram with a stable accessible name.
    #[cfg(feature = "extended-ui")]
    pub fn avatar(name: impl Into<String>, size: u16) -> Self {
        Self::Avatar {
            name: name.into(),
            size: size.clamp(16, 512),
            source: None,
        }
    }
    /// Replaces the initials with a photo only after it has loaded.
    #[cfg(feature = "extended-ui")]
    pub fn avatar_image(name: impl Into<String>, source: impl Into<String>, size: u16) -> Self {
        Self::Avatar {
            name: name.into(),
            size: size.clamp(16, 512),
            source: Some(source.into()),
        }
    }
    /// A decorative background with four RGB stops. The optional host shader
    /// can animate it without issuing any per-frame updates to the application.
    #[cfg(feature = "extended-ui")]
    pub fn mesh_gradient(height: u16, colors: [u32; 4], animated: bool) -> Self {
        Self::MeshGradient {
            height: height.clamp(1, 4096),
            colors: colors.map(|color| color & 0xffffff),
            animated,
        }
    }
    /// Pass zero for an indeterminate total.
    pub fn progress(label: impl Into<String>, value: u32, total: u32) -> Self {
        Self::Progress {
            label: label.into(),
            value: value.min(total),
            total,
        }
    }
    /// Bounded integer editor. Both number controls emit a decimal string
    /// through UiEvent::Input. An empty range disables the control.
    pub fn stepper(
        label: impl Into<String>,
        value: i32,
        range: RangeInclusive<i32>,
        on: M,
    ) -> Self {
        let (min, max) = bounds(range);
        Self::Stepper {
            label: label.into(),
            value: value.clamp(min, max),
            min,
            max,
            step: 1,
            on,
        }
    }
    pub fn slider(label: impl Into<String>, value: i32, range: RangeInclusive<i32>, on: M) -> Self {
        let (min, max) = bounds(range);
        Self::Slider {
            label: label.into(),
            value: value.clamp(min, max),
            min,
            max,
            step: 1,
            symbols: None,
            ticks: false,
            on,
        }
    }
    /// Show decorative symbols next to the logical minimum and maximum.
    /// The native range remains the only focusable element.
    pub fn slider_symbols(
        mut self,
        minimum: impl Into<crate::Symbol>,
        maximum: impl Into<crate::Symbol>,
    ) -> Self {
        if let Some(Self::Slider { symbols, .. }) = self.control_mut() {
            *symbols = Some(Box::new([minimum.into(), maximum.into()]));
        }
        self
    }
    /// Show stops for the values reachable by `step`. HIG draws them for
    /// 2 to 21 positions. Dense ranges keep continuous tracks.
    pub fn slider_ticks(mut self, show: bool) -> Self {
        if let Some(Self::Slider { ticks, .. }) = self.control_mut() {
            *ticks = show;
        }
        self
    }
    /// Use integer increments from the lower bound of a slider or stepper.
    /// Zero restores unit steps. Display the closest reachable value, rounding
    /// ties up. Reapplying the modifier always starts from the model value.
    pub fn step(mut self, amount: u32) -> Self {
        if let Some(Self::Stepper { step, .. } | Self::Slider { step, .. }) = self.control_mut() {
            *step = amount.max(1);
        }
        self
    }
    /// A selectable, wrapping message. The copy, success and selection
    /// labels follow the same order as [Self::copyable_code].
    #[cfg(feature = "extended-ui")]
    pub fn copyable_text(text: impl Into<String>, labels: [&str; 3]) -> Self {
        Self::CopyableText {
            text: text.into(),
            copy: Box::new(labels.map(str::to_owned)),
        }
    }

    /// Selectable, preformatted text, always rendered as plain text.
    #[cfg(feature = "extended-ui")]
    pub fn code(text: impl Into<String>) -> Self {
        Self::Code {
            text: text.into(),
            copy: None,
        }
    }

    /// Labels for the copy button, a successful write and manual selection
    /// when this context does not provide clipboard access.
    #[cfg(feature = "extended-ui")]
    pub fn copyable_code(text: impl Into<String>, labels: [&str; 3]) -> Self {
        Self::Code {
            text: text.into(),
            copy: Some(Box::new(labels.map(str::to_owned))),
        }
    }
    /// A two-line navigation row. The symbol is decorative.
    #[cfg(feature = "extended-ui")]
    pub fn destination(
        title: impl Into<String>,
        detail: impl Into<String>,
        symbol: impl Into<crate::Symbol>,
        selected: bool,
        on: M,
    ) -> Self {
        Self::Destination {
            selected,
            title: title.into(),
            detail: detail.into(),
            symbol: symbol.into(),
            on,
        }
    }
    /// Expansion is controlled by the model through UiEvent::Toggle.
    #[cfg(feature = "extended-ui")]
    pub fn disclosure(
        label: impl Into<String>,
        expanded: bool,
        on: M,
        children: impl IntoIterator<Item = Self>,
    ) -> Self {
        Self::Disclosure {
            label: label.into(),
            sidebar_detail: None,
            expanded,
            on,
            children: children.into_iter().collect(),
        }
    }
    /// A collapsible sidebar section with a trailing detail such as a count.
    /// The heading sends `Toggle`. Collapsed descendants are kept inert.
    #[cfg(feature = "extended-ui")]
    pub fn sidebar_section(
        label: impl Into<String>,
        detail: impl ToString,
        expanded: bool,
        on: M,
        children: impl IntoIterator<Item = Self>,
    ) -> Self {
        Self::Disclosure {
            label: label.into(),
            sidebar_detail: Some(detail.to_string()),
            expanded,
            on,
            children: children.into_iter().collect(),
        }
    }
    /// Changing value starts a transition without replacing the content.
    /// An initial mount and changes unrelated to value never animate.
    #[cfg(feature = "extended-ui")]
    pub fn transition(self, effect: Transition, value: impl ToString) -> Self {
        Self::Transition {
            effect,
            value: value.to_string(),
            body: Box::new(self),
        }
    }
    pub fn key(self, key: impl ToString) -> Self {
        self.keyed(key.to_string())
    }

    // Internal modifiers already own the key. Avoid cloning it via ToString.
    pub(crate) fn keyed(self, key: String) -> Self {
        let body = match self {
            Self::Keyed { body, .. } => body,
            other => Box::new(other),
        };
        Self::Keyed { key, body }
    }

    // Share one conversion across column, window and pinned-row builders.
    #[inline(never)]
    pub(crate) fn compact_row(self) -> Self {
        let Self::Keyed { key, body } = self else {
            return self;
        };
        Self::PlainRow(match *body {
            Self::Text { text } => RowTuple::Text(key, text),
            Self::Button { text, on } => RowTuple::Button(key, text, on),
            Self::ToggleButton { text, on, pressed } => RowTuple::Toggle(key, text, on, pressed),
            _ => return Self::Keyed { key, body },
        })
    }
}

fn unit_step(step: &u32) -> bool {
    *step <= 1
}

fn bounds(range: RangeInclusive<i32>) -> (i32, i32) {
    let (min, max) = range.into_inner();
    (min, max.max(min))
}

wire_enum! {
    #[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
    #[serde(rename_all = "camelCase")]
    pub enum Column {
        Sidebar,
        Content,
        Detail,
    }
}

wire_enum! {
    /// The host computes the axis, grouping, spacing and overflow at display time.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Placement {
        Navigation,
        Confirmation,
        Primary,
        Secondary,
        Bottom,
        Compose,
    }
}

/// `label` is required even for a single symbol. It is also used in overflow.
#[derive(Debug, Serialize)]
pub struct ToolbarItem<M> {
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shortcut: Option<crate::Shortcut>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub selected: Option<bool>,
    pub label: String,
    pub symbol: crate::Symbol,
    pub placement: Placement,
    pub on: M,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub priority: Option<i32>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub disabled: bool,
    #[serde(rename = "collapsedOnly", skip_serializing_if = "std::ops::Not::not")]
    pub collapsed_only: bool,
    #[serde(rename = "menuOnly", skip_serializing_if = "std::ops::Not::not")]
    pub menu_only: bool,
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "editorCommand", skip_serializing_if = "Option::is_none")]
    pub editor_command: Option<crate::EditorCommand>,
    #[serde(rename = "whenEditing", skip_serializing_if = "Option::is_none")]
    pub when_editing: Option<bool>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub destructive: bool,
}
impl<M> ToolbarItem<M> {
    /// A localized command such as “Edit”. Horizontal toolbars measure its
    /// text before assigning overflow. The label remains its accessible name.
    pub fn text(placement: Placement, label: impl Into<String>, on: M) -> Self {
        let label = label.into();
        Self::new(placement, label.clone(), label, on)
    }

    pub fn new(
        placement: Placement,
        label: impl Into<String>,
        symbol: impl Into<crate::Symbol>,
        on: M,
    ) -> Self {
        Self {
            #[cfg(feature = "extended-ui")]
            id: None,
            #[cfg(feature = "extended-ui")]
            shortcut: None,
            #[cfg(feature = "extended-ui")]
            selected: None,
            label: label.into(),
            symbol: symbol.into(),
            on,
            placement,
            group: None,
            priority: None,
            disabled: false,
            collapsed_only: false,
            menu_only: false,
            #[cfg(feature = "extended-ui")]
            editor_command: None,
            when_editing: None,
            destructive: false,
        }
    }
    pub fn group(mut self, group: impl Into<String>) -> Self {
        self.group = Some(group.into());
        self
    }
    pub fn priority(mut self, priority: i32) -> Self {
        self.priority = Some(priority);
        self
    }
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }
    /// Run a built-in command against this page's editor. The ordinary
    /// action is the fallback when no editor is mounted.
    #[cfg(feature = "extended-ui")]
    pub fn editor_command(mut self, command: crate::EditorCommand) -> Self {
        self.editor_command = Some(command);
        self
    }
    /// Make the host switch between reading and editing controls without
    /// dispatching more events to Wasm or inspecting the software keyboard.
    pub fn when_editing(mut self, editing: bool) -> Self {
        self.when_editing = Some(editing);
        self
    }
    /// Use the theme's destructive role in both the bar and its overflow menu.
    pub fn destructive(mut self) -> Self {
        self.destructive = true;
        self
    }
    /// Keep a secondary command in the overflow menu on either axis.
    pub fn menu_only(mut self) -> Self {
        self.menu_only = true;
        self
    }
    /// Show a split-view command only while columns are presented one at
    /// a time. In particular a detail's Back item can disappear on unfold.
    pub fn collapsed_only(mut self) -> Self {
        self.collapsed_only = true;
        self
    }
}

/// A search binding for a page or an inline search field. The model decides
/// how to filter and what Return should do.
#[derive(Debug, Serialize)]
pub struct Search<M> {
    pub label: String,
    pub value: String,
    pub on: M,
    #[serde(rename = "toolbarOnWide", skip_serializing_if = "std::ops::Not::not")]
    pub toolbar_on_wide: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub submit: Option<M>,
    #[serde(rename = "leadingAction", skip_serializing_if = "Option::is_none")]
    pub leading_action: Option<(String, crate::Symbol, M)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accessory: Option<(String, crate::Symbol, M)>,
}

impl<M> Search<M> {
    pub fn new(label: impl Into<String>, value: impl Into<String>, on: M) -> Self {
        Self {
            label: label.into(),
            value: value.into(),
            on,
            toolbar_on_wide: false,
            submit: None,
            leading_action: None,
            accessory: None,
        }
    }
    pub fn submit(mut self, action: M) -> Self {
        self.submit = Some(action);
        self
    }
    /// Place this page's search at the trailing edge of a wide HIG
    /// toolbar, or under top tabs. Compact columns keep the sticky field.
    /// A change in width preserves the current edit and selection.
    pub fn toolbar_on_wide(mut self, enabled: bool) -> Self {
        self.toolbar_on_wide = enabled;
        self
    }
    /// Replace the decorative leading glyph with a named command. It stays
    /// available while typing, independently of the trailing action and Clear.
    pub fn leading_action(
        mut self,
        label: impl Into<String>,
        symbol: impl Into<crate::Symbol>,
        action: M,
    ) -> Self {
        self.leading_action = Some((label.into(), symbol.into(), action));
        self
    }
    /// A trailing action for an empty query. Replaced by Clear while typing.
    /// The application supplies both the symbol and the behavior.
    pub fn accessory(
        mut self,
        label: impl Into<String>,
        symbol: impl Into<crate::Symbol>,
        action: M,
    ) -> Self {
        self.accessory = Some((label.into(), symbol.into(), action));
        self
    }
}

impl<M> From<Search<M>> for View<M> {
    fn from(search: Search<M>) -> Self {
        Self::SearchField(Box::new(search))
    }
}

/// Three stable groups of views in a bottom bar. Removing a command on one
/// side does not recreate a focused field in the middle. Use with Page::bottom_bar.
#[cfg(feature = "extended-ui")]
#[derive(Debug, Serialize)]
pub struct BottomToolbar<M> {
    pub label: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub leading: Vec<View<M>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub center: Vec<View<M>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub trailing: Vec<View<M>>,
}

#[cfg(feature = "extended-ui")]
impl<M> BottomToolbar<M> {
    pub fn new(label: impl Into<String>) -> Self {
        Self {
            label: label.into(),
            leading: Vec::new(),
            center: Vec::new(),
            trailing: Vec::new(),
        }
    }
    /// Add one item at the reading start of the bar.
    pub fn leading(mut self, view: impl Into<View<M>>) -> Self {
        self.leading.push(view.into());
        self
    }
    /// Add an item to the central group. A search field fills the free space.
    pub fn center(mut self, view: impl Into<View<M>>) -> Self {
        self.center.push(view.into());
        self
    }
    /// Add one item at the reading end of the bar.
    pub fn trailing(mut self, view: impl Into<View<M>>) -> Self {
        self.trailing.push(view.into());
        self
    }
}

#[cfg(feature = "extended-ui")]
impl<M> From<BottomToolbar<M>> for View<M> {
    fn from(value: BottomToolbar<M>) -> Self {
        Self::BottomToolbar(Box::new(value))
    }
}

/// Title placement in a navigation page. Inline titles remain outside the
/// scrollport, including when the commands move to a vertical rail.
#[cfg(feature = "extended-ui")]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TitleDisplayMode {
    Large,
    InlineLarge,
    InlineLeading,
    Inline,
}

/// Insets for a sidebar page, selected by the container that owns the window.
#[cfg(feature = "extended-ui")]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SidebarStyle {
    Standard,
    Floating,
}

/// Physical ends of the page's vertical scrollport.
#[cfg(feature = "extended-ui")]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScrollEdge {
    Top,
    Bottom,
    Both,
}

/// Height in logical points. A zero height clears that edge.
#[cfg(feature = "extended-ui")]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "style", content = "height", rename_all = "camelCase")]
pub enum ScrollEdgeEffect {
    Soft(u16),
    Hard(u16),
}

#[derive(Debug, Serialize)]
pub struct Page<M> {
    pub title: String,
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "inlineTitle", skip_serializing_if = "std::ops::Not::not")]
    pub inline_title: bool,
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "titleDisplayMode", skip_serializing_if = "Option::is_none")]
    pub title_display_mode: Option<TitleDisplayMode>,
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "sidebarStyle", skip_serializing_if = "Option::is_none")]
    pub sidebar_style: Option<SidebarStyle>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<crate::ColorRole>,
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "topEdge", skip_serializing_if = "Option::is_none")]
    pub top_edge: Option<ScrollEdgeEffect>,
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "bottomEdge", skip_serializing_if = "Option::is_none")]
    pub bottom_edge: Option<ScrollEdgeEffect>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    pub body: View<M>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub overlay: Option<Box<View<M>>>,
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "bottomBar", skip_serializing_if = "Option::is_none")]
    pub bottom_bar: Option<Box<View<M>>>,
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "keyboardBar", skip_serializing_if = "Option::is_none")]
    pub keyboard_bar: Option<Box<View<M>>>,
    #[cfg(feature = "stack")]
    pub toolbar: Vec<ToolbarItem<M>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub search: Option<Box<Search<M>>>,
    #[serde(rename = "onAppear", skip_serializing_if = "Option::is_none")]
    pub on_appear: Option<Box<M>>,
}
impl<M> Page<M> {
    pub fn new(title: impl Into<String>, body: View<M>) -> Self {
        Self {
            title: title.into(),
            #[cfg(feature = "extended-ui")]
            inline_title: false,
            #[cfg(feature = "extended-ui")]
            title_display_mode: None,
            #[cfg(feature = "extended-ui")]
            sidebar_style: None,
            #[cfg(feature = "extended-ui")]
            background: None,
            #[cfg(feature = "extended-ui")]
            top_edge: None,
            #[cfg(feature = "extended-ui")]
            bottom_edge: None,
            #[cfg(feature = "extended-ui")]
            subtitle: None,
            body,
            overlay: None,
            #[cfg(feature = "extended-ui")]
            bottom_bar: None,
            #[cfg(feature = "extended-ui")]
            keyboard_bar: None,
            #[cfg(feature = "stack")]
            toolbar: vec![],
            search: None,
            on_appear: None,
        }
    }
    /// Lay out a column of sidebar rows and sections below this page's
    /// toolbar and search field. System window controls belong to the host.
    #[cfg(feature = "extended-ui")]
    pub fn sidebar_style(mut self, style: SidebarStyle) -> Self {
        self.sidebar_style = Some(style);
        self
    }

    /// Fill the entire page, including the toolbar and scroll edges, using
    /// the selected theme role. Child controls keep their own colors.
    #[cfg(feature = "extended-ui")]
    pub fn background(mut self, role: crate::ColorRole) -> Self {
        self.background = Some(role);
        self
    }

    /// Shade clipped content without intercepting taps or sending scroll
    /// offsets through the model. The host hides each edge at rest.
    #[cfg(feature = "extended-ui")]
    pub fn scroll_edge_effect(mut self, edge: ScrollEdge, effect: ScrollEdgeEffect) -> Self {
        let value = match effect {
            ScrollEdgeEffect::Soft(0) | ScrollEdgeEffect::Hard(0) => None,
            other => Some(other),
        };
        if edge != ScrollEdge::Bottom {
            self.top_edge = value;
        }
        if edge != ScrollEdge::Top {
            self.bottom_edge = value;
        }
        self
    }

    /// Center a nonmodal view above the scrollport. The body stays mounted
    /// and receives input outside the overlay. Omit it to dismiss the view.
    pub fn overlay(mut self, view: View<M>) -> Self {
        self.overlay = Some(Box::new(view));
        self
    }
    /// Keep a compact heading visible. Share horizontal navigation space or
    /// reserve a line above this column when its controls occupy a side rail.
    #[cfg(feature = "extended-ui")]
    pub fn inline_title(mut self) -> Self {
        self.inline_title = true;
        self.title_display_mode = None;
        self
    }
    /// Choose the scrollable large title or a pinned inline treatment.
    #[cfg(feature = "extended-ui")]
    pub fn title_display_mode(mut self, mode: TitleDisplayMode) -> Self {
        self.title_display_mode = Some(mode);
        self.inline_title = false;
        self
    }
    /// A secondary line describing this page. It is exposed as the heading
    /// description and does not change the page's accessible name.
    #[cfg(feature = "extended-ui")]
    pub fn subtitle(mut self, subtitle: impl Into<String>) -> Self {
        self.subtitle = Some(subtitle.into());
        self
    }
    /// Reserve space for a view below this page's scrollport, within its
    /// own column. The host handles the keyboard and bottom safe area.
    #[cfg(feature = "extended-ui")]
    pub fn bottom_bar(mut self, view: impl Into<View<M>>) -> Self {
        self.bottom_bar = Some(Box::new(view.into()));
        self
    }
    /// A local toolbar above the keyboard while a field in this page is
    /// active. The host also supports physical keyboards. The bottom bar
    /// (for example a message composer) keeps its own identity and focus.
    #[cfg(feature = "extended-ui")]
    pub fn keyboard_bar(mut self, bar: impl Into<View<M>>) -> Self {
        self.keyboard_bar = Some(Box::new(bar.into()));
        self
    }
    #[cfg(feature = "stack")]
    pub fn toolbar(mut self, items: impl IntoIterator<Item = ToolbarItem<M>>) -> Self {
        self.toolbar = items.into_iter().collect();
        self
    }
    /// Send an action when the page actually becomes interactive, including
    /// after an unfold. A hidden column doesn't need its detail records yet.
    pub fn on_appear(mut self, action: M) -> Self {
        self.on_appear = Some(Box::new(action));
        self
    }
    pub fn searchable(mut self, query: Search<M>) -> Self {
        self.search = Some(Box::new(query));
        self
    }
}

/// Each pane keeps its view identity across fold, resize and keyboard changes.
/// `back` is sent on an edge swipe or platform Back. Provide visible navigation
/// items on the corresponding pages for users who don't use gestures.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Split<M> {
    pub sidebar: Page<M>,
    pub content: Page<M>,
    pub detail: Page<M>,
    pub current: Column,
    pub show_sidebar: bool,
    pub back: M,
    pub dismiss: M,
}

#[derive(Debug, Serialize)]
struct StackPage<M> {
    id: String,
    page: Page<M>,
}

/// A nonempty path of pages. The host retains the common prefix and provides
/// the same back action for the visible control, edge swipe and platform Back.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stack<M> {
    pages: Vec<StackPage<M>>,
    pub back: M,
    pub back_label: String,
}

impl<M> Stack<M> {
    /// The top page of this nonempty navigation stack.
    pub fn current(&self) -> &Page<M> {
        &self.pages.last().expect("Stack always has a root").page
    }
    pub fn can_go_back(&self) -> bool {
        self.pages.len() > 1
    }
    pub fn new(id: impl ToString, root: Page<M>, back: M) -> Self {
        Self {
            pages: vec![StackPage {
                id: id.to_string(),
                page: root,
            }],
            back,
            back_label: "Назад".into(),
        }
    }
    pub fn push(mut self, id: impl ToString, page: Page<M>) -> Self {
        self.pages.push(StackPage {
            id: id.to_string(),
            page,
        });
        self
    }
    pub fn back_label(mut self, label: impl Into<String>) -> Self {
        self.back_label = label.into();
        self
    }

    /// Apply a change only when the condition holds, without extra nodes.
    /// The transform is not called when the condition is false.
    pub fn when(self, condition: bool, transform: impl FnOnce(Self) -> Self) -> Self {
        if condition { transform(self) } else { self }
    }

    /// Apply a change only for `Some(value)`. The value can be borrowed.
    /// The transform is not called for `None`.
    pub fn when_some<T>(self, value: Option<T>, transform: impl FnOnce(Self, T) -> Self) -> Self {
        match value {
            Some(value) => transform(self, value),
            None => self,
        }
    }

    /// Apply a reusable configuration or closure from `Stack` to `Stack`.
    /// The closure runs once and can capture values by move without `Clone`.
    pub fn modifier(self, modifier: impl FnOnce(Self) -> Self) -> Self {
        modifier(self)
    }
}

impl<T: PartialEq> crate::Navigation<T> {
    /// Project the path with stable keys. The platform button, gesture and
    /// system back action all deliver the same message to the model.
    pub fn stack<M, K: ToString>(
        &self,
        back: M,
        mut page: impl FnMut(&T) -> (K, Page<M>),
    ) -> Stack<M> {
        self.stack_indexed(back, |_, item| page(item))
    }

    /// Project the path with stable keys and a zero-based depth for each route.
    /// Depth distinguishes repeated routes and is not a persisted object id.
    /// Keep top-level region and component ids unique across the whole scene.
    pub fn stack_indexed<M, K: ToString>(
        &self,
        back: M,
        mut page: impl FnMut(usize, &T) -> (K, Page<M>),
    ) -> Stack<M> {
        self.__sloy_stack_indexed(back, |depth, item| {
            let (key, page) = page(depth, item);
            (key.to_string(), page)
        })
    }

    /// Project the path with already formatted string ids. Used by the
    /// `navigation_stack!` macro, which produces ids without another conversion.
    #[doc(hidden)]
    pub fn __sloy_stack_indexed<M>(
        &self,
        back: M,
        mut page: impl FnMut(usize, &T) -> (String, Page<M>),
    ) -> Stack<M> {
        let pages = self
            .path()
            .iter()
            .enumerate()
            .map(|(depth, item)| {
                let (id, page) = page(depth, item);
                StackPage { id, page }
            })
            .collect();
        Stack {
            pages,
            back,
            back_label: "Назад".into(),
        }
    }
}

/// The last destination with a role occupies the detached trailing position
/// of a compact HIG bar. Every tab is still a selectable destination.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TabRole {
    Search,
    Prominent,
}

/// Direction of content scrolling that minimizes an adaptive HIG bar.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TabBarMinimizeBehavior {
    Never,
    OnScrollDown,
    OnScrollUp,
}

/// A top-level destination. Use stable IDs even when labels are localized.
#[derive(Debug, Serialize)]
pub struct Tab<M> {
    pub id: String,
    pub label: String,
    pub symbol: crate::Symbol,
    pub on: M,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub badge: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub dot: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role: Option<TabRole>,
}
impl<M> Tab<M> {
    pub fn new(
        id: impl ToString,
        label: impl Into<String>,
        symbol: impl Into<crate::Symbol>,
        on: M,
    ) -> Self {
        Self {
            id: id.to_string(),
            label: label.into(),
            symbol: symbol.into(),
            on,
            badge: None,
            dot: false,
            role: None,
        }
    }
    /// Use a search symbol and search content for a search destination.
    /// The host preserves your localized label and action for both roles.
    pub fn role(mut self, role: TabRole) -> Self {
        self.role = Some(role);
        self
    }
    pub fn badge(mut self, value: impl ToString) -> Self {
        self.badge = Some(value.to_string());
        self.dot = false;
        self
    }
    /// Show a small indicator, including on the selected tab. Its meaning is
    /// included in the accessible name rather than left to color alone.
    pub fn indicator(mut self, description: impl Into<String>) -> Self {
        self.badge = Some(description.into());
        self.dot = true;
        self
    }
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TabContent<M> {
    Page(Page<M>),
    Stack(Stack<M>),
    #[cfg(feature = "extended-ui")]
    Split(Box<Split<M>>),
    #[cfg(feature = "extended-ui")]
    SidebarSplit(Box<crate::SidebarSplit<M>>),
}
#[cfg(feature = "extended-ui")]
impl<M> From<Split<M>> for TabContent<M> {
    fn from(value: Split<M>) -> Self {
        Self::Split(Box::new(value))
    }
}
impl<M> From<Page<M>> for TabContent<M> {
    fn from(value: Page<M>) -> Self {
        Self::Page(value)
    }
}
impl<M> From<Stack<M>> for TabContent<M> {
    fn from(value: Stack<M>) -> Self {
        Self::Stack(value)
    }
}

/// Project only the selected page, stack or split. Keep each tab's path and data
/// in Rust. The host retains visited panels for native scroll restoration.
#[derive(Debug, Serialize)]
pub struct Tabs<M> {
    pub selected: String,
    pub items: Vec<Tab<M>>,
    pub content: TabContent<M>,
    pub label: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub minimized: bool,
    #[serde(rename = "minimizeBehavior", skip_serializing_if = "Option::is_none")]
    pub minimize_behavior: Option<TabBarMinimizeBehavior>,
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "topBarOnWide", skip_serializing_if = "std::ops::Not::not")]
    pub top_bar_on_wide: bool,
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "sidebarButton", skip_serializing_if = "Option::is_none")]
    pub sidebar_button: Option<(String, M)>,
    #[cfg(feature = "extended-ui")]
    #[serde(rename = "bottomBar", skip_serializing_if = "Option::is_none")]
    pub bottom_bar: Option<crate::TabBar>,
}
impl<M> Tabs<M> {
    pub fn new(
        selected: impl ToString,
        items: impl IntoIterator<Item = Tab<M>>,
        content: impl Into<TabContent<M>>,
    ) -> Self {
        Self {
            selected: selected.to_string(),
            items: items.into_iter().collect(),
            content: content.into(),
            label: "Разделы".into(),
            minimized: false,
            minimize_behavior: None,
            #[cfg(feature = "extended-ui")]
            top_bar_on_wide: false,
            #[cfg(feature = "extended-ui")]
            sidebar_button: None,
            #[cfg(feature = "extended-ui")]
            bottom_bar: None,
        }
    }
    pub fn label(mut self, label: impl Into<String>) -> Self {
        self.label = label.into();
        self
    }
    /// Request a minimized bar initially or when this value changes. Tapping
    /// the active destination expands it without resetting its navigation.
    pub fn minimized(mut self, value: bool) -> Self {
        self.minimized = value;
        self
    }
    /// Minimize on deliberate scrolls in the specified direction. Reverse
    /// scrolling restores all tabs. Custom bottom bars keep their geometry.
    pub fn minimize_behavior(mut self, behavior: TabBarMinimizeBehavior) -> Self {
        self.minimize_behavior = Some(behavior);
        self
    }
    /// Use a horizontal tab bar in the top safe area of a wide HIG window.
    /// Narrow windows and vertical rails retain their compact layout.
    #[cfg(feature = "extended-ui")]
    pub fn top_bar_on_wide(mut self, enabled: bool) -> Self {
        self.top_bar_on_wide = enabled;
        if !enabled {
            self.sidebar_button = None;
        }
        self
    }
    /// Include a leading sidebar command in the wide top bar. The command
    /// does not select a destination. This also enables the top bar.
    #[cfg(feature = "extended-ui")]
    pub fn sidebar_button(mut self, label: impl Into<String>, on: M) -> Self {
        self.top_bar_on_wide = true;
        self.sidebar_button = Some((label.into(), on));
        self
    }
    /// Keep this bar below the content at every width. Without this option
    /// the standard bar chooses bottom, leading or side placement.
    #[cfg(feature = "extended-ui")]
    pub fn bottom_bar(mut self, bar: crate::TabBar) -> Self {
        self.bottom_bar = Some(bar);
        self
    }
}

#[cfg(feature = "extended-ui")]
impl<M> From<Tabs<M>> for Scene<M> {
    fn from(value: Tabs<M>) -> Self {
        Self::Tabs(Box::new(value))
    }
}

/// Presentation of a modal sheet. The host can expand the sheet for the
/// keyboard without changing the model's selection.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SheetDetent {
    /// Start with the title and commands. Activate the title or pull up to
    /// reveal the same form at medium height. Autofocus starts it expanded.
    Small,
    Medium,
    Large,
    /// Cover the app's visible window. Keep explicit Cancel and Back, but
    /// don't let a downward swipe dismiss a full-screen editor.
    FullScreen,
}

/// Physical window position, independent of text direction.
#[cfg(feature = "extended-ui")]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum WindowSide {
    Full,
    Left,
    Right,
}

/// Modal form projected from the same state as the parent scene. Keep the
/// same id while editing. To dismiss, return the base scene without the form.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sheet<M> {
    pub id: String,
    pub title: String,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title_display_mode: Option<TitleDisplayMode>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbols: Option<(crate::Symbol, crate::Symbol)>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub navigation: Option<(String, crate::Symbol, M)>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confirmation_prominent: Option<bool>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background_dimmed: Option<bool>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accessory: Option<(String, crate::Symbol, M)>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub presentation_side: Option<crate::WindowSide>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub popover: Option<crate::Popover>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keyboard_bar: Option<Box<View<M>>>,
    pub body: View<M>,
    pub cancel: M,
    pub confirm: M,
    pub cancel_label: String,
    pub confirm_label: String,
    pub disabled: bool,
    pub destructive: bool,
    pub autofocus: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub discard_message: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub interactive_dismiss_disabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detent: Option<SheetDetent>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sheet: Option<Box<Sheet<M>>>,
}

impl<M> Sheet<M> {
    pub fn new(
        id: impl ToString,
        title: impl Into<String>,
        body: View<M>,
        cancel: M,
        confirm: M,
    ) -> Self {
        Self {
            id: id.to_string(),
            title: title.into(),
            body,
            cancel,
            #[cfg(feature = "extended-ui")]
            subtitle: None,
            #[cfg(feature = "extended-ui")]
            title_display_mode: None,
            #[cfg(feature = "extended-ui")]
            symbols: None,
            #[cfg(feature = "extended-ui")]
            navigation: None,
            #[cfg(feature = "extended-ui")]
            confirmation_prominent: None,
            #[cfg(feature = "extended-ui")]
            background_dimmed: None,
            #[cfg(feature = "extended-ui")]
            accessory: None,
            #[cfg(feature = "extended-ui")]
            presentation_side: None,
            #[cfg(feature = "extended-ui")]
            popover: None,
            #[cfg(feature = "extended-ui")]
            keyboard_bar: None,
            confirm,
            cancel_label: "Отмена".into(),
            confirm_label: "Готово".into(),
            disabled: false,
            destructive: false,
            autofocus: false,
            discard_message: None,
            interactive_dismiss_disabled: false,
            detent: None,
            #[cfg(feature = "extended-ui")]
            sheet: None,
        }
    }
    pub fn labels(mut self, cancel: impl Into<String>, confirm: impl Into<String>) -> Self {
        self.cancel_label = cancel.into();
        self.confirm_label = confirm.into();
        self
    }
    /// Secondary information below the title in the persistent header.
    #[cfg(feature = "extended-ui")]
    pub fn subtitle(mut self, text: impl Into<String>) -> Self {
        self.subtitle = Some(text.into());
        self
    }
    #[cfg(feature = "extended-ui")]
    pub fn title_display_mode(mut self, mode: TitleDisplayMode) -> Self {
        self.title_display_mode = Some(mode);
        self
    }
    /// Replace the close and confirmation symbols where the host uses
    /// icon buttons. Keep `labels` descriptive for assistive technology.
    #[cfg(feature = "extended-ui")]
    pub fn symbols(
        mut self,
        cancel: impl Into<crate::Symbol>,
        confirm: impl Into<crate::Symbol>,
    ) -> Self {
        self.symbols = Some((cancel.into(), confirm.into()));
        self
    }
    /// An independent leading command, e.g. Back within a multistep sheet.
    /// Unlike Cancel it does not request dismissal or discard the draft.
    #[cfg(feature = "extended-ui")]
    pub fn navigation(
        mut self,
        label: impl Into<String>,
        symbol: impl Into<crate::Symbol>,
        on: M,
    ) -> Self {
        self.navigation = Some((label.into(), symbol.into(), on));
        self
    }
    /// Use a neutral glass button for a secondary confirmation such as Share.
    #[cfg(feature = "extended-ui")]
    pub fn confirmation_prominent(mut self, prominent: bool) -> Self {
        self.confirmation_prominent = Some(prominent);
        self
    }
    /// Control the HIG backdrop tint. An undimmed inspector still blocks
    /// taps and keyboard focus on the page behind it.
    #[cfg(feature = "extended-ui")]
    pub fn background_dimmed(mut self, dimmed: bool) -> Self {
        self.background_dimmed = Some(dimmed);
        self
    }
    /// A command beside the primary action. It never submits the form.
    #[cfg(feature = "extended-ui")]
    pub fn accessory(
        mut self,
        label: impl Into<String>,
        symbol: impl Into<crate::Symbol>,
        on: M,
    ) -> Self {
        self.accessory = Some((label.into(), symbol.into(), on));
        self
    }
    /// On a wide folding display, anchor a detented sheet to the physical
    /// half containing the initiating control. Single windows stay local.
    #[cfg(feature = "extended-ui")]
    pub fn presentation_side(mut self, side: crate::WindowSide) -> Self {
        self.presentation_side = Some(side);
        self
    }
    /// The accessory belongs to this sheet. It cannot navigate into a
    /// field behind the modal or in another column.
    #[cfg(feature = "extended-ui")]
    pub fn keyboard_bar(mut self, bar: impl Into<View<M>>) -> Self {
        self.keyboard_bar = Some(Box::new(bar.into()));
        self
    }
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }
    pub fn destructive(mut self) -> Self {
        self.destructive = true;
        self
    }
    pub fn autofocus(mut self) -> Self {
        self.autofocus = true;
        self
    }
    /// For unsaved content, ask before discarding the current draft. The
    /// confirm action of the sheet never passes through the discard prompt.
    pub fn confirm_discard(mut self, message: impl Into<String>) -> Self {
        self.discard_message = Some(message.into());
        self
    }
    /// Set the preferred presentation. Pass None to return to content
    /// sizing. Updating the detent with the same sheet id preserves edits.
    pub fn presentation_detent(mut self, detent: impl Into<Option<SheetDetent>>) -> Self {
        self.detent = detent.into();
        self
    }
    /// Present another sheet over this one. Keep the parent's `id` and
    /// omit this modifier on return to resume the same editor. Only the
    /// topmost sheet receives actions, including Back and dismissal.
    #[cfg(feature = "extended-ui")]
    pub fn sheet(mut self, child: Self) -> Self {
        self.sheet = Some(Box::new(child));
        self
    }
    /// Require the visible cancel button instead of a gesture or backdrop.
    pub fn interactive_dismiss_disabled(mut self, disabled: bool) -> Self {
        self.interactive_dismiss_disabled = disabled;
        self
    }
}

/// A short, model-owned prompt. Omit a confirming action for an
/// informational alert. Escape and backdrop dismissal send the safe action.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Alert<M> {
    pub id: String,
    pub title: String,
    pub message: String,
    pub dismiss: M,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dismiss_label: Option<String>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub presentation_side: Option<crate::WindowSide>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action_anchor: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action: Option<AlertAction<M>>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub actions: Vec<AlertAction<M>>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub fields: Vec<crate::FormField<M>>,
}
/// One command in an alert. The dismiss action always remains available.
#[derive(Debug, Serialize)]
pub struct AlertAction<M> {
    pub label: String,
    pub on: M,
    pub destructive: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub disabled: bool,
}
impl<M> AlertAction<M> {
    pub fn new(label: impl Into<String>, on: M) -> Self {
        Self {
            label: label.into(),
            on,
            destructive: false,
            disabled: false,
        }
    }
    pub fn destructive(mut self) -> Self {
        self.destructive = true;
        self
    }
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }
}
impl<M> Alert<M> {
    pub fn new(
        id: impl ToString,
        title: impl Into<String>,
        message: impl Into<String>,
        dismiss: M,
    ) -> Self {
        Self {
            id: id.to_string(),
            title: title.into(),
            message: message.into(),
            dismiss,
            dismiss_label: None,
            #[cfg(feature = "extended-ui")]
            presentation_side: None,
            #[cfg(feature = "extended-ui")]
            action_anchor: None,
            action: None,
            #[cfg(feature = "extended-ui")]
            actions: Vec::new(),
            #[cfg(feature = "extended-ui")]
            fields: Vec::new(),
        }
    }
    pub fn dismiss_label(mut self, label: impl Into<String>) -> Self {
        self.dismiss_label = Some(label.into());
        self
    }
    /// Center the alert on one physical half of a folded inner display.
    /// By default it inherits the presenting sheet's side.
    #[cfg(feature = "extended-ui")]
    pub fn presentation_side(mut self, side: crate::WindowSide) -> Self {
        self.presentation_side = Some(side);
        self
    }
    /// Present a list of actions near a unique [View::popover_anchor].
    /// Prompts with fields or a primary confirmation stay centered.
    #[cfg(feature = "extended-ui")]
    pub fn action_anchor(mut self, name: impl Into<String>) -> Self {
        self.action_anchor = Some(name.into());
        self
    }
    /// Set the primary action. The app decides when it is enabled.
    pub fn primary(mut self, action: AlertAction<M>) -> Self {
        self.action = Some(action);
        self
    }
    pub fn confirm(mut self, label: impl Into<String>, on: M) -> Self {
        self.action = Some(AlertAction::new(label, on));
        self
    }
    pub fn destructive(mut self, label: impl Into<String>, on: M) -> Self {
        self.action = Some(AlertAction::new(label, on).destructive());
        self
    }
    /// Display a vertical list in declaration order, with the safe dismissal
    /// at the end. Omit the primary action for an action sheet.
    #[cfg(feature = "extended-ui")]
    pub fn actions(mut self, actions: impl IntoIterator<Item = AlertAction<M>>) -> Self {
        self.actions = actions.into_iter().collect();
        self
    }
    /// Add an editable row above the actions. Fields keep their native input
    /// and selection while the prompt ID, order and field identity stay stable.
    /// Return only submits the explicitly configured `FormField::submit`.
    #[cfg(feature = "extended-ui")]
    pub fn field(mut self, field: crate::FormField<M>) -> Self {
        self.fields.push(field);
        self
    }
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Scene<M> {
    Page(Page<M>),
    #[cfg(feature = "stack")]
    Stack(Stack<M>),
    #[cfg(feature = "extended-ui")]
    Split(Box<Split<M>>),
    #[cfg(feature = "extended-ui")]
    SidebarSplit(Box<crate::SidebarSplit<M>>),
    #[cfg(feature = "extended-ui")]
    Tabs(Box<Tabs<M>>),
    #[cfg(feature = "extended-ui")]
    Alert {
        base: Box<Self>,
        alert: Box<Alert<M>>,
    },
    Themed {
        theme: crate::Theme,
        base: Box<Self>,
    },
    #[cfg(feature = "extended-ui")]
    Presented {
        base: Box<Self>,
        sheet: Box<Sheet<M>>,
    },
}
#[cfg(feature = "extended-ui")]
impl<M> Scene<M> {
    /// Alerts can be presented on top of a sheet. A new alert replaces the old one.
    pub fn alert(self, alert: Alert<M>) -> Self {
        let base = match self {
            Self::Themed { theme, base } => return base.alert(alert).theme(theme),
            Self::Alert { base, .. } => base,
            other => Box::new(other),
        };
        Self::Alert {
            base,
            alert: Box::new(alert),
        }
    }
    /// Replace the scene's sheet slot. Use `parent.sheet(child)` on the
    /// sheet itself to preserve a parent draft under a second form.
    pub fn sheet(self, sheet: Sheet<M>) -> Self {
        let base = match self {
            Self::Themed { theme, base } => return base.sheet(sheet).theme(theme),
            Self::Alert { base, alert } => return base.sheet(sheet).alert(*alert),
            Self::Presented { base, .. } => base,
            other => Box::new(other),
        };
        Self::Presented {
            base,
            sheet: Box::new(sheet),
        }
    }
}
impl<M> From<Page<M>> for Scene<M> {
    fn from(page: Page<M>) -> Self {
        Self::Page(page)
    }
}
#[cfg(feature = "stack")]
impl<M> From<Stack<M>> for Scene<M> {
    fn from(stack: Stack<M>) -> Self {
        Self::Stack(stack)
    }
}
#[cfg(feature = "extended-ui")]
impl<M> From<Split<M>> for Scene<M> {
    fn from(split: Split<M>) -> Self {
        Self::Split(Box::new(split))
    }
}

impl<M> View<M> {
    /// Wrap this view as the body of a page with the given title.
    /// Keys, actions and modifiers of the view stay intact.
    pub fn navigation_title(self, title: impl Into<String>) -> Page<M> {
        Page::new(title, self)
    }
}

impl<M> Page<M> {
    /// Replace the page title while keeping the body and all other fields.
    pub fn navigation_title(mut self, title: impl Into<String>) -> Self {
        self.title = title.into();
        self
    }

    /// Apply a change only when the condition holds, without extra nodes.
    /// The transform is not called when the condition is false.
    pub fn when(self, condition: bool, transform: impl FnOnce(Self) -> Self) -> Self {
        if condition { transform(self) } else { self }
    }

    /// Apply a change only for `Some(value)`. The value can be borrowed.
    /// The transform is not called for `None`.
    pub fn when_some<T>(self, value: Option<T>, transform: impl FnOnce(Self, T) -> Self) -> Self {
        match value {
            Some(value) => transform(self, value),
            None => self,
        }
    }

    /// Apply a reusable configuration or closure from `Page` to `Page`.
    /// The closure runs once and can capture values by move without `Clone`.
    pub fn modifier(self, modifier: impl FnOnce(Self) -> Self) -> Self {
        modifier(self)
    }
}

impl<M> Scene<M> {
    /// Apply a change only when the condition holds, without extra nodes.
    /// The transform is not called when the condition is false.
    pub fn when(self, condition: bool, transform: impl FnOnce(Self) -> Self) -> Self {
        if condition { transform(self) } else { self }
    }

    /// Apply a change only for `Some(value)`. The value can be borrowed.
    /// The transform is not called for `None`.
    pub fn when_some<T>(self, value: Option<T>, transform: impl FnOnce(Self, T) -> Self) -> Self {
        match value {
            Some(value) => transform(self, value),
            None => self,
        }
    }

    /// Apply a reusable configuration or closure from `Scene` to `Scene`.
    /// The closure runs once and can capture values by move without `Clone`.
    pub fn modifier(self, modifier: impl FnOnce(Self) -> Self) -> Self {
        modifier(self)
    }
}

#[cfg(feature = "extended-ui")]
impl<M> Scene<M> {
    /// Present a sheet built only when `presented` is true. Otherwise return
    /// this scene unchanged without calling `build`.
    pub fn sheet_if(self, presented: bool, build: impl FnOnce() -> Sheet<M>) -> Self {
        if presented { self.sheet(build()) } else { self }
    }

    /// Present a sheet built from `Some(item)`. Otherwise return this scene
    /// unchanged without calling `build`.
    pub fn sheet_item<T>(self, item: Option<T>, build: impl FnOnce(T) -> Sheet<M>) -> Self {
        match item {
            Some(item) => self.sheet(build(item)),
            None => self,
        }
    }
}

#[cfg(feature = "extended-ui")]
impl<M> Page<M> {
    /// Present a sheet above this page only when `presented` is true.
    /// Delegates to `Scene::sheet_if` and preserves the page fields.
    pub fn sheet_if(self, presented: bool, build: impl FnOnce() -> Sheet<M>) -> Scene<M> {
        Scene::from(self).sheet_if(presented, build)
    }

    /// Present a sheet above this page from `Some(item)`.
    /// Delegates to `Scene::sheet_item` and preserves the page fields.
    pub fn sheet_item<T>(self, item: Option<T>, build: impl FnOnce(T) -> Sheet<M>) -> Scene<M> {
        Scene::from(self).sheet_item(item, build)
    }
}

#[cfg(feature = "extended-ui")]
impl<M> Stack<M> {
    /// Present a sheet above this stack only when `presented` is true.
    /// Delegates to `Scene::sheet_if` and preserves pages, ids and Back.
    pub fn sheet_if(self, presented: bool, build: impl FnOnce() -> Sheet<M>) -> Scene<M> {
        Scene::from(self).sheet_if(presented, build)
    }

    /// Present a sheet above this stack from `Some(item)`.
    /// Delegates to `Scene::sheet_item` and preserves pages, ids and Back.
    pub fn sheet_item<T>(self, item: Option<T>, build: impl FnOnce(T) -> Sheet<M>) -> Scene<M> {
        Scene::from(self).sheet_item(item, build)
    }
}

use crate::wire_out::{Wire, Writer, k, unit_enum_wire};

unit_enum_wire!(DateMode {
    Date => "date",
    Time => "time",
    DatetimeLocal => "datetime-local",
});

#[cfg(feature = "extended-ui")]
unit_enum_wire!(TitleDisplayMode {
    Large => "large",
    InlineLarge => "inlineLarge",
    InlineLeading => "inlineLeading",
    Inline => "inline",
});

#[cfg(feature = "extended-ui")]
unit_enum_wire!(SidebarStyle {
    Standard => "standard",
    Floating => "floating",
});

#[cfg(feature = "extended-ui")]
impl Wire for ScrollEdgeEffect {
    fn write_wire(&self, w: &mut Writer<'_>) {
        let (style, height) = match self {
            Self::Soft(h) => ("soft", *h),
            Self::Hard(h) => ("hard", *h),
        };
        w.byte(b'{');
        w.key(k!("style"));
        w.str_val(style);
        w.field_u64(k!("height"), u64::from(height));
        w.byte(b'}');
    }
}

unit_enum_wire!(TabRole {
    Search => "search",
    Prominent => "prominent",
});

unit_enum_wire!(TabBarMinimizeBehavior {
    Never => "never",
    OnScrollDown => "onScrollDown",
    OnScrollUp => "onScrollUp",
});

unit_enum_wire!(SheetDetent {
    Small => "small",
    Medium => "medium",
    Large => "large",
    FullScreen => "fullScreen",
});

#[cfg(feature = "extended-ui")]
unit_enum_wire!(WindowSide {
    Full => "full",
    Left => "left",
    Right => "right",
});

impl<M: Serialize> Wire for MenuAction<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        #[cfg(feature = "extended-ui")]
        w.field_opt_val(k!("menuStyle"), self.menu_style.as_deref());
        #[cfg(feature = "extended-ui")]
        w.field_opt_str(k!("id"), &self.id);
        #[cfg(feature = "extended-ui")]
        w.field_opt_val(k!("shortcut"), self.shortcut.as_ref());
        w.field_str(k!("label"), &self.label);
        w.field_serde(k!("on"), &self.on);
        w.field_opt_val(k!("symbol"), self.symbol.as_ref());
        w.field_opt_bool(k!("selected"), &self.selected);
        w.field_true(k!("disabled"), self.disabled);
        w.field_true(k!("destructive"), self.destructive);
        w.byte(b'}');
    }
}

impl<M: Serialize> Wire for FilterChip<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("id"), &self.id);
        w.field_str(k!("label"), &self.label);
        w.field_bool(k!("selected"), self.selected);
        w.field_serde(k!("on"), &self.on);
        w.field_true(k!("disabled"), self.disabled);
        w.byte(b'}');
    }
}

impl<M: Serialize> Wire for RowTuple<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        match self {
            Self::Text(a, b) => {
                w.byte(b'[');
                w.str_val(a);
                w.byte(b',');
                w.str_val(b);
                w.byte(b']');
            }
            Self::Button(a, b, m) => {
                w.byte(b'[');
                w.str_val(a);
                w.byte(b',');
                w.str_val(b);
                w.byte(b',');
                w.serde_val(m);
                w.byte(b']');
            }
            Self::Toggle(a, b, m, checked) => {
                w.byte(b'[');
                w.str_val(a);
                w.byte(b',');
                w.str_val(b);
                w.byte(b',');
                w.serde_val(m);
                w.byte(b',');
                w.bool_val(*checked);
                w.byte(b']');
            }
        }
    }
}

impl<M: Serialize> Wire for ToolbarItem<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        #[cfg(feature = "extended-ui")]
        w.field_opt_str(k!("id"), &self.id);
        #[cfg(feature = "extended-ui")]
        w.field_opt_val(k!("shortcut"), self.shortcut.as_ref());
        #[cfg(feature = "extended-ui")]
        w.field_opt_bool(k!("selected"), &self.selected);
        w.field_str(k!("label"), &self.label);
        w.field_val(k!("symbol"), &self.symbol);
        w.field_val(k!("placement"), &self.placement);
        w.field_serde(k!("on"), &self.on);
        w.field_opt_str(k!("group"), &self.group);
        w.field_opt_i64(k!("priority"), self.priority.map(i64::from));
        w.field_true(k!("disabled"), self.disabled);
        w.field_true(k!("collapsedOnly"), self.collapsed_only);
        w.field_true(k!("menuOnly"), self.menu_only);
        #[cfg(feature = "extended-ui")]
        w.field_opt_val(k!("editorCommand"), self.editor_command.as_ref());
        w.field_opt_bool(k!("whenEditing"), &self.when_editing);
        w.field_true(k!("destructive"), self.destructive);
        w.byte(b'}');
    }
}

impl<M> Search<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>)
    where
        M: Serialize,
    {
        w.field_str(k!("label"), &self.label);
        w.field_str(k!("value"), &self.value);
        w.field_serde(k!("on"), &self.on);
        w.field_true(k!("toolbarOnWide"), self.toolbar_on_wide);
        w.field_opt_serde(k!("submit"), self.submit.as_ref());
        w.field_opt_str_sym_action(k!("leadingAction"), &self.leading_action);
        w.field_opt_str_sym_action(k!("accessory"), &self.accessory);
    }
}

impl<M: Serialize> Wire for Search<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

#[cfg(feature = "extended-ui")]
impl<M: Serialize> BottomToolbar<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>) {
        w.field_str(k!("label"), &self.label);
        if !self.leading.is_empty() {
            w.field_val(k!("leading"), &self.leading);
        }
        if !self.center.is_empty() {
            w.field_val(k!("center"), &self.center);
        }
        if !self.trailing.is_empty() {
            w.field_val(k!("trailing"), &self.trailing);
        }
    }
}

#[cfg(feature = "extended-ui")]
impl<M: Serialize> Wire for BottomToolbar<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M> Page<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>)
    where
        M: Serialize,
    {
        w.field_str(k!("title"), &self.title);
        #[cfg(feature = "extended-ui")]
        {
            w.field_true(k!("inlineTitle"), self.inline_title);
            w.field_opt_val(k!("titleDisplayMode"), self.title_display_mode.as_ref());
            w.field_opt_val(k!("sidebarStyle"), self.sidebar_style.as_ref());
            w.field_opt_val(k!("background"), self.background.as_ref());
            w.field_opt_val(k!("topEdge"), self.top_edge.as_ref());
            w.field_opt_val(k!("bottomEdge"), self.bottom_edge.as_ref());
            w.field_opt_str(k!("subtitle"), &self.subtitle);
        }
        w.field_val(k!("body"), &self.body);
        w.field_opt_val(k!("overlay"), self.overlay.as_deref());
        #[cfg(feature = "extended-ui")]
        {
            w.field_opt_val(k!("bottomBar"), self.bottom_bar.as_deref());
            w.field_opt_val(k!("keyboardBar"), self.keyboard_bar.as_deref());
        }
        #[cfg(feature = "stack")]
        w.field_val(k!("toolbar"), &self.toolbar);
        w.field_opt_val(k!("search"), self.search.as_deref());
        w.field_opt_serde(k!("onAppear"), self.on_appear.as_deref());
    }
}

impl<M: Serialize> Wire for Page<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: Serialize> Wire for Split<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M> Split<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>)
    where
        M: Serialize,
    {
        w.field_val(k!("sidebar"), &self.sidebar);
        w.field_val(k!("content"), &self.content);
        w.field_val(k!("detail"), &self.detail);
        w.field_val(k!("current"), &self.current);
        w.field_bool(k!("showSidebar"), self.show_sidebar);
        w.field_serde(k!("back"), &self.back);
        w.field_serde(k!("dismiss"), &self.dismiss);
    }
}

impl<M: Serialize> Wire for StackPage<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("id"), &self.id);
        w.field_val(k!("page"), &self.page);
        w.byte(b'}');
    }
}

impl<M: Serialize> Stack<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>) {
        w.field_val(k!("pages"), &self.pages);
        w.field_serde(k!("back"), &self.back);
        w.field_str(k!("backLabel"), &self.back_label);
    }
}

impl<M: Serialize> Wire for Stack<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: Serialize> Wire for Tab<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("id"), &self.id);
        w.field_str(k!("label"), &self.label);
        w.field_val(k!("symbol"), &self.symbol);
        w.field_serde(k!("on"), &self.on);
        w.field_opt_str(k!("badge"), &self.badge);
        w.field_true(k!("dot"), self.dot);
        w.field_opt_val(k!("role"), self.role.as_ref());
        w.byte(b'}');
    }
}

impl<M: Serialize> Wire for TabContent<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        match self {
            Self::Page(p) => {
                w.tag("page");
                p.write_fields(w);
            }
            Self::Stack(s) => {
                w.tag("stack");
                s.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::Split(s) => {
                w.tag("split");
                s.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::SidebarSplit(s) => {
                w.tag("sidebarSplit");
                s.write_fields(w);
            }
        }
        w.byte(b'}');
    }
}

impl<M> Tabs<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>)
    where
        M: Serialize,
    {
        w.field_str(k!("selected"), &self.selected);
        w.field_val(k!("items"), &self.items);
        w.field_val(k!("content"), &self.content);
        w.field_str(k!("label"), &self.label);
        w.field_true(k!("minimized"), self.minimized);
        w.field_opt_val(k!("minimizeBehavior"), self.minimize_behavior.as_ref());
        #[cfg(feature = "extended-ui")]
        {
            w.field_true(k!("topBarOnWide"), self.top_bar_on_wide);
            w.field_opt_str_action(k!("sidebarButton"), &self.sidebar_button);
            w.field_opt_val(k!("bottomBar"), self.bottom_bar.as_ref());
        }
    }
}

impl<M: Serialize> Wire for Tabs<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: Serialize> Wire for Sheet<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("id"), &self.id);
        w.field_str(k!("title"), &self.title);
        #[cfg(feature = "extended-ui")]
        {
            w.field_opt_str(k!("subtitle"), &self.subtitle);
            w.field_opt_val(k!("titleDisplayMode"), self.title_display_mode.as_ref());
            w.field_opt_val(k!("symbols"), self.symbols.as_ref());
            w.field_opt_str_sym_action(k!("navigation"), &self.navigation);
            w.field_opt_bool(k!("confirmationProminent"), &self.confirmation_prominent);
            w.field_opt_bool(k!("backgroundDimmed"), &self.background_dimmed);
            w.field_opt_str_sym_action(k!("accessory"), &self.accessory);
            w.field_opt_val(k!("presentationSide"), self.presentation_side.as_ref());
            w.field_opt_val(k!("popover"), self.popover.as_ref());
            w.field_opt_val(k!("keyboardBar"), self.keyboard_bar.as_deref());
        }
        w.field_val(k!("body"), &self.body);
        w.field_serde(k!("cancel"), &self.cancel);
        w.field_serde(k!("confirm"), &self.confirm);
        w.field_str(k!("cancelLabel"), &self.cancel_label);
        w.field_str(k!("confirmLabel"), &self.confirm_label);
        w.field_bool(k!("disabled"), self.disabled);
        w.field_bool(k!("destructive"), self.destructive);
        w.field_bool(k!("autofocus"), self.autofocus);
        w.field_opt_str(k!("discardMessage"), &self.discard_message);
        w.field_true(
            k!("interactiveDismissDisabled"),
            self.interactive_dismiss_disabled,
        );
        w.field_opt_val(k!("detent"), self.detent.as_ref());
        #[cfg(feature = "extended-ui")]
        w.field_opt_val(k!("sheet"), self.sheet.as_deref());
        w.byte(b'}');
    }
}

impl<M: Serialize> Wire for Alert<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("id"), &self.id);
        w.field_str(k!("title"), &self.title);
        w.field_str(k!("message"), &self.message);
        w.field_serde(k!("dismiss"), &self.dismiss);
        w.field_opt_str(k!("dismissLabel"), &self.dismiss_label);
        #[cfg(feature = "extended-ui")]
        w.field_opt_val(k!("presentationSide"), self.presentation_side.as_ref());
        #[cfg(feature = "extended-ui")]
        w.field_opt_str(k!("actionAnchor"), &self.action_anchor);
        w.field_opt_val(k!("action"), self.action.as_ref());
        #[cfg(feature = "extended-ui")]
        {
            if !self.actions.is_empty() {
                w.field_val(k!("actions"), &self.actions);
            }
            if !self.fields.is_empty() {
                w.field_val(k!("fields"), &self.fields);
            }
        }
        w.byte(b'}');
    }
}

impl<M: Serialize> Wire for AlertAction<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("label"), &self.label);
        w.field_serde(k!("on"), &self.on);
        w.field_bool(k!("destructive"), self.destructive);
        w.field_true(k!("disabled"), self.disabled);
        w.byte(b'}');
    }
}

impl<M: Serialize> Wire for Scene<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        match self {
            Self::Page(p) => {
                w.tag("page");
                p.write_fields(w);
            }
            #[cfg(feature = "stack")]
            Self::Stack(s) => {
                w.tag("stack");
                s.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::Split(s) => {
                w.tag("split");
                s.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::SidebarSplit(s) => {
                w.tag("sidebarSplit");
                s.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::Tabs(t) => {
                w.tag("tabs");
                t.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::Alert { base, alert } => {
                w.tag("alert");
                w.field_val(k!("base"), &**base);
                w.field_val(k!("alert"), &**alert);
            }
            Self::Themed { theme, base } => {
                w.tag("themed");
                w.field_val(k!("theme"), theme);
                w.field_val(k!("base"), &**base);
            }
            #[cfg(feature = "extended-ui")]
            Self::Presented { base, sheet } => {
                w.tag("presented");
                w.field_val(k!("base"), &**base);
                w.field_val(k!("sheet"), &**sheet);
            }
        }
        w.byte(b'}');
    }
}

impl<M: Serialize> Wire for View<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        match self {
            Self::Column { children } => {
                w.tag("column");
                w.field_val(k!("children"), children);
            }
            Self::Row { children } => {
                w.tag("row");
                w.field_val(k!("children"), children);
            }
            #[cfg(feature = "extended-ui")]
            Self::BottomToolbar(b) => {
                w.tag("bottomToolbar");
                b.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::AccessoryBar(a) => {
                w.tag("accessoryBar");
                a.write_fields(w);
            }
            Self::Card { children } => {
                w.tag("card");
                w.field_val(k!("children"), children);
            }
            Self::AdaptiveStack {
                breakpoint,
                children,
            } => {
                w.tag("adaptiveStack");
                w.field_u64(k!("breakpoint"), u64::from(*breakpoint));
                w.field_val(k!("children"), children);
            }
            Self::Divider { axis } => {
                w.tag("divider");
                w.field_val(k!("axis"), axis);
            }
            Self::Scroll {
                label,
                axis,
                children,
            } => {
                w.tag("scroll");
                w.field_str(k!("label"), label);
                w.field_val(k!("axis"), axis);
                w.field_val(k!("children"), children);
            }
            Self::ZStack { anchor, children } => {
                w.tag("zStack");
                w.field_val(k!("anchor"), anchor);
                w.field_val(k!("children"), children);
            }
            Self::Overlay {
                anchor,
                body,
                layer,
            } => {
                w.tag("overlay");
                w.field_val(k!("anchor"), anchor);
                w.field_val(k!("body"), &**body);
                w.field_opt_val(k!("layer"), layer.as_deref());
            }
            Self::Grid {
                min_cell_width,
                children,
            } => {
                w.tag("grid");
                w.field_u64(k!("minCellWidth"), u64::from(*min_cell_width));
                w.field_val(k!("children"), children);
            }
            Self::Spacer => {
                w.tag("spacer");
            }
            Self::Padding { insets, body } => {
                w.tag("padding");
                w.field_val(k!("insets"), insets);
                w.field_val(k!("body"), &**body);
            }
            Self::List { children } => {
                w.tag("list");
                w.field_val(k!("children"), children);
            }
            #[cfg(feature = "extended-ui")]
            Self::IndexedList {
                label,
                entries,
                body,
            } => {
                w.tag("indexedList");
                w.field_str(k!("label"), label);
                w.field_val(k!("entries"), entries);
                w.field_val(k!("body"), &**body);
            }
            Self::WindowedList {
                title,
                row_height,
                children,
            } => {
                w.tag("section");
                w.field_str(k!("title"), title);
                row_height.write_fields(w);
                w.field_val(k!("children"), children);
            }
            Self::LazyList {
                title,
                #[cfg(feature = "extended-ui")]
                scroll_anchor,
                row_height,
                count,
                start,
                focus,
                on,
                children,
            } => {
                w.tag("lazyList");
                w.field_str(k!("title"), title);
                #[cfg(feature = "extended-ui")]
                w.field_opt_val(k!("scrollAnchor"), scroll_anchor.as_deref());
                row_height.write_fields(w);
                w.field_u64(k!("count"), *count as u64);
                w.field_u64(k!("start"), *start as u64);
                w.field_opt_u64(k!("focus"), focus.map(|n| n as u64));
                w.field_serde(k!("on"), on);
                w.field_val(k!("children"), children);
            }
            Self::Section { title, children } => {
                w.tag("section");
                w.field_str(k!("title"), title);
                w.field_val(k!("children"), children);
            }
            #[cfg(feature = "extended-ui")]
            Self::FormSection(s) => {
                w.tag("section");
                s.write_fields(w);
            }
            Self::Heading { text } => {
                w.tag("heading");
                w.field_str(k!("text"), text);
            }
            Self::Text { text } => {
                w.tag("text");
                w.field_str(k!("text"), text);
            }
            #[cfg(feature = "extended-ui")]
            Self::RichText { runs, trailing } => {
                w.tag("richText");
                w.field_val(k!("runs"), runs);
                w.field_opt_val(k!("trailing"), trailing.as_deref());
            }
            Self::Button { text, on } => {
                w.tag("button");
                w.field_str(k!("text"), text);
                w.field_serde(k!("on"), on);
            }
            Self::ToggleButton { text, pressed, on } => {
                w.tag("button");
                w.field_str(k!("text"), text);
                w.field_bool(k!("pressed"), *pressed);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::FilterChips { label, items } => {
                w.tag("filterChips");
                w.field_str(k!("label"), label);
                w.field_val(k!("items"), items);
            }
            #[cfg(feature = "extended-ui")]
            Self::EmptyState {
                title,
                detail,
                symbol,
                action,
            } => {
                w.tag("emptyState");
                w.field_str(k!("title"), title);
                w.field_str(k!("detail"), detail);
                w.field_val(k!("symbol"), symbol);
                w.field_opt_str_action(k!("action"), action);
            }
            #[cfg(feature = "extended-ui")]
            Self::Notice {
                text,
                symbol,
                action,
            } => {
                w.tag("notice");
                w.field_str(k!("text"), text);
                w.field_val(k!("symbol"), symbol);
                w.field_opt_str_action(k!("action"), action);
            }
            Self::NavigationLink { text, selected, on } => {
                w.tag("navigationLink");
                w.field_str(k!("text"), text);
                w.field_true(k!("selected"), *selected);
                w.field_serde(k!("on"), on);
            }
            Self::Field {
                label,
                value,
                on,
                submit,
            } => {
                w.tag("field");
                w.field_str(k!("label"), label);
                w.field_str(k!("value"), value);
                w.field_serde(k!("on"), on);
                w.field_null_serde(k!("submit"), submit.as_ref());
            }
            Self::SearchField(s) => {
                w.tag("searchField");
                s.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::FormField(f) => {
                w.tag("formField");
                f.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::InfoRow(l) => {
                w.tag("infoRow");
                l.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::ContentButton { content, row, on } => {
                w.tag("contentButton");
                content.write_fields(w);
                w.field_true(k!("row"), *row);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::ActionRow {
                label,
                navigation,
                on,
            } => {
                w.tag("actionRow");
                label.write_fields(w);
                w.field_true(k!("navigation"), *navigation);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::SwitchRow { label, checked, on } => {
                w.tag("switchRow");
                label.write_fields(w);
                w.field_bool(k!("checked"), *checked);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::CheckRow { label, state, on } => {
                w.tag("checkRow");
                label.write_fields(w);
                w.field_val(k!("state"), state);
                w.field_serde(k!("on"), on);
            }
            Self::TextEditor { label, value, on } => {
                w.tag("textEditor");
                w.field_str(k!("label"), label);
                w.field_str(k!("value"), value);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::GrowingEditor(g) => {
                w.tag("growingEditor");
                g.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::DocumentEditor {
                collection,
                label,
                blocks,
                autofocus,
                read_only,
                on,
            } => {
                w.tag("documentEditor");
                w.field_str(k!("collection"), collection);
                w.field_str(k!("label"), label);
                w.field_val(k!("blocks"), &**blocks);
                w.field_true(k!("autofocus"), *autofocus);
                w.field_true(k!("readOnly"), *read_only);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::ColorPanel(p) => {
                w.tag("colorPanel");
                p.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::ColorPicker { label, value, on } => {
                w.tag("colorPicker");
                w.field_str(k!("label"), label);
                w.field_u64(k!("value"), u64::from(*value));
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::ColorWell { label, value, on } => {
                w.tag("colorWell");
                w.field_str(k!("label"), label);
                w.field_opt_u64(k!("value"), value.map(u64::from));
                w.field_serde(k!("on"), on);
            }
            Self::Picker {
                label,
                value,
                options,
                on,
            } => {
                w.tag("picker");
                w.field_str(k!("label"), label);
                w.field_str(k!("value"), value);
                w.field_val(k!("options"), options);
                w.field_serde(k!("on"), on);
            }
            Self::Toggle { label, checked, on } => {
                w.tag("toggle");
                w.field_str(k!("label"), label);
                w.field_bool(k!("checked"), *checked);
                w.field_serde(k!("on"), on);
            }
            Self::Switch { label, checked, on } => {
                w.tag("switch");
                w.field_str(k!("label"), label);
                w.field_bool(k!("checked"), *checked);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::PageControl {
                label,
                value,
                pages,
                on,
            } => {
                w.tag("pageControl");
                w.field_str(k!("label"), label);
                w.field_u64(k!("value"), u64::from(*value));
                w.field_u64(k!("pages"), u64::from(*pages));
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::Segmented {
                label,
                value,
                options,
                on,
            } => {
                w.tag("segmented");
                w.field_str(k!("label"), label);
                w.field_str(k!("value"), value);
                w.field_val(k!("options"), options);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::RadioGroup {
                label,
                value,
                options,
                on,
            } => {
                w.tag("radioGroup");
                w.field_str(k!("label"), label);
                w.field_str(k!("value"), value);
                w.field_val(k!("options"), options);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::Icon { symbol } => {
                w.tag("icon");
                w.field_val(k!("symbol"), symbol);
            }
            #[cfg(feature = "extended-ui")]
            Self::IconButton {
                label,
                symbol,
                pressed,
                on,
            } => {
                w.tag("iconButton");
                w.field_str(k!("label"), label);
                w.field_val(k!("symbol"), symbol);
                w.field_opt_bool(k!("pressed"), pressed);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::Label { text, symbol } => {
                w.tag("label");
                w.field_str(k!("text"), text);
                w.field_val(k!("symbol"), symbol);
            }
            #[cfg(feature = "extended-ui")]
            Self::Badge { text } => {
                w.tag("badge");
                w.field_str(k!("text"), text);
            }
            #[cfg(feature = "extended-ui")]
            Self::ActivityIndicator { label } => {
                w.tag("activityIndicator");
                w.field_str(k!("label"), label);
            }
            #[cfg(feature = "extended-ui")]
            Self::Calendar(c) => {
                w.tag("calendar");
                c.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::DatePicker {
                label,
                value,
                mode,
                min,
                max,
                on,
            } => {
                w.tag("datePicker");
                w.field_str(k!("label"), label);
                w.field_str(k!("value"), value);
                w.field_val(k!("mode"), mode);
                w.field_opt_str(k!("min"), min);
                w.field_opt_str(k!("max"), max);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::Menu { label, items } => {
                w.tag("menu");
                w.field_str(k!("label"), label);
                w.field_val(k!("items"), items);
            }
            #[cfg(feature = "extended-ui")]
            Self::EditMenu { label, items } => {
                w.tag("editMenu");
                w.field_str(k!("label"), label);
                w.field_val(k!("items"), items);
            }
            #[cfg(feature = "extended-ui")]
            Self::ActionButton { item } => {
                w.tag("actionButton");
                w.field_val(k!("item"), &**item);
            }
            #[cfg(feature = "extended-ui")]
            Self::QuickAction { item } => {
                w.tag("quickAction");
                w.field_val(k!("item"), &**item);
            }
            #[cfg(feature = "extended-ui")]
            Self::Snackbar { message, item } => {
                w.tag("snackbar");
                w.field_str(k!("message"), message);
                w.field_val(k!("item"), &**item);
            }
            #[cfg(feature = "extended-ui")]
            Self::Refreshable {
                refreshing,
                item,
                body,
            } => {
                w.tag("refreshable");
                w.field_bool(k!("refreshing"), *refreshing);
                w.field_val(k!("item"), &**item);
                w.field_val(k!("body"), &**body);
            }
            #[cfg(feature = "extended-ui")]
            Self::Actions {
                label,
                items,
                panel,
                body,
            } => {
                w.tag("actions");
                w.field_str(k!("label"), label);
                w.field_val(k!("items"), items);
                w.field_opt_val(k!("panel"), panel.as_deref());
                w.field_val(k!("body"), &**body);
            }
            Self::Labeled { label, value } => {
                w.tag("labeled");
                w.field_str(k!("label"), label);
                w.field_str(k!("value"), value);
            }
            #[cfg(any(feature = "extended-ui", feature = "stack-images"))]
            Self::Image {
                source,
                alt,
                height,
                fit,
            } => {
                w.tag("image");
                w.field_str(k!("source"), source);
                w.field_str(k!("alt"), alt);
                w.field_u64(k!("height"), u64::from(*height));
                w.field_val(k!("fit"), fit);
            }
            #[cfg(feature = "extended-ui")]
            Self::Avatar { name, size, source } => {
                w.tag("avatar");
                w.field_str(k!("name"), name);
                w.field_u64(k!("size"), u64::from(*size));
                w.field_opt_str(k!("source"), source);
            }
            #[cfg(feature = "extended-ui")]
            Self::Glass { material, body } => {
                w.tag("glass");
                w.field_opt_val(k!("material"), material.as_ref());
                w.field_val(k!("body"), &**body);
            }
            #[cfg(feature = "extended-ui")]
            Self::MeshGradient {
                height,
                colors,
                animated,
            } => {
                w.tag("meshGradient");
                w.field_u64(k!("height"), u64::from(*height));
                w.field_val(k!("colors"), colors);
                w.field_bool(k!("animated"), *animated);
            }
            Self::Progress {
                label,
                value,
                total,
            } => {
                w.tag("progress");
                w.field_str(k!("label"), label);
                w.field_u64(k!("value"), u64::from(*value));
                w.field_u64(k!("total"), u64::from(*total));
            }
            Self::Stepper {
                label,
                value,
                min,
                max,
                step,
                on,
            } => {
                w.tag("stepper");
                w.field_str(k!("label"), label);
                w.field_i64(k!("value"), i64::from(*value));
                w.field_i64(k!("min"), i64::from(*min));
                w.field_i64(k!("max"), i64::from(*max));
                if *step > 1 {
                    w.field_u64(k!("step"), u64::from(*step));
                }
                w.field_serde(k!("on"), on);
            }
            Self::Slider {
                label,
                value,
                min,
                max,
                step,
                symbols,
                ticks,
                on,
            } => {
                w.tag("slider");
                w.field_str(k!("label"), label);
                w.field_i64(k!("value"), i64::from(*value));
                w.field_i64(k!("min"), i64::from(*min));
                w.field_i64(k!("max"), i64::from(*max));
                if *step > 1 {
                    w.field_u64(k!("step"), u64::from(*step));
                }
                w.field_opt_val(k!("symbols"), symbols.as_deref());
                w.field_true(k!("ticks"), *ticks);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::CopyableText { text, copy } => {
                w.tag("copyableText");
                w.field_str(k!("text"), text);
                w.field_val(k!("copy"), &**copy);
            }
            #[cfg(feature = "extended-ui")]
            Self::Code { text, copy } => {
                w.tag("code");
                w.field_str(k!("text"), text);
                w.field_opt_val(k!("copy"), copy.as_deref());
            }
            #[cfg(feature = "extended-ui")]
            Self::Destination {
                selected,
                title,
                detail,
                symbol,
                on,
            } => {
                w.tag("destination");
                w.field_true(k!("selected"), *selected);
                w.field_str(k!("title"), title);
                w.field_str(k!("detail"), detail);
                w.field_val(k!("symbol"), symbol);
                w.field_serde(k!("on"), on);
            }
            #[cfg(feature = "extended-ui")]
            Self::SidebarRow(r) => {
                w.tag("sidebarRow");
                r.write_fields(w);
            }
            #[cfg(feature = "extended-ui")]
            Self::Disclosure {
                label,
                sidebar_detail,
                expanded,
                on,
                children,
            } => {
                w.tag("disclosure");
                w.field_str(k!("label"), label);
                w.field_opt_str(k!("sidebarDetail"), sidebar_detail);
                w.field_bool(k!("expanded"), *expanded);
                w.field_serde(k!("on"), on);
                w.field_val(k!("children"), children);
            }
            #[cfg(feature = "extended-ui")]
            Self::Transition {
                effect,
                value,
                body,
            } => {
                w.tag("transition");
                w.field_val(k!("effect"), effect);
                w.field_str(k!("value"), value);
                w.field_val(k!("body"), &**body);
            }
            Self::PageSearch { search, body } => {
                w.tag("pageSearch");
                w.field_val(k!("search"), &**search);
                w.field_val(k!("body"), &**body);
            }
            Self::RowChanges { changes } => {
                w.tag("rowChanges");
                w.field_val(k!("changes"), changes);
            }
            Self::Retained {
                name,
                version,
                body,
            } => {
                w.tag("retained");
                w.field_str(k!("name"), name);
                w.field_str(k!("version"), version);
                w.field_opt_val(k!("body"), body.as_deref());
            }
            Self::Styled { style, body } => {
                w.tag("styled");
                w.field_val(k!("style"), &**style);
                w.field_val(k!("body"), &**body);
            }
            Self::Keyed { key, body } => {
                w.tag("keyed");
                w.field_str(k!("key"), key);
                w.field_val(k!("body"), &**body);
            }
            Self::PlainRow(tuple) => {
                tuple.write_wire(w);
                return;
            }
        }
        w.byte(b'}');
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{from_value, json, to_value};
    #[derive(Deserialize, Serialize, Debug, PartialEq)]
    enum Action {
        Draft,
        Create,
        Done(u32),
    }

    #[test]
    fn stack_conditions_and_modifier_are_lazy_and_keep_ids_and_back() {
        let mut navigation = crate::Navigation::new(2u32);
        navigation.push(3);
        let built = || {
            navigation.stack(Action::Draft, |item| {
                (
                    item.to_string(),
                    Page::new(item.to_string(), View::text("")),
                )
            })
        };
        let original = to_value(built()).unwrap();
        let lazy = built()
            .when(false, |_| panic!("false must stay lazy"))
            .when_some(None::<u8>, |_, _| panic!("None must stay lazy"));
        assert_eq!(to_value(lazy).unwrap(), original);
        let label = String::from("Borrowed");
        let ordered = to_value(
            built()
                .when(true, |stack| stack.back_label("First"))
                .when_some(Some(label.as_str()), |stack, value| stack.back_label(value))
                .modifier(|stack| stack.back_label("Last")),
        )
        .unwrap();
        assert_eq!(ordered["backLabel"], "Last");
        assert_eq!(label, "Borrowed");
        assert_eq!(ordered["back"], "Draft");
        assert_eq!(ordered["pages"], original["pages"]);
        assert_eq!(ordered["pages"][0]["id"], "2");
        assert_eq!(ordered["pages"][1]["id"], "3");
        struct Label(String);
        let moved = Label(String::from("Moved"));
        let moved = built().modifier(move |stack| stack.back_label(moved.0));
        assert_eq!(to_value(moved).unwrap()["backLabel"], "Moved");
    }

    #[test]
    fn hidden_stack_indexed_accepts_ready_ids_and_matches_stack_indexed() {
        let mut navigation = crate::Navigation::new(2u32);
        navigation.push(3);
        navigation.push(2);
        let indexed = navigation.stack_indexed(0u8, |depth, item| {
            (
                format!("{item}-{depth}"),
                Page::new(item.to_string(), View::text("")),
            )
        });
        let ready = navigation.__sloy_stack_indexed(0u8, |depth, item| {
            (
                format!("{item}-{depth}"),
                Page::new(item.to_string(), View::text("")),
            )
        });
        let ready_wire = to_value(ready).unwrap();
        assert_eq!(to_value(indexed).unwrap(), ready_wire);
        assert_eq!(ready_wire["pages"][0]["id"], "2-0");
        assert_eq!(ready_wire["pages"][1]["id"], "3-1");
        assert_eq!(ready_wire["pages"][2]["id"], "2-2");
        assert_eq!(ready_wire["back"], 0);
    }

    #[test]
    fn stack_indexed_passes_zero_based_depth_and_preserves_stack() {
        let mut navigation = crate::Navigation::new(2);
        navigation.push(3);
        navigation.push(2);
        let indexed = navigation.stack_indexed(0, |depth, item| {
            let key = format!("{item}-{depth}");
            (key, Page::new(item.to_string(), View::text("")))
        });
        let ids: Vec<_> = indexed.pages.iter().map(|page| page.id.as_str()).collect();
        assert_eq!(ids, ["2-0", "3-1", "2-2"]);

        let plain = navigation.stack(0, |item| {
            (*item, Page::new(item.to_string(), View::text("")))
        });
        let ids: Vec<_> = plain.pages.iter().map(|page| page.id.as_str()).collect();
        assert_eq!(ids, ["2", "3", "2"]);
    }

    #[test]
    #[cfg(feature = "extended-ui")]
    fn choices_and_accessible_symbols_survive_mapping() {
        use crate::{Icon, RadioOption};
        let v = View::card([
            View::icon(Icon::Star),
            View::icon_button("Add", Icon::Plus, 2),
            View::toggle_icon_button("Favorite", "♥", false, 3),
            View::radio_group(
                "Plan",
                "day",
                [
                    RadioOption::new("day", "Daily"),
                    RadioOption::new("year", "Yearly")
                        .detail("Unavailable")
                        .disabled(true),
                ],
                4,
            ),
        ])
        .map(Action::Done);
        let wire = to_value(v).unwrap();
        let items = &wire["children"];
        assert_eq!(items[0], json!({"kind":"icon","symbol":{"icon":"star"}}));
        assert_eq!(
            items[1],
            json!({"kind":"iconButton","label":"Add","symbol":{"icon":"plus"},"on":{"Done":2}})
        );
        assert_eq!(items[2]["pressed"], false);
        assert_eq!(items[2]["symbol"], "♥");
        assert_eq!(
            items[3],
            json!({"kind":"radioGroup","label":"Plan","value":"day","options":[
            {"value":"day","label":"Daily"},
            {"value":"year","label":"Yearly","detail":"Unavailable","disabled":true},
        ],"on":{"Done":4}})
        );
    }

    #[test]
    #[cfg(feature = "extended-ui")]
    fn local_date_bounds_survive_wrappers_and_action_mapping() {
        let view = View::date_picker("Date", "2027-01-01", 1)
            .padding(4)
            .key("day")
            .transition(Transition::Fade, 1)
            .date_range("2026-12-20", "2027-01-03")
            .map(|n| n + 1);
        let mut value = to_value(view).unwrap();
        while let Some(body) = value.get_mut("body").map(serde_json::Value::take) {
            value = body;
        }
        assert_eq!(
            value,
            json!({"kind":"datePicker","mode":"date","label":"Date",
            "value":"2027-01-01","on":2,"min":"2026-12-20","max":"2027-01-03"})
        );
    }

    #[test]
    #[cfg(feature = "extended-ui")]
    fn groups_and_recovery_actions_keep_their_identifiers_and_map_child_events() {
        let view = View::column([
            View::filter_chips(
                "Темы",
                [FilterChip::new(7, "Книги", true, 1).disabled(true)],
            ),
            View::empty_state(
                "Пусто",
                "Добавьте книгу",
                crate::Icon::Plus,
                Some(("Новая", 2)),
            ),
            View::notice("Без сети", crate::Icon::Refresh, Some(("Повторить", 3))),
            View::notice("Сохранено", crate::Icon::Done, None),
        ])
        .map(|n| n + 10);
        let items = &to_value(view).unwrap()["children"];
        assert_eq!(
            items[0]["items"][0],
            json!({"id":"7","label":"Книги","selected":true,"on":11,"disabled":true})
        );
        assert_eq!(items[1]["action"], json!(["Новая", 12]));
        assert_eq!(items[2]["action"], json!(["Повторить", 13]));
        assert!(items[3].get("action").is_none());
    }

    #[test]
    #[cfg(any(feature = "extended-ui", feature = "stack-images"))]
    fn stack_images_preserve_dimensions_and_alt_text_across_mapping() {
        let body = View::column([
            View::image("coast.svg", "Берег", 0, ImageFit::Contain),
            View::image("/api/images/7.svg", "", u16::MAX, ImageFit::Cover),
            View::toggle_button("В избранное", false, 7_u8),
        ]);
        let page = Page::new("Каталог", body).map(u32::from);
        let stack = Scene::from(Stack::new("catalog", page, 0));
        let children = &to_value(stack).unwrap()["pages"][0]["page"]["body"]["children"];
        assert_eq!(
            children[0],
            json!({"kind":"image","source":"coast.svg","alt":"Берег","height":1,"fit":"contain"})
        );
        assert_eq!(
            children[1],
            json!({"kind":"image","source":"/api/images/7.svg","alt":"","height":4096,"fit":"cover"})
        );
        assert_eq!(children[2]["on"], 7);
    }

    #[test]
    #[cfg(feature = "extended-ui")]
    fn avatars_keep_sources_and_sizing_across_mapping() {
        let view = View::<u8>::row([
            View::avatar("Саша", 1),
            View::avatar_image("Мария", "face.jpg", 56),
        ])
        .map(u32::from);
        let children = &to_value(view).unwrap()["children"];
        assert_eq!(
            children[0],
            json!({"kind":"avatar","name":"Саша","size":16})
        );
        assert_eq!(children[1]["source"], "face.jpg");
    }

    #[test]
    #[cfg(feature = "extended-ui")]
    fn gradient_is_decorative_and_limits_its_wire_values() {
        let view: View<()> = View::<i32>::mesh_gradient(5000, [0xffffffff, 0, 1, 2], false)
            .map(|_| panic!("no action"));
        assert_eq!(
            to_value(view).unwrap(),
            json!({"kind":"meshGradient", "height":4096, "colors":[16777215,0,1,2], "animated":false})
        );
    }

    #[test]
    fn form_events_round_trip() {
        let message: UiEvent<Action> = from_value(json!({"toggle":[{"Done":17},true]})).unwrap();
        assert_eq!(message, UiEvent::Toggle(Action::Done(17), true));
        assert!(from_value::<UiEvent<Action>>(json!({"input":["Draft",false]})).is_err());
        let view = View::submit_field("Имя", "🥝", Action::Draft, Action::Create).key("draft");
        assert_eq!(
            to_value(view).unwrap(),
            json!({"kind":"keyed","key":"draft",
            "body":{"kind":"field","label":"Имя","value":"🥝","on":"Draft","submit":"Create"}})
        );
    }

    #[test]
    #[cfg(feature = "stack")]
    fn search_and_selection_are_owned_by_the_model() {
        let page = Page::new(
            "Маршруты",
            View::list([View::navigation_link("Север", true, Action::Done(7)).key(7)]),
        )
        .searchable(Search::new("Поиск", "се", Action::Draft).submit(Action::Done(7)))
        .toolbar([
            ToolbarItem::new(Placement::Navigation, "Назад", "‹", Action::Create).collapsed_only(),
        ]);
        let frame = to_value(page).unwrap();
        assert_eq!(
            frame["search"],
            json!({"label":"Поиск","value":"се","on":"Draft","submit":{"Done":7}})
        );
        assert_eq!(
            frame["body"]["children"][0]["body"]["kind"],
            "navigationLink"
        );
        assert_eq!(frame["body"]["children"][0]["body"]["selected"], true);
        assert_eq!(frame["toolbar"][0]["collapsedOnly"], true);
    }

    #[test]
    #[cfg(feature = "stack")]
    fn placement_is_independent_of_screen_size() {
        let scene: Scene<_> = Page::new("Plan", View::list([]))
            .toolbar([
                ToolbarItem::new(Placement::Compose, "Add", "+ ", Action::Create).priority(83),
                ToolbarItem::new(Placement::Secondary, "Archive", "↓", Action::Done(1)).menu_only(),
            ])
            .into();
        let frame = to_value(scene).unwrap();
        assert_eq!(frame["kind"], "page");
        assert_eq!(frame["toolbar"][0]["placement"], "compose");
        assert_eq!(frame["toolbar"][0]["priority"], 83);
        assert!(frame["toolbar"][0].get("menuOnly").is_none());
        assert_eq!(frame["toolbar"][1]["menuOnly"], true);
        assert!(frame.get("axis").is_none());
    }

    #[test]
    #[cfg(feature = "extended-ui")]
    fn alert_keeps_the_original_wire_and_adds_only_requested_fields_and_actions() {
        let question = Alert::new("q", "Save", "Changed", 0).confirm("OK", 1);
        assert_eq!(
            to_value(&question).unwrap(),
            json!({"id":"q","title":"Save","message":"Changed","dismiss":0,
                   "action":{"label":"OK","on":1,"destructive":false}})
        );
        let alert = question
            .primary(AlertAction::new("Save", 1).disabled(true))
            .field(crate::FormField::new("Name", "", 2).clear_button("Clear"))
            .actions([AlertAction::new("Erase", 3).destructive()]);
        let wire = to_value(alert).unwrap();
        assert_eq!(wire["action"]["disabled"], true);
        assert_eq!(wire["fields"][0]["clearButton"], "Clear");
        assert_eq!(wire["fields"][0]["on"], 2);
        assert_eq!(
            wire["actions"],
            json!([{"label":"Erase","on":3,"destructive":true}])
        );
    }

    #[cfg(feature = "extended-ui")]
    #[test]
    fn replacing_a_sheet_keeps_one_base_and_stable_picker_values() {
        let form = || {
            Sheet::new(
                "item",
                "Вещь",
                View::picker("Категория", "docs", [("docs", "Документы")], Action::Draft),
                Action::Draft,
                Action::Create,
            )
        };
        let page: Scene<_> = Page::new("Список", View::list([])).into();
        assert!(to_value(form()).unwrap().get("detent").is_none());
        assert!(to_value(form()).unwrap().get("backgroundDimmed").is_none());
        for dimmed in [false, true] {
            assert_eq!(
                to_value(form().background_dimmed(dimmed)).unwrap()["backgroundDimmed"],
                dimmed
            );
        }
        for (height, wire) in [
            (SheetDetent::Small, "small"),
            (SheetDetent::Medium, "medium"),
            (SheetDetent::Large, "large"),
            (SheetDetent::FullScreen, "fullScreen"),
        ] {
            assert_eq!(
                to_value(form().presentation_detent(height)).unwrap()["detent"],
                wire
            );
        }
        assert!(
            to_value(
                form()
                    .presentation_detent(SheetDetent::Large)
                    .presentation_detent(None)
            )
            .unwrap()
            .get("detent")
            .is_none()
        );
        let value = to_value(
            page.sheet(form()).sheet(
                form()
                    .labels("Назад", "Создать")
                    .disabled(true)
                    .confirm_discard("Изменения будут потеряны.")
                    .presentation_detent(SheetDetent::Medium)
                    .interactive_dismiss_disabled(true),
            ),
        )
        .unwrap();
        assert_eq!(value["kind"], "presented");
        assert_eq!(value["base"]["kind"], "page");
        assert_eq!(value["sheet"]["confirmLabel"], "Создать");
        assert_eq!(value["sheet"]["disabled"], true);
        assert_eq!(value["sheet"]["interactiveDismissDisabled"], true);
        assert_eq!(value["sheet"]["detent"], "medium");
        assert_eq!(
            value["sheet"]["discardMessage"],
            "Изменения будут потеряны."
        );
        assert_eq!(
            value["sheet"]["body"]["options"][0],
            json!(["docs", "Документы"])
        );
    }

    #[test]
    fn navigation_title_wraps_views_and_renames_pages_without_extra_fields() {
        let body = || View::button("Open", Action::Done(1)).key("open").padding(8);
        let page = body().navigation_title("Profile");
        assert_eq!(
            to_value(&page).unwrap(),
            to_value(Page::new("Profile", body())).unwrap()
        );
        let wire = to_value(&page).unwrap();
        assert_eq!(wire["title"], "Profile");
        assert_eq!(wire["body"]["kind"], "keyed");
        assert_eq!(wire["body"]["key"], "open");

        let mapped = View::button("Next", Action::Create)
            .navigation_title("Mapped")
            .map(|action| match action {
                Action::Done(n) => n,
                _ => 7,
            });
        let mapped = to_value(mapped).unwrap();
        assert_eq!(mapped["title"], "Mapped");
        assert_eq!(mapped["body"]["on"], 7);

        let base = || {
            let page = Page::new("Old", View::text("Body"))
                .on_appear(Action::Done(3))
                .overlay(View::text("Overlay"));
            #[cfg(feature = "extended-ui")]
            let page = page.subtitle("Subtitle").inline_title();
            #[cfg(feature = "stack")]
            let page = page.toolbar([ToolbarItem::text(
                Placement::Primary,
                "Save",
                Action::Create,
            )]);
            page
        };
        let before = to_value(base()).unwrap();
        let after = to_value(base().navigation_title("New")).unwrap();
        let mut expected = before.clone();
        expected["title"] = json!("New");
        assert_eq!(after, expected);
        assert_eq!(after["onAppear"], json!({"Done": 3}));
        assert_eq!(after["overlay"]["text"], "Overlay");
        #[cfg(feature = "extended-ui")]
        assert_eq!(
            (&after["subtitle"], &after["inlineTitle"]),
            (&json!("Subtitle"), &json!(true))
        );
        #[cfg(feature = "stack")]
        assert_eq!(after["toolbar"][0]["label"], "Save");
    }

    #[test]
    fn page_conditions_and_modifier_are_lazy_and_keep_fields_without_clone() {
        fn base() -> Page<Action> {
            let page = Page::new("Title", View::text("Body"))
                .on_appear(Action::Done(1))
                .overlay(View::text("Layer"));
            #[cfg(feature = "extended-ui")]
            let page = page.subtitle("Sub");
            #[cfg(feature = "stack")]
            let page = page.toolbar([ToolbarItem::text(
                Placement::Primary,
                "Save",
                Action::Create,
            )]);
            page
        }
        let expected = to_value(base()).unwrap();
        assert_eq!(
            to_value(base().when(false, |_| panic!("false must stay lazy"))).unwrap(),
            expected
        );
        assert_eq!(
            to_value(base().when_some(None::<u8>, |_, _| panic!("None must stay lazy"))).unwrap(),
            expected
        );
        let changed = to_value(base().when(true, |page| page.navigation_title("Changed"))).unwrap();
        let mut changed_expected = expected.clone();
        changed_expected["title"] = json!("Changed");
        assert_eq!(changed, changed_expected);

        let label = String::from("Filled");
        let filled = to_value(base().when_some(Some(label.as_str()), |page, label| {
            page.navigation_title(label)
        }))
        .unwrap();
        let mut filled_expected = expected.clone();
        filled_expected["title"] = json!("Filled");
        assert_eq!(filled, filled_expected);
        assert_eq!(label, "Filled");

        fn shared(page: Page<Action>) -> Page<Action> {
            page.navigation_title("Shared")
        }
        assert_eq!(
            to_value(Page::new("X", View::text("Body")).modifier(shared)).unwrap()["title"],
            "Shared"
        );

        struct OnlyOnce(String);
        let moved = OnlyOnce(String::from("Moved"));
        let page = base().modifier(move |page| page.navigation_title(moved.0));
        assert_eq!(to_value(page).unwrap()["title"], "Moved");
        let moved = OnlyOnce(String::from("Some"));
        let page = base().when_some(Some(moved), |page, extra| page.navigation_title(extra.0));
        assert_eq!(to_value(page).unwrap()["title"], "Some");

        let borrowed = String::from("Borrowed");
        let page = base().modifier(|page| page.navigation_title(borrowed.as_str()));
        assert_eq!(to_value(page).unwrap()["title"], "Borrowed");
        assert_eq!(borrowed, "Borrowed");
    }

    #[test]
    fn scene_conditions_and_modifier_are_lazy_and_compose_without_clone() {
        fn base() -> Scene<Action> {
            Page::new("Docs", View::text("Body"))
                .on_appear(Action::Done(1))
                .into()
        }
        let expected = to_value(base()).unwrap();
        assert_eq!(
            to_value(base().when(false, |_| panic!("false must stay lazy"))).unwrap(),
            expected
        );
        assert_eq!(
            to_value(base().when_some(None::<u8>, |_, _| panic!("None must stay lazy"))).unwrap(),
            expected
        );
        let themed =
            to_value(base().when(true, |scene| scene.theme(crate::Theme::hig().radius(12))))
                .unwrap();
        assert_eq!(themed["kind"], "themed");
        assert_eq!(themed["theme"]["radius"], 12);
        assert_eq!(themed["base"], expected);
        let material = to_value(
            base().when_some(Some(crate::Theme::material3()), |scene, theme| {
                scene.theme(theme)
            }),
        )
        .unwrap();
        assert_eq!(material["theme"]["name"], "material3");

        let radius = 8u8;
        let borrowed = to_value(base().when_some(Some(&radius), |scene, radius| {
            scene.theme(crate::Theme::hig().radius(*radius))
        }))
        .unwrap();
        assert_eq!(borrowed["theme"]["radius"], 8);
        assert_eq!(radius, 8);

        fn shared(scene: Scene<Action>) -> Scene<Action> {
            scene.theme(crate::Theme::material3())
        }
        assert_eq!(
            to_value(base().modifier(shared)).unwrap()["theme"]["name"],
            "material3"
        );
        struct Once(String);
        let captured = Once(String::from("hig"));
        let moved = base().modifier(move |scene| scene.theme(crate::Theme::new(captured.0)));
        assert_eq!(to_value(moved).unwrap()["theme"]["name"], "hig");
        let name = String::from("borrow");
        let borrowed_name = base().modifier(|scene| scene.theme(crate::Theme::new(name.as_str())));
        assert_eq!(to_value(borrowed_name).unwrap()["theme"]["name"], "borrow");
        assert_eq!(name, "borrow");
    }

    #[test]
    #[cfg(feature = "extended-ui")]
    fn sheet_conditions_are_lazy_and_keep_alert_theme_and_existing_slot() {
        fn sheet(title: &str) -> Sheet<Action> {
            Sheet::new(
                "edit",
                title,
                View::text("Form"),
                Action::Draft,
                Action::Create,
            )
        }
        fn page() -> Page<Action> {
            Page::new("Docs", View::text("Body")).on_appear(Action::Done(1))
        }
        let original = to_value(Scene::from(page())).unwrap();
        assert_eq!(
            to_value(page().sheet_if(false, || panic!("false must stay lazy"))).unwrap(),
            original
        );
        assert_eq!(
            to_value(page().sheet_item(None::<u8>, |_| panic!("None must stay lazy"))).unwrap(),
            original
        );
        assert_eq!(
            to_value(Scene::from(page()).sheet_if(false, || panic!("false must stay lazy")))
                .unwrap(),
            original
        );

        let presented = to_value(page().sheet_if(true, || sheet("One"))).unwrap();
        assert_eq!(presented["kind"], "presented");
        assert_eq!(presented["sheet"]["title"], "One");
        assert_eq!(presented["base"], original);
        assert_eq!(presented["base"]["onAppear"], json!({"Done": 1}));

        struct Label(String);
        let title = Label(String::from("Moved"));
        let moved = page().sheet_if(true, move || {
            Sheet::new(
                "edit",
                title.0,
                View::text("Form"),
                Action::Draft,
                Action::Create,
            )
        });
        assert_eq!(to_value(moved).unwrap()["sheet"]["title"], "Moved");

        let names = [String::from("Alpha"), String::from("Beta")];
        let picked = page().sheet_item(names.first(), |name| {
            Sheet::new(
                "edit",
                name.as_str(),
                View::text("Form"),
                Action::Draft,
                Action::Create,
            )
        });
        assert_eq!(to_value(picked).unwrap()["sheet"]["title"], "Alpha");
        assert_eq!(names.len(), 2);

        let alert_scene =
            || Scene::from(page()).alert(Alert::new("notice", "Notice", "Message", Action::Draft));
        let expected_alert = to_value(alert_scene().sheet(sheet("Form"))).unwrap();
        let actual_alert =
            to_value(alert_scene().sheet_item(Some("item"), |_| sheet("Form"))).unwrap();
        assert_eq!(actual_alert, expected_alert);
        assert_eq!(actual_alert["kind"], "alert");
        assert_eq!(actual_alert["base"]["kind"], "presented");
        assert_eq!(actual_alert["base"]["sheet"]["title"], "Form");

        let themed_scene = || Scene::from(page()).theme(crate::Theme::hig().radius(8));
        let expected_themed = to_value(themed_scene().sheet(sheet("Form"))).unwrap();
        let actual_themed = to_value(themed_scene().sheet_if(true, || sheet("Form"))).unwrap();
        assert_eq!(actual_themed, expected_themed);
        assert_eq!(actual_themed["kind"], "themed");
        assert_eq!(actual_themed["base"]["kind"], "presented");
        assert_eq!(actual_themed["theme"]["radius"], 8);

        let replaced = to_value(
            Scene::from(page())
                .sheet(sheet("Old"))
                .sheet_if(true, || sheet("New")),
        )
        .unwrap();
        assert_eq!(replaced["kind"], "presented");
        assert_eq!(replaced["sheet"]["title"], "New");
        let replaced_item = to_value(Scene::from(page()).sheet(sheet("Old")).sheet_item(
            Some("Beta"),
            |name| {
                Sheet::new(
                    "edit",
                    name,
                    View::text("Form"),
                    Action::Draft,
                    Action::Create,
                )
            },
        ))
        .unwrap();
        assert_eq!(replaced_item["sheet"]["title"], "Beta");

        let kept = Scene::from(page()).sheet(sheet("Old"));
        let expected_kept = to_value(Scene::from(page()).sheet(sheet("Old"))).unwrap();
        let conditional = to_value(
            Scene::from(page())
                .sheet(sheet("Old"))
                .sheet_if(false, || panic!("false must stay lazy"))
                .sheet_item(None::<u8>, |_| panic!("None must stay lazy")),
        )
        .unwrap();
        assert_eq!(conditional, expected_kept);
        assert_eq!(to_value(kept).unwrap(), expected_kept);
        assert_eq!(conditional["kind"], "presented");
        assert_eq!(conditional["sheet"]["title"], "Old");
    }

    #[test]
    #[cfg(feature = "extended-ui")]
    fn stack_and_page_sheet_methods_delegate_and_keep_ids_back_and_appear() {
        fn sheet(title: &str) -> Sheet<Action> {
            Sheet::new(
                "edit",
                title,
                View::text("Form"),
                Action::Draft,
                Action::Create,
            )
        }
        fn stack() -> Stack<Action> {
            Stack::new(
                "home",
                Page::new("Home", View::text("Home")).on_appear(Action::Done(2)),
                Action::Draft,
            )
            .push("detail-7", Page::new("Detail", View::text("Detail")))
        }
        let original = to_value(Scene::from(stack())).unwrap();
        assert_eq!(
            to_value(stack().sheet_if(false, || panic!("false must stay lazy"))).unwrap(),
            original
        );
        assert_eq!(
            to_value(stack().sheet_item(None::<u8>, |_| panic!("None must stay lazy"))).unwrap(),
            original
        );
        assert_eq!(original["kind"], "stack");
        assert_eq!(original["pages"][0]["id"], "home");
        assert_eq!(original["pages"][0]["page"]["onAppear"], json!({"Done": 2}));
        assert_eq!(original["pages"][1]["id"], "detail-7");
        assert_eq!(original["back"], "Draft");

        let presented = to_value(stack().sheet_if(true, || sheet("Form"))).unwrap();
        assert_eq!(presented["kind"], "presented");
        assert_eq!(presented["base"], original);
        assert_eq!(presented["sheet"]["title"], "Form");

        let names = [String::from("First")];
        let picked = to_value(stack().sheet_item(names.first(), |name| {
            Sheet::new(
                "edit",
                name.as_str(),
                View::text("Form"),
                Action::Draft,
                Action::Create,
            )
        }))
        .unwrap();
        assert_eq!(picked["base"], original);
        assert_eq!(picked["sheet"]["title"], "First");
        assert_eq!(names.len(), 1);

        let page = || Page::new("Docs", View::text("Body")).on_appear(Action::Done(4));
        let page_scene = to_value(Scene::from(page())).unwrap();
        assert_eq!(
            to_value(page().sheet_item(Some("Title"), |title| {
                Sheet::new(
                    "edit",
                    title,
                    View::text("Form"),
                    Action::Draft,
                    Action::Create,
                )
            }))
            .unwrap()["base"],
            page_scene
        );
    }
}
