# Жидкое стекло

`.glass_effect(...)` добавляет материал позади обычного элемента. Настройка `sloy.shaders` включает преломление и подвижный блик в полном профиле. Для нового проекта можно передать `--shaders`. В уже созданном проекте с `enableShaders()` в `main.ts` выполните `npm pkg set sloy.shaders=true --json` и перезапустите сборку. Для CSS-версии выполните `npm pkg delete sloy.shaders`.

Для проверки скопируйте блок в `tests/glass.rs` и выполните `node agent.mjs test tap_through_glass --json`. Чтобы открыть пример в новом пустом приложении, поместите блок в `src/lib.rs` и добавьте `sloy::app!(Cover);`.

```rust
use sloy::prelude::*;

#[derive(Default)]
pub struct Cover {
    plain: bool,
    count: u32,
}

#[derive(Serialize, Deserialize)]
pub enum Action {
    Plain,
    Save,
}

impl Application for Cover {
    type Action = Action;
    type Record = ();

    fn update(&mut self, event: UiEvent<Action>, _: &mut Context<Self>) -> AppResult {
        match event {
            UiEvent::Toggle(Action::Plain, value) => self.plain = value,
            UiEvent::Action(Action::Save) => self.count += 1,
            _ => {}
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        let material = Glass::regular()
            .capsule()
            .tint(ColorRole::Accent)
            .refraction(75)
            .interactive(true);
        let save = View::button("Сохранить", Action::Save)
            .glass_effect((!self.plain).then_some(material))
            .padding(16);
        let cover = View::mesh_gradient(196, [0x2c508d, 0xff9a76, 0xa688ea, 0x67ead2], true)
            .overlay(Anchor::BottomEnd, save)
            .fill_width();
        Page::new("Обложка", View::column([
            cover,
            View::switch("Без стекла", self.plain, Action::Plain),
            View::text(format!("Сохранено {} раз", self.count)),
        ])).into()
    }
}

#[test]
fn tap_through_glass() -> AppResult {
    let mut app = sloy::testing::TestApp::<Cover>::start()?;
    app.tap("Сохранить")?;
    app.set_checked("Без стекла", true)?;
    app.tap("Сохранить")?;
    assert!(app.model().plain);
    assert_eq!(app.model().count, 2);
    Ok(())
}
```

- `Glass::regular()` даёт подложку для текста. У `Glass::clear()` слабее заливка. Проверьте контраст на выбранном фоне в обеих цветовых схемах.
- При `.radius(20)` радиус равен 20 логическим пикселям. `.capsule()` скругляет до половины меньшей стороны. `.tint` использует роль текущей темы. `.refraction(0)` убирает искажение, оставляя блики. `.interactive(true)` подсвечивает место касания, без отдельного действия в Rust.
- `.padding(12).glass_effect(...)` помещает отступ внутри стекла. Обратный порядок оставляет поля снаружи. Для временного отключения передайте `None`, чтобы сохранить узел и фокус.
- Для преломления положите контрол прямо над `View::mesh_gradient` или `View::image` в `overlay` либо `zstack`. Используйте полностью покрывающую линзу картинку приложения, локальное фото `blob:` или `data:image`. Если на заднем плане обычный интерфейс, движок накладывает блик и использует доступный браузеру фильтр.
- По умолчанию кнопка и карточка внутри стекла пропускают фон. Явный `button_style` и собственную заливку задавайте только если они нужны поверх стекла.
- В браузере проверьте клавиатуру, касание и считывание подписи. При уменьшении движения или экономии трафика останется статичное оформление. Повышенный контраст и уменьшение прозрачности включают непрозрачный фон. Тест модели проверяет действия независимо от графики.
