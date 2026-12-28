# Форма и проверка действий пользователя

Пример для полного профиля и модели `Application`. В папке приложения создайте файл `tests/profile.rs` с кодом ниже. Команда `node agent.mjs test edit_profile --json` проверит сценарий без браузера. Для полного вывода запустите `npm test`. Для переноса в приложение адаптируйте поля модели, обработку событий и представление. Сохраните свой экспорт `sloy::app!` и схему данных.

```rust
use sloy::prelude::*;
#[cfg(test)]
use sloy::testing::{Target, TestApp};

#[derive(Default)]
pub struct Profile {
    name: String,
    team: bool,
    notifications: bool,
    invalid_attempt: Option<u32>,
}

#[derive(Deserialize, Serialize)]
pub enum Action {
    Name,
    Audience,
    Notifications,
    Save,
}

impl Profile {
    fn error(&self) -> &'static str {
        if self.name.trim().is_empty() { "Введите имя" }
        else if self.name.encode_utf16().count() > 48 { "Сократите имя" }
        else { "" }
    }
}

impl Application for Profile {
    type Action = Action;
    type Record = String;

    fn start(&mut self, rows: Records<String>, _: &mut Context<Self>) -> AppResult {
        for (key, value) in rows {
            match key.as_str() {
                "profile.name" => self.name = value,
                "profile.audience" => self.team = value == "team",
                "profile.notifications" => self.notifications = value == "on",
                _ => {}
            }
        }
        Ok(())
    }

    fn update(&mut self, event: UiEvent<Action>, cx: &mut Context<Self>) -> AppResult {
        match event {
            UiEvent::Input(Action::Name, text) => self.name = text,
            UiEvent::Toggle(Action::Notifications, value) => self.notifications = value,
            UiEvent::Input(Action::Audience, value) => match value.as_str() {
                "team" => self.team = true,
                "me" => self.team = false,
                _ => {}
            },
            UiEvent::Action(Action::Save) => {
                if self.error().is_empty() {
                    self.invalid_attempt = None;
                    self.name = self.name.trim().to_owned();
                    cx.records.put("profile.name", self.name.clone());
                    cx.records.put("profile.audience", String::from(if self.team { "team" } else { "me" }));
                    cx.records.put("profile.notifications", String::from(if self.notifications { "on" } else { "off" }));
                    cx.toast("Профиль сохранён");
                } else {
                    self.invalid_attempt = Some(self.invalid_attempt.unwrap_or(0).wrapping_add(1));
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        let error = if self.invalid_attempt.is_some() { self.error() } else { "" };
        let field = FormField::new("Имя", &self.name, Action::Name)
            .purpose(FieldPurpose::Name)
            .autocorrect(false)
            .max_length(48)
            .required(true)
            .placeholder("Вера")
            .hint("Укажите имя для профиля")
            .error(error)
            .submit_label(SubmitLabel::Done)
            .submit(Action::Save);
        let name = View::from(field)
            .test_id("profile.name")
            .when_some(self.invalid_attempt, View::request_focus);
        let audience = View::radio_group(
            "Видимость", if self.team { "team" } else { "me" },
            [
                RadioOption::new("me", "Только я"),
                RadioOption::new("team", "Команда").detail("Участники встречи"),
                RadioOption::new("public", "Все").disabled(true),
            ],
            Action::Audience,
        );
        let alerts = View::switch_row(
            RowLabel::new("Уведомления").subtitle("Об изменениях встречи"),
            self.notifications,
            Action::Notifications,
        );
        let save = View::button("Сохранить", Action::Save)
            .button_style(ButtonStyle::Prominent)
            .disabled(!error.is_empty());
        Page::new("Профиль", View::card([
            View::adaptive_stack(560, [name, audience]),
            View::divider(), alerts, save,
        ])).into()
    }
}

#[test]
fn edit_profile() -> AppResult {
    let mut app = TestApp::<Profile>::with_storage(vec![], Environment::default())?;
    let name = Target::id("profile.name");
    assert_eq!(app.control(name)?.max_length, Some(48));
    app.fill(name, "   ")?;
    app.tap("Сохранить")?;
    assert_eq!(app.field_error("Имя")?, Some("Введите имя"));
    assert!(!app.control("Сохранить")?.enabled);
    assert!(app.records("")?.is_empty());

    app.fill("Имя", "  Вера ")?;
    assert_eq!(app.field_error("Имя")?, None);
    assert!(app.control("Сохранить")?.enabled);
    assert!(app.choose("Видимость", "public").is_err());
    app.choose("Видимость", "team")?;
    assert_eq!(app.control("Видимость")?.selection, Some("team"));
    app.set_checked("Уведомления", true)?;
    app.submit(name)?;
    assert_eq!(app.toasts().next(), Some("Профиль сохранён"));
    app.restart()?;
    assert_eq!(app.model().name, "Вера");
    assert_eq!(app.control("Уведомления")?.checked, Some(true));
    assert_eq!(app.control("Видимость")?.selection, Some("team"));
    Ok(())
}
```

`required(true)` отмечает обязательное поле. За проверку значения отвечает модель. Непустая строка в `error` заменяет подсказку. Передайте пустую строку, чтобы вернуть подсказку. `purpose` задаёт назначение ввода, цифровые режимы сохраняют ведущие нули. Для действия по Return укажите `submit`. Без него `app.submit` вернёт ошибку.

`app.tap`, `app.fill`, `app.submit`, `app.choose` и `app.set_checked` принимают точную подпись или `Target`. Для нескольких языков задайте один `.test_id("profile.name")` и используйте `Target::id("profile.name")` в Rust и `getByTestId("profile.name")` в браузере. При одинаковых подписях задайте ключ строки через `.key("person-7")` и вызовите `app.tap(Target::within("person-7", "Открыть"))?`.

`app.controls()?` перечисляет привязки активной сцены без текста полей и аргументов действий. `max_length(48)` ограничивает ввод в единицах UTF-16. Сохраняйте проверку в модели для данных из других источников. Номер `invalid_attempt` меняется только при неудачной отправке формы. По этому номеру `request_focus` возвращает курсор к полю. Повторный кадр с тем же номером сохраняет выбранный фокус.

`app.choose("Видимость", "team")?` отправляет ключ варианта. Подпись можно перевести без изменения ключа. `app.control` читает состояние, включая недоступные элементы. Проверяйте `enabled` у кнопки, `selection` у выбора, `checked` у переключателя и `pressed` у кнопки с состоянием. Значения текстовых полей в ответ не входят.

Проверяется связь элементов с действиями Rust. В стеке доступна верхняя страница, в Split текущая колонка, в модальном окне только его содержимое. Прокрутку, фокус, экранную клавиатуру, жесты и расположение панели проверяйте отдельно в интерфейсе.
