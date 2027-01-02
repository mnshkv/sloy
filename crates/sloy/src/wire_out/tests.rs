#![allow(non_upper_case_globals)]
use super::{Wire, Writer};
use crate::{
    App, Application, Attachment, Block, Border, Bridge, Changes, FilterChip, Insets, Layout,
    Length, Local, LocalMessage, LocalState, MenuAction, Opacity, Page, RecordMessage, RecordState,
    Retained, RowHeight, Runtime, Scene, Search, Sheet, Split, Stack, Stored, Symbol, Theme, UiApp,
    UiEvent, View, ViewStyle,
};
use serde::{Deserialize, Serialize};

#[cfg(feature = "extended-ui")]
use crate::{
    AccessoryBar, ActionItem, BottomToolbar, Calendar, ColorPanel, ControlLabel, FormField,
    FormSection, Glass, GrowingEditor, MenuPanel, MenuStyle, Popover, RadioOption, RowLabel,
    ScrollEdgeEffect, Shortcut, SidebarRow, SidebarSplit, TabBar, TextRun,
};

#[cfg(feature = "extended-ui")]
use crate::accessory::AccessoryLayout;
use crate::retained::RetainedApp;
use crate::view::{RowTuple, TabContent, Tabs};

macro_rules! opt_of {
    ($r:expr, $e:expr) => {
        if $r.boolean() { None } else { Some($e) }
    };
}

fn assert_wire_eq<T: Wire + Serialize + ?Sized>(value: &T) {
    let mut out = Vec::new();
    let mut w = Writer {
        out: &mut out,
        failed: false,
    };
    value.write_wire(&mut w);
    assert!(!w.failed, "unexpected serialization failure");
    let expected = serde_json::to_vec(value).unwrap();
    assert_eq!(
        out,
        expected,
        "JSON mismatch for {}",
        serde_json::to_string(value).unwrap()
    );
}

fn pick<T: Copy>(items: &[T], r: &mut Rng) -> T {
    items[r.below(items.len())]
}

struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn boolean(&mut self) -> bool {
        self.next() & 1 != 0
    }
    fn num_u16(&mut self) -> u16 {
        const POOL: &[u16] = &[0, 1, 2, 43, 44, 255, 256, 1024, 65535];
        if self.boolean() {
            pick(POOL, self)
        } else {
            self.next() as u16
        }
    }
    fn num_u8(&mut self) -> u8 {
        const POOL: &[u8] = &[0, 1, 2, 15, 100, 255];
        if self.boolean() {
            pick(POOL, self)
        } else {
            self.next() as u8
        }
    }
    fn num_u32(&mut self) -> u32 {
        const POOL: &[u32] = &[0, 1, 2, 255, 65536, 16777216, 0xdead_beef, u32::MAX];
        if self.boolean() {
            pick(POOL, self)
        } else {
            self.next() as u32
        }
    }
    fn num_u64(&mut self) -> u64 {
        self.next()
    }
    fn num_usize(&mut self) -> usize {
        const POOL: &[usize] = &[0, 1, 31, 32, 33, 44, 128, 1024, 65535];
        if self.boolean() {
            pick(POOL, self)
        } else {
            self.below(100_000)
        }
    }
    fn num_i32(&mut self) -> i32 {
        const POOL: &[i32] = &[i32::MIN, -100, -1, 0, 1, 2, 3, 100, i32::MAX];
        if self.boolean() {
            pick(POOL, self)
        } else {
            self.next() as i32
        }
    }
    #[cfg(feature = "extended-ui")]
    fn ch(&mut self) -> char {
        const POOL: &[char] = &[
            'a', 'Z', '0', '"', '\\', '\n', '\0', 'é', '🪿', '\u{7f}', '\u{1b}',
        ];
        pick(POOL, self)
    }
    fn string(&mut self) -> String {
        const POOL: &[&str] = &[
            "",
            "",
            "a",
            "hello world",
            "quote \" and slash \\ and /",
            "\0\u{1}\u{7}\u{8}\t\n\u{b}\u{c}\r\u{1f}",
            "Включая кириллицу\nи табуляцию\t",
            "emoji 🪿🙂👨‍👩‍👧 and 中文",
            "line\u{2028}para\u{2029}zwj\u{200d}\u{fe0f}",
            "\u{7f}\u{ff}\u{80}",
            "mid\"\\end",
        ];
        if self.below(12) == 0 {
            return "\"\\🪿\0".repeat(300);
        }
        (pick(POOL, self)).to_owned()
    }
    fn opt_string(&mut self) -> Option<String> {
        opt_of!(self, self.string())
    }
    fn action(&mut self) -> TestAction {
        match self.below(5) {
            0 => TestAction::Noop,
            1 => TestAction::Num(self.num_u64()),
            2 => TestAction::Text(self.string()),
            3 => TestAction::Pair(self.num_u32(), self.boolean()),
            _ => TestAction::Obj {
                name: self.string(),
                flag: self.boolean(),
                val: opt_of!(self, self.num_u16()),
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
enum TestAction {
    Noop,
    Num(u64),
    Text(String),
    Pair(u32, bool),
    Obj {
        name: String,
        flag: bool,
        val: Option<u16>,
    },
}

fn sample_symbol(r: &mut Rng) -> Symbol {
    match r.below(3) {
        0 => Symbol::Text(r.string()),
        1 => Symbol::Icon {
            icon: pick(ALL_Icon, r),
        },
        _ => Symbol::Asset { asset: r.string() },
    }
}

#[cfg(feature = "extended-ui")]
fn sample_row_label(r: &mut Rng) -> RowLabel {
    RowLabel {
        title: r.string(),
        subtitle: r.string(),
        value: r.string(),
        symbol: opt_of!(r, sample_symbol(r)),
        accessory: opt_of!(r, sample_symbol(r)),
    }
}

fn sample_insets(r: &mut Rng) -> Insets {
    Insets::new(r.num_u16(), r.num_u16(), r.num_u16(), r.num_u16())
}

fn sample_row_height(r: &mut Rng) -> RowHeight {
    if r.boolean() {
        RowHeight::estimated(r.num_u16())
    } else {
        RowHeight::from(r.num_u16())
    }
}

fn sample_theme(r: &mut Rng) -> Theme {
    let mut t = match r.below(3) {
        0 => Theme::new(r.string()),
        1 => Theme::hig(),
        _ => Theme::material3(),
    };
    if r.boolean() {
        t = t.kit_colors();
    }
    if r.boolean() {
        t = t.radius(r.num_u8());
    }
    if r.boolean() {
        t = t.spacing(r.num_u8());
    }
    if r.boolean() {
        t = t.control_height(r.num_u8());
    }
    for _ in 0..r.below(5) {
        t = t.color(pick(ALL_ColorRole, r), r.num_u32(), r.num_u32());
    }
    t
}

#[cfg(feature = "extended-ui")]
fn sample_glass(r: &mut Rng) -> Glass {
    let mut g = match r.below(3) {
        0 => Glass::default(),
        1 => Glass::clear(),
        _ => Glass::prominent(),
    };
    if r.boolean() {
        g = g.size(pick(ALL_ControlSize, r));
    }
    if r.boolean() {
        g = g.active(r.boolean());
    }
    if r.boolean() {
        g = g.tint(pick(ALL_ColorRole, r));
    }
    if r.boolean() {
        g = g.radius(r.num_u16());
    }
    if r.boolean() {
        g = g.refraction(r.num_u8());
    }
    if r.boolean() {
        g = g.interactive(r.boolean());
    }
    g
}

#[cfg(feature = "extended-ui")]
fn sample_popover(r: &mut Rng) -> Popover {
    let mut p =
        Popover::new(r.string()).arrow(pick(ALL_PopoverEdge, r), pick(ALL_PopoverAlignment, r));
    if r.boolean() {
        p = p.width(r.num_u16());
    }
    if r.boolean() {
        p = p.height(r.num_u16());
    }
    p
}

#[cfg(feature = "extended-ui")]
fn sample_tab_bar(r: &mut Rng) -> TabBar {
    let mut b = TabBar::new()
        .button_size(r.num_u16())
        .icon_size(r.num_u16())
        .gap(r.num_u16())
        .padding(r.num_u16())
        .labels(r.boolean())
        .blur(r.boolean())
        .colors(
            pick(ALL_ColorRole, r),
            pick(ALL_ColorRole, r),
            pick(ALL_ColorRole, r),
        );
    if r.boolean() {
        b = b.selection_glass(sample_glass(r));
    }
    b
}

fn sample_layout(r: &mut Rng) -> Layout {
    Layout {
        gap: opt_of!(r, r.num_u16()),
        list_row_insets: opt_of!(r, [r.num_u16(), r.num_u16()]),
        align: opt_of!(r, pick(ALL_Align, r)),
        align_self: opt_of!(r, pick(ALL_Align, r)),
        push_to_end: r.boolean(),
        justify: opt_of!(r, pick(ALL_Justify, r)),
        wrap: opt_of!(r, r.boolean()),
        weight: opt_of!(r, r.num_u16()),
        width: opt_of!(
            r,
            if r.boolean() {
                Length::Fill
            } else {
                Length::Px(r.num_u16())
            }
        ),
        height: opt_of!(
            r,
            if r.boolean() {
                Length::Fill
            } else {
                Length::Px(r.num_u16())
            }
        ),
        min_width: opt_of!(r, r.num_u16()),
        max_width: opt_of!(r, r.num_u16()),
        min_height: opt_of!(r, r.num_u16()),
        max_height: opt_of!(r, r.num_u16()),
        aspect_ratio: opt_of!(r, [r.num_u16(), r.num_u16()]),
        corner_radius: opt_of!(r, r.num_u16()),
        surface: opt_of!(r, pick(ALL_Surface, r)),
        text_style: opt_of!(r, pick(ALL_TextStyle, r)),
        text_align: opt_of!(r, pick(ALL_TextAlign, r)),
        font_weight: opt_of!(r, pick(ALL_FontWeight, r)),
        italic: opt_of!(r, r.boolean()),
        monospaced_digits: opt_of!(r, r.boolean()),
        underline: opt_of!(r, r.boolean()),
        strikethrough: opt_of!(r, r.boolean()),
        line_limit: opt_of!(r, r.num_u16()),
        foreground: opt_of!(r, pick(ALL_ColorRole, r)),
        background: opt_of!(r, pick(ALL_ColorRole, r)),
        border: opt_of!(
            r,
            Border {
                width: r.num_u16(),
                color: pick(ALL_ColorRole, r)
            }
        ),
        shadow: opt_of!(r, pick(ALL_Shadow, r)),
        opacity: opt_of!(
            r,
            Opacity::new(match r.below(8) {
                0 => 0.0,
                1 => 1.0,
                2 => 0.5,
                3 => 0.1,
                _ => r.next() as f32 / u64::MAX as f32,
            })
        ),
        clipped: opt_of!(r, r.boolean()),
        isolation: opt_of!(r, r.boolean()),
    }
}

fn sample_view_style(r: &mut Rng) -> ViewStyle {
    ViewStyle {
        name: r.opt_string(),
        test_id: r.opt_string(),
        #[cfg(feature = "extended-ui")]
        popover_anchor: r.opt_string(),
        request_focus: r.opt_string(),
        theme: opt_of!(r, sample_theme(r)),
        button_style: opt_of!(r, pick(ALL_ButtonStyle, r)),
        button_role: opt_of!(r, pick(ALL_ButtonRole, r)),
        control_size: opt_of!(r, pick(ALL_ControlSize, r)),
        #[cfg(feature = "extended-ui")]
        empty_state_style: opt_of!(r, pick(ALL_EmptyStateStyle, r)),
        labels_hidden: opt_of!(r, r.boolean()),
        value_label_hidden: opt_of!(r, r.boolean()),
        list_style: opt_of!(r, pick(ALL_ListStyle, r)),
        card_style: opt_of!(r, pick(ALL_CardStyle, r)),
        disabled: opt_of!(r, r.boolean()),
        layout: opt_of!(r, Box::new(sample_layout(r))),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_form_field(r: &mut Rng) -> FormField<TestAction> {
    FormField {
        label: r.string(),
        value: r.string(),
        on: r.action(),
        submit: opt_of!(r, r.action()),
        submit_label: opt_of!(r, pick(ALL_SubmitLabel, r)),
        capitalization: opt_of!(r, pick(ALL_TextCapitalization, r)),
        autocorrect: opt_of!(r, r.boolean()),
        max_length: opt_of!(r, r.num_u16()),
        read_only: r.boolean(),
        purpose: pick(ALL_FieldPurpose, r),
        field_style: opt_of!(r, pick(ALL_FieldStyle, r)),
        placeholder: r.string(),
        clear_button: r.string(),
        hint: r.string(),
        error: r.string(),
        required: r.boolean(),
        disabled: r.boolean(),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_radio_option(r: &mut Rng) -> RadioOption {
    RadioOption {
        value: r.string(),
        label: r.string(),
        detail: r.string(),
        disabled: r.boolean(),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_menu_style(r: &mut Rng) -> MenuStyle {
    MenuStyle {
        subtitle: r.string(),
        section: r.opt_string(),
        path: (0..r.below(3)).map(|_| sample_row_label(r)).collect(),
        expanded: r.boolean(),
        control: r.boolean(),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_shortcut(r: &mut Rng) -> Shortcut {
    Shortcut {
        key: r.ch(),
        shift: r.boolean(),
        alt: r.boolean(),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_action_item(r: &mut Rng) -> ActionItem<TestAction> {
    ActionItem {
        id: r.string(),
        label: r.string(),
        on: r.action(),
        menu_style: opt_of!(r, Box::new(sample_menu_style(r))),
        symbol: opt_of!(r, sample_symbol(r)),
        selected: opt_of!(r, r.boolean()),
        disabled: r.boolean(),
        destructive: r.boolean(),
        swipe: opt_of!(r, pick(ALL_SwipeEdge, r)),
        swipe_tint: opt_of!(r, pick(ALL_SwipeTint, r)),
        shortcut: opt_of!(r, sample_shortcut(r)),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_menu_panel(r: &mut Rng) -> MenuPanel<TestAction> {
    MenuPanel {
        alignment: opt_of!(r, pick(ALL_MenuAlignment, r)),
        preview: opt_of!(r, sub_view(r, 1)),
        accessory: opt_of!(r, sub_view(r, 1)),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_calendar(r: &mut Rng) -> Calendar<TestAction> {
    Calendar {
        label: r.string(),
        value: r.string(),
        on: r.action(),
        style: pick(ALL_CalendarStyle, r),
        first_weekday: opt_of!(r, pick(ALL_Weekday, r)),
        today: r.opt_string(),
        min: r.opt_string(),
        max: r.opt_string(),
        time: opt_of!(r, (r.string(), r.string(), r.action())),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_color_panel(r: &mut Rng) -> ColorPanel<TestAction> {
    let mut p = ColorPanel::new(r.string(), r.num_u32(), r.action());
    if r.boolean() {
        p = p.opacity(r.string(), r.num_u8(), r.action());
    }
    if r.boolean() {
        p = p.swatches((0..r.below(4)).map(|_| r.num_u32()));
    }
    if r.boolean() {
        p = p.save_action(r.string(), r.action());
    }
    if r.boolean() {
        p = p.mode_labels(r.string(), r.string(), r.string());
    }
    p
}

#[cfg(feature = "extended-ui")]
fn sample_growing_editor(r: &mut Rng) -> GrowingEditor<TestAction> {
    GrowingEditor {
        label: r.string(),
        value: r.string(),
        on: r.action(),
        min_height: r.num_u16(),
        max_height: r.num_u16(),
        placeholder: r.string(),
        submit: opt_of!(r, r.action()),
        on_replace: opt_of!(r, r.action()),
        on_paste_files: opt_of!(r, r.action()),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_text_run(r: &mut Rng) -> TextRun<TestAction> {
    TextRun {
        text: r.string(),
        marks: (0..r.below(4)).map(|_| pick(ALL_Mark, r)).collect(),
        on: opt_of!(r, r.action()),
        url: r.opt_string(),
        label: r.string(),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_list_anchor(r: &mut Rng) -> crate::ListAnchor {
    let a = crate::ListAnchor::new(r.string());
    if r.boolean() { a.follow_end() } else { a }
}

fn sample_block(r: &mut Rng) -> Block {
    Block {
        id: r.string(),
        style: pick(ALL_BlockStyle, r),
        text: r.string(),
        spans: (0..r.below(3)).map(|_| sample_span(r)).collect(),
        checked: r.boolean(),
        collapsed: r.boolean(),
        file: opt_of!(r, sample_attachment(r)),
        cells: (0..r.below(3))
            .map(|_| (0..r.below(3)).map(|_| r.string()).collect())
            .collect(),
    }
}

fn sample_span(r: &mut Rng) -> crate::Span {
    crate::Span {
        start: r.num_usize(),
        end: r.num_usize(),
        mark: pick(ALL_Mark, r),
        url: r.string(),
    }
}

fn sample_attachment(r: &mut Rng) -> Attachment {
    Attachment {
        id: r.string(),
        name: r.string(),
        mime: r.string(),
        size: r.num_u64(),
    }
}

fn sample_toolbar_item(r: &mut Rng) -> crate::ToolbarItem<TestAction> {
    crate::ToolbarItem {
        #[cfg(feature = "extended-ui")]
        id: r.opt_string(),
        #[cfg(feature = "extended-ui")]
        shortcut: opt_of!(r, sample_shortcut(r)),
        #[cfg(feature = "extended-ui")]
        selected: opt_of!(r, r.boolean()),
        label: r.string(),
        symbol: sample_symbol(r),
        placement: pick(ALL_Placement, r),
        on: r.action(),
        group: r.opt_string(),
        priority: opt_of!(r, r.num_i32()),
        disabled: r.boolean(),
        collapsed_only: r.boolean(),
        menu_only: r.boolean(),
        #[cfg(feature = "extended-ui")]
        editor_command: opt_of!(r, pick(ALL_EditorCommand, r)),
        when_editing: opt_of!(r, r.boolean()),
        destructive: r.boolean(),
    }
}

fn sample_search(r: &mut Rng) -> Search<TestAction> {
    Search {
        label: r.string(),
        value: r.string(),
        on: r.action(),
        toolbar_on_wide: r.boolean(),
        submit: opt_of!(r, r.action()),
        leading_action: opt_of!(r, (r.string(), sample_symbol(r), r.action())),
        accessory: opt_of!(r, (r.string(), sample_symbol(r), r.action())),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_bottom_toolbar(r: &mut Rng) -> BottomToolbar<TestAction> {
    BottomToolbar {
        label: r.string(),
        leading: (0..r.below(3)).map(|_| sub_view(r, 1)).collect(),
        center: (0..r.below(3)).map(|_| sub_view(r, 1)).collect(),
        trailing: (0..r.below(3)).map(|_| sub_view(r, 1)).collect(),
    }
}

fn sample_menu_action(r: &mut Rng) -> MenuAction<TestAction> {
    MenuAction {
        #[cfg(feature = "extended-ui")]
        menu_style: opt_of!(r, Box::new(sample_menu_style(r))),
        #[cfg(feature = "extended-ui")]
        id: r.opt_string(),
        #[cfg(feature = "extended-ui")]
        shortcut: opt_of!(r, sample_shortcut(r)),
        label: r.string(),
        on: r.action(),
        symbol: opt_of!(r, sample_symbol(r)),
        selected: opt_of!(r, r.boolean()),
        disabled: r.boolean(),
        destructive: r.boolean(),
    }
}

fn sample_filter_chip(r: &mut Rng) -> FilterChip<TestAction> {
    FilterChip {
        id: r.string(),
        label: r.string(),
        selected: r.boolean(),
        on: r.action(),
        disabled: r.boolean(),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_control_label(r: &mut Rng, depth: u8) -> ControlLabel<TestAction> {
    ControlLabel {
        label: r.string(),
        body: sub_view(r, depth),
        leading: opt_of!(r, Box::new(sub_view(r, depth))),
        trailing: opt_of!(r, Box::new(sub_view(r, depth))),
        selected: opt_of!(r, r.boolean()),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_form_section(r: &mut Rng, depth: u8) -> FormSection<TestAction> {
    FormSection {
        title: r.string(),
        header_style: opt_of!(r, pick(ALL_SectionHeaderStyle, r)),
        supertitle: r.string(),
        subtitle: r.string(),
        header_action: opt_of!(r, (r.string(), r.action())),
        footer: r.string(),
        row_height: opt_of!(r, sample_row_height(r)),
        children: (0..r.below(4)).map(|_| sub_view(r, depth)).collect(),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_sidebar_row(r: &mut Rng) -> SidebarRow<TestAction> {
    SidebarRow {
        label: sample_row_label(r),
        on: r.action(),
        selected: r.boolean(),
        indent_level: r.below(4) as u8,
        disclosure: opt_of!(r, (r.string(), r.boolean(), r.action())),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_accessory_layout(r: &mut Rng, depth: u8) -> AccessoryLayout<TestAction> {
    let _ = depth;
    match r.below(5) {
        0 => AccessoryLayout::Toolbar { label: r.string() },
        1 => AccessoryLayout::Search {
            search: sample_search(r),
        },
        2 => AccessoryLayout::Url {
            search: sample_search(r),
        },
        3 => AccessoryLayout::Find {
            search: sample_search(r),
            status: r.string(),
            options: opt_of!(
                r,
                (
                    r.string(),
                    (0..r.below(3)).map(|_| sample_action_item(r)).collect()
                )
            ),
            replacement: opt_of!(r, Box::new((sample_search(r), sample_action_item(r)))),
        },
        _ => AccessoryLayout::Form {
            title: r.string(),
            previous: r.string(),
            next: r.string(),
        },
    }
}

#[cfg(feature = "extended-ui")]
fn sample_accessory_bar(r: &mut Rng, depth: u8) -> AccessoryBar<TestAction> {
    let _ = depth;
    AccessoryBar {
        layout: sample_accessory_layout(r, depth),
        items: (0..r.below(3)).map(|_| sample_action_item(r)).collect(),
    }
}

fn sample_row_tuple(r: &mut Rng, depth: u8) -> RowTuple<TestAction> {
    let _ = depth;
    match r.below(3) {
        0 => RowTuple::Text(r.string(), r.string()),
        1 => RowTuple::Button(r.string(), r.string(), r.action()),
        _ => RowTuple::Toggle(r.string(), r.string(), r.action(), r.boolean()),
    }
}

fn sub_view(r: &mut Rng, depth: u8) -> View<TestAction> {
    if depth == 0 {
        View::Text { text: r.string() }
    } else {
        let idx = r.below(VIEW_VARIANT_SLOTS);
        sample_view_at(r, idx, depth - 1)
    }
}

fn sample_page(r: &mut Rng, depth: u8) -> Page<TestAction> {
    Page {
        title: r.string(),
        #[cfg(feature = "extended-ui")]
        inline_title: r.boolean(),
        #[cfg(feature = "extended-ui")]
        title_display_mode: opt_of!(r, pick(ALL_TitleDisplayMode, r)),
        #[cfg(feature = "extended-ui")]
        sidebar_style: opt_of!(r, pick(ALL_SidebarStyle, r)),
        #[cfg(feature = "extended-ui")]
        background: opt_of!(r, pick(ALL_ColorRole, r)),
        #[cfg(feature = "extended-ui")]
        top_edge: opt_of!(r, sample_scroll_edge_r(r)),
        #[cfg(feature = "extended-ui")]
        bottom_edge: opt_of!(r, sample_scroll_edge_r(r)),
        #[cfg(feature = "extended-ui")]
        subtitle: r.opt_string(),
        body: sub_view(r, depth),
        overlay: opt_of!(r, Box::new(sub_view(r, depth))),
        #[cfg(feature = "extended-ui")]
        bottom_bar: opt_of!(r, Box::new(sub_view(r, depth))),
        #[cfg(feature = "extended-ui")]
        keyboard_bar: opt_of!(r, Box::new(sub_view(r, depth))),
        #[cfg(feature = "stack")]
        toolbar: (0..r.below(3)).map(|_| sample_toolbar_item(r)).collect(),
        search: opt_of!(r, Box::new(sample_search(r))),
        on_appear: opt_of!(r, Box::new(r.action())),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_scroll_edge_r(r: &mut Rng) -> ScrollEdgeEffect {
    if r.boolean() {
        ScrollEdgeEffect::Soft(r.num_u16())
    } else {
        ScrollEdgeEffect::Hard(r.num_u16())
    }
}

fn sample_split(r: &mut Rng, depth: u8) -> Split<TestAction> {
    Split {
        sidebar: sample_page(r, depth),
        content: sample_page(r, depth),
        detail: sample_page(r, depth),
        current: pick(ALL_Column, r),
        show_sidebar: r.boolean(),
        back: r.action(),
        dismiss: r.action(),
    }
}

fn sample_stack(r: &mut Rng, depth: u8) -> Stack<TestAction> {
    let mut s = Stack::new(r.string(), sample_page(r, depth), r.action());
    for _ in 0..r.below(3) {
        s = s.push(r.string(), sample_page(r, depth));
    }
    if r.boolean() {
        s = s.back_label(r.string());
    }
    s
}

fn sample_tab(r: &mut Rng) -> crate::Tab<TestAction> {
    crate::Tab {
        id: r.string(),
        label: r.string(),
        symbol: sample_symbol(r),
        on: r.action(),
        badge: r.opt_string(),
        dot: r.boolean(),
        role: opt_of!(r, pick(ALL_TabRole, r)),
    }
}

fn sample_tab_content(r: &mut Rng, depth: u8) -> TabContent<TestAction> {
    match r.below(4) {
        0 => TabContent::Page(sample_page(r, depth)),
        1 => TabContent::Stack(sample_stack(r, depth)),
        #[cfg(feature = "extended-ui")]
        2 => TabContent::Split(Box::new(sample_split(r, depth))),
        #[cfg(feature = "extended-ui")]
        _ => TabContent::SidebarSplit(Box::new(sample_sidebar_split(r, depth))),
        #[allow(unreachable_patterns)]
        _ => TabContent::Page(sample_page(r, depth)),
    }
}

#[cfg(feature = "extended-ui")]
fn sample_sidebar_split(r: &mut Rng, depth: u8) -> SidebarSplit<TestAction> {
    SidebarSplit {
        sidebar: sample_page(r, depth),
        detail: sample_page(r, depth),
        back: r.action(),
        back_label: r.opt_string(),
        show_detail: r.boolean(),
        sidebar_width: opt_of!(r, r.num_u16()),
        windowed: r.boolean(),
        active: opt_of!(r, r.boolean()),
    }
}

fn sample_tabs(r: &mut Rng, depth: u8) -> Tabs<TestAction> {
    Tabs {
        selected: r.string(),
        items: (0..r.below(4)).map(|_| sample_tab(r)).collect(),
        content: sample_tab_content(r, depth),
        label: r.string(),
        minimized: r.boolean(),
        minimize_behavior: opt_of!(r, pick(ALL_TabBarMinimizeBehavior, r)),
        #[cfg(feature = "extended-ui")]
        top_bar_on_wide: r.boolean(),
        #[cfg(feature = "extended-ui")]
        sidebar_button: opt_of!(r, (r.string(), r.action())),
        #[cfg(feature = "extended-ui")]
        bottom_bar: opt_of!(r, sample_tab_bar(r)),
    }
}

fn sample_alert_action(r: &mut Rng) -> crate::AlertAction<TestAction> {
    crate::AlertAction {
        label: r.string(),
        on: r.action(),
        destructive: r.boolean(),
        disabled: r.boolean(),
    }
}

fn sample_alert(r: &mut Rng) -> crate::Alert<TestAction> {
    crate::Alert {
        id: r.string(),
        title: r.string(),
        message: r.string(),
        dismiss: r.action(),
        dismiss_label: r.opt_string(),
        #[cfg(feature = "extended-ui")]
        presentation_side: opt_of!(r, pick(ALL_WindowSide, r)),
        #[cfg(feature = "extended-ui")]
        action_anchor: r.opt_string(),
        action: opt_of!(r, sample_alert_action(r)),
        #[cfg(feature = "extended-ui")]
        actions: (0..r.below(3)).map(|_| sample_alert_action(r)).collect(),
        #[cfg(feature = "extended-ui")]
        fields: (0..r.below(3)).map(|_| sample_form_field(r)).collect(),
    }
}

fn sample_sheet(r: &mut Rng, depth: u8) -> Sheet<TestAction> {
    Sheet {
        id: r.string(),
        title: r.string(),
        #[cfg(feature = "extended-ui")]
        subtitle: r.opt_string(),
        #[cfg(feature = "extended-ui")]
        title_display_mode: opt_of!(r, pick(ALL_TitleDisplayMode, r)),
        #[cfg(feature = "extended-ui")]
        symbols: opt_of!(r, (sample_symbol(r), sample_symbol(r))),
        #[cfg(feature = "extended-ui")]
        navigation: opt_of!(r, (r.string(), sample_symbol(r), r.action())),
        #[cfg(feature = "extended-ui")]
        confirmation_prominent: opt_of!(r, r.boolean()),
        #[cfg(feature = "extended-ui")]
        background_dimmed: opt_of!(r, r.boolean()),
        #[cfg(feature = "extended-ui")]
        accessory: opt_of!(r, (r.string(), sample_symbol(r), r.action())),
        #[cfg(feature = "extended-ui")]
        presentation_side: opt_of!(r, pick(ALL_WindowSide, r)),
        #[cfg(feature = "extended-ui")]
        popover: opt_of!(r, sample_popover(r)),
        #[cfg(feature = "extended-ui")]
        keyboard_bar: opt_of!(r, Box::new(sub_view(r, depth))),
        body: sub_view(r, depth),
        cancel: r.action(),
        confirm: r.action(),
        cancel_label: r.string(),
        confirm_label: r.string(),
        disabled: r.boolean(),
        destructive: r.boolean(),
        autofocus: r.boolean(),
        discard_message: r.opt_string(),
        interactive_dismiss_disabled: r.boolean(),
        detent: opt_of!(r, pick(ALL_SheetDetent, r)),
        #[cfg(feature = "extended-ui")]
        sheet: if depth == 0 {
            None
        } else {
            opt_of!(r, Box::new(sample_sheet(r, depth - 1)))
        },
    }
}

fn sample_scene(r: &mut Rng, depth: u8) -> Scene<TestAction> {
    match r.below(10) {
        0 => Scene::Page(sample_page(r, depth)),
        #[cfg(feature = "stack")]
        1 => Scene::Stack(sample_stack(r, depth)),
        #[cfg(feature = "extended-ui")]
        2 => Scene::Split(Box::new(sample_split(r, depth))),
        #[cfg(feature = "extended-ui")]
        3 => Scene::SidebarSplit(Box::new(sample_sidebar_split(r, depth))),
        #[cfg(feature = "extended-ui")]
        4 => Scene::Tabs(Box::new(sample_tabs(r, depth))),
        #[cfg(feature = "extended-ui")]
        5 => Scene::Alert {
            base: Box::new(Scene::Page(sample_page(r, depth))),
            alert: Box::new(sample_alert(r)),
        },
        6 => Scene::Themed {
            theme: sample_theme(r),
            base: Box::new(Scene::Page(sample_page(r, depth))),
        },
        #[cfg(feature = "extended-ui")]
        7 => Scene::Presented {
            base: Box::new(Scene::Page(sample_page(r, depth))),
            sheet: Box::new(sample_sheet(r, 1)),
        },
        _ => Scene::Page(sample_page(r, depth)),
    }
}

#[cfg(feature = "extended-ui")]
const ALL_SwipeEdge: &[crate::SwipeEdge] = &[crate::SwipeEdge::Leading, crate::SwipeEdge::Trailing];
#[cfg(feature = "extended-ui")]
const ALL_SwipeTint: &[crate::SwipeTint] = &[
    crate::SwipeTint::Neutral,
    crate::SwipeTint::Accent,
    crate::SwipeTint::Success,
    crate::SwipeTint::Warning,
];
#[cfg(feature = "extended-ui")]
const ALL_MenuAlignment: &[crate::MenuAlignment] = &[
    crate::MenuAlignment::Leading,
    crate::MenuAlignment::Trailing,
];
const ALL_PhotoSource: &[crate::PhotoSource] = &[
    crate::PhotoSource::Library,
    crate::PhotoSource::RearCamera,
    crate::PhotoSource::FrontCamera,
];
#[cfg(feature = "extended-ui")]
const ALL_CalendarStyle: &[crate::CalendarStyle] =
    &[crate::CalendarStyle::Inline, crate::CalendarStyle::Compact];
#[cfg(feature = "extended-ui")]
const ALL_Weekday: &[crate::Weekday] = &[
    crate::Weekday::Sunday,
    crate::Weekday::Monday,
    crate::Weekday::Tuesday,
    crate::Weekday::Wednesday,
    crate::Weekday::Thursday,
    crate::Weekday::Friday,
    crate::Weekday::Saturday,
];
const ALL_BlockStyle: &[crate::BlockStyle] = &[
    crate::BlockStyle::Title,
    crate::BlockStyle::Heading,
    crate::BlockStyle::Subheading,
    crate::BlockStyle::Paragraph,
    crate::BlockStyle::Checklist,
    crate::BlockStyle::Bullet,
    crate::BlockStyle::Number,
    crate::BlockStyle::Quote,
    crate::BlockStyle::Code,
    crate::BlockStyle::Table,
    crate::BlockStyle::Attachment,
];
const ALL_Mark: &[crate::Mark] = &[
    crate::Mark::Bold,
    crate::Mark::Italic,
    crate::Mark::Underline,
    crate::Mark::Strike,
    crate::Mark::Highlight,
    crate::Mark::Link,
];
const ALL_EditorCommand: &[crate::EditorCommand] = &[
    crate::EditorCommand::Format,
    crate::EditorCommand::Checklist,
    crate::EditorCommand::Attach,
    crate::EditorCommand::Draw,
    crate::EditorCommand::Table,
    crate::EditorCommand::Share,
    crate::EditorCommand::Find,
    crate::EditorCommand::Undo,
    crate::EditorCommand::Redo,
    crate::EditorCommand::Done,
    crate::EditorCommand::Bold,
    crate::EditorCommand::Italic,
    crate::EditorCommand::Underline,
    crate::EditorCommand::Strike,
    crate::EditorCommand::Highlight,
    crate::EditorCommand::Paragraph,
    crate::EditorCommand::Heading,
    crate::EditorCommand::Bullet,
    crate::EditorCommand::Number,
    crate::EditorCommand::Quote,
    crate::EditorCommand::Code,
];
#[cfg(feature = "extended-ui")]
const ALL_FieldStyle: &[crate::FieldStyle] =
    &[crate::FieldStyle::Outlined, crate::FieldStyle::Filled];
#[cfg(feature = "extended-ui")]
const ALL_SubmitLabel: &[crate::SubmitLabel] = &[
    crate::SubmitLabel::Enter,
    crate::SubmitLabel::Done,
    crate::SubmitLabel::Go,
    crate::SubmitLabel::Next,
    crate::SubmitLabel::Previous,
    crate::SubmitLabel::Search,
    crate::SubmitLabel::Send,
];
#[cfg(feature = "extended-ui")]
const ALL_TextCapitalization: &[crate::TextCapitalization] = &[
    crate::TextCapitalization::None,
    crate::TextCapitalization::Sentences,
    crate::TextCapitalization::Words,
    crate::TextCapitalization::Characters,
];
#[cfg(feature = "extended-ui")]
const ALL_FieldPurpose: &[crate::FieldPurpose] = &[
    crate::FieldPurpose::Text,
    crate::FieldPurpose::Name,
    crate::FieldPurpose::Email,
    crate::FieldPurpose::Phone,
    crate::FieldPurpose::Url,
    crate::FieldPurpose::Number,
    crate::FieldPurpose::Decimal,
    crate::FieldPurpose::Username,
    crate::FieldPurpose::Password,
    crate::FieldPurpose::NewPassword,
    crate::FieldPurpose::OneTimeCode,
];
const ALL_Icon: &[crate::Icon] = &[
    crate::Icon::Home,
    crate::Icon::Person,
    crate::Icon::Camera,
    crate::Icon::Photo,
    crate::Icon::Palette,
    crate::Icon::Settings,
    crate::Icon::Calendar,
    crate::Icon::Bookmark,
    crate::Icon::Star,
    crate::Icon::Heart,
    crate::Icon::Refresh,
    crate::Icon::Plus,
    crate::Icon::Filter,
    crate::Icon::Clock,
    crate::Icon::Back,
    crate::Icon::Sidebar,
    crate::Icon::Folder,
    crate::Icon::FolderPlus,
    crate::Icon::Compose,
    crate::Icon::Share,
    crate::Icon::Checklist,
    crate::Icon::Attach,
    crate::Icon::Draw,
    crate::Icon::Document,
    crate::Icon::Pin,
    crate::Icon::Unpin,
    crate::Icon::Trash,
    crate::Icon::Sort,
    crate::Icon::Table,
    crate::Icon::Format,
    crate::Icon::Undo,
    crate::Icon::Redo,
    crate::Icon::Search,
    crate::Icon::Done,
    crate::Icon::Tag,
    crate::Icon::Copy,
    crate::Icon::Restore,
    crate::Icon::Move,
    crate::Icon::List,
    crate::Icon::Send,
    crate::Icon::Close,
];
const ALL_Axis: &[crate::Axis] = &[crate::Axis::Horizontal, crate::Axis::Vertical];
const ALL_Align: &[crate::Align] = &[
    crate::Align::Start,
    crate::Align::Center,
    crate::Align::End,
    crate::Align::Stretch,
    crate::Align::Baseline,
];
const ALL_Justify: &[crate::Justify] = &[
    crate::Justify::Start,
    crate::Justify::Center,
    crate::Justify::End,
    crate::Justify::SpaceBetween,
    crate::Justify::SpaceAround,
    crate::Justify::SpaceEvenly,
];
const ALL_Anchor: &[crate::Anchor] = &[
    crate::Anchor::TopStart,
    crate::Anchor::Top,
    crate::Anchor::TopEnd,
    crate::Anchor::Start,
    crate::Anchor::Center,
    crate::Anchor::End,
    crate::Anchor::BottomStart,
    crate::Anchor::Bottom,
    crate::Anchor::BottomEnd,
];
const ALL_Surface: &[crate::Surface] = &[
    crate::Surface::Panel,
    crate::Surface::Soft,
    crate::Surface::Tint,
    crate::Surface::Accent,
];
const ALL_TextStyle: &[crate::TextStyle] = &[
    crate::TextStyle::Title,
    crate::TextStyle::Headline,
    crate::TextStyle::Body,
    crate::TextStyle::Label,
    crate::TextStyle::Caption,
];
const ALL_TextAlign: &[crate::TextAlign] = &[
    crate::TextAlign::Start,
    crate::TextAlign::Center,
    crate::TextAlign::End,
    crate::TextAlign::Justify,
];
const ALL_FontWeight: &[crate::FontWeight] = &[
    crate::FontWeight::Light,
    crate::FontWeight::Regular,
    crate::FontWeight::Medium,
    crate::FontWeight::Semibold,
    crate::FontWeight::Bold,
    crate::FontWeight::Heavy,
];
const ALL_Shadow: &[crate::Shadow] = &[
    crate::Shadow::None,
    crate::Shadow::Small,
    crate::Shadow::Medium,
    crate::Shadow::Large,
];
#[cfg(feature = "extended-ui")]
const ALL_CheckState: &[crate::CheckState] = &[
    crate::CheckState::Unchecked,
    crate::CheckState::Mixed,
    crate::CheckState::Checked,
];
#[cfg(feature = "extended-ui")]
const ALL_PopoverEdge: &[crate::PopoverEdge] = &[
    crate::PopoverEdge::Top,
    crate::PopoverEdge::Bottom,
    crate::PopoverEdge::Leading,
    crate::PopoverEdge::Trailing,
];
#[cfg(feature = "extended-ui")]
const ALL_PopoverAlignment: &[crate::PopoverAlignment] = &[
    crate::PopoverAlignment::Start,
    crate::PopoverAlignment::Center,
    crate::PopoverAlignment::End,
];
#[cfg(feature = "extended-ui")]
const ALL_SectionHeaderStyle: &[crate::SectionHeaderStyle] = &[
    crate::SectionHeaderStyle::Nested,
    crate::SectionHeaderStyle::Prominent,
    crate::SectionHeaderStyle::ExtraProminent,
];
const ALL_ColorRole: &[crate::ColorRole] = &[
    crate::ColorRole::Accent,
    crate::ColorRole::OnAccent,
    crate::ColorRole::Background,
    crate::ColorRole::Panel,
    crate::ColorRole::Text,
    crate::ColorRole::Muted,
    crate::ColorRole::Divider,
    crate::ColorRole::Danger,
    crate::ColorRole::OnDanger,
    crate::ColorRole::Outline,
    crate::ColorRole::SecondaryContainer,
    crate::ColorRole::OnSecondaryContainer,
];
const ALL_ListStyle: &[crate::ListStyle] = &[
    crate::ListStyle::Grouped,
    crate::ListStyle::Plain,
    crate::ListStyle::InsetGrouped,
    crate::ListStyle::FullWidth,
];
const ALL_CardStyle: &[crate::CardStyle] = &[
    crate::CardStyle::Outlined,
    crate::CardStyle::Elevated,
    crate::CardStyle::Filled,
];
const ALL_ControlSize: &[crate::ControlSize] = &[
    crate::ControlSize::Small,
    crate::ControlSize::Medium,
    crate::ControlSize::Large,
    crate::ControlSize::ExtraSmall,
    crate::ControlSize::ExtraLarge,
];
const ALL_ButtonRole: &[crate::ButtonRole] =
    &[crate::ButtonRole::Normal, crate::ButtonRole::Destructive];
const ALL_ButtonStyle: &[crate::ButtonStyle] = &[
    crate::ButtonStyle::Prominent,
    crate::ButtonStyle::Tinted,
    crate::ButtonStyle::Bordered,
    crate::ButtonStyle::Plain,
    crate::ButtonStyle::Destructive,
    crate::ButtonStyle::Elevated,
];
#[cfg(feature = "extended-ui")]
const ALL_EmptyStateStyle: &[crate::EmptyStateStyle] = &[
    crate::EmptyStateStyle::LargeSymbol,
    crate::EmptyStateStyle::SymbolInCircle,
    crate::EmptyStateStyle::TitleAndSubtitle,
];
const ALL_Transition: &[crate::Transition] = &[
    crate::Transition::Fade,
    crate::Transition::Slide,
    crate::Transition::Scale,
];
const ALL_ImageFit: &[crate::ImageFit] = &[crate::ImageFit::Cover, crate::ImageFit::Contain];
const ALL_Column: &[crate::Column] = &[
    crate::Column::Sidebar,
    crate::Column::Content,
    crate::Column::Detail,
];
const ALL_Placement: &[crate::Placement] = &[
    crate::Placement::Navigation,
    crate::Placement::Confirmation,
    crate::Placement::Primary,
    crate::Placement::Secondary,
    crate::Placement::Bottom,
    crate::Placement::Compose,
];
const ALL_DateMode: &[crate::DateMode] = &[
    crate::DateMode::Date,
    crate::DateMode::Time,
    crate::DateMode::DatetimeLocal,
];
#[cfg(feature = "extended-ui")]
const ALL_TitleDisplayMode: &[crate::TitleDisplayMode] = &[
    crate::TitleDisplayMode::Large,
    crate::TitleDisplayMode::InlineLarge,
    crate::TitleDisplayMode::InlineLeading,
    crate::TitleDisplayMode::Inline,
];
#[cfg(feature = "extended-ui")]
const ALL_SidebarStyle: &[crate::SidebarStyle] =
    &[crate::SidebarStyle::Standard, crate::SidebarStyle::Floating];
const ALL_TabRole: &[crate::TabRole] = &[crate::TabRole::Search, crate::TabRole::Prominent];
const ALL_TabBarMinimizeBehavior: &[crate::TabBarMinimizeBehavior] = &[
    crate::TabBarMinimizeBehavior::Never,
    crate::TabBarMinimizeBehavior::OnScrollDown,
    crate::TabBarMinimizeBehavior::OnScrollUp,
];
const ALL_SheetDetent: &[crate::SheetDetent] = &[
    crate::SheetDetent::Small,
    crate::SheetDetent::Medium,
    crate::SheetDetent::Large,
    crate::SheetDetent::FullScreen,
];
#[cfg(feature = "extended-ui")]
const ALL_WindowSide: &[crate::WindowSide] = &[
    crate::WindowSide::Full,
    crate::WindowSide::Left,
    crate::WindowSide::Right,
];

#[test]
fn string_and_char_escaping_matches_serde_json() {
    for b in 0u8..=0x7f {
        let s = String::from_utf8(vec![b]).unwrap();
        assert_wire_eq(&s);
        let s2 = format!("x{s}y\"\\{s}🪿");
        assert_wire_eq(&s2);
    }
    let all_ascii: String = (0u8..=0x7f).map(char::from).collect();
    assert_wire_eq(&all_ascii);
    let mut out = Vec::new();
    let mut w = Writer {
        out: &mut out,
        failed: false,
    };
    for c in [
        'a', '"', '\\', '\n', '\t', '\0', '\u{1b}', '\u{7f}', 'é', '中', '🪿', '👨', '\u{2028}',
    ] {
        w.out.clear();
        w.str_val(&c.to_string());
        assert_eq!(w.out, &serde_json::to_vec(&c).unwrap());
        w.out.clear();
        w.char_val(c);
        assert_eq!(w.out, &serde_json::to_vec(&c).unwrap());
    }
    for len in [0usize, 1, 2, 15, 16, 31, 32, 511, 512, 513, 1024, 4097] {
        let mut s = String::new();
        for i in 0..len {
            s.push(if i % 97 == 50 {
                '"'
            } else if i % 101 == 40 {
                '\\'
            } else if i % 137 == 0 {
                '🪿'
            } else {
                'я'
            });
        }
        assert_wire_eq(&s);
    }
}

#[test]
fn integer_and_float_formatting_matches_serde_json() {
    let uvals = [
        0u64,
        1,
        9,
        10,
        11,
        99,
        100,
        255,
        256,
        65535,
        u32::MAX as u64,
        u64::MAX,
    ];
    for v in uvals {
        assert_wire_eq(&v);
    }
    let ivals = [
        i64::MIN,
        i64::MIN + 1,
        -100,
        -10,
        -1,
        0,
        1,
        10,
        99,
        100,
        i64::MAX,
    ];
    for v in ivals {
        assert_wire_eq(&v);
    }
    let mut r = Rng(0x1234_5678_9abc_def0);
    for _ in 0..500 {
        assert_wire_eq(&r.num_u64());
        assert_wire_eq(&r.num_i32());
        assert_wire_eq(&r.num_u16());
        assert_wire_eq(&r.num_usize());
    }
    for v in [0.0f32, -0.0, 1.0, 0.5, 0.1, 0.33333334, f32::MAX] {
        assert_wire_eq(&Opacity::new(v));
    }
    assert_wire_eq(&Length::Fill);
    assert_wire_eq(&Length::Px(0));
    assert_wire_eq(&Length::Px(65535));
    for v in [
        Insets::new(0, 0, 0, 0),
        Insets::new(1, 2, 3, 4),
        Insets::from(65535),
    ] {
        assert_wire_eq(&v);
    }
    for i in 0..10 {
        assert_wire_eq(&Opacity::new(i as f32 / 10.0));
    }
}

#[test]
fn all_unit_enum_variants_match_serde_json() {
    #[cfg(feature = "extended-ui")]
    for v in ALL_SwipeEdge {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_SwipeTint {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_MenuAlignment {
        assert_wire_eq(v);
    }
    for v in ALL_PhotoSource {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_CalendarStyle {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_Weekday {
        assert_wire_eq(v);
    }
    for v in ALL_BlockStyle {
        assert_wire_eq(v);
    }
    for v in ALL_Mark {
        assert_wire_eq(v);
    }
    for v in ALL_EditorCommand {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_FieldStyle {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_SubmitLabel {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_TextCapitalization {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_FieldPurpose {
        assert_wire_eq(v);
    }
    for v in ALL_Icon {
        assert_wire_eq(v);
    }
    for v in ALL_Axis {
        assert_wire_eq(v);
    }
    for v in ALL_Align {
        assert_wire_eq(v);
    }
    for v in ALL_Justify {
        assert_wire_eq(v);
    }
    for v in ALL_Anchor {
        assert_wire_eq(v);
    }
    for v in ALL_Surface {
        assert_wire_eq(v);
    }
    for v in ALL_TextStyle {
        assert_wire_eq(v);
    }
    for v in ALL_TextAlign {
        assert_wire_eq(v);
    }
    for v in ALL_FontWeight {
        assert_wire_eq(v);
    }
    for v in ALL_Shadow {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_CheckState {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_PopoverEdge {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_PopoverAlignment {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_SectionHeaderStyle {
        assert_wire_eq(v);
    }
    for v in ALL_ColorRole {
        assert_wire_eq(v);
    }
    for v in ALL_ListStyle {
        assert_wire_eq(v);
    }
    for v in ALL_CardStyle {
        assert_wire_eq(v);
    }
    for v in ALL_ControlSize {
        assert_wire_eq(v);
    }
    for v in ALL_ButtonRole {
        assert_wire_eq(v);
    }
    for v in ALL_ButtonStyle {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_EmptyStateStyle {
        assert_wire_eq(v);
    }
    for v in ALL_Transition {
        assert_wire_eq(v);
    }
    for v in ALL_ImageFit {
        assert_wire_eq(v);
    }
    for v in ALL_Column {
        assert_wire_eq(v);
    }
    for v in ALL_Placement {
        assert_wire_eq(v);
    }
    for v in ALL_DateMode {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_TitleDisplayMode {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_SidebarStyle {
        assert_wire_eq(v);
    }
    for v in ALL_TabRole {
        assert_wire_eq(v);
    }
    for v in ALL_TabBarMinimizeBehavior {
        assert_wire_eq(v);
    }
    for v in ALL_SheetDetent {
        assert_wire_eq(v);
    }
    #[cfg(feature = "extended-ui")]
    for v in ALL_WindowSide {
        assert_wire_eq(v);
    }
}

#[test]
fn containers_and_primitives_match_serde_json() {
    assert_wire_eq(&[0u16, 65535, 42]);
    assert_wire_eq(&vec![1u32, 2, 3]);
    assert_wire_eq(&[true, false]);
    assert_wire_eq(&["a".to_string(), "b\"c".to_string()]);
    assert_wire_eq(&(1u16, "two".to_string()));
    assert_wire_eq(&("a".to_string(), 2u32, true));
    let slice: &[u32] = &[4, 5, 6];
    assert_wire_eq(&slice);
}

#[test]
fn structs_and_enums_match_serde_json() {
    let mut r = Rng(0x9e37_79b9_7f4a_7c15);
    for _ in 0..250 {
        assert_wire_eq(&sample_symbol(&mut r));
        assert_wire_eq(&sample_row_height(&mut r));
        assert_wire_eq(&sample_theme(&mut r));
        assert_wire_eq(&sample_layout(&mut r));
        assert_wire_eq(&sample_view_style(&mut r));
        // text_run checked below
        assert_wire_eq(&sample_block(&mut r));
        assert_wire_eq(&sample_span(&mut r));
        assert_wire_eq(&sample_attachment(&mut r));
        assert_wire_eq(&sample_toolbar_item(&mut r));
        assert_wire_eq(&sample_search(&mut r));
        assert_wire_eq(&sample_menu_action(&mut r));
        assert_wire_eq(&sample_filter_chip(&mut r));
        assert_wire_eq(&sample_row_tuple(&mut r, 1));
        assert_wire_eq(&sample_page(&mut r, 2));
        assert_wire_eq(&sample_split(&mut r, 1));
        assert_wire_eq(&sample_stack(&mut r, 1));
        assert_wire_eq(&sample_tab(&mut r));
        assert_wire_eq(&sample_tab_content(&mut r, 1));
        assert_wire_eq(&sample_tabs(&mut r, 1));
        assert_wire_eq(&sample_alert_action(&mut r));
        assert_wire_eq(&sample_alert(&mut r));
        assert_wire_eq(&sample_sheet(&mut r, 2));
        assert_wire_eq(&sample_scene(&mut r, 2));
        #[cfg(feature = "extended-ui")]
        {
            assert_wire_eq(&sample_row_label(&mut r));
            assert_wire_eq(&sample_shortcut(&mut r));
            assert_wire_eq(&sample_radio_option(&mut r));
            assert_wire_eq(&sample_form_field(&mut r));
            assert_wire_eq(&sample_list_anchor(&mut r));
            assert_wire_eq(&sample_glass(&mut r));
            assert_wire_eq(&sample_popover(&mut r));
            assert_wire_eq(&sample_tab_bar(&mut r));
            assert_wire_eq(&sample_accessory_layout(&mut r, 1));
            assert_wire_eq(&sample_bottom_toolbar(&mut r));
            assert_wire_eq(&sample_accessory_bar(&mut r, 1));
            assert_wire_eq(&sample_text_run(&mut r));
            assert_wire_eq(&sample_menu_style(&mut r));
            assert_wire_eq(&sample_action_item(&mut r));
            assert_wire_eq(&sample_menu_panel(&mut r));
            assert_wire_eq(&sample_calendar(&mut r));
            assert_wire_eq(&sample_color_panel(&mut r));
            assert_wire_eq(&sample_growing_editor(&mut r));
            assert_wire_eq(&sample_control_label(&mut r, 1));
            assert_wire_eq(&sample_form_section(&mut r, 1));
            assert_wire_eq(&sample_sidebar_row(&mut r));
            assert_wire_eq(&sample_sidebar_split(&mut r, 1));
            for edge in [
                ScrollEdgeEffect::Soft(0),
                ScrollEdgeEffect::Soft(u16::MAX),
                ScrollEdgeEffect::Hard(12),
            ] {
                assert_wire_eq(&edge);
            }
        }
        for row_tuple in [
            RowTuple::Text("a".into(), "b".into()),
            RowTuple::Button("a".into(), "b".into(), TestAction::Noop),
            RowTuple::Toggle("a".into(), "b".into(), TestAction::Num(9), true),
        ] {
            assert_wire_eq(&row_tuple);
        }
    }
}
#[test]
fn all_view_variants_and_scenes_match_serde_json() {
    let mut r = Rng(0xdead_beef_cafe_babe);
    for round in 0..50 {
        for idx in 0..VIEW_VARIANT_SLOTS {
            let view = sample_view_at(&mut r, idx, 3);
            assert_wire_eq(&view);
            let page: Page<TestAction> = Page::new("Title", sample_view_at(&mut r, idx, 2));
            assert_wire_eq(&page);
            if round % 5 == 0 {
                let scene: Scene<TestAction> = sample_scene(&mut r, 3);
                assert_wire_eq(&scene);
            }
        }
        // deep random trees
        for _ in 0..20 {
            assert_wire_eq(&sub_view(&mut r, 4));
            assert_wire_eq(&sample_scene(&mut r, 4));
        }
    }
}

#[test]
fn changes_and_store_variants_match_serde_json() {
    let mut c: Changes<u32> = Changes::default();
    assert_wire_eq(&c);
    c.preserve_scene();
    assert_wire_eq(&c);
    c.put("k", 1);
    assert_wire_eq(&c);
    c.put_in("col", "k2", 2);
    c.remove("k3");
    c.remove_in("col", "k4");
    assert_wire_eq(&c);
    c.clear("old");
    c.keep_files("files", vec!["a".into(), "b\"c".into()]);
    c.keep_files("empty", vec![]);
    assert_wire_eq(&c);
    c.load("next");
    assert_wire_eq(&c);
    c.search("needle", "pre", &["title", "body"]);
    assert_wire_eq(&c);
    c.request_idle();
    assert_wire_eq(&c);

    let idle_only = {
        let mut x: Changes<u32> = Changes::default();
        x.request_idle();
        x
    };
    assert_wire_eq(&idle_only);
}

#[derive(Default)]
struct SimpleModel {
    n: u64,
}

impl UiApp for SimpleModel {
    type Action = TestAction;
    fn handle(&mut self, event: UiEvent<TestAction>) -> Result<(), String> {
        match event {
            UiEvent::Action(TestAction::Num(n)) => self.n = n,
            UiEvent::Input(_, s) => self.n = s.len() as u64,
            UiEvent::Toggle(_, b) => self.n = u64::from(b),
            _ => {}
        }
        Ok(())
    }
    fn body(&self) -> Scene<TestAction> {
        Page::new("Counter", View::text(format!("count {}", self.n))).into()
    }
}

const VIEW_VARIANT_SLOTS: usize = 82;
fn sample_view_at(r: &mut Rng, idx: usize, depth: u8) -> View<TestAction> {
    match idx {
        0 => View::Column {
            children: ((0..r.below(4))
                .map(|_| sub_view(r, depth))
                .collect::<Vec<_>>()),
        },
        1 => View::Row {
            children: ((0..r.below(4))
                .map(|_| sub_view(r, depth))
                .collect::<Vec<_>>()),
        },
        #[cfg(feature = "extended-ui")]
        2 => View::BottomToolbar(Box::new(sample_bottom_toolbar(r))),
        #[cfg(feature = "extended-ui")]
        3 => View::AccessoryBar(Box::new(sample_accessory_bar(r, depth))),
        4 => View::Card {
            children: ((0..r.below(4))
                .map(|_| sub_view(r, depth))
                .collect::<Vec<_>>()),
        },
        5 => View::AdaptiveStack {
            breakpoint: r.num_u16(),
            children: ((0..r.below(4))
                .map(|_| sub_view(r, depth))
                .collect::<Vec<_>>()),
        },
        6 => View::Divider {
            axis: pick(ALL_Axis, r),
        },
        7 => View::Scroll {
            label: r.string(),
            axis: pick(ALL_Axis, r),
            children: ((0..r.below(4))
                .map(|_| sub_view(r, depth))
                .collect::<Vec<_>>()),
        },
        8 => View::ZStack {
            anchor: pick(ALL_Anchor, r),
            children: ((0..r.below(4))
                .map(|_| sub_view(r, depth))
                .collect::<Vec<_>>()),
        },
        9 => View::Overlay {
            anchor: pick(ALL_Anchor, r),
            body: Box::new(sub_view(r, depth)),
            layer: (if r.boolean() {
                None
            } else {
                Some(Box::new(sub_view(r, depth)))
            }),
        },
        10 => View::Grid {
            min_cell_width: r.num_u16(),
            children: ((0..r.below(4))
                .map(|_| sub_view(r, depth))
                .collect::<Vec<_>>()),
        },
        11 => View::Spacer,
        12 => View::Padding {
            insets: sample_insets(r),
            body: Box::new(sub_view(r, depth)),
        },
        13 => View::List {
            children: ((0..r.below(4))
                .map(|_| sub_view(r, depth))
                .collect::<Vec<_>>()),
        },
        #[cfg(feature = "extended-ui")]
        14 => View::IndexedList {
            label: r.string(),
            entries: ((0..r.below(4))
                .map(|_| (r.string(), r.num_usize()))
                .collect::<Vec<_>>()),
            body: Box::new(sub_view(r, depth)),
        },
        15 => View::WindowedList {
            title: r.string(),
            row_height: sample_row_height(r),
            children: ((0..r.below(4))
                .map(|_| sub_view(r, depth))
                .collect::<Vec<_>>()),
        },
        #[cfg(feature = "extended-ui")]
        16 => View::LazyList {
            title: r.string(),
            scroll_anchor: (if r.boolean() {
                None
            } else {
                Some(Box::new(sample_list_anchor(r)))
            }),
            row_height: sample_row_height(r),
            count: r.num_usize(),
            start: r.num_usize(),
            focus: (if r.boolean() {
                None
            } else {
                Some(r.num_usize())
            }),
            on: r.action(),
            children: ((0..r.below(4))
                .map(|_| sub_view(r, depth))
                .collect::<Vec<_>>()),
        },
        17 => View::Section {
            title: r.string(),
            children: ((0..r.below(4))
                .map(|_| sub_view(r, depth))
                .collect::<Vec<_>>()),
        },
        #[cfg(feature = "extended-ui")]
        18 => View::FormSection(Box::new(sample_form_section(r, depth))),
        19 => View::Heading { text: r.string() },
        20 => View::Text { text: r.string() },
        #[cfg(feature = "extended-ui")]
        21 => View::RichText {
            runs: ((0..r.below(4))
                .map(|_| sample_text_run(r))
                .collect::<Vec<_>>()),
            trailing: (if r.boolean() {
                None
            } else {
                Some(Box::new(sub_view(r, depth)))
            }),
        },
        22 => View::Button {
            text: r.string(),
            on: r.action(),
        },
        23 => View::ToggleButton {
            text: r.string(),
            pressed: r.boolean(),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        24 => View::FilterChips {
            label: r.string(),
            items: ((0..r.below(4))
                .map(|_| sample_filter_chip(r))
                .collect::<Vec<_>>()),
        },
        #[cfg(feature = "extended-ui")]
        25 => View::EmptyState {
            title: r.string(),
            detail: r.string(),
            symbol: sample_symbol(r),
            action: (if r.boolean() {
                None
            } else {
                Some((r.string(), r.action()))
            }),
        },
        #[cfg(feature = "extended-ui")]
        26 => View::Notice {
            text: r.string(),
            symbol: sample_symbol(r),
            action: (if r.boolean() {
                None
            } else {
                Some((r.string(), r.action()))
            }),
        },
        27 => View::NavigationLink {
            text: r.string(),
            selected: r.boolean(),
            on: r.action(),
        },
        28 => View::Field {
            label: r.string(),
            value: r.string(),
            on: r.action(),
            submit: (if r.boolean() { None } else { Some(r.action()) }),
        },
        29 => View::SearchField(Box::new(sample_search(r))),
        #[cfg(feature = "extended-ui")]
        30 => View::FormField(Box::new(sample_form_field(r))),
        #[cfg(feature = "extended-ui")]
        31 => View::InfoRow(Box::new(sample_row_label(r))),
        #[cfg(feature = "extended-ui")]
        32 => View::ContentButton {
            content: Box::new(sample_control_label(r, depth)),
            row: r.boolean(),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        33 => View::ActionRow {
            label: Box::new(sample_row_label(r)),
            navigation: r.boolean(),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        34 => View::SwitchRow {
            label: Box::new(sample_row_label(r)),
            checked: r.boolean(),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        35 => View::CheckRow {
            label: Box::new(sample_row_label(r)),
            state: pick(ALL_CheckState, r),
            on: r.action(),
        },
        36 => View::TextEditor {
            label: r.string(),
            value: r.string(),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        37 => View::GrowingEditor(Box::new(sample_growing_editor(r))),
        #[cfg(feature = "extended-ui")]
        38 => View::DocumentEditor {
            collection: r.string(),
            label: r.string(),
            blocks: std::sync::Arc::new(
                (0..r.below(3)).map(|_| sample_block(r)).collect::<Vec<_>>(),
            ),
            autofocus: r.boolean(),
            read_only: r.boolean(),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        39 => View::ColorPanel(Box::new(sample_color_panel(r))),
        #[cfg(feature = "extended-ui")]
        40 => View::ColorPicker {
            label: r.string(),
            value: r.num_u32(),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        41 => View::ColorWell {
            label: r.string(),
            value: (if r.boolean() { None } else { Some(r.num_u32()) }),
            on: r.action(),
        },
        42 => View::Picker {
            label: r.string(),
            value: r.string(),
            options: ((0..r.below(4))
                .map(|_| (r.string(), r.string()))
                .collect::<Vec<_>>()),
            on: r.action(),
        },
        43 => View::Toggle {
            label: r.string(),
            checked: r.boolean(),
            on: r.action(),
        },
        44 => View::Switch {
            label: r.string(),
            checked: r.boolean(),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        45 => View::PageControl {
            label: r.string(),
            value: r.num_u16(),
            pages: r.num_u16(),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        46 => View::Segmented {
            label: r.string(),
            value: r.string(),
            options: ((0..r.below(4))
                .map(|_| (r.string(), r.string()))
                .collect::<Vec<_>>()),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        47 => View::RadioGroup {
            label: r.string(),
            value: r.string(),
            options: ((0..r.below(4))
                .map(|_| sample_radio_option(r))
                .collect::<Vec<_>>()),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        48 => View::Icon {
            symbol: sample_symbol(r),
        },
        #[cfg(feature = "extended-ui")]
        49 => View::IconButton {
            label: r.string(),
            symbol: sample_symbol(r),
            pressed: (if r.boolean() { None } else { Some(r.boolean()) }),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        50 => View::Label {
            text: r.string(),
            symbol: sample_symbol(r),
        },
        #[cfg(feature = "extended-ui")]
        51 => View::Badge { text: r.string() },
        #[cfg(feature = "extended-ui")]
        52 => View::ActivityIndicator { label: r.string() },
        #[cfg(feature = "extended-ui")]
        53 => View::Calendar(Box::new(sample_calendar(r))),
        #[cfg(feature = "extended-ui")]
        54 => View::DatePicker {
            label: r.string(),
            value: r.string(),
            mode: pick(ALL_DateMode, r),
            min: (if r.boolean() { None } else { Some(r.string()) }),
            max: (if r.boolean() { None } else { Some(r.string()) }),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        55 => View::Menu {
            label: r.string(),
            items: ((0..r.below(4))
                .map(|_| sample_menu_action(r))
                .collect::<Vec<_>>()),
        },
        #[cfg(feature = "extended-ui")]
        56 => View::EditMenu {
            label: r.string(),
            items: ((0..r.below(4))
                .map(|_| sample_menu_action(r))
                .collect::<Vec<_>>()),
        },
        #[cfg(feature = "extended-ui")]
        57 => View::ActionButton {
            item: Box::new(sample_action_item(r)),
        },
        #[cfg(feature = "extended-ui")]
        58 => View::QuickAction {
            item: Box::new(sample_action_item(r)),
        },
        #[cfg(feature = "extended-ui")]
        59 => View::Snackbar {
            message: r.string(),
            item: Box::new(sample_action_item(r)),
        },
        #[cfg(feature = "extended-ui")]
        60 => View::Refreshable {
            refreshing: r.boolean(),
            item: Box::new(sample_action_item(r)),
            body: Box::new(sub_view(r, depth)),
        },
        #[cfg(feature = "extended-ui")]
        61 => View::Actions {
            label: r.string(),
            items: ((0..r.below(4))
                .map(|_| sample_action_item(r))
                .collect::<Vec<_>>()),
            panel: (if r.boolean() {
                None
            } else {
                Some(Box::new(sample_menu_panel(r)))
            }),
            body: Box::new(sub_view(r, depth)),
        },
        62 => View::Labeled {
            label: r.string(),
            value: r.string(),
        },
        #[cfg(any(feature = "extended-ui", feature = "stack-images"))]
        63 => View::Image {
            source: r.string(),
            alt: r.string(),
            height: r.num_u16(),
            fit: pick(ALL_ImageFit, r),
        },
        #[cfg(feature = "extended-ui")]
        64 => View::Avatar {
            name: r.string(),
            size: r.num_u16(),
            source: (if r.boolean() { None } else { Some(r.string()) }),
        },
        #[cfg(feature = "extended-ui")]
        65 => View::Glass {
            material: (if r.boolean() {
                None
            } else {
                Some(sample_glass(r))
            }),
            body: Box::new(sub_view(r, depth)),
        },
        #[cfg(feature = "extended-ui")]
        66 => View::MeshGradient {
            height: r.num_u16(),
            colors: [r.num_u32(), r.num_u32(), r.num_u32(), r.num_u32()],
            animated: r.boolean(),
        },
        67 => View::Progress {
            label: r.string(),
            value: r.num_u32(),
            total: r.num_u32(),
        },
        68 => View::Stepper {
            label: r.string(),
            value: r.num_i32(),
            min: r.num_i32(),
            max: r.num_i32(),
            step: r.num_u32(),
            on: r.action(),
        },
        69 => View::Slider {
            label: r.string(),
            value: r.num_i32(),
            min: r.num_i32(),
            max: r.num_i32(),
            step: r.num_u32(),
            symbols: (if r.boolean() {
                None
            } else {
                Some(Box::new([sample_symbol(r), sample_symbol(r)]))
            }),
            ticks: r.boolean(),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        70 => View::CopyableText {
            text: r.string(),
            copy: Box::new([r.string(), r.string(), r.string()]),
        },
        #[cfg(feature = "extended-ui")]
        71 => View::Code {
            text: r.string(),
            copy: (if r.boolean() {
                None
            } else {
                Some(Box::new([r.string(), r.string(), r.string()]))
            }),
        },
        #[cfg(feature = "extended-ui")]
        72 => View::Destination {
            selected: r.boolean(),
            title: r.string(),
            detail: r.string(),
            symbol: sample_symbol(r),
            on: r.action(),
        },
        #[cfg(feature = "extended-ui")]
        73 => View::SidebarRow(Box::new(sample_sidebar_row(r))),
        #[cfg(feature = "extended-ui")]
        74 => View::Disclosure {
            label: r.string(),
            sidebar_detail: (if r.boolean() { None } else { Some(r.string()) }),
            expanded: r.boolean(),
            on: r.action(),
            children: ((0..r.below(4))
                .map(|_| sub_view(r, depth))
                .collect::<Vec<_>>()),
        },
        #[cfg(feature = "extended-ui")]
        75 => View::Transition {
            effect: pick(ALL_Transition, r),
            value: r.string(),
            body: Box::new(sub_view(r, depth)),
        },
        76 => View::PageSearch {
            search: Box::new(sub_view(r, depth)),
            body: Box::new(sub_view(r, depth)),
        },
        77 => View::RowChanges {
            changes: ((0..r.below(4))
                .map(|_| (r.num_usize(), sub_view(r, depth)))
                .collect::<Vec<_>>()),
        },
        78 => View::Retained {
            name: r.string(),
            version: r.string(),
            body: (if r.boolean() {
                None
            } else {
                Some(Box::new(sub_view(r, depth)))
            }),
        },
        79 => View::Styled {
            style: Box::new(sample_view_style(r)),
            body: Box::new(sub_view(r, depth)),
        },
        80 => View::Keyed {
            key: r.string(),
            body: Box::new(sub_view(r, depth)),
        },
        81 => View::PlainRow(sample_row_tuple(r, depth)),
        _ => View::Spacer,
    }
}

#[derive(Default)]
struct SimpleLocal {
    n: u64,
    versioned: bool,
}

impl UiApp for SimpleLocal {
    type Action = TestAction;
    fn handle(&mut self, event: UiEvent<TestAction>) -> Result<(), String> {
        if let UiEvent::Action(TestAction::Num(n)) = event {
            self.n = n;
        }
        Ok(())
    }
    fn body(&self) -> Scene<TestAction> {
        Scene::from(Page::new("Local", View::text(self.n.to_string())))
    }
}

impl LocalState for SimpleLocal {
    type Snapshot = u64;
    fn snapshot(&self) -> u64 {
        self.n
    }
    fn restore(&mut self, value: u64) -> Result<(), String> {
        self.n = value;
        Ok(())
    }
    fn snapshot_version(&self) -> Option<u64> {
        if self.versioned { Some(self.n) } else { None }
    }
}

#[derive(Default)]
struct RecModel {
    n: u64,
    changes: Changes<u32>,
}

impl UiApp for RecModel {
    type Action = TestAction;
    fn handle(&mut self, event: UiEvent<TestAction>) -> Result<(), String> {
        if let UiEvent::Action(TestAction::Num(n)) = event {
            self.n = n;
            self.changes.put("counter", n as u32);
            self.changes.search("q", "p", &["a", "b"]);
        }
        Ok(())
    }
    fn body(&self) -> Scene<TestAction> {
        Scene::from(Page::new("Rec", View::text(self.n.to_string())))
    }
}

impl RecordState for RecModel {
    type Record = u32;
    fn changes(&mut self) -> &mut Changes<u32> {
        &mut self.changes
    }
    fn restore(&mut self, _index: Vec<(String, u32)>) -> Result<(), String> {
        Ok(())
    }
}

#[derive(Default)]
struct AppModel {
    n: u64,
}

impl Application for AppModel {
    type Action = TestAction;
    type Record = String;
    fn update(
        &mut self,
        event: UiEvent<TestAction>,
        cx: &mut crate::Context<Self>,
    ) -> crate::AppResult {
        self.n += 1;
        if matches!(event, UiEvent::Action(TestAction::Noop)) {
            cx.toast("Saved \"now\"");
            cx.announce("polite");
            cx.announce_urgent("urgent");
            cx.watch_display("disp", |_| TestAction::Noop);
            cx.after(
                "timer",
                std::time::Duration::from_millis(250),
                TestAction::Num(1),
            );
            let req = crate::Request::post("https://example.com/a")
                .header("Content-Type", "application/json")
                .json(&serde_json::json!({"k": [1, 2]}))
                .unwrap()
                .timeout(std::time::Duration::from_millis(5000));
            cx.request_text("http1", req, |_| TestAction::Noop);
            cx.share(
                "share1",
                crate::ShareContent::new("hello")
                    .title("T")
                    .url("https://example.com"),
                |_| TestAction::Noop,
            );
            cx.copy_text("copy1", "copy", |_| TestAction::Noop);
            cx.keep_screen_awake("keep1", |_| TestAction::Noop);
            cx.set_badge("badge1", 3, |_| TestAction::Noop);
            cx.pick_photo("photo1", crate::PhotoSource::Library, |_| TestAction::Noop);
            cx.pick_photo("photo2", crate::PhotoSource::RearCamera, |_| {
                TestAction::Noop
            });
            cx.pick_photo("photo3", crate::PhotoSource::FrontCamera, |_| {
                TestAction::Noop
            });
            cx.release_photo("photo4");
        }
        Ok(())
    }
    fn view(&self) -> Scene<TestAction> {
        Scene::from(Page::new("App", View::text(self.n.to_string())))
    }
}

#[test]
fn root_frames_match_serde_json() {
    let mut rt = Runtime::<AppModel>::default();
    let f1 = App::update(
        &mut rt,
        crate::application::Message::Action(TestAction::Num(7)),
    )
    .unwrap();
    assert_wire_eq(&f1);
    let f2 = App::update(
        &mut rt,
        crate::application::Message::Action(TestAction::Noop),
    )
    .unwrap();
    assert_wire_eq(&f2);
    let f3 = RetainedApp::render(
        &mut rt,
        crate::application::Message::Action(TestAction::Noop),
        &Retained::default(),
    )
    .unwrap();
    assert_wire_eq(&f3);
    let f4 = App::update(
        &mut rt,
        crate::application::Message::Input(TestAction::Num(1), "abc".into()),
    )
    .unwrap();
    assert_wire_eq(&f4);
    let f5 = App::update(
        &mut rt,
        crate::application::Message::Toggle(TestAction::Num(2), true),
    )
    .unwrap();
    assert_wire_eq(&f5);

    for versioned in [false, true] {
        let lm = SimpleLocal {
            versioned,
            ..SimpleLocal::default()
        };
        let mut l = Local(lm);
        let f = App::update(
            &mut l,
            LocalMessage::Event(UiEvent::Action(TestAction::Num(5))),
        )
        .unwrap();
        assert_wire_eq(&f);
        let mut ret: Retained =
            serde_json::from_value(serde_json::json!({"snapshot": "0", "scene": true})).unwrap();
        let u1 = RetainedApp::render(
            &mut l,
            LocalMessage::Event(UiEvent::Action(TestAction::Num(6))),
            &ret,
        )
        .unwrap();
        assert_wire_eq(&u1);
        ret = serde_json::from_value(serde_json::json!({"snapshot": "6", "root": "r9"})).unwrap();
        let u2 = RetainedApp::render(
            &mut l,
            LocalMessage::Event(UiEvent::Action(TestAction::Num(8))),
            &ret,
        )
        .unwrap();
        assert_wire_eq(&u2);
        let um = RetainedApp::render_mounted(&mut l, LocalMessage::Restore { restore: 4 }, &ret)
            .unwrap();
        assert_wire_eq(&um);
    }

    let mut st = Stored(RecModel::default());
    let rf1 = App::update(
        &mut st,
        RecordMessage::Restore {
            restore: Vec::new(),
        },
    )
    .unwrap();
    assert_wire_eq(&rf1);
    let rf2 = App::update(
        &mut st,
        RecordMessage::Event(UiEvent::Action(TestAction::Num(12))),
    )
    .unwrap();
    assert_wire_eq(&rf2);
    let su1 = RetainedApp::render(
        &mut st,
        RecordMessage::Restore {
            restore: Vec::new(),
        },
        &Retained::default(),
    )
    .unwrap();
    assert_wire_eq(&su1);
    let su2 = RetainedApp::render(
        &mut st,
        RecordMessage::Event(UiEvent::Action(TestAction::Num(13))),
        &Retained::default(),
    )
    .unwrap();
    assert_wire_eq(&su2);
}
#[derive(Serialize)]
enum OkWrap<T> {
    #[serde(rename = "ok")]
    Ok(T),
}

#[test]
fn bridge_output_bytes_match_serde_json_envelope() {
    let mut bridge = Bridge::<SimpleModel>::default();
    let mut model = SimpleModel::default();
    for ev in [
        UiEvent::Action(TestAction::Num(42)),
        UiEvent::Input(TestAction::Num(0), "hello".into()),
        UiEvent::Action(TestAction::Text("free".into())),
        UiEvent::Toggle(TestAction::Num(1), true),
    ] {
        bridge.input = serde_json::to_vec(&ev).unwrap();
        bridge.send();
        model.handle(ev).unwrap();
        let expected = serde_json::to_vec(&OkWrap::Ok(model.body())).unwrap();
        assert_eq!(bridge.output, expected);
    }

    for root in [None, Some("rev1".to_string())] {
        let mut b = Bridge::<SimpleModel>::default();
        let req_json = |ev: &UiEvent<TestAction>, root: &Option<String>| {
            serde_json::json!({
                "event": ev,
                "retained": {
                    "views": null,
                    "snapshot": null,
                    "scene": true,
                    "root": root,
                    "rowChanges": false,
                    "keyedChanges": false,
                    "compactRows": false,
                    "pageSearch": false
                }
            })
        };
        b.input =
            serde_json::to_vec(&req_json(&UiEvent::Action(TestAction::Num(9)), &root)).unwrap();
        b.send_retained();
        let mut model = SimpleModel::default();
        model.handle(UiEvent::Action(TestAction::Num(9))).unwrap();
        assert_eq!(
            b.output,
            serde_json::to_vec(&OkWrap::Ok(model.body_with(&Retained::default()))).unwrap()
        );

        b.input =
            serde_json::to_vec(&req_json(&UiEvent::Action(TestAction::Num(10)), &root)).unwrap();
        b.send_mounted(&mut crate::Observation::default());
        let mut model2 = SimpleModel::default();
        model2.handle(UiEvent::Action(TestAction::Num(10))).unwrap();
        let scene2 = model2.body_with(&Retained::default());
        if root.is_none() {
            assert_eq!(b.output, serde_json::to_vec(&OkWrap::Ok(&scene2)).unwrap());
        } else {
            let v: serde_json::Value = serde_json::from_slice(&b.output).unwrap();
            assert!(v.get("ok").is_some());
        }
    }
}
