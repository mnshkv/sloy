//! One tracked scene per mount. The host owns the scene and all resolved
//! bodies. Rust keeps only dependency clocks and typed region renderers.
use super::{ACTIVE, Dependency, Inputs, Reader, Scope, next_revision};
use crate::{Application, Retained, Scene, View};
use std::ptr;

type Draw<A> = Box<dyn Fn(&A, Scope, &str, Inputs) -> View<<A as Application>::Action>>;

struct Region<A: Application> {
    name: String,
    key: String,
    draw: Draw<A>,
}

struct Root<A: Application> {
    version: String,
    deps: Vec<Dependency>,
    children: Vec<String>,
    regions: Vec<Region<A>>,
}

pub(crate) struct Projection<M> {
    pub scene: Option<Scene<M>>,
    pub root: Option<String>,
    pub regions: Option<Vec<View<M>>>,
}

impl<M> Projection<M> {
    fn scene(scene: Option<Scene<M>>) -> Self {
        Self {
            scene,
            root: None,
            regions: None,
        }
    }
}

// An action mapper applied *after* region() may borrow local data. Re-enter
// the enclosing view on change so it can run that conversion again.
pub(crate) fn mapped(name: &str) {
    ACTIVE.with_borrow_mut(|active| {
        if let Some(pass) = active
            && let Some(reader) = &mut pass.reader
            && let Some(part) = pass.next.get(name)
            && matches!(part.inputs, Inputs::Region { independent: true })
        {
            reader.depend_on(part);
        }
    });
}

pub(crate) fn region<A: Application>(
    model: &A,
    key: String,
    draw: impl Fn(&A) -> View<A::Action> + 'static,
) -> View<A::Action> {
    let Some(scope) = Scope::enter(&key) else {
        return draw(model).keyed(key);
    };
    register(model, key, scope, move |app, scope, key, inputs| {
        scope.finish(key, inputs, None, Some(Box::new(draw(app))))
    })
}

pub(crate) fn select_region<A: Application, T: PartialEq + 'static>(
    model: &A,
    key: String,
    read: impl Fn(&A) -> T + 'static,
    build: impl Fn(&A, &T) -> View<A::Action> + 'static,
) -> View<A::Action> {
    let Some(mut scope) = Scope::enter(&key) else {
        return build(model, &read(model)).keyed(key);
    };
    // Only the retained renderer has stable captures. A new registration can
    // close over a different action or selector even when the id is unchanged.
    if let Some(previous) = &mut scope.previous {
        previous.selected = None;
    }
    register(model, key, scope, move |app, scope, key, inputs| {
        scope.select(key, inputs, || read(app), |value| build(app, value))
    })
}

fn register<A: Application>(
    model: &A,
    key: String,
    scope: Scope,
    draw: impl Fn(&A, Scope, &str, Inputs) -> View<A::Action> + 'static,
) -> View<A::Action> {
    // Register only the mounted model's direct regions. A region inside
    // another builder is an ordinary dependency of that builder.
    let independent = scope.outer.as_ref().is_some_and(|r| r.path == "@")
        && ACTIVE.with_borrow(|active| {
            let pass = active.as_ref().unwrap();
            pass.owner == Some(ptr::from_ref(model).cast())
                && pass.root.as_ref().is_some_and(|root| root.is::<Root<A>>())
        });
    let view = draw(model, scope, &key, Inputs::Region { independent });
    if independent {
        let View::Retained { name, .. } = &view else {
            unreachable!("a region always finishes its observation scope")
        };
        ACTIVE.with_borrow_mut(|active| {
            let pass = active.as_mut().unwrap();
            let root = pass
                .root
                .as_mut()
                .unwrap()
                .downcast_mut::<Root<A>>()
                .unwrap();
            root.regions.push(Region {
                name: name.clone(),
                key: key.clone(),
                draw: Box::new(draw),
            });
        });
    }
    view.keyed(key)
}

impl<A: Application> Root<A> {
    fn mount(model: &A, retained: &Retained) -> Projection<A::Action> {
        let version = next_revision().to_string();
        ACTIVE.with_borrow_mut(|active| {
            let pass = active.as_mut().unwrap();
            pass.owner = Some(ptr::from_ref(model).cast());
            pass.reader = Some(Reader::new("@".into()));
            pass.root = Some(Box::new(Self {
                version: version.clone(),
                deps: Vec::new(),
                children: Vec::new(),
                regions: Vec::new(),
            }));
        });
        let scene = model.view_with(retained);
        ACTIVE.with_borrow_mut(|active| {
            let pass = active.as_mut().unwrap();
            pass.owner = None;
            let reader = pass.reader.take().unwrap();
            let root = pass.root.as_mut().unwrap().downcast_mut::<Self>().unwrap();
            root.deps = reader.deps.into_values().collect();
            root.children = reader.children;
        });
        Projection {
            scene: Some(scene),
            root: Some(version),
            regions: None,
        }
    }

    fn refresh(&mut self, model: &A, native_edit: bool) -> Projection<A::Action> {
        let mut patches = Vec::new();
        let mut refreshed = false;
        for part in &self.regions {
            let clean = ACTIVE.with_borrow(|active| {
                active.as_ref().unwrap().previous[&part.name]
                    .dependencies()
                    .all(Dependency::live)
            });
            if clean {
                continue;
            }
            refreshed = true;
            let scope = Scope::enter(&part.key).unwrap();
            let view = (part.draw)(
                model,
                scope,
                &part.key,
                Inputs::Region { independent: true },
            );
            // The existing scene owns the key and any outer modifiers.
            // An equal selection may have renewed its reads with no wire edit.
            if matches!(view, View::Retained { body: Some(_), .. }) {
                patches.push(view);
            }
        }
        if refreshed {
            ACTIVE.with_borrow_mut(|active| {
                active.as_mut().unwrap().reuse_children(&self.children);
            });
        } else {
            super::reuse_scene();
        }
        if !patches.is_empty() {
            self.version = next_revision().to_string();
        } else if !native_edit {
            return Projection::scene(None);
        }
        // An edit may have been rejected or normalized to the old value.
        // An empty patch asks the host to reconcile its existing controls.
        Projection {
            scene: None,
            root: Some(self.version.clone()),
            regions: Some(patches),
        }
    }
}

pub(crate) fn project<A: Application>(
    model: &A,
    retained: &Retained,
    preserve: bool,
    invalidate: bool,
    native_edit: bool,
) -> Projection<A::Action> {
    if !A::TRACK_VIEW || retained.root.is_none() || !ACTIVE.with_borrow(Option::is_some) {
        return Projection::scene(
            retained.project_scene(preserve && !invalidate, || model.view_with(retained)),
        );
    }
    // Take the root out of thread-local storage before invoking user code.
    // A failed pass cannot leave a new dependency set under an old token.
    let previous = ACTIVE.with_borrow_mut(|active| active.as_mut().unwrap().root.take());
    if !invalidate
        && let Some(mut root) = previous.and_then(|root| root.downcast::<Root<A>>().ok())
        && retained.root.as_ref() == Some(&root.version)
        && (preserve || root.deps.iter().all(Dependency::live))
    {
        let frame = if preserve {
            super::reuse_scene();
            Projection::scene(None)
        } else {
            root.refresh(model, native_edit)
        };
        ACTIVE.with_borrow_mut(|active| active.as_mut().unwrap().root = Some(root));
        return frame;
    }
    Root::mount(model, retained)
}

#[cfg(test)]
mod tests;
