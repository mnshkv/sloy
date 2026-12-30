use serde::{Deserialize, Serialize};
use sloy::{LocalState, Page, Scene, State, UiApp, UiEvent, View};

#[derive(Default)]
pub struct Model {
    count: State<i32>,
}

#[derive(Deserialize, Serialize)]
pub enum Action {
    Start,
    Set,
    Reset,
}

impl UiApp for Model {
    type Action = Action;
    const TRACK_VIEW: bool = true;

    fn handle(&mut self, event: UiEvent<Action>) -> Result<(), String> {
        match event {
            UiEvent::Action(Action::Start) => {}
            UiEvent::Action(Action::Reset) => {
                self.count.set(0);
            }
            UiEvent::Input(Action::Set, value) => {
                let n = value.parse::<i32>().map_err(|_| "Ожидалось целое число")?;
                self.count.set(n.clamp(0, 10));
            }
            _ => return Err("Неизвестное действие".into()),
        }
        Ok(())
    }

    fn body(&self) -> Scene<Action> {
        let counter = self.region("counter", |app| {
            let count = *app.count.get();
            View::list([
                View::progress("Прогресс", count as u32, 10),
                View::stepper("Значение", count, 0..=10, Action::Set),
                View::button("Сбросить", Action::Reset),
            ])
        });
        Page::new("Мой проект", counter).into()
    }
}

impl LocalState for Model {
    type Snapshot = i32;
    fn snapshot(&self) -> i32 {
        *self.count.get()
    }
    fn snapshot_version(&self) -> Option<u64> {
        Some(self.count.revision())
    }
    fn restore(&mut self, n: i32) -> Result<(), String> {
        if !(0..=10).contains(&n) {
            return Err("Неверное сохранённое значение".into());
        }
        self.count.set(n);
        Ok(())
    }
}

sloy::export!(sloy::Local<Model>, reactive);

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn value_is_bounded_and_rejects_invalid_storage() {
        let mut model = Model::default();
        model
            .handle(UiEvent::Input(Action::Set, "11".into()))
            .unwrap();
        assert_eq!(model.snapshot(), 10);
        assert!(model.restore(-1).is_err());
        assert_eq!(model.snapshot(), 10);
    }
}
