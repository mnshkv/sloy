use serde::{Deserialize, Serialize};
use sloy::{App, View, View::*};

#[derive(Default)]
pub struct Counter(i32);

#[derive(Deserialize, Serialize)]
pub enum Action {
    Reset,
    Add,
    Subtract,
}

impl App for Counter {
    type Message = Action;
    type Frame = View<Action>;
    fn update(&mut self, msg: Action) -> Result<Self::Frame, String> {
        self.0 = match msg {
            Action::Reset => 0,
            Action::Add => self.0.saturating_add(1),
            Action::Subtract => self.0.saturating_sub(1),
        };
        Ok(Column {
            children: vec![
                Heading {
                    text: format!("Счётчик · {}", self.0),
                },
                Row {
                    children: vec![
                        Button {
                            text: "−1".into(),
                            on: Action::Subtract,
                        },
                        Button {
                            text: "Сбросить".into(),
                            on: Action::Reset,
                        },
                        Button {
                            text: "+1".into(),
                            on: Action::Add,
                        },
                    ],
                },
            ],
        })
    }
}
sloy::export!(Counter);
