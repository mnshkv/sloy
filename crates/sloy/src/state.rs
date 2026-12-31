//! Per-mount observation. Only reads inside a tracked projection count.
//! Ordinary component builders are short-lived. Independently updatable
//! regions keep a renderer that takes a fresh reference to the current model.
use crate::{Retained, View};
use std::any::Any;
use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;
use std::rc::{Rc, Weak};

pub(crate) mod root;

thread_local! {
    // Rust runs each projection synchronously. A nested projection installs
    // its own pass and restores the previous one on return or unwind.
    static ACTIVE: RefCell<Option<Pass>> = const { RefCell::new(None) };
    static REVISION: Cell<u64> = const { Cell::new(0) };
}

fn next_revision() -> u64 {
    REVISION.with(|revision| {
        let next = revision.get().wrapping_add(1);
        revision.set(next);
        next
    })
}

/// A value owned by the Rust model. Changes are projected after the current
/// UiEvent. A new State, even with an equal value, has its own identity.
#[derive(Debug)]
pub struct State<T> {
    value: T,
    clock: Rc<Cell<u64>>,
}

impl<T: Default> Default for State<T> {
    fn default() -> Self {
        Self::new(T::default())
    }
}

impl<T> State<T> {
    pub fn new(value: T) -> Self {
        Self {
            value,
            clock: Rc::new(Cell::new(next_revision())),
        }
    }

    /// Pair this state with the action carried by a control's UiEvent.
    /// The value is read when the control is built and written while handling
    /// the event, explicitly or through [bindings!](crate::bindings).
    pub fn binding<M>(&self, action: M) -> Binding<'_, T, M> {
        Binding {
            state: self,
            action,
        }
    }

    /// Borrow the value without cloning it and record the dependency, if any.
    pub fn get(&self) -> &T {
        self.revision();
        &self.value
    }

    /// A change token for this instance, suitable for LocalState::snapshot_version.
    /// Never persist it as a document identifier.
    pub fn revision(&self) -> u64 {
        let at = self.clock.get();
        ACTIVE.with_borrow_mut(|pass| {
            if let Some(reader) = pass.as_mut().and_then(|p| p.reader.as_mut()) {
                reader.record(Dependency {
                    clock: Rc::downgrade(&self.clock),
                    at,
                });
            }
        });
        at
    }

    /// Mark this dependency as changed without replacing its value. Readers
    /// are revisited after the event. Selectors can still skip equal results.
    /// For data owned elsewhere, keep a `State<()>` next to it, read its
    /// `revision()` in each dependent builder and invalidate it after writes.
    pub fn invalidate(&mut self) {
        self.clock.set(next_revision());
    }

    /// Returns false for equal values. No invalidation in that case.
    pub fn set(&mut self, value: T) -> bool
    where
        T: PartialEq,
    {
        if self.value == value {
            return false;
        }
        self.value = value;
        self.invalidate();
        true
    }

    /// Mutate a collection in place. Always invalidates, without cloning the
    /// old value or requiring PartialEq on large models.
    pub fn update<R>(&mut self, write: impl FnOnce(&mut T) -> R) -> R {
        self.invalidate();
        write(&mut self.value)
    }
}

/// A typed, short-lived pairing of a [State] and its control action.
/// Pass it to a child component instead of separately passing the current
/// value and an event token. Neither the model nor the action needs `Clone`.
///
/// [Binding::into_parts] reads the state when the control is built. The host
/// sends the same [UiEvent](crate::UiEvent) as before, and the application
/// writes the new value in `update`/`handle`, either explicitly or with the
/// opt-in [bindings!](crate::bindings) macro. Projection never mutates state.
///
/// ```
/// use sloy::prelude::*;
///
/// enum Action {
///     Name,
/// }
///
/// fn name_field(name: Binding<'_, String, Action>) -> View<Action> {
///     let (value, on) = name.into_parts();
///     View::field("Name", value, on)
/// }
///
/// fn handle(name: &mut State<String>, event: UiEvent<Action>) {
///     match event {
///         UiEvent::Input(Action::Name, value) => {
///             name.set(value);
///         }
///         _ => unreachable!(),
///     }
/// }
///
/// let mut name = State::new(String::from("Ada"));
/// let field = name_field(name.binding(Action::Name));
/// handle(
///     &mut name,
///     UiEvent::Input(Action::Name, String::from("Grace")),
/// );
/// assert_eq!(name.get(), "Grace");
/// ```
pub struct Binding<'a, T, M> {
    state: &'a State<T>,
    action: M,
}

impl<'a, T, M> Binding<'a, T, M> {
    /// Read the current value and return it with the control's action.
    /// The read happens at this call, including dependency tracking.
    pub fn into_parts(self) -> (&'a T, M) {
        (self.state.get(), self.action)
    }
}

#[derive(Clone)]
struct Dependency {
    clock: Weak<Cell<u64>>,
    at: u64,
}

impl Dependency {
    fn live(&self) -> bool {
        self.clock
            .upgrade()
            .is_some_and(|clock| clock.get() == self.at)
    }
}

struct Reader {
    path: String,
    children: Vec<String>,
    // Deduplicate repeated reads, including reads inside loops. The weak
    // handle keeps its address unique but never keeps the State alive.
    deps: BTreeMap<*const Cell<u64>, Dependency>,
}
impl Reader {
    fn new(path: String) -> Self {
        Self {
            path,
            children: Vec::new(),
            deps: BTreeMap::new(),
        }
    }

    fn record(&mut self, dep: Dependency) {
        self.deps.entry(dep.clock.as_ptr()).or_insert(dep);
    }

    fn depend_on(&mut self, part: &Component) {
        for dep in part.dependencies() {
            self.record(dep.clone());
        }
    }

    // A partial update is safe only when the container has no other payload
    // and the builder emitted its direct components in their original order.
    // A .key(...) override changes DOM identity even if the Rust id is stable.
    fn encode_children<M>(
        &self,
        pass: &Pass,
        previous: Option<&Component>,
        body: &mut Option<Box<View<M>>>,
    ) -> Option<Container> {
        let tree = body.as_deref_mut()?;
        let (kind, rows) = match tree {
            View::Column { children } if pass.row_changes || pass.keyed_changes => {
                (Container::Column, children)
            }
            View::List { children } if pass.keyed_changes => (Container::List, children),
            View::Row { children } if pass.keyed_changes => (Container::Row, children),
            View::Card { children } if pass.keyed_changes => (Container::Card, children),
            _ => return None,
        };
        if rows.is_empty() || rows.len() != self.children.len() {
            return None;
        }
        let mut reused = 0;
        for (row, path) in rows.iter().zip(&self.children) {
            let View::Keyed { key, body } = row else {
                return None;
            };
            let View::Retained { name, body, .. } = &**body else {
                return None;
            };
            let (_, id) = path[self.path.len()..].split_once(':')?;
            if path != name || id != key {
                return None;
            }
            reused += usize::from(body.is_none());
        }
        let matches = previous
            .is_some_and(|last| last.container == Some(kind) && last.children == self.children);
        if matches && reused == rows.len() {
            *body = None;
        } else if matches && reused != 0 {
            let changes = std::mem::take(rows)
                .into_iter()
                .enumerate()
                .filter(|(_, row)| {
                    matches!(row, View::Keyed {body, ..}
                    if matches!(&**body, View::Retained {body: Some(_), ..}))
                })
                .collect();
            *tree = View::RowChanges { changes };
        }
        Some(kind)
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Container {
    Column,
    Row,
    List,
    Card,
}

struct Selection {
    value: Box<dyn Any>,
    deps: Vec<Dependency>,
}

#[derive(PartialEq)]
enum Inputs {
    Component(Option<String>),
    Selection,
    SelectionWith(String),
    Region { independent: bool },
}

struct Component {
    version: String,
    inputs: Inputs,
    selected: Option<Selection>,
    deps: Vec<Dependency>,
    children: Vec<String>,
    container: Option<Container>,
}

impl Component {
    fn dependencies(&self) -> impl Iterator<Item = &Dependency> {
        self.deps
            .iter()
            .chain(self.selected.iter().flat_map(|s| &s.deps))
    }
}

/// Storage owned by one export. No dependencies are shared across mounts.
#[doc(hidden)]
#[derive(Default)]
pub struct Observation {
    saved: BTreeMap<String, Component>,
    root: Option<Box<dyn Any>>,
}

struct Pass {
    previous: BTreeMap<String, Component>,
    next: BTreeMap<String, Component>,
    reader: Option<Reader>,
    // Root<A, M> is typed by the mounted model and its actions. The owner address is
    // compared only during the synchronous call to view_with, never dereferenced.
    root: Option<Box<dyn Any>>,
    owner: Option<*const ()>,
    row_changes: bool,
    keyed_changes: bool,
    page_search: bool,
    error: Option<String>,
}

impl Pass {
    // A hit skips the entire builder, so no descendants will visit this pass
    // themselves. Carry only children acknowledged by this particular host.
    fn reuse_children(&mut self, children: &[String]) {
        for path in children {
            if let Some((name, child)) = self.previous.remove_entry(path) {
                self.reuse_children(&child.children);
                self.next.insert(name, child);
            }
        }
    }
}

struct Restore(Option<Pass>);
impl Drop for Restore {
    fn drop(&mut self) {
        ACTIVE.set(self.0.take());
    }
}

// A handler can inspect a temporary view or even run another model. Neither
// should consume any of this mount's acknowledged component revisions.
pub(crate) fn outside_view() -> impl Drop {
    Restore(ACTIVE.take())
}

impl Observation {
    /// Successful automatic components are stored in path order. The Rust
    /// test host can acknowledge them without serializing any user actions.
    pub(crate) fn versions(&self) -> impl Iterator<Item = (&str, &str)> {
        self.saved
            .iter()
            .map(|(name, part)| (name.as_str(), part.version.as_str()))
    }

    pub(crate) fn project<T>(
        &mut self,
        retained: &Retained,
        build: impl FnOnce() -> Result<T, String>,
    ) -> Result<T, String> {
        let Self { mut saved, root } = std::mem::take(self);
        let pass = retained.views.as_ref().map(|ack| {
            let expected = saved.len();
            saved.retain(|name, part| ack.get(name) == Some(part.version.as_str()));
            Pass {
                root: root.filter(|_| {
                    retained.scene && retained.root.is_some() && saved.len() == expected
                }),
                owner: None,
                previous: saved,
                next: BTreeMap::new(),
                reader: None,
                row_changes: retained.row_changes,
                keyed_changes: retained.keyed_changes,
                page_search: retained.page_search,
                error: None,
            }
        });
        let _restore = Restore(ACTIVE.replace(pass));
        let result = build()?;
        if let Some(pass) = ACTIVE.take() {
            if let Some(error) = pass.error {
                return Err(error);
            }
            self.saved = pass.next;
            self.root = pass.root;
        }
        Ok(result)
    }
}

impl Retained {
    pub(crate) fn project_scene<M>(
        &self,
        preserve: bool,
        build: impl FnOnce() -> crate::Scene<M>,
    ) -> Option<crate::Scene<M>> {
        if !preserve || !self.scene {
            return Some(build());
        }
        reuse_scene();
        None
    }
}

fn reuse_scene() {
    ACTIVE.with_borrow_mut(|active| {
        if let Some(pass) = active {
            std::mem::swap(&mut pass.previous, &mut pass.next);
        }
    });
}

struct Scope {
    outer: Option<Reader>,
    previous: Option<Component>,
}

impl Scope {
    fn enter(key: &str) -> Option<Self> {
        ACTIVE.with_borrow_mut(|active| {
            let pass = active.as_mut()?;
            let parent = pass.reader.as_ref().map_or("@", |r| r.path.as_str());
            let path = format!("{parent}/{}:{key}", key.len());
            let previous = pass.previous.remove(&path);
            let outer = pass.reader.replace(Reader::new(path));
            Some(Self { outer, previous })
        })
    }

    fn select<T: PartialEq + 'static, M>(
        mut self,
        key: &str,
        inputs: Inputs,
        read: impl FnOnce() -> T,
        build: impl FnOnce(&T) -> View<M>,
    ) -> View<M> {
        let last = self
            .previous
            .as_mut()
            .filter(|part| part.inputs == inputs)
            .and_then(|part| part.selected.take());
        let (selected, equal) = match last {
            Some(s)
                if s.value.is::<T>()
                    && !s.deps.is_empty()
                    && s.deps.iter().all(Dependency::live) =>
            {
                (s, true)
            }
            previous => {
                let value = read();
                // A new branch can select the same value via different State
                // reads. Replace its dependencies even on a body cache hit.
                let deps = ACTIVE.with_borrow_mut(|pass| {
                    let reader = pass.as_mut().unwrap().reader.as_mut().unwrap();
                    std::mem::take(&mut reader.deps).into_values().collect()
                });
                let equal =
                    previous.as_ref().and_then(|s| s.value.downcast_ref::<T>()) == Some(&value);
                (
                    Selection {
                        value: Box::new(value),
                        deps,
                    },
                    equal,
                )
            }
        };
        let reuse = equal
            && self
                .previous
                .as_ref()
                .is_some_and(|part| part.deps.iter().all(Dependency::live));
        let body = (!reuse).then(|| Box::new(build(selected.value.downcast_ref::<T>().unwrap())));
        self.finish(key, inputs, Some(selected), body)
    }

    fn finish<M>(
        self,
        key: &str,
        inputs: Inputs,
        selected: Option<Selection>,
        mut body: Option<Box<View<M>>>,
    ) -> View<M> {
        let (name, version) = ACTIVE.with_borrow_mut(|active| {
            let pass = active.as_mut().unwrap();
            let reader = std::mem::replace(&mut pass.reader, self.outer).unwrap();
            let part = if body.is_some() {
                let container = reader.encode_children(pass, self.previous.as_ref(), &mut body);
                // An unchanged container can still have a new set of dependencies.
                let version = if body.is_none() {
                    self.previous.as_ref().unwrap().version.clone()
                } else {
                    next_revision().to_string()
                };
                Component {
                    version,
                    inputs,
                    selected,
                    deps: reader.deps.into_values().collect(),
                    children: reader.children,
                    container,
                }
            } else {
                let mut part = self.previous.unwrap();
                pass.reuse_children(&part.children);
                part.selected = selected;
                part
            };
            if let Some(parent) = pass.reader.as_mut() {
                parent.children.push(reader.path.clone());
                // The root inspects its immediate children separately so
                // it can refresh an independent region without calling view.
                if !matches!(part.inputs, Inputs::Region { independent: true }) {
                    parent.depend_on(&part);
                }
            }
            let name = reader.path;
            let version = part.version.clone();
            if pass.next.insert(name.clone(), part).is_some() {
                pass.error = Some(format!("Duplicate component id: {key}"));
            }
            (name, version)
        });
        View::Retained {
            name,
            version,
            body,
        }
    }
}

impl<M> View<M> {
    /// A keyed subtree dependent on the State values read by its builder.
    /// Give sibling components distinct ids and use component_with for other
    /// inputs such as a parent-supplied title, filter or action.
    pub fn component(id: impl ToString, build: impl FnOnce() -> Self) -> Self {
        Self::observed(id.to_string(), None, build)
    }

    /// Like component, with an additional explicit revision for ordinary props.
    /// Changing the revision preserves the component's DOM identity.
    pub fn component_with(
        id: impl ToString,
        revision: impl ToString,
        build: impl FnOnce() -> Self,
    ) -> Self {
        Self::observed(id.to_string(), Some(revision.to_string()), build)
    }

    fn observed(key: String, props: Option<String>, build: impl FnOnce() -> Self) -> Self {
        let Some(scope) = Scope::enter(&key) else {
            return build().keyed(key);
        };
        let inputs = Inputs::Component(props);
        let reuse = scope
            .previous
            .as_ref()
            .is_some_and(|part| part.inputs == inputs && part.deps.iter().all(Dependency::live));
        let body = (!reuse).then(|| Box::new(build()));
        scope.finish(&key, inputs, None, body).keyed(key)
    }

    /// Observe a small projection of one or more State values. Only changes
    /// to the selected value or other State reads in the builder rebuild it.
    /// Use a stable component id.
    ///
    /// A rebuilt parent alone does not refresh captured closures while the
    /// previously selected sources are still live. If the source depends on
    /// data chosen outside this closure, either read that choice inside
    /// `read` (`|| if *app.tab.get() { *app.a.get() } else { *app.b.get() }`)
    /// or use [Self::select_with] with every changing external prop in its
    /// revision and rebuild the parent when the revision changes.
    /// `View::component_with` refreshes only the component it wraps, not a
    /// nested `select` whose captured inputs changed.
    ///
    /// ```
    /// use sloy::{State, View};
    /// let profile = State::new((String::from("Anna"), false));
    /// let badge = View::<()>::select("badge", || profile.get().1, |online| {
    ///     View::text(if *online { "Online" } else { "Offline" })
    /// });
    /// ```
    pub fn select<T: PartialEq + 'static>(
        id: impl ToString,
        read: impl FnOnce() -> T,
        build: impl FnOnce(&T) -> Self,
    ) -> Self {
        Self::selected(id, Inputs::Selection, read, build)
    }

    /// Like [Self::select], with an explicit revision for ordinary props
    /// captured by `read` or `build`, such as a label or an action payload.
    /// Keep the component id stable to preserve the DOM key. A changed
    /// revision re-reads the source and rebuilds the body even when the
    /// selected value is equal, so actions carry the current payload. An
    /// unchanged revision keeps the select cache. The parent still has to
    /// rebuild when the revision changes, for example because it reads the
    /// changing State or calls `Context::invalidate_view`.
    /// `View::component_with` does not refresh captured inputs of a nested
    /// `select` or `select_with` on its own.
    ///
    /// ```
    /// use sloy::{State, View};
    /// let tabs = State::new(vec![String::from("Anna")]);
    /// let index = 0usize;
    /// let row = View::<usize>::select_with(
    ///     "row",
    ///     index,
    ///     || tabs.get()[index].clone(),
    ///     |name| View::button(name.as_str(), index),
    /// );
    /// ```
    pub fn select_with<T: PartialEq + 'static>(
        id: impl ToString,
        revision: impl ToString,
        read: impl FnOnce() -> T,
        build: impl FnOnce(&T) -> Self,
    ) -> Self {
        Self::selected(id, Inputs::SelectionWith(revision.to_string()), read, build)
    }

    fn selected<T: PartialEq + 'static>(
        id: impl ToString,
        inputs: Inputs,
        read: impl FnOnce() -> T,
        build: impl FnOnce(&T) -> Self,
    ) -> Self {
        let key = id.to_string();
        let Some(scope) = Scope::enter(&key) else {
            return build(&read()).keyed(key);
        };
        scope.select(&key, inputs, read, build).keyed(key)
    }
}

#[cfg(test)]
mod tests;
