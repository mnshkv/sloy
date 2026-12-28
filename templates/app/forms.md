# Форма и проверка действий пользователя

Пример для полного профиля и модели `Application`. В папке приложения создайте файл `tests/profile.rs` с кодом ниже. Команда `node agent.mjs test edit_profile --json` проверит сценарий без браузера. Для полного вывода запустите `npm test`. Для переноса в приложение адаптируйте поля модели, обработку событий и представление. Сохраните свой экспорт `sloy::app!` и схему данных.

```rust
use sloy::prelude::*;
#[cfg(test)]
use sloy::testing::TestApp;

#[derive(Default)]
pub struct Profile {
    name: String,
    submitted: bool,
}

#[derive(Deserialize, Serialize)]
pub enum Action {
    Name,
    Save,
}

impl Profile {
    fn error(&self) -> &'static str {
        if self.name.trim().is_empty() { "Введите имя" } else { "" }
    }
}

impl Application for Profile {
    type Action = Action;
    type Record = String;

    fn start(&mut self, rows: Records<String>, _: &mut Context<Self>) -> AppResult {
        if let Some((_, name)) = rows.into_iter().find(|(key, _)| key == "profile.name") {
            self.name = name;
        }
        Ok(())
    }

    fn update(&mut self, event: UiEvent<Action>, cx: &mut Context<Self>) -> AppResult {
        match event {
            UiEvent::Input(Action::Name, text) => self.name = text,
            UiEvent::Action(Action::Save) => {
                self.submitted = true;
                if self.error().is_empty() {
                    self.name = self.name.trim().to_owned();
                    cx.records.put("profile.name", self.name.clone());
                    cx.toast("Профиль сохранён");
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        let field = FormField::new("Имя", &self.name, Action::Name)
            .purpose(FieldPurpose::Name)
            .required(true)
            .placeholder("Вера")
            .hint("Имя увидят участники встречи")
            .error(if self.submitted { self.error() } else { "" })
            .submit(Action::Save);
        let save = View::button("Сохранить", Action::Save)
            .button_style(ButtonStyle::Prominent);
        Page::new("Профиль", View::column([field.into(), save])).into()
    }
}

#[test]
fn edit_profile() -> AppResult {
    let mut app = TestApp::<Profile>::with_storage(vec![], Environment::default())?;
    app.fill("Имя", "   ")?;
    app.tap("Сохранить")?;
    assert_eq!(app.field_error("Имя")?, Some("Введите имя"));
    assert!(app.records("")?.is_empty());

    app.fill("Имя", "  Вера ")?;
    assert_eq!(app.field_error("Имя")?, None);
    app.submit("Имя")?;
    assert_eq!(app.toasts().next(), Some("Профиль сохранён"));
    app.restart()?;
    assert_eq!(app.model().name, "Вера");
    Ok(())
}
```

`required(true)` отмечает обязательное поле. За проверку значения отвечает модель. Непустая строка в `error` заменяет подсказку. Передайте пустую строку, чтобы вернуть подсказку. `purpose` задаёт назначение ввода, цифровые режимы сохраняют ведущие нули. Для действия по Return укажите `submit`. Без него `app.submit` вернёт ошибку.

`app.tap`, `app.fill`, `app.submit` и `app.set_checked` ищут точную подпись в текущей сцене. При одинаковых подписях задайте ключ строки через `.key("person-7")` и вызовите `app.tap(sloy::testing::Target::within("person-7", "Открыть"))?`. При смене языка меняются и подписи в тесте.

Проверяется связь элементов с действиями Rust. В стеке доступна верхняя страница, в Split текущая колонка, в модальном окне только его содержимое. Прокрутку, фокус, экранную клавиатуру, жесты и расположение панели проверяйте отдельно в интерфейсе.
