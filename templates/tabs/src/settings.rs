use sloy::prelude::*;

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
pub struct Preferences {
    pub refresh: bool,
    #[serde(default)]
    pub badge: bool,
}

#[derive(Serialize, Deserialize)]
pub enum Action {
    AutoRefresh,
    AppBadge,
}

impl Preferences {
    pub fn update(&mut self, event: UiEvent<Action>) {
        match event {
            UiEvent::Toggle(Action::AutoRefresh, value) => self.refresh = value,
            UiEvent::Toggle(Action::AppBadge, value) => self.badge = value,
            _ => {}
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
                        View::switch("Счётчик на иконке", self.badge, Action::AppBadge),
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
