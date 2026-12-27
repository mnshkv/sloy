/// Declare a finite set of destinations backed by ordinary Rust modules.
/// Each module exports `TITLE: &str` and `view(&Model) -> Page<Action>`.
/// Use a regular enum and `Navigation::stack` for routes with parameters.
///
/// ```
/// # use sloy::prelude::*;
/// # #[derive(Default)] pub struct Model;
/// # impl Application for Model {
/// #     type Action = ();
/// #     type Record = ();
/// #     fn update(&mut self, _: UiEvent<()>, _: &mut Context<Self>) -> AppResult { Ok(()) }
/// #     fn view(&self) -> Scene<()> { Route::Home.page(self).into() }
/// # }
/// # mod home { use super::*; pub const TITLE: &str = "Home";
/// #     pub fn view(_: &Model) -> Page<()> { Page::new(TITLE, View::text("Hello")) }
/// # }
/// # mod profile { use super::*; pub const TITLE: &str = "Profile";
/// #     pub fn view(_: &Model) -> Page<()> { Page::new(TITLE, View::text("Profile")) }
/// # }
/// sloy::routes! {
///     pub Route(Model) {
///         Home => home,
///         Profile => profile,
///     }
/// }
/// # fn main() {
/// assert_eq!(Route::Profile.id(), "profile");
/// # }
/// ```
#[macro_export]
macro_rules! routes {
    ($vis:vis $route:ident ($model:ty) { $($name:ident => $module:ident),+ $(,)? }) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, $crate::prelude::Serialize, $crate::prelude::Deserialize)]
        $vis enum $route { $($name,)+ }

        impl $route {
            $vis const ALL: &'static [Self] = &[$(Self::$name,)+];
            $vis fn id(&self) -> &'static str {
                match self { $(Self::$name => stringify!($module),)+ }
            }
            $vis fn title(&self) -> &'static str {
                match self { $(Self::$name => $module::TITLE,)+ }
            }
            $vis fn page(&self, model: &$model) -> $crate::Page<<$model as $crate::Application>::Action> {
                match self { $(Self::$name => $module::view(model),)+ }
            }
        }
    };
}
