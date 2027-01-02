//! Small, host-independent update loop. The web host supplies a DOM and events.
//! There are no imported functions, global allocator handles, or app-specific APIs.
use serde::{Serialize, de::DeserializeOwned};

pub trait App: Default {
    type Message: DeserializeOwned;
    type Frame: Serialize;
    fn update(&mut self, event: Self::Message) -> Result<Self::Frame, String>;
}

/// Sectioned collections can be rendered with a custom DOM cell per item.
#[derive(Debug, Serialize, PartialEq)]
pub struct Section<T> {
    pub title: String,
    pub items: Vec<T>,
}

impl<T> Section<T> {
    pub fn push(sections: &mut Vec<Self>, title: &str, item: T) {
        if let Some(section) = sections.last_mut().filter(|s| s.title == title) {
            section.items.push(item);
        } else {
            sections.push(Self {
                title: title.into(),
                items: vec![item],
            });
        }
    }
}

/// A navigation stack always has a root. Pushing the current screen is idempotent.
#[derive(Debug, Clone, Serialize)]
#[serde(transparent)]
pub struct Navigation<T>(Vec<T>);

impl<T: PartialEq> Navigation<T> {
    pub fn new(root: T) -> Self {
        Self(vec![root])
    }
    pub fn current(&self) -> &T {
        self.0.last().unwrap()
    }
    pub fn path(&self) -> &[T] {
        &self.0
    }
    pub fn can_go_back(&self) -> bool {
        self.0.len() > 1
    }
    pub fn push(&mut self, screen: T) {
        if self.current() != &screen {
            self.0.push(screen);
        }
    }
    pub fn replace(&mut self, screen: T) {
        *self.0.last_mut().unwrap() = screen;
    }
    pub fn back(&mut self) -> bool {
        if self.can_go_back() {
            self.0.pop();
            true
        } else {
            false
        }
    }
    pub fn reset(&mut self) {
        self.0.truncate(1);
    }
}

pub mod application;
pub use application::testing;
pub use application::{
    Announcement, AppResult, Application, Context, DisplaySettings, Environment, HttpError,
    PhotoResult, PhotoSource, PickedPhoto, PlatformError, PlatformRequest, PlatformResult, Request,
    Runtime, ShareContent,
};

/// Common types for an application or reusable component.
pub mod prelude {
    #[cfg(feature = "extended-ui")]
    pub use crate::{
        AccessoryBar, ActionItem, BottomToolbar, Calendar, CalendarStyle, CheckState, ColorPanel,
        ControlLabel, EmptyStateStyle, FieldPurpose, FieldStyle, FormField, FormSection, Glass,
        GrowingEditor, ListAnchor, Mark, MenuAlignment, MenuPanel, MenuStyle, MultiSelection,
        PastedFile, Popover, PopoverAlignment, PopoverEdge, RadioOption, RowLabel, ScrollEdge,
        ScrollEdgeEffect, SectionHeaderStyle, Shortcut, SidebarRow, SidebarSplit, SidebarStyle,
        SubmitLabel, SwipeEdge, SwipeTint, TabBar, TextCapitalization, TextReplacement, TextRun,
        TitleDisplayMode, Weekday, WindowSide,
    };
    pub use crate::{
        Alert, AlertAction, Align, Anchor, Announcement, AppResult, Application, Axis, Binding,
        Border, ButtonRole, ButtonStyle, CardStyle, ColorRole, Column, Context, ControlSize,
        DateMode, DisplaySettings, Environment, FilterChip, FontWeight, HttpError, Icon, ImageFit,
        Insets, Justify, Layout, Length, ListRange, ListStyle, LiteralFilter, MenuAction,
        Navigation, Opacity, Page, PhotoResult, PhotoSource, PickedPhoto, Placement, PlatformError,
        PlatformRequest, PlatformResult, Records, Request, Retained, RowHeight, Scene, Search,
        Shadow, ShareContent, Sheet, SheetDetent, Split, Stack, State, Surface, Symbol, Tab,
        TabBarMinimizeBehavior, TabRole, Tabs, TextAlign, TextStyle, Theme, ToolbarItem,
        Transition, UiEvent, View, ViewModifier, app,
    };
    pub use serde::{Deserialize, Serialize};
    pub use std::time::Duration;
}

// The ordinary derive may repeat a complete writer for each unit variant.
// Resolve the camelCase label at compile time and serialize at a single site.
// Keep the enum name and ordinal for formats that use them instead of text.
macro_rules! wire_enum {
    ($(#[$attr:meta])* pub enum $name:ident {
        $($(#[$value_attr:meta])* $value:ident),+ $(,)?
    }) => {
        $(#[$attr])*
        pub enum $name { $($(#[$value_attr])* $value),+ }

        impl $name {
            pub(crate) fn wire_label(&self) -> &'static str {
                match self {
                    $(Self::$value => const {
                        const NAME: &str = stringify!($value);
                        const BYTES: [u8; NAME.len()] = {
                            let mut bytes = [0; NAME.len()];
                            bytes.copy_from_slice(NAME.as_bytes());
                            bytes[0] = bytes[0].to_ascii_lowercase();
                            bytes
                        };
                        match std::str::from_utf8(&BYTES) {
                            Ok(label) => label,
                            Err(_) => panic!("Invalid wire name"),
                        }
                    },)+
                }
            }
        }

        impl $crate::wire_out::Wire for $name {
            fn write_wire(&self, w: &mut $crate::wire_out::Writer<'_>) {
                $crate::wire_out::Writer::str_val(w, self.wire_label());
            }
        }

        impl serde::Serialize for $name {
            fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
                s.serialize_unit_variant(stringify!($name), *self as u32, self.wire_label())
            }
        }
    };
}

#[cfg(feature = "extended-ui")]
mod accessory;
#[cfg(feature = "extended-ui")]
mod actions;
#[cfg(feature = "extended-ui")]
mod calendar;
#[cfg(feature = "extended-ui")]
mod color_panel;
pub mod colors;
mod document;
#[cfg(feature = "extended-ui")]
mod form;
#[cfg(feature = "extended-ui")]
mod glass;
#[cfg(feature = "extended-ui")]
mod growing_editor;
mod icon;
mod layout;
mod lazy;
#[cfg(feature = "extended-ui")]
mod multi_selection;
#[cfg(feature = "extended-ui")]
mod popover;
#[cfg(feature = "extended-ui")]
mod rich_text;
#[cfg(feature = "extended-ui")]
mod sidebar_split;
#[cfg(feature = "extended-ui")]
pub use rich_text::TextRun;
#[cfg(feature = "extended-ui")]
mod row;
#[cfg(feature = "extended-ui")]
pub use lazy::ListAnchor;
pub use lazy::{ListRange, RowHeight, Selection};
mod local;
mod map;
mod retained;
mod routes;
mod search;
pub use search::{LiteralFilter, SearchKey, TextQuery};
mod state;
mod store;
mod style;
#[cfg(feature = "extended-ui")]
mod tab_bar;
#[cfg(feature = "extended-ui")]
pub use tab_bar::TabBar;
pub mod ui;
mod view;
#[cfg(not(feature = "serde-json-input"))]
mod wire;
mod wire_out;
#[cfg(feature = "serde-json-input")]
mod wire {
    use serde::de::DeserializeOwned;

    pub(super) fn from_slice<T: DeserializeOwned>(bytes: &[u8]) -> Result<T, String> {
        serde_json::from_slice(bytes).map_err(|err| err.to_string())
    }

    pub(super) fn from_str<T: DeserializeOwned>(text: &str) -> Result<T, String> {
        from_slice(text.as_bytes())
    }
}

/// Decode a typed JSON value using the same reader as events and HTTP responses.
/// This avoids linking two decoders into a Wasm app. Enable the `serde-json-input`
/// Cargo feature for serde_json-specific extensions such as `RawValue`.
pub fn from_json<T: DeserializeOwned>(text: &str) -> Result<T, String> {
    wire::from_str(text)
}

#[cfg(feature = "extended-ui")]
pub use accessory::AccessoryBar;
#[cfg(feature = "extended-ui")]
pub use actions::{
    ActionItem, MenuAlignment, MenuPanel, MenuStyle, Shortcut, SwipeEdge, SwipeTint,
};
#[cfg(feature = "extended-ui")]
pub use calendar::{Calendar, CalendarStyle, Weekday};
#[cfg(feature = "extended-ui")]
pub use color_panel::ColorPanel;
pub use document::{
    Attachment, Block, BlockStyle, Document, DocumentChange, DocumentRecord, EditorCommand, Mark,
    Span,
};
#[cfg(feature = "extended-ui")]
pub use form::{FieldPurpose, FieldStyle, FormField, RadioOption, SubmitLabel, TextCapitalization};
#[cfg(feature = "extended-ui")]
pub use glass::Glass;
#[cfg(feature = "extended-ui")]
pub use growing_editor::{GrowingEditor, PastedFile, TextReplacement};
pub use icon::{Icon, Symbol};
pub use layout::{
    Align, Anchor, Axis, Border, FontWeight, Insets, Justify, Layout, Length, Opacity, Shadow,
    Surface, TextAlign, TextStyle,
};
pub use local::{Local, LocalFrame, LocalMessage, LocalState};
#[cfg(feature = "extended-ui")]
pub use multi_selection::{CheckState, MultiSelection};
#[cfg(feature = "extended-ui")]
pub use popover::{Popover, PopoverAlignment, PopoverEdge};
pub use retained::Retained;
#[cfg(feature = "extended-ui")]
pub use row::{ControlLabel, FormSection, RowLabel, SectionHeaderStyle, SidebarRow};
#[cfg(feature = "extended-ui")]
pub use sidebar_split::SidebarSplit;
pub use state::{Binding, Observation, State};
pub use store::{Changes, RecordFrame, RecordMessage, RecordState, Records, Stored};
#[cfg(feature = "extended-ui")]
pub use style::EmptyStateStyle;
pub use style::{
    ButtonRole, ButtonStyle, CardStyle, ColorRole, ControlSize, ListStyle, Theme, ViewModifier,
    ViewStyle,
};
pub use view::{
    Alert, AlertAction, Column, DateMode, FilterChip, ImageFit, MenuAction, Page, Placement, Scene,
    Search, Sheet, SheetDetent, Split, Stack, Tab, TabBarMinimizeBehavior, TabContent, TabRole,
    Tabs, ToolbarItem, Transition, UiApp, UiEvent, View,
};
#[cfg(feature = "extended-ui")]
pub use view::{
    BottomToolbar, ScrollEdge, ScrollEdgeEffect, SidebarStyle, TitleDisplayMode, WindowSide,
};

#[cfg(test)]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum Response<T> {
    Ok(T),
    Error(String),
}

/// Exchange one message at a time. The byte buffers stay owned by Rust. The host
/// only borrows an input buffer between reserve and send, and the output until
/// the next send. No pointers from the host are ever dereferenced by Rust.
#[doc(hidden)]
pub struct Bridge<A> {
    app: A,
    input: Vec<u8>,
    output: Vec<u8>,
}
impl<A: App> Default for Bridge<A> {
    fn default() -> Self {
        Self {
            app: A::default(),
            input: vec![],
            // The first frame is written one JSON token at a time, then
            // the same buffer is cleared and reused for later replies.
            output: Vec::with_capacity(512),
        }
    }
}
impl<A: App> Bridge<A> {
    pub fn reserve(&mut self, n: usize) -> *mut u8 {
        // Every event replaces its predecessor. For large messages avoid
        // doubling and copying an obsolete multi-megabyte input buffer when
        // the next document is only a little bigger. Round to a Wasm page.
        const PAGE: usize = 64 * 1024;
        if n > self.input.capacity() && n >= PAGE {
            self.input = Vec::new();
            self.input
                .reserve_exact(n.checked_next_multiple_of(PAGE).unwrap_or(n));
        }
        self.input.resize(n, 0);
        self.input.as_mut_ptr()
    }
    pub fn output_len(&self) -> usize {
        self.output.len()
    }
}

#[allow(private_bounds)]
impl<A> Bridge<A>
where
    A: App,
    A::Frame: wire_out::Wire,
{
    pub fn send(&mut self) -> *const u8 {
        let message = wire::from_slice(&self.input);
        match message.and_then(|m| self.app.update(m)) {
            Ok(frame) => write_reply(&mut self.output, Ok(&frame)),
            Err(reason) => write_reply(&mut self.output, Err(reason)),
        }
    }
}

// serde_json writes quotes, commas and delimiters as separate fragments.
// With size-optimized Wasm a Vec writer can do a bulk memory copy for every
// single byte. Specialize those calls while sharing the Vec growth path.
pub(crate) struct ReplyWriter<'a>(pub(crate) &'a mut Vec<u8>);

impl std::io::Write for ReplyWriter<'_> {
    #[inline(always)]
    fn write_all(&mut self, bytes: &[u8]) -> std::io::Result<()> {
        #[inline(never)]
        fn push(output: &mut Vec<u8>, byte: u8) {
            output.push(byte);
        }
        if let [byte] = bytes {
            push(self.0, *byte);
        } else {
            self.0.extend_from_slice(bytes);
        }
        Ok(())
    }

    #[inline(always)]
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.write_all(bytes)?;
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

fn write_reply(output: &mut Vec<u8>, result: Result<&dyn wire_out::Wire, String>) -> *const u8 {
    output.clear();
    let mut w = wire_out::Writer {
        out: output,
        failed: false,
    };
    match result {
        Ok(frame) => {
            w.raw(b"{\"ok\":");
            frame.write_wire(&mut w);
            w.byte(b'}');
        }
        Err(reason) => {
            w.raw(b"{\"error\":");
            w.str_val(&reason);
            w.byte(b'}');
        }
    }
    if w.failed {
        *w.out = br#"{"error":"Frame serialization failed"}"#.to_vec();
    }
    w.out.as_ptr()
}

#[allow(private_bounds)]
impl<A: retained::RetainedApp> Bridge<A> {
    fn observed<F: wire_out::Wire>(
        &mut self,
        cache: &mut Observation,
        render: impl FnOnce(&mut A, A::Message, &Retained) -> Result<F, String>,
    ) -> *const u8 {
        let reply = match wire::from_slice::<retained::Request<A::Message>>(&self.input) {
            Ok(r) => cache.project(&r.retained, || render(&mut self.app, r.event, &r.retained)),
            Err(reason) => Err(reason),
        };
        match reply {
            Ok(frame) => write_reply(&mut self.output, Ok(&frame)),
            Err(reason) => write_reply(&mut self.output, Err(reason)),
        }
    }
    pub fn send_reactive(&mut self, cache: &mut Observation) -> *const u8 {
        self.observed(cache, A::render)
    }
    /// Entry used by reactive Wasm exports. Independent UiApp renderers
    /// live across events, so only a mounted model needs to be 'static.
    pub fn send_mounted(&mut self, cache: &mut Observation) -> *const u8
    where
        A: 'static,
    {
        if A::TRACK_BODY {
            self.observed(cache, A::render_mounted)
        } else {
            self.send_reactive(cache)
        }
    }
    pub fn send_retained(&mut self) -> *const u8 {
        let request = wire::from_slice::<retained::Request<A::Message>>(&self.input);
        match request {
            Ok(r) => match self.app.render(r.event, &r.retained) {
                Ok(frame) => write_reply(&mut self.output, Ok(&frame)),
                Err(reason) => write_reply(&mut self.output, Err(reason)),
            },
            Err(reason) => write_reply(&mut self.output, Err(reason)),
        }
    }
}

#[macro_export]
macro_rules! export {
    (@reactive) => {
        #[unsafe(no_mangle)]
        pub extern "C" fn send_retained() -> *const u8 {
            thread_local! {
                static OBSERVATION: RefCell<$crate::Observation> = RefCell::default();
            }
            BRIDGE.with_borrow_mut(|b| OBSERVATION.with_borrow_mut(|cache| b.send_mounted(cache)))
        }
    };
    (@retained) => {
        #[unsafe(no_mangle)]
        pub extern "C" fn send_retained() -> *const u8 {
            BRIDGE.with_borrow_mut(|b| b.send_retained())
        }
    };
    ($app:ty $(, $mode:ident)?) => {
        #[cfg(target_arch = "wasm32")]
        mod sloy_exports {
            use super::*;
            use std::cell::RefCell;
            thread_local! { static BRIDGE: RefCell<$crate::Bridge<$app>> = RefCell::default(); }
            $($crate::export!(@$mode);)?
            #[unsafe(no_mangle)]
            pub extern "C" fn reserve(n: usize) -> *mut u8 {
                BRIDGE.with_borrow_mut(|b| b.reserve(n))
            }
            #[unsafe(no_mangle)]
            pub extern "C" fn send() -> *const u8 {
                BRIDGE.with_borrow_mut(|b| b.send())
            }
            #[unsafe(no_mangle)]
            pub extern "C" fn output_len() -> usize {
                BRIDGE.with_borrow(|b| b.output_len())
            }
        }
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reply_writer_matches_serde_across_buffer_growth_and_reuse() {
        use std::io::Write;
        let mut output = Vec::new();
        let mut writer = ReplyWriter(&mut output);
        for part in [b"a".as_slice(), b"", "☀️".as_bytes(), &[0, 255]] {
            assert_eq!(writer.write(part).unwrap(), part.len());
        }
        writer.flush().unwrap();
        assert_eq!(output, b"a\xe2\x98\x80\xef\xb8\x8f\x00\xff");

        for text in ["a", "", "Я\n🪿\t\0\"\\", &"長".repeat(70000), "z"] {
            let value: Scene<u64> = View::text(text).navigation_title(text).into();
            write_reply(&mut output, Ok(&value));
            assert_eq!(output, serde_json::to_vec(&Response::Ok(&value)).unwrap());
        }
        write_reply(&mut output, Err("\0".into()));
        assert_eq!(output, br#"{"error":"\u0000"}"#);
        assert_eq!(
            output,
            serde_json::to_vec(&Response::<()>::Error("\0".into())).unwrap()
        );

        struct BadKeys;
        impl wire_out::Wire for BadKeys {
            fn write_wire(&self, w: &mut wire_out::Writer<'_>) {
                w.serde_val(&std::collections::BTreeMap::from([((1, 2), true)]));
            }
        }
        write_reply(&mut output, Ok(&BadKeys));
        assert_eq!(output, br#"{"error":"Frame serialization failed"}"#);
        write_reply(&mut output, Ok(&0u64));
        assert_eq!(output, br#"{"ok":0}"#);
    }

    #[test]
    fn unit_enums_keep_camel_case_for_fields_keys_and_round_trips() {
        let values = (Icon::FolderPlus, Anchor::BottomStart, Justify::SpaceEvenly);
        assert_eq!(
            serde_json::to_string(&values).unwrap(),
            r#"["folderPlus","bottomStart","spaceEvenly"]"#
        );
        let map = std::collections::BTreeMap::from([(ColorRole::OnSecondaryContainer, 7)]);
        assert_eq!(
            serde_json::to_string(&map).unwrap(),
            r#"{"onSecondaryContainer":7}"#
        );
        for style in [
            BlockStyle::default(),
            BlockStyle::Subheading,
            BlockStyle::Checklist,
        ] {
            let encoded = serde_json::to_string(&style).unwrap();
            assert_eq!(from_json::<BlockStyle>(&encoded).unwrap(), style);
        }
        assert_eq!(from_json::<Column>(r#""detail""#).unwrap(), Column::Detail);
    }

    #[test]
    fn navigation_does_not_pop_root_or_duplicate() {
        let mut n = Navigation::new("folders");
        n.push("list");
        n.push("list");
        n.replace("note");
        assert!(n.back());
        assert_eq!(*n.current(), "folders");
        assert!(!n.back());
    }
    #[test]
    fn sections_are_contiguous() {
        let mut s = vec![];
        for (t, n) in [("A", 1), ("A", 2), ("B", 3), ("A", 4)] {
            Section::push(&mut s, t, n);
        }
        assert_eq!(s.len(), 3);
        assert_eq!(s[0].items, vec![1, 2]);
    }
}
