use sloy::prelude::*;

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
pub struct Preferences {
    pub refresh: bool,
}

#[derive(Serialize, Deserialize)]
pub enum Action {
    AutoRefresh,
}

impl Preferences {
    pub fn update(&mut self, event: UiEvent<Action>) {
        if let UiEvent::Toggle(Action::AutoRefresh, value) = event {
            self.refresh = value;
        }
    }
    pub fn view(&self, online: bool) -> Page<Action> {
        Page::new(
            "Настройки",
            View::column([
                View::section(
                    "Расписание",
                    [
                        View::switch(
                            "Обновлять при возвращении",
                            self.refresh,
                            Action::AutoRefresh,
                        ),
                        View::labeled(
                            "Подключение",
                            if online {
                                "В сети"
                            } else {
                                "Без сети"
                            },
                        ),
                    ],
                ),
                View::text("Расписание и ваш план сохраняются на этом устройстве.")
                    .text_style(TextStyle::Caption),
            ]),
        )
    }
}
