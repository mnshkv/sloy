# Одно действие в строке, меню и панели

Пример для полного профиля Sloy с моделью `Application`. Скопируйте блок в `tests/actions.rs` и выполните `node agent.mjs test route_actions --json`. Для запуска в пустом учебном проекте используйте этот же блок в `src/lib.rs` и добавьте в конце `sloy::app!(Trips);`. Модель хранит изменения до перезапуска. Для сохранения записей см. [работу с хранилищем](records.md).

```rust
use sloy::prelude::*;
#[cfg(test)]
use sloy::testing::{Target, TestApp};

#[derive(Default)]
pub struct Trips {
    pinned: bool,
    confirming: bool,
    removed: bool,
}

#[derive(Clone, Deserialize, Serialize)]
pub enum Action {
    Pin,
    AskRemove,
    Cancel,
    Remove,
    Undo,
}

impl Application for Trips {
    type Record = ();
    type Action = Action;

    fn update(&mut self, event: UiEvent<Action>, _: &mut Context<Self>) -> AppResult {
        match event {
            UiEvent::Action(Action::Pin) if !self.removed && !self.confirming => {
                self.pinned = !self.pinned;
            }
            UiEvent::Action(Action::AskRemove) if !self.removed => self.confirming = true,
            UiEvent::Action(Action::Cancel) => self.confirming = false,
            UiEvent::Action(Action::Remove) if self.confirming => {
                self.confirming = false;
                self.removed = true;
            }
            UiEvent::Action(Action::Undo) if self.removed => self.removed = false,
            _ => {}
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        if self.removed {
            return Page::new("Маршруты", View::text("Список пуст"))
                .overlay(View::snackbar(
                    "Маршрут удалён",
                    ActionItem::new("undo", "Вернуть", Action::Undo),
                ))
                .into();
        }
        let pin = ActionItem::new("pin", "В избранном", Action::Pin)
            .symbol(Icon::Pin)
            .selected(self.pinned)
            .shortcut(Shortcut::primary('k').shift())
            .swipe(SwipeEdge::Leading);
        let remove = ActionItem::new("remove", "Удалить маршрут", Action::AskRemove)
            .symbol(Icon::Trash)
            .destructive();
        let status = if self.pinned { "Избранное" } else { "Обычный" };
        let row = View::info_row(RowLabel::new("До моря").value(status))
            .key("trip")
            .context_menu("Действия маршрута", [pin.clone()])
            .swipe_actions("Действия маршрута", SwipeEdge::Trailing, [remove]);
        let scene: Scene<_> = Page::new("Маршруты", View::list([row]))
            .toolbar([pin.toolbar(Placement::Primary)])
            .into();
        if self.confirming {
            scene.alert(
                Alert::new("remove", "Удалить маршрут?", "До моря", Action::Cancel)
                    .dismiss_label("Отмена")
                    .destructive("Удалить", Action::Remove),
            )
        } else {
            scene
        }
    }
}

#[test]
fn route_actions() -> AppResult {
    let mut app = TestApp::<Trips>::start()?;
    let pin = Target::action_in("trip", "pin");
    assert_eq!(app.control(pin)?.pressed, Some(false));
    app.tap(pin)?;
    assert_eq!(app.control(pin)?.pressed, Some(true));
    let tool = Target::toolbar_action("pin");
    assert_eq!(app.control(tool)?.pressed, Some(true));
    app.tap(tool)?;
    assert_eq!(app.control(pin)?.pressed, Some(false));
    let remove = Target::action("remove");
    assert!(app.control(remove)?.action.unwrap().destructive);
    app.tap(remove)?;
    assert!(app.tap(pin).is_err());
    app.tap("Отмена")?;
    assert!(!app.model().removed);
    app.tap(remove)?;
    app.tap("Удалить")?;
    assert!(app.model().removed);
    assert!(app.control(pin).is_err());
    app.tap(Target::action("undo"))?;
    assert!(!app.model().removed);
    assert!(app.control(pin)?.enabled);
    assert!(app.tap(Target::action("undo")).is_err());
    Ok(())
}
```

## Что проверить в приложении

1. Нажмите кнопку с многоточием у строки или откройте меню долгим нажатием, правой кнопкой мыши либо Shift+F10. Выберите «В избранном». Обновятся подпись строки и состояние кнопки панели.
2. В русской раскладке интерфейса проведите вправо по строке, начиная за пределами зоны возврата у края. Нажмите кнопку с булавкой. В интерфейсе с письмом справа налево стороны меняются местами.
3. Переведите фокус на кнопку строки и нажмите ⌘⇧K на Apple или Ctrl+Shift+K на других платформах. Команда выполнится один раз. При редактировании текста сочетания остаются у поля. Браузер и ОС могут забирать системные сочетания.
4. Проведите в обратную сторону. Нажатие «Назад» закрывает открытые действия. Ещё один свайп и нажатие на корзину вызывают подтверждение. Проверьте отмену и удаление.

## Как перенести в свою модель

Для обычной кнопки используйте `pin.clone().button()`. Уведомление `View::snackbar` остаётся видимым, пока его возвращает модель. В этом примере отмена доступна до восстановления маршрута. Для ограниченной по времени отмены используйте `cx.after` и снимите таймер через `cx.cancel` после восстановления. Для отмены удаления записей храните нужные данные в модели и восстановите их в хранилище.

- Укажите непустой стабильный идентификатор действия и локализованную подпись. В одной группе идентификаторы уникальны. Для повторяющихся строк задайте ключ записи через `.key(...)`. В тесте обращайтесь к `Target::action_in(ключ, идентификатор)`. `Target::action(идентификатор)` подходит для единственного совпадения в активной сцене.
- Два соседних вызова `.context_menu(...)` и `.swipe_actions(...)` объединяют команды в порядке объявления. Последняя подпись называет меню. Чтобы добавить действие на один край, используйте `.swipe(...)` на самом `ActionItem`.
- Свайп открывает кнопки. Для запуска требуется нажатие. Если места мало, все команды остаются в меню. Флаг `.destructive()` задаёт оформление. Условия выполнения и подтверждение задаёт модель.
- `.toolbar(...)` переносит команду на адаптивную панель. Без значка команда попадает в «Ещё». Если сообщение не реализует `Clone`, создавайте команду функцией и вызывайте её для каждой позиции.
- Для отдельной кнопки меню используйте `View::menu("Ещё", [pin.clone().menu_item()])`. В тесте можно отличить команду панели через `Target::toolbar_action("pin")`, даже когда у строки и у панели одинаковый идентификатор.
- Для проверки сигнатур выполните `node agent.mjs api ActionItem --json` и `node agent.mjs ui swipeActions --json`. `TestApp` проверяет привязки. Движение пальца, фокус и раскладку панели проверяйте отдельно в браузере.
- Если `app.controls()?` сообщает об ошибке, проверьте пустые подписи и идентификаторы, повторы ID в одной группе и символ в `Shortcut::primary`. Та же проверка выполняется перед отправкой действия через `app.tap(...)`.
