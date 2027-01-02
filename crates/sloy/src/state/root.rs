//! One tracked scene per mount. The host owns the scene and all resolved
//! bodies. Rust keeps the inputs, derived values and typed region renderers.
use super::{ACTIVE, Dependency, Inputs, Pass, Reader, Scope, next_revision};
use crate::{Application, Retained, Scene, UiApp, View};
use std::ptr;

type Draw<A, M> = Box<dyn Fn(&A, Scope, &str, Inputs) -> View<M>>;

struct Region<A, M> {
    name: String,
    key: String,
    draw: Draw<A, M>,
}

struct SceneValue<A> {
    deps: Vec<Dependency>,
    unchanged: Box<dyn Fn(&A) -> bool>,
}

struct Root<A, M> {
    version: String,
    page_search: bool,
    deps: Vec<Dependency>,
    values: Vec<SceneValue<A>>,
    children: Vec<String>,
    regions: Vec<Region<A, M>>,
}

fn registered<A: 'static, M: 'static>(pass: &mut Pass) -> &mut Root<A, M> {
    pass.root
        .as_mut()
        .unwrap()
        .downcast_mut::<Root<A, M>>()
        .unwrap()
}

fn mounted<A: 'static, M: 'static>(pass: &Pass, model: &A) -> bool {
    pass.owner == Some(ptr::from_ref(model).cast())
        && pass
            .root
            .as_ref()
            .is_some_and(|root| root.is::<Root<A, M>>())
}

// Isolate the selector's reads from reads that unconditionally invalidate
// the scene. It may switch branches without changing its result.
fn capture<T>(read: impl FnOnce() -> T) -> (T, Vec<Dependency>) {
    let outer = ACTIVE.with_borrow_mut(|active| {
        active
            .as_mut()
            .unwrap()
            .reader
            .replace(Reader::new("@value".into()))
    });
    let value = read();
    let deps = ACTIVE.with_borrow_mut(|active| {
        let pass = active.as_mut().unwrap();
        let reader = std::mem::replace(&mut pass.reader, outer).unwrap();
        if !reader.children.is_empty() {
            pass.error = Some("select_value expects a pure data selector".into());
        }
        reader.deps.into_values().collect()
    });
    (value, deps)
}

impl<A> SceneValue<A> {
    fn live(&mut self, model: &A) -> bool {
        if self.deps.iter().all(Dependency::live) {
            return true;
        }
        let (unchanged, deps) = capture(|| (self.unchanged)(model));
        self.deps = deps;
        unchanged
    }
}

fn at_root<A: 'static, M: 'static>(pass: &Pass, model: &A) -> bool {
    pass.reader
        .as_ref()
        .is_some_and(|reader| reader.path == "@")
        && mounted::<A, M>(pass, model)
}

pub(crate) fn select_value<A: 'static, M: 'static, T: Clone + PartialEq + 'static>(
    model: &A,
    read: impl Fn(&A) -> T + 'static,
) -> T {
    let direct = ACTIVE.with_borrow(|active| {
        active
            .as_ref()
            .is_some_and(|pass| at_root::<A, M>(pass, model))
    });
    if !direct {
        return read(model);
    }
    let (value, deps) = capture(|| read(model));
    if !deps.is_empty() {
        let saved = value.clone();
        ACTIVE.with_borrow_mut(|active| {
            let pass = active.as_mut().unwrap();
            let root = registered::<A, M>(pass);
            root.values.push(SceneValue {
                deps,
                unchanged: Box::new(move |model| read(model) == saved),
            });
        });
    }
    value
}

#[derive(serde::Serialize)]
pub(crate) struct Projection<M> {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scene: Option<Scene<M>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub root: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub regions: Option<Vec<View<M>>>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub unchanged: bool,
}

impl<M: serde::Serialize> crate::wire_out::Wire for Projection<M> {
    fn write_wire(&self, w: &mut crate::wire_out::Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> Projection<M> {
    pub(crate) fn write_fields(&self, w: &mut crate::wire_out::Writer<'_>) {
        use crate::wire_out::k;
        w.field_opt_val(k!("scene"), self.scene.as_ref());
        w.field_opt_str(k!("root"), &self.root);
        w.field_opt_val(k!("regions"), self.regions.as_ref());
        w.field_true(k!("unchanged"), self.unchanged);
    }
}

impl<M> Projection<M> {
    pub(crate) fn scene(scene: Option<Scene<M>>) -> Self {
        Self {
            unchanged: scene.is_none(),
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

pub(crate) fn region<A: 'static, M: 'static>(
    model: &A,
    key: String,
    draw: impl Fn(&A) -> View<M> + 'static,
) -> View<M> {
    let Some(scope) = Scope::enter(&key) else {
        return draw(model).keyed(key);
    };
    register(model, key, scope, move |app, scope, key, inputs| {
        scope.finish(key, inputs, None, Some(Box::new(draw(app))))
    })
}

pub(crate) fn search_region<A: 'static, M: 'static>(
    model: &A,
    key: String,
    mut page: crate::Page<M>,
    build: impl Fn(&A) -> crate::Search<M> + 'static,
) -> crate::Page<M> {
    let supported = ACTIVE.with_borrow(|active| {
        active
            .as_ref()
            .is_some_and(|pass| pass.page_search && at_root::<A, M>(pass, model))
    });
    if !supported {
        return page.searchable(build(model));
    }
    // Page owns the search slot, independently of its body and modifiers.
    // Only the negotiated wire format needs a marker for that slot.
    page.search = None;
    page.body = View::PageSearch {
        search: Box::new(region(model, key, move |app| build(app).into())),
        body: Box::new(page.body),
    };
    page
}

pub(crate) fn select_region<A: 'static, M: 'static, T: PartialEq + 'static>(
    model: &A,
    key: String,
    read: impl Fn(&A) -> T + 'static,
    build: impl Fn(&A, &T) -> View<M> + 'static,
) -> View<M> {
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

fn register<A: 'static, M: 'static>(
    model: &A,
    key: String,
    scope: Scope,
    draw: impl Fn(&A, Scope, &str, Inputs) -> View<M> + 'static,
) -> View<M> {
    // Register only the mounted model's direct regions. A region inside
    // another builder is an ordinary dependency of that builder.
    let independent = scope.outer.as_ref().is_some_and(|r| r.path == "@")
        && ACTIVE.with_borrow(|active| mounted::<A, M>(active.as_ref().unwrap(), model));
    let view = draw(model, scope, &key, Inputs::Region { independent });
    if independent {
        let View::Retained { name, .. } = &view else {
            unreachable!("a region always finishes its observation scope")
        };
        ACTIVE.with_borrow_mut(|active| {
            let pass = active.as_mut().unwrap();
            let root = registered::<A, M>(pass);
            root.regions.push(Region {
                name: name.clone(),
                key: key.clone(),
                draw: Box::new(draw),
            });
        });
    }
    view.keyed(key)
}

impl<A: 'static, M: 'static> Root<A, M> {
    fn mount(
        model: &A,
        retained: &Retained,
        build: fn(&A, &Retained) -> Scene<M>,
    ) -> Projection<M> {
        let version = next_revision().to_string();
        ACTIVE.with_borrow_mut(|active| {
            let pass = active.as_mut().unwrap();
            pass.owner = Some(ptr::from_ref(model).cast());
            pass.reader = Some(Reader::new("@".into()));
            pass.root = Some(Box::new(Self {
                version: version.clone(),
                page_search: retained.page_search,
                deps: Vec::new(),
                values: Vec::new(),
                children: Vec::new(),
                regions: Vec::new(),
            }));
        });
        let scene = build(model, retained);
        ACTIVE.with_borrow_mut(|active| {
            let pass = active.as_mut().unwrap();
            pass.owner = None;
            let reader = pass.reader.take().unwrap();
            let root = registered::<A, M>(pass);
            root.deps = reader.deps.into_values().collect();
            root.children = reader.children;
        });
        Projection {
            unchanged: false,
            scene: Some(scene),
            root: Some(version),
            regions: None,
        }
    }

    fn refresh(&mut self, model: &A, native_edit: bool) -> Projection<M> {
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
            unchanged: false,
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
    if !A::TRACK_VIEW {
        return Projection::scene(
            retained.project_scene(preserve && !invalidate, || model.view_with(retained)),
        );
    }
    project_root(
        model,
        retained,
        preserve,
        invalidate,
        native_edit,
        A::view_with,
    )
}

pub(crate) fn project_ui<A: UiApp + 'static>(
    model: &A,
    retained: &Retained,
    preserve: bool,
    invalidate: bool,
    native_edit: bool,
) -> Projection<A::Action> {
    project_root(
        model,
        retained,
        preserve,
        invalidate,
        native_edit,
        A::body_with,
    )
}

fn project_root<A: 'static, M: 'static>(
    model: &A,
    retained: &Retained,
    preserve: bool,
    invalidate: bool,
    native_edit: bool,
    build: fn(&A, &Retained) -> Scene<M>,
) -> Projection<M> {
    if retained.root.is_none() || !ACTIVE.with_borrow(Option::is_some) {
        return Projection::scene(
            retained.project_scene(preserve && !invalidate, || build(model, retained)),
        );
    }
    // Take the root out of thread-local storage before invoking user code.
    // A failed pass cannot leave a new dependency set under an old token.
    let previous = ACTIVE.with_borrow_mut(|active| active.as_mut().unwrap().root.take());
    if !invalidate
        && let Some(mut root) = previous.and_then(|root| root.downcast::<Root<A, M>>().ok())
        && retained.root.as_ref() == Some(&root.version)
        && retained.page_search == root.page_search
        && (preserve
            || (root.deps.iter().all(Dependency::live)
                && root.values.iter_mut().all(|value| value.live(model))))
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
    Root::mount(model, retained, build)
}

#[cfg(test)]
mod tests;
