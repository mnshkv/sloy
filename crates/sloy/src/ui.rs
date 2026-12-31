//! Declarative composition for [`View`] trees and navigation stacks.
//!
//! Import this module explicitly (`use sloy::ui::...`); nothing here is added
//! to [`crate::prelude`]. The view macros build ordinary [`View`] values with
//! the same nodes and wire format as [`View::column`], [`View::row`] and
//! [`View::zstack`], so every modifier, key, action and region keeps working.
//! [`navigation_stack!`](crate::navigation_stack) builds a [`crate::Stack`]
//! from a [`crate::Navigation`] path with `.navigation_title` pages and
//! [`navigation_link`] links.
//!
//! A child is a normal Rust expression of type `View<M>`. Children are
//! separated by `,` or `;`, and a trailing separator is allowed:
//!
//! - [`vstack!`](crate::ui::vstack), [`hstack!`](crate::ui::hstack) and
//!   [`zstack!`](crate::ui::zstack) build the three stacks. `vstack!` and
//!   `hstack!` accept optional leading `alignment: Align::...;`, `spacing: 12;`
//!   or `alignment: Align::Start, spacing: 12;`, which apply the same
//!   `.align(...)` and `.gap(...)` modifiers as chaining them on the result.
//! - [`children!`](crate::ui::children) builds a `Vec<View<M>>` for any
//!   constructor that takes child views, such as [`View::list`], [`View::card`]
//!   or [`View::section`].
//! - `if cond { ... } else if ... { ... } else { ... }`, `if let` and
//!   `for pattern in iterable { ... }` contain child lists. Each branch or
//!   iteration can hold any number of children, so a list of varying length
//!   never needs `Vec`, `extend` or `collect`. Conditions and iterables are
//!   read up to the opening `{`; wrap a condition or iterable that itself
//!   contains a top-level `{` (a struct literal, block or `if` expression) in
//!   parentheses.
//! - Key moving or generated rows with [`.key`](View::key) using an identifier
//!   from the data for stable identity.
//! - Plain Rust expressions and your own functions stay ordinary calls:
//!   `header(),` calls the function `header` and places its `View` result.
//!
//! For simple leaves, [`text`], [`button`], [`spacer`] and `image` (available
//! in the full and stack-images profiles, like `View::image`) are functions
//! with the same signatures and behavior as the matching `View` constructors,
//! so modifiers chain directly on them. [`text_field`], [`submit_field`],
//! [`text_editor`], [`toggle`] and [`switch`] build bound controls from a
//! [`Binding`]. Other `View` constructors also work inside the blocks.
//!
//! Bound controls read the value once through [`Binding::into_parts`] and send
//! the same `UiEvent` as the matching `View` constructor; the view keeps no
//! hidden state. [`search_field`], [`picker`], [`stepper`] and [`slider`]
//! exist in every profile; `date_picker` and `time_picker` require the full
//! profile. `stepper` and `slider` receive the new number as a string in
//! [`UiEvent::Input`](crate::UiEvent::Input): parse it explicitly in `update`
//! or `handle`, or opt into [`bindings!`](crate::bindings) to write mapped
//! `State<String>`, `State<i32>` and `State<bool>` fields, including integer
//! parsing, and forward other events to your own handler.
//!
//! ```
//! use sloy::prelude::*;
//! use sloy::ui::{button, children, hstack, text, vstack};
//!
//! enum Msg {
//!     Save,
//!     Close,
//!     Open(usize),
//! }
//!
//! fn rows(people: &[(usize, String)], saved: bool, disabled: bool) -> View<Msg> {
//!     vstack! {
//!         alignment: Align::Start, spacing: 12;
//!         text("Projects").font_weight(FontWeight::Semibold),
//!         hstack! {
//!             alignment: Align::Center, spacing: 8;
//!             button("Save", Msg::Save).disabled(disabled),
//!             button("Close", Msg::Close).button_style(ButtonStyle::Plain),
//!         },
//!         if saved {
//!             View::text("All changes are saved"),
//!         } else {
//!             View::text("Unsaved changes"),
//!             View::text("Save before closing"),
//!         },
//!         View::list(children! {
//!             for (id, name) in people {
//!                 View::button(name.as_str(), Msg::Open(*id)).key(*id),
//!             }
//!         }),
//!     }
//!     .padding(16)
//! }
//! ```
//!
//! ```
//! use sloy::prelude::*;
//! use sloy::ui::{picker, search_field, slider, stepper, vstack};
//!
//! enum Msg {
//!     Query,
//!     Sort,
//!     Count,
//!     Volume,
//! }
//!
//! let query = State::new(String::from("ada"));
//! let sort = State::new(String::from("name"));
//! let count = State::new(2);
//! let volume = State::new(30);
//! let form: View<Msg> = vstack! {
//!     spacing: 8;
//!     search_field("Search", query.binding(Msg::Query)),
//!     picker(
//!         "Sort",
//!         sort.binding(Msg::Sort),
//!         [("name", "Name"), ("date", "Date")],
//!     ),
//!     stepper("Count", count.binding(Msg::Count), 0..=10),
//!     slider("Volume", volume.binding(Msg::Volume), 0..=100),
//! };
//! // UiEvent::Input(Msg::Count, value) arrives as text; parse it in update
//! // or handle, or map the State with bindings!.
//! ```

#[cfg(any(feature = "extended-ui", feature = "stack-images"))]
use crate::ImageFit;
use crate::{Binding, View};
use std::ops::RangeInclusive;

mod bindings;

/// Plain text. Same signature and behavior as [`View::text`].
pub fn text<M>(text: impl Into<String>) -> View<M> {
    View::text(text)
}

/// A button that sends `on`. Same signature and behavior as [`View::button`].
pub fn button<M>(text: impl Into<String>, on: M) -> View<M> {
    View::button(text, on)
}

/// A navigation link for a stack that sends `on`. Same wire format as
/// [`View::navigation_link`] with `selected = false`. Use that method when a
/// split-view list needs a selected row.
///
/// ```
/// use sloy::prelude::*;
/// use sloy::ui::navigation_link;
///
/// enum Msg {
///     Open,
/// }
///
/// let link: View<Msg> = navigation_link("Открыть", Msg::Open);
/// ```
pub fn navigation_link<M>(label: impl Into<String>, on: M) -> View<M> {
    View::navigation_link(label, false, on)
}

/// Flexible space on the main axis. Same signature and behavior as [`View::spacer`].
pub fn spacer<M>() -> View<M> {
    View::spacer()
}

/// A lazily loaded image. Same signature and behavior as [`View::image`].
#[cfg(any(feature = "extended-ui", feature = "stack-images"))]
pub fn image<M>(
    source: impl Into<String>,
    alt: impl Into<String>,
    height: u16,
    fit: ImageFit,
) -> View<M> {
    View::image(source, alt, height, fit)
}

/// A single-line text field bound to a string state.
/// Same wire format as [`View::field`].
///
/// ```
/// use sloy::prelude::*;
/// use sloy::ui::{text_field, vstack};
///
/// enum Msg {
///     Name,
/// }
///
/// let name = State::new(String::from("Ada"));
/// let form: View<Msg> = vstack! {
///     text_field("Name", name.binding(Msg::Name)),
/// };
/// ```
pub fn text_field<M>(label: impl Into<String>, binding: Binding<'_, String, M>) -> View<M> {
    let (value, action) = binding.into_parts();
    View::field(label, value, action)
}

/// A single-line text field bound to a string state whose Return key sends a
/// separate action. Same wire format as [`View::submit_field`].
///
/// Typing sends [`UiEvent::Input`](crate::UiEvent::Input) with the bound
/// action; pressing Return sends [`UiEvent::Action`](crate::UiEvent::Action)
/// with `submit`.
pub fn submit_field<M>(
    label: impl Into<String>,
    binding: Binding<'_, String, M>,
    submit: M,
) -> View<M> {
    let (value, action) = binding.into_parts();
    View::submit_field(label, value, action, submit)
}

/// A multi-line text editor bound to a string state.
/// Same wire format as [`View::text_editor`].
///
/// ```
/// use sloy::prelude::*;
/// use sloy::ui::text_editor;
///
/// enum Msg {
///     Note,
/// }
///
/// let note = State::new(String::new());
/// let editor: View<Msg> = text_editor("Note", note.binding(Msg::Note));
/// ```
pub fn text_editor<M>(label: impl Into<String>, binding: Binding<'_, String, M>) -> View<M> {
    let (value, action) = binding.into_parts();
    View::text_editor(label, value, action)
}

/// A checkbox bound to a boolean state.
/// Same wire format as [`View::toggle`].
///
/// ```
/// use sloy::prelude::*;
/// use sloy::ui::toggle;
///
/// enum Msg {
///     Done,
/// }
///
/// let done = State::new(false);
/// let check: View<Msg> = toggle("Done", done.binding(Msg::Done));
/// ```
pub fn toggle<M>(label: impl Into<String>, binding: Binding<'_, bool, M>) -> View<M> {
    let (value, action) = binding.into_parts();
    View::toggle(label, *value, action)
}

/// A switch bound to a boolean state.
/// Same wire format as [`View::switch`].
///
/// ```
/// use sloy::prelude::*;
/// use sloy::ui::switch;
///
/// enum Msg {
///     Enabled,
/// }
///
/// let enabled = State::new(true);
/// let control: View<Msg> = switch("Enabled", enabled.binding(Msg::Enabled));
/// ```
pub fn switch<M>(label: impl Into<String>, binding: Binding<'_, bool, M>) -> View<M> {
    let (value, action) = binding.into_parts();
    View::switch(label, *value, action)
}

/// Inline search field bound to a string state.
/// Same wire format as [`View::search_field`].
pub fn search_field<M>(label: impl Into<String>, binding: Binding<'_, String, M>) -> View<M> {
    let (value, action) = binding.into_parts();
    View::search_field(label, value, action)
}

/// Choice picker bound to a string state. Each option is a stable value and a
/// visible label, as in [`View::picker`].
pub fn picker<M, K: Into<String>, L: Into<String>>(
    label: impl Into<String>,
    binding: Binding<'_, String, M>,
    options: impl IntoIterator<Item = (K, L)>,
) -> View<M> {
    let (value, action) = binding.into_parts();
    View::picker(label, value, options, action)
}

/// Bounded integer stepper bound to an `i32` state, clamped to `range` as in
/// [`View::stepper`]. The range affects the displayed value and the control
/// bounds. The host sends the new number as a string in
/// [`UiEvent::Input`](crate::UiEvent::Input). Parse it explicitly in `update`
/// or `handle`, or let [`bindings!`](crate::bindings) parse it for a mapped
/// `State<i32>`. The macro writes any formally valid `i32` such as `-7` for
/// `0..=10` because the model range from the view is unknown. Keep range
/// validation in your own handler instead of mapping this action in
/// `bindings!`. Invalid or overflowing input returns `Err` without changing
/// the state.
pub fn stepper<M>(
    label: impl Into<String>,
    binding: Binding<'_, i32, M>,
    range: RangeInclusive<i32>,
) -> View<M> {
    let (value, action) = binding.into_parts();
    View::stepper(label, *value, range, action)
}

/// Bounded integer slider bound to an `i32` state, clamped to `range` as in
/// [`View::slider`]. The range affects the displayed value and the control
/// bounds. The host sends the new number as a string in
/// [`UiEvent::Input`](crate::UiEvent::Input). Parse it explicitly in `update`
/// or `handle`, or let [`bindings!`](crate::bindings) parse it for a mapped
/// `State<i32>`. The macro writes any formally valid `i32` such as `-7` for
/// `0..=10` because the model range from the view is unknown. Keep range
/// validation in your own handler instead of mapping this action in
/// `bindings!`. Invalid or overflowing input returns `Err` without changing
/// the state.
pub fn slider<M>(
    label: impl Into<String>,
    binding: Binding<'_, i32, M>,
    range: RangeInclusive<i32>,
) -> View<M> {
    let (value, action) = binding.into_parts();
    View::slider(label, *value, range, action)
}

/// Local date picker (`YYYY-MM-DD`) bound to a string state.
/// Same wire format as [`View::date_picker`].
#[cfg(feature = "extended-ui")]
pub fn date_picker<M>(label: impl Into<String>, binding: Binding<'_, String, M>) -> View<M> {
    let (value, action) = binding.into_parts();
    View::date_picker(label, value, action)
}

/// Local time picker (`HH:MM`) bound to a string state.
/// Same wire format as [`View::time_picker`].
#[cfg(feature = "extended-ui")]
pub fn time_picker<M>(label: impl Into<String>, binding: Binding<'_, String, M>) -> View<M> {
    let (value, action) = binding.into_parts();
    View::time_picker(label, value, action)
}

/// Collect child views into a `Vec<View<M>>`.
///
/// Pass the result to any constructor that accepts an iterator of views, such
/// as [`View::list`], [`View::card`], [`View::section`] or [`View::scroll`].
/// The list accepts the same expressions, `if`/`else` branches and `for`
/// loops as [`vstack!`](crate::ui::vstack).
///
/// ```
/// use sloy::prelude::*;
/// use sloy::ui::{children, text};
///
/// enum Msg {
///     Open(usize),
/// }
///
/// let people = [(7usize, "Ada"), (9, "Grace")];
/// let list: View<Msg> = View::list(children! {
///     text("Recent"),
///     for (id, name) in people {
///         View::button(format!("Open {name}"), Msg::Open(id)).key(id),
///     },
/// });
/// ```
#[macro_export]
macro_rules! children {
    (@collect $out:ident;) => {};
    (@collect $out:ident; , $($rest:tt)*) => {
        $crate::children!(@collect $out; $($rest)*);
    };
    (@collect $out:ident; ; $($rest:tt)*) => {
        $crate::children!(@collect $out; $($rest)*);
    };
    (@collect $out:ident; if $($rest:tt)*) => {
        $crate::children!(@if $out, [], [] $($rest)*);
    };
    (@collect $out:ident; for $($rest:tt)*) => {
        $crate::children!(@for $out, [] $($rest)*);
    };
    (@collect $out:ident; $child:expr, $($rest:tt)*) => {
        $out.push($child);
        $crate::children!(@collect $out; $($rest)*);
    };
    (@collect $out:ident; $child:expr; $($rest:tt)*) => {
        $out.push($child);
        $crate::children!(@collect $out; $($rest)*);
    };
    (@collect $out:ident; $child:expr) => {
        $out.push($child);
    };
    (@if $out:ident, [$($acc:tt)*], [$($cond:tt)*] { $($then:tt)* } else if $($rest:tt)*) => {
        $crate::children!(
            @if $out,
            [$($acc)* if $($cond)* { $crate::children!(@collect $out; $($then)*); } else],
            [] $($rest)*
        );
    };
    (@if $out:ident, [$($acc:tt)*], [$($cond:tt)*] { $($then:tt)* } else { $($otherwise:tt)* } $($rest:tt)*) => {
        $($acc)* if $($cond)* {
            $crate::children!(@collect $out; $($then)*);
        } else {
            $crate::children!(@collect $out; $($otherwise)*);
        }
        $crate::children!(@collect $out; $($rest)*);
    };
    (@if $out:ident, [$($acc:tt)*], [$($cond:tt)*] { $($then:tt)* } $($rest:tt)*) => {
        $($acc)* if $($cond)* {
            $crate::children!(@collect $out; $($then)*);
        }
        $crate::children!(@collect $out; $($rest)*);
    };
    (@if $out:ident, [$($acc:tt)*], [$($cond:tt)*] $token:tt $($rest:tt)*) => {
        $crate::children!(@if $out, [$($acc)*], [$($cond)* $token] $($rest)*);
    };
    (@for $out:ident, [$($pattern:tt)*] in $($rest:tt)*) => {
        $crate::children!(@for_iter $out, [$($pattern)*] [] $($rest)*);
    };
    (@for $out:ident, [$($pattern:tt)*] $token:tt $($rest:tt)*) => {
        $crate::children!(@for $out, [$($pattern)* $token] $($rest)*);
    };
    (@for_iter $out:ident, [$($pattern:tt)*] [$($iterable:tt)*] { $($body:tt)* } $($rest:tt)*) => {
        for $($pattern)* in $($iterable)* {
            $crate::children!(@collect $out; $($body)*);
        }
        $crate::children!(@collect $out; $($rest)*);
    };
    (@for_iter $out:ident, [$($pattern:tt)*] [$($iterable:tt)*] $token:tt $($rest:tt)*) => {
        $crate::children!(@for_iter $out, [$($pattern)*] [$($iterable)* $token] $($rest)*);
    };
    (@ $($rest:tt)*) => {
        ::core::compile_error!("children!: expected a view expression, `if`, `for` or a separator");
    };
    ($($children:tt)*) => {{
        #[allow(unused_mut)]
        let mut children: ::std::vec::Vec<$crate::View<_>> = ::std::vec::Vec::new();
        $crate::children!(@collect children; $($children)*);
        children
    }};
}

/// A vertical stack of children. Same wire format as [`View::column`].
///
/// Accepts optional leading `alignment: Align::...;`, `spacing: 12;` or
/// `alignment: Align::Start, spacing: 12;`, equivalent to `.align(...)` and
/// `.gap(...)` on the result. Other modifiers chain as usual. Branches and
/// loops may hold any number of children, and each child is an ordinary
/// `View<M>` expression.
///
/// ```
/// use sloy::prelude::*;
/// use sloy::ui::{button, hstack, text, vstack};
///
/// enum Msg {
///     Save,
///     Cancel,
/// }
///
/// fn toolbar(ready: bool, rows: &[(usize, String)]) -> View<Msg> {
///     vstack! {
///         alignment: Align::Start, spacing: 12;
///         text("Items").font_weight(FontWeight::Semibold),
///         hstack! {
///             alignment: Align::Center, spacing: 8;
///             button("Save", Msg::Save).button_style(ButtonStyle::Prominent),
///             button("Cancel", Msg::Cancel),
///         },
///         if ready {
///             View::text("Ready"),
///             View::text("All changes are saved"),
///         } else {
///             View::text("Waiting"),
///         },
///         for (id, row) in rows {
///             View::toggle(row.as_str(), true, Msg::Save).key(*id),
///         },
///     }
///     .padding(16)
/// }
/// ```
#[macro_export]
macro_rules! vstack {
    (alignment : $alignment:expr , spacing : $spacing:expr ; $($children:tt)*) => {{
        let alignment = $alignment;
        let spacing = $spacing;
        $crate::View::column($crate::children! { $($children)* })
            .align(alignment)
            .gap(spacing)
    }};
    (alignment : $alignment:expr ; $($children:tt)*) => {{
        let alignment = $alignment;
        $crate::View::column($crate::children! { $($children)* }).align(alignment)
    }};
    (spacing : $spacing:expr ; $($children:tt)*) => {{
        let spacing = $spacing;
        $crate::View::column($crate::children! { $($children)* }).gap(spacing)
    }};
    ($($children:tt)*) => {
        $crate::View::column($crate::children! { $($children)* })
    };
}

/// A horizontal stack of children. Same wire format as [`View::row`].
///
/// Accepts optional leading `alignment: Align::...;`, `spacing: 12;` or
/// `alignment: Align::Start, spacing: 12;`, equivalent to `.align(...)` and
/// `.gap(...)` on the result.
///
/// ```
/// use sloy::prelude::*;
/// use sloy::ui::{button, hstack, spacer, text};
///
/// enum Msg {
///     Close,
/// }
///
/// let bar: View<Msg> = hstack! {
///     alignment: Align::Center, spacing: 8;
///     text("Title"),
///     spacer(),
///     button("Close", Msg::Close),
/// };
/// ```
#[macro_export]
macro_rules! hstack {
    (alignment : $alignment:expr , spacing : $spacing:expr ; $($children:tt)*) => {{
        let alignment = $alignment;
        let spacing = $spacing;
        $crate::View::row($crate::children! { $($children)* })
            .align(alignment)
            .gap(spacing)
    }};
    (alignment : $alignment:expr ; $($children:tt)*) => {{
        let alignment = $alignment;
        $crate::View::row($crate::children! { $($children)* }).align(alignment)
    }};
    (spacing : $spacing:expr ; $($children:tt)*) => {{
        let spacing = $spacing;
        $crate::View::row($crate::children! { $($children)* }).gap(spacing)
    }};
    ($($children:tt)*) => {
        $crate::View::row($crate::children! { $($children)* })
    };
}

/// A stack whose children share one cell, with the last child on top.
/// Same wire format as [`View::zstack`].
///
/// Children are centered unless the block starts with
/// `alignment: Anchor::...;`. The anchor is a Rust expression followed by `;`
/// when children follow.
///
/// ```
/// use sloy::prelude::*;
/// use sloy::ui::{text, zstack};
///
/// let centered: View<()> = zstack! {
///     View::card([View::text("Body")]),
///     text("Badge").foreground(ColorRole::Accent),
/// };
/// let pinned: View<()> = zstack! {
///     alignment: Anchor::BottomEnd;
///     View::text("Body"),
///     text("Pinned"),
/// };
/// assert!(matches!(centered, View::ZStack { anchor: Anchor::Center, .. }));
/// assert!(matches!(pinned, View::ZStack { anchor: Anchor::BottomEnd, .. }));
/// ```
#[macro_export]
macro_rules! zstack {
    (alignment : $anchor:expr ; $($children:tt)*) => {{
        let anchor = $anchor;
        $crate::View::zstack(anchor, $crate::children! { $($children)* })
    }};
    (alignment : $anchor:expr) => {
        $crate::View::zstack($anchor, $crate::children! {})
    };
    ($($children:tt)*) => {
        $crate::View::zstack($crate::Anchor::Center, $crate::children! { $($children)* })
    };
}

/// Project a [`crate::Navigation`] path into a [`crate::Stack`] with explicit
/// route branches. Produces the same keys, order, Back action and wire format
/// as [`crate::Navigation::stack`] or [`crate::Navigation::stack_indexed`].
///
/// Each branch is `Route::Pattern => (key, page)`. Patterns match the route
/// by reference and may use a Rust `if` guard. Keys may mix `&str`, numbers
/// and `String`. Every key is converted to `String` once. Branches form an
/// exhaustive Rust `match`, so a missing route is a compile-time error. The
/// optional `depth: name,` line right after `back` binds `name: usize`,
/// starting at zero with the same depth semantics as
/// [`crate::Navigation::stack_indexed`]. It is available in keys and pages.
/// Path and back are evaluated once, and only the matched branch evaluates
/// its key and page. The route type needs no `Clone` or `Copy`. Trailing
/// commas are allowed inside `(key, page,)` and after the last branch. For a
/// `Scene`, convert the returned stack with `.into()` where the `stack`
/// feature is available.
///
/// ```
/// use sloy::prelude::*;
/// use sloy::ui::*;
///
/// #[derive(PartialEq)]
/// enum Route {
///     Home,
///     Detail(u32),
///     Other(String),
/// }
///
/// enum Action {
///     Open(Route),
///     Back,
/// }
///
/// let mut path = Navigation::new(Route::Home);
/// path.push(Route::Detail(7));
/// let stack: Stack<Action> = navigation_stack! {
///     path: &path,
///     back: Action::Back,
///     Route::Home => (
///         "home",
///         navigation_link("Open", Action::Open(Route::Detail(7))).navigation_title("Home"),
///     ),
///     Route::Detail(id) if *id > 0 => (
///         format!("detail-{id}"),
///         text(format!("Item {id}")).navigation_title("Detail"),
///     ),
///     Route::Detail(_) => (0, text("Missing").navigation_title("Detail")),
///     Route::Other(name) => (name.to_string(), text(name.as_str()).navigation_title("Other")),
/// };
/// assert_eq!(stack.current().title, "Detail");
/// assert!(stack.can_go_back());
/// ```
///
/// A missing route branch is rejected by the exhaustive `match`:
///
/// ```compile_fail,E0004
/// use sloy::prelude::*;
/// use sloy::ui::*;
///
/// #[derive(PartialEq)]
/// enum Route {
///     Home,
///     Detail(u32),
/// }
///
/// enum Action {
///     Back,
/// }
///
/// let path = Navigation::new(Route::Home);
/// let _stack: Stack<Action> = navigation_stack! {
///     path: &path,
///     back: Action::Back,
///     Route::Home => ("home", text("Home").navigation_title("Home")),
/// };
/// ```
#[macro_export]
macro_rules! navigation_stack {
    (
        path: $path:expr,
        back: $back:expr,
        depth: $depth:ident,
        $($branches:tt)*
    ) => {
        $path.__sloy_stack_indexed($back, |$depth: usize, route| {
            let _ = &$depth;
            $crate::navigation_stack!(@branches route; $($branches)*)
        })
    };
    (
        path: $path:expr,
        back: $back:expr,
        $($branches:tt)*
    ) => {
        $path.__sloy_stack_indexed($back, |_, route| {
            $crate::navigation_stack!(@branches route; $($branches)*)
        })
    };
    (@branches $route:ident; $($pattern:pat $(if $guard:expr)? => ($key:expr, $page:expr $(,)?)),+ $(,)?) => {
        match $route {
            $($pattern $(if $guard)? => (
                ::std::string::ToString::to_string(&$key),
                $page,
            ),)+
        }
    };
    (@branches $route:ident; $($tokens:tt)*) => {
        ::core::compile_error!("navigation_stack!: expected branches `Pattern => (key, page)`")
    };
    ($($tokens:tt)*) => {
        ::core::compile_error!(
            "navigation_stack!: expected `path: ..., back: ...,` optional `depth: name,` and branches `Pattern => (key, page)`"
        )
    };
}

/// Generate a two-way binding `handle` or `update` method inside an `impl`.
///
/// Use it as an item in `impl UiApp` with `handle`, or in `impl Application`
/// with `update`. Each mapping `Action::Variant => field` pairs a unit action
/// variant with a `State<T>` field of the model.
///
/// - `UiEvent::Input` writes `State<String>` and parses `State<i32>`. An
///   invalid or overflowing integer returns `Err("Invalid integer")` without
///   changing the state.
/// - `UiEvent::Toggle` writes `State<bool>`.
/// - Any other event — another event kind for a mapped action,
///   `UiEvent::Action`, or an unmapped action — is passed unchanged and once
///   to the optional fallback method `self.on_event(event, cx)` for `update`
///   or `self.on_event(event)` for `handle`. Without a fallback it returns
///   `Ok(())`.
///
/// Each accepted event calls `State::set` once. Equal values are still handled
/// and never reach the fallback. `State::set` decides whether the value
/// changes. The action type needs no `Clone` or `PartialEq`. Only
/// `State<String>`, `State<i32>` and `State<bool>` fields can be mapped.
///
/// Custom validation, range limits, transformations and effects belong to
/// actions that are not mapped here. A mapped `State<i32>` checks only that
/// the input parses as a valid `i32`. It does not enforce a range from
/// `ui::stepper` or `ui::slider`, so a direct `UiEvent::Input` such as `-7`
/// for `0..=10` is written. Keep range validation in your own handler and
/// leave that action out of `bindings!`.
///
/// The optional first line `handle => on_event;` or `update => on_event;`
/// chooses the fallback method name. Mappings may end with a comma or not.
/// Available as `sloy::bindings!`, `sloy::ui::bindings!` and through
/// `use sloy::ui::*;`.
///
/// ```
/// use sloy::prelude::*;
/// use sloy::UiApp;
/// use sloy::ui::*;
///
/// #[derive(Serialize, Deserialize)]
/// enum Action {
///     Name,
///     Enabled,
///     Count,
/// }
///
/// #[derive(Default)]
/// struct Form {
///     name: State<String>,
///     enabled: State<bool>,
///     count: State<i32>,
/// }
///
/// impl UiApp for Form {
///     type Action = Action;
///
///     bindings! {
///         handle;
///         Action::Name => name,
///         Action::Enabled => enabled,
///         Action::Count => count,
///     }
///
///     fn body(&self) -> Scene<Action> {
///         Page::new("Form", vstack! {
///             text_field("Name", self.name.binding(Action::Name)),
///             toggle("Enabled", self.enabled.binding(Action::Enabled)),
///             stepper("Count", self.count.binding(Action::Count), 0..=10),
///         })
///         .into()
///     }
/// }
///
/// let mut form = Form::default();
/// form.handle(UiEvent::Input(Action::Name, "Ada".into())).unwrap();
/// form.handle(UiEvent::Input(Action::Count, "-7".into())).unwrap();
/// assert_eq!(form.name.get().as_str(), "Ada");
/// assert_eq!(*form.count.get(), -7);
/// assert!(form.handle(UiEvent::Input(Action::Count, "x".into())).is_err());
/// assert_eq!(*form.count.get(), -7);
/// form.handle(UiEvent::Toggle(Action::Enabled, true)).unwrap();
/// assert!(*form.enabled.get());
/// ```
///
/// ```
/// use sloy::prelude::*;
/// use sloy::bindings as wire;
///
/// #[derive(Serialize, Deserialize)]
/// enum Action {
///     Name,
///     Count,
///     Save,
/// }
///
/// #[derive(Default)]
/// struct Form {
///     name: State<String>,
///     count: State<i32>,
///     saved: State<bool>,
/// }
///
/// impl Form {
///     fn on_event(&mut self, event: UiEvent<Action>, _cx: &mut Context<Self>) -> AppResult {
///         match event {
///             UiEvent::Action(Action::Save) => {
///                 self.saved.set(true);
///                 Ok(())
///             }
///             _ => Err("Unexpected event".into()),
///         }
///     }
/// }
///
/// impl Application for Form {
///     type Action = Action;
///     type Record = ();
///
///     wire! {
///         update => on_event;
///         Action::Name => name,
///         Action::Count => count,
///     }
///
///     fn view(&self) -> Scene<Action> {
///         Page::new("Form", View::column([
///             sloy::ui::text_field("Name", self.name.binding(Action::Name)),
///             sloy::ui::stepper("Count", self.count.binding(Action::Count), 0..=10),
///         ]))
///         .into()
///     }
/// }
///
/// let mut form = Form::default();
/// let mut cx = Context::<Form>::default();
/// form.update(UiEvent::Input(Action::Name, "Ada".into()), &mut cx).unwrap();
/// assert_eq!(form.name.get().as_str(), "Ada");
/// form.update(UiEvent::Action(Action::Save), &mut cx).unwrap();
/// assert!(*form.saved.get());
/// ```
///
/// Fully qualified and renamed-crate paths work in external crates:
///
/// ```
/// use sloy as app;
/// use sloy::UiApp;
/// use app::prelude::*;
///
/// #[derive(Serialize, Deserialize)]
/// enum Action {
///     Name,
/// }
///
/// #[derive(Default)]
/// struct First {
///     name: State<String>,
/// }
///
/// impl UiApp for First {
///     type Action = Action;
///
///     sloy::ui::bindings! {
///         handle;
///         Action::Name => name
///     }
///
///     fn body(&self) -> Scene<Action> {
///         Page::new("First", View::text("x")).into()
///     }
/// }
///
/// #[derive(Default)]
/// struct Second {
///     name: State<String>,
/// }
///
/// impl UiApp for Second {
///     type Action = Action;
///
///     app::ui::bindings! {
///         handle;
///         Action::Name => name
///     }
///
///     fn body(&self) -> Scene<Action> {
///         Page::new("Second", View::text("y")).into()
///     }
/// }
/// ```
///
/// Mapping to any other field type fails to compile:
///
/// ```compile_fail
/// use sloy::prelude::*;
/// use sloy::UiApp;
///
/// #[derive(Serialize, Deserialize)]
/// enum Action {
///     Count,
/// }
///
/// #[derive(Default)]
/// struct Form {
///     count: State<f64>,
/// }
///
/// impl UiApp for Form {
///     type Action = Action;
///
///     sloy::bindings! {
///         handle;
///         Action::Count => count,
///     }
///
///     fn body(&self) -> Scene<Action> {
///         Page::new("Form", View::text("x")).into()
///     }
/// }
/// ```
#[macro_export]
macro_rules! bindings {
    ($kind:ident => $fallback:ident; $($action:path => $field:ident),+ $(,)?) => {
        $crate::bindings!(@ $kind [$fallback] $($action => $field),+);
    };
    ($kind:ident; $($action:path => $field:ident),+ $(,)?) => {
        $crate::bindings!(@ $kind [] $($action => $field),+);
    };
    (@ update [$($fallback:ident)?] $($action:path => $field:ident),+) => {
        fn update(
            &mut self,
            mut event: $crate::UiEvent<Self::Action>,
            _cx: &mut $crate::Context<Self>,
        ) -> $crate::AppResult {
            match $crate::bindings!(@dispatch self, event; $($action => $field),+) {
                ::core::result::Result::Ok(true) => ::core::result::Result::Ok(()),
                ::core::result::Result::Ok(false) => {
                    $crate::bindings!(@done update, self, event, _cx, $($fallback)?)
                }
                ::core::result::Result::Err(error) => ::core::result::Result::Err(error),
            }
        }
    };
    (@ handle [$($fallback:ident)?] $($action:path => $field:ident),+) => {
        fn handle(
            &mut self,
            mut event: $crate::UiEvent<Self::Action>,
        ) -> $crate::AppResult {
            match $crate::bindings!(@dispatch self, event; $($action => $field),+) {
                ::core::result::Result::Ok(true) => ::core::result::Result::Ok(()),
                ::core::result::Result::Ok(false) => {
                    $crate::bindings!(@done handle, self, event, $($fallback)?)
                }
                ::core::result::Result::Err(error) => ::core::result::Result::Err(error),
            }
        }
    };
    (@done update, $model:ident, $event:ident, $cx:ident, $fallback:ident) => {
        $model.$fallback($event, $cx)
    };
    (@done update, $model:ident, $event:ident, $cx:ident,) => {
        ::core::result::Result::Ok(())
    };
    (@done handle, $model:ident, $event:ident, $fallback:ident) => {
        $model.$fallback($event)
    };
    (@done handle, $model:ident, $event:ident,) => {
        ::core::result::Result::Ok(())
    };
    (@dispatch $model:ident, $event:ident; $($action:path => $field:ident),+) => {
        match &mut $event {
            $(
                $crate::UiEvent::Input($action, value) => $model.$field.__sloy_bind_input(value),
                $crate::UiEvent::Toggle($action, value) => $model.$field.__sloy_bind_toggle(*value),
            )+
            _ => ::core::result::Result::Ok(false),
        }
    };
    (@ $($rest:tt)*) => {
        ::core::compile_error!(
            "bindings!: expected `update` or `handle`, mappings `Action => field`, and an optional fallback method"
        );
    };
}

pub use crate::{bindings, children, hstack, navigation_stack, vstack, zstack};

#[cfg(test)]
mod tests;
