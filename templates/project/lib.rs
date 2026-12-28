use screens::Route;
use sloy::prelude::*;

pub mod components;
pub mod screens;

pub struct Model {
    path: Navigation<Route>,
}

impl Default for Model {
    fn default() -> Self {
        Self {
            path: Navigation::new(Route::Home),
        }
    }
}

#[derive(Deserialize, Serialize)]
pub enum Action {
    Open(Route),
    Back,
}

impl Application for Model {
    type Action = Action;
    type Record = ();

    fn update(&mut self, event: UiEvent<Action>, _cx: &mut Context<Self>) -> AppResult {
        match event {
            UiEvent::Action(Action::Open(route)) => self.path.push(route),
            UiEvent::Action(Action::Back) => {
                self.path.back();
            }
            _ => {}
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        self.path
            .stack(Action::Back, |route| (route.id(), route.page(self)))
            .into()
    }
}

sloy::app!(Model);

#[cfg(test)]
mod tests {
    use super::*;
    use sloy::testing::{Target, TestApp};

    #[test]
    fn opens_each_screen_and_returns_home() -> AppResult {
        let mut app = TestApp::<Model>::start()?;
        assert_eq!(app.model().path.current(), &Route::Home);
        for &route in Route::ALL.iter().skip(1) {
            app.tap(Target::within(route.id(), route.title()))?;
            assert_eq!(*app.model().path.current(), route);
            app.tap("Назад")?;
            assert_eq!(*app.model().path.current(), Route::Home);
        }
        Ok(())
    }
}
