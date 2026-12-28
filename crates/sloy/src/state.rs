//! Per-mount, demand-driven observation. Only reads made inside a component's
//! builder are tracked. Values and serialized subtrees never enter this cache.
use crate::{Retained, View};
use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;
use std::rc::{Rc, Weak};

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

    /// Returns false for equal values. No invalidation in that case.
    pub fn set(&mut self, value: T) -> bool
    where
        T: PartialEq,
    {
        if self.value == value {
            return false;
        }
        self.value = value;
        self.clock.set(next_revision());
        true
    }

    /// Mutate a collection in place. Always invalidates, without cloning the
    /// old value or requiring PartialEq on large models.
    pub fn update<R>(&mut self, write: impl FnOnce(&mut T) -> R) -> R {
        self.clock.set(next_revision());
        write(&mut self.value)
    }
}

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
    // Deduplicate repeated reads, including reads inside loops. The weak
    // handle keeps its address unique but never keeps the State alive.
    deps: BTreeMap<*const Cell<u64>, Dependency>,
}
impl Reader {
    fn record(&mut self, dep: Dependency) {
        self.deps.entry(dep.clock.as_ptr()).or_insert(dep);
    }
}

struct Component {
    version: String,
    props: Option<String>,
    deps: Vec<Dependency>,
}

/// Storage owned by one export. No dependencies are shared across mounts.
#[doc(hidden)]
#[derive(Default)]
pub struct Observation {
    saved: BTreeMap<String, Component>,
}

struct Pass {
    previous: BTreeMap<String, Component>,
    next: BTreeMap<String, Component>,
    reader: Option<Reader>,
    error: Option<String>,
}

struct Restore(Option<Pass>);
impl Drop for Restore {
    fn drop(&mut self) {
        ACTIVE.set(self.0.take());
    }
}

impl Observation {
    pub(crate) fn project<T>(
        &mut self,
        retained: &Retained,
        build: impl FnOnce() -> Result<T, String>,
    ) -> Result<T, String> {
        let pass = retained.views.as_ref().map(|ack| {
            let mut previous = std::mem::take(&mut self.saved);
            previous.retain(|name, part| ack.get(name) == Some(part.version.as_str()));
            Pass {
                previous,
                next: BTreeMap::new(),
                reader: None,
                error: None,
            }
        });
        let _restore = Restore(ACTIVE.replace(pass));
        let result = build()?;
        if let Some(pass) = ACTIVE.take() {
            if let Some(error) = pass.error {
                return Err(error);
            }
            // A delta can acknowledge the current scene without calling view().
            // Keep its dependency clocks. The next pass prunes anything the
            // host no longer acknowledges, including a fully replaced scene.
            self.saved = if retained.scene && pass.next.is_empty() {
                pass.previous
            } else {
                pass.next
            };
        }
        Ok(result)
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
        let start = ACTIVE.with_borrow_mut(|active| {
            let pass = active.as_mut()?;
            let parent = pass.reader.as_ref().map_or("@", |r| r.path.as_str());
            let path = format!("{parent}/{}:{key}", key.len());
            let valid = pass
                .previous
                .remove(&path)
                .filter(|part| part.props == props && part.deps.iter().all(Dependency::live));
            let outer = pass.reader.replace(Reader {
                path,
                deps: BTreeMap::new(),
            });
            Some((outer, valid))
        });
        let Some((outer, valid)) = start else {
            return build().keyed(key);
        };
        let body = valid.is_none().then(|| Box::new(build()));
        let (name, version) = ACTIVE.with_borrow_mut(|active| {
            let pass = active.as_mut().unwrap();
            let reader = std::mem::replace(&mut pass.reader, outer).unwrap();
            let part = valid.unwrap_or_else(|| Component {
                version: next_revision().to_string(),
                props,
                deps: reader.deps.into_values().collect(),
            });
            if let Some(parent) = pass.reader.as_mut() {
                for dep in &part.deps {
                    parent.record(Dependency {
                        clock: dep.clock.clone(),
                        at: dep.at,
                    });
                }
            }
            let name = reader.path;
            let version = part.version.clone();
            if pass.next.insert(name.clone(), part).is_some() {
                pass.error = Some(format!("Duplicate component id: {key}"));
            }
            (name, version)
        });
        Self::Retained {
            name,
            version,
            body,
        }
        .keyed(key)
    }
}

#[cfg(test)]
mod tests;
