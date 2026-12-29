# Жидкое стекло

Модификатор `.glass_effect(...)` рисует стекло под обычной кнопкой. Кнопка по-прежнему получает нажатия и фокус. На обложке можно сравнить два вида стекла и обычную заливку на одном и том же рисунке.

## Запуск

Пример рассчитан на `Application` и полный профиль UI. Для отдельного проекта запустите команды из корня SDK. Выберите свободный путь вместо `../Glass`, если эта папка уже есть.

```sh
node scripts/sloy.mjs new ../Glass --target web --template app --shaders --dry-run --json
node scripts/sloy.mjs new ../Glass --target web --template app --shaders
cd ../Glass
npm ci
```

**В новом проекте** замените содержимое `src/lib.rs` блоком Rust ниже и добавьте в конце `sloy::app!(Cover);`. Рисунок встроен в пример. Выполните `node agent.mjs verify --json`, затем `npm run dev`.

**В существующем приложении** можно проверить действия отдельно. Скопируйте блок Rust без вызова `sloy::app!` в `tests/glass.rs` и выполните `node agent.mjs test tap_through_glass --json`. Тест модели работает без браузера и WebGL.

Если в `main.ts` уже есть вызов `enableShaders()` под условием `import.meta.env.SLOY_SHADERS`, шейдеры можно включить командой `npm pkg set sloy.shaders=true --json`. Команда `npm pkg delete sloy.shaders` оставляет оформление на CSS. После изменения перезапустите сервер разработки или пересоберите приложение.

Выберите «Лёгкое», сдвиньте ползунок «Преломление» и нажмите «Убрать стекло». Перейдите с вкладки «Берег» на «Градиент» и нажмите «Вернуть стекло». Значение ползунка и выбранный вид стекла сохранятся.

## Пример для Application

```rust
use sloy::prelude::*;

const HEIGHT: u16 = 154;
const PALETTE: [u32; 4] = [0x291a63, 0x0088ff, 0xf45a97, 0xffc07a];

pub struct Cover {
    mesh: bool,
    glass: bool,
    clear: bool,
    amount: u8,
    interactive: bool,
    display: DisplaySettings,
}

impl Default for Cover {
    fn default() -> Self {
        Self {
            mesh: false,
            glass: true,
            clear: false,
            amount: 85,
            interactive: true,
            display: DisplaySettings::default(),
        }
    }
}

#[derive(Serialize, Deserialize)]
pub enum Action {
    Mesh(bool),
    ToggleGlass,
    Style,
    Amount,
    Interactive,
    #[serde(skip)]
    Display(DisplaySettings),
}

impl Application for Cover {
    type Action = Action;
    type Record = ();

    fn start(&mut self, _: Records<()>, cx: &mut Context<Self>) -> AppResult {
        cx.watch_display("display", Action::Display);
        Ok(())
    }

    fn update(&mut self, event: UiEvent<Action>, _: &mut Context<Self>) -> AppResult {
        match event {
            UiEvent::Action(Action::Display(settings)) => self.display = settings,
            UiEvent::Action(Action::Mesh(value)) => self.mesh = value,
            UiEvent::Action(Action::ToggleGlass) => self.glass = !self.glass,
            UiEvent::Input(Action::Style, value) => self.clear = value == "clear",
            UiEvent::Input(Action::Amount, value) => {
                if let Ok(amount) = value.parse::<u8>() {
                    self.amount = amount.min(100);
                }
            }
            UiEvent::Toggle(Action::Interactive, value) => self.interactive = value,
            _ => {}
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        let backdrop = if self.mesh {
            View::mesh_gradient(HEIGHT, PALETTE, true)
        } else {
            // Статичный рисунок не нужно передавать при каждом движении ползунка.
            View::component("coast", || {
                let svg = COAST.replace('#', "%23").replace('\n', "%0A");
                let url = format!("data:image/svg+xml,{svg}");
                View::image(url, "Парусник в заливе на закате", HEIGHT, ImageFit::Cover)
            })
        };
        // Слева под кнопкой у Coast светлые горы, у градиента тёмное поле.
        let invert = self.clear && self.mesh != self.display.dark;
        let lens = if self.clear {
            let tint = if invert {
                ColorRole::Text
            } else {
                ColorRole::Panel
            };
            Glass::clear().tint(tint)
        } else {
            Glass::regular().size(ControlSize::Medium)
        }
        .capsule()
        .refraction(self.amount)
        .interactive(self.interactive);

        let title = if self.glass {
            "Убрать стекло"
        } else {
            "Вернуть стекло"
        };
        let button = View::button(title, Action::ToggleGlass)
            .control_size(ControlSize::Medium)
            .glass_effect(self.glass.then_some(lens));
        let button = if self.glass && invert {
            button.foreground(ColorRole::Panel)
        } else {
            button
        };
        let cover = backdrop
            .overlay(Anchor::Start, button.padding(12))
            .max_width(320);
        let reduced = self.display.reduced_motion || self.display.save_data;
        let settings = View::card([
            View::segmented(
                "Стекло",
                if self.clear { "clear" } else { "regular" },
                [("regular", "Обычное"), ("clear", "Лёгкое")],
                Action::Style,
            )
            .fill_width(),
            View::slider("Преломление", self.amount.into(), 0..=100, Action::Amount)
                .disabled(reduced)
                .fill_width(),
            View::switch("Блик на кнопке", self.interactive, Action::Interactive)
                .disabled(reduced)
                .fill_width(),
        ])
        .disabled(!self.glass || self.display.more_contrast)
        .max_width(320);
        let body = View::adaptive_stack(560, [cover, settings])
            .align(Align::Center)
            .justify(Justify::Center);
        let tabs = Tabs::new(
            if self.mesh { "mesh" } else { "coast" },
            [
                Tab::new("coast", "Берег", Icon::Photo, Action::Mesh(false)),
                Tab::new("mesh", "Градиент", Icon::Palette, Action::Mesh(true)),
            ],
            Page::new("Жидкое стекло", body).title_display_mode(TitleDisplayMode::Inline),
        )
        .bottom_bar(
            TabBar::new()
                .labels(true)
                .button_size(76)
                .colors(ColorRole::Panel, ColorRole::Text, ColorRole::Muted)
                .selection_glass(
                    Glass::regular()
                        .radius(22)
                        .tint(ColorRole::Accent)
                        .interactive(true),
                ),
        );
        Scene::from(tabs).theme(Theme::hig().kit_colors())
    }
}

#[test]
fn tap_through_glass() -> AppResult {
    let mut app = sloy::testing::TestApp::<Cover>::start()?;
    app.choose("Стекло", "clear")?;
    app.set_slider("Преломление", 60)?;
    app.set_checked("Блик на кнопке", false)?;
    app.tap("Убрать стекло")?;
    assert!(!app.control("Преломление")?.enabled);
    app.tap("Градиент")?;
    assert!(app.model().mesh);
    app.tap("Вернуть стекло")?;
    assert!(app.control("Преломление")?.enabled);
    assert_eq!(app.control("Преломление")?.number, Some(60));
    assert_eq!(app.control("Стекло")?.selection, Some("clear"));
    assert_eq!(app.control("Блик на кнопке")?.checked, Some(false));
    app.tap("Берег")?;
    assert!(!app.model().mesh);

    let reduced = DisplaySettings {
        reduced_motion: true,
        ..Default::default()
    };
    app.display_changed("display", reduced)?;
    assert!(!app.control("Преломление")?.enabled);
    assert!(app.control("Убрать стекло")?.enabled);
    app.display_changed("display", DisplaySettings::default())?;
    assert!(app.control("Преломление")?.enabled);
    assert_eq!(app.control("Преломление")?.number, Some(60));
    Ok(())
}

// Sloy/Artwork/Coast, 900 × 520.
const COAST: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 520" width="900" height="520">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="#5a72b5"/><stop offset=".53" stop-color="#f09a95"/><stop offset="1" stop-color="#ffc274"/>
    </linearGradient>
    <linearGradient id="sea" x1="0" y1="0" x2=".2" y2="1">
      <stop stop-color="#91aacd"/><stop offset="1" stop-color="#3d5a90"/>
    </linearGradient>
  </defs>
  <rect width="900" height="330" fill="url(#sky)"/>
  <circle cx="566" cy="240" r="82" fill="#ffedb2"/>
  <path fill="#bb748b" d="M0 290l212-119 120 65 68-11 120 55 80 5 169-116 131 50v111H0z"/>
  <path fill="#756596" d="M0 174l106 17 97 64 62-11 140 48 108 13 141-42 48-24 52-10 146-81v184H0z"/>
  <path fill="url(#sea)" d="M0 310h900v210H0z"/>
  <path fill="#ffc997" d="M471 310h186l-59 7 39 5-158 2 61-7zm50 25 85 1-27 5 44 4-119 2zm26 26h59l-25 5-56-1z"/>
  <path fill="#434e7e" d="M0 263l131 18 110 48 129 21-179 9L0 372zm900-47-112 67-121 34 233 6z"/>
  <g fill="none" stroke="#222c57" stroke-width="4" stroke-linecap="round">
    <path d="M283 137q15-6 27 6 0-13 18-18m41 42q11-3 17 4 3-9 13-11"/>
  </g>
  <path fill="#fff0c7" d="M474 301v99h-64zm10 29 23 70h-23z"/>
  <path fill="#232e58" d="m400 405 124-1-17 12h-95z"/>
  <path fill="#24365c" d="M0 348l88 18 146 66 139 42 131 46H0zm900-24-85 10-99 45-56 14 240 10z"/>
  <path fill="#162547" d="M0 450l121 18 77 52H0zm900-58-91 26-37 24-242 78h370z"/>
</svg>
"##;
```

## Как устроена кнопка

- `View::image` показывает рисунок Coast размером 900×520 в обложке до 320×154. `ImageFit::Cover` заполняет рамку и обрезает края. Благодаря `View::component` хост может повторно использовать неизменный рисунок при движении ползунка.
- Для преломления поместите кнопку поверх `View::image` или `View::mesh_gradient` через `overlay`. В `zstack` фон должен быть соседним слоем под кнопкой. Он должен целиком закрывать линзу. Подходят загруженные изображения с того же источника, локальные `blob:` и `data:image`. Над обычными элементами интерфейса останутся блики и доступный браузеру фильтр фона.
- `Glass::regular().size(ControlSize::Medium)` даёт подложку для подписи. `Glass::clear()` пропускает больше цвета фона. `Glass::prominent()` даёт акцентную заливку с бликом. На ней преломление фона не видно.
- Под кнопкой на рисунке светлые горы, на градиенте тёмный участок. Для лёгкого стекла пример выбирает оттенок `.tint(...)` и цвет подписи из ролей `Panel` и `Text` с учётом системной темы. Цвет задаётся на обёртке после `.glass_effect(...)`, чтобы при повышенном контрасте хост мог вернуть системный цвет подписи. Для незнакомой фотографии начните с обычного стекла.
- `.control_size(...)` задаёт размер кнопки независимо от оптики `.size(...)`. `.capsule()` скругляет края до половины меньшей стороны. При `.radius(22)` радиус ограничен 22 логическими пикселями. В цепочке `.glass_effect(...).padding(12)` отступ остаётся снаружи линзы. При обратном порядке он войдёт в материал.
- `.refraction(0)` убирает искажение и сохраняет блики. При `.interactive(true)` блик следует за пальцем или указателем. Координаты обрабатывает хост. В Rust поступает обычное действие кнопки.
- `.glass_effect(None)` отключает материал и сохраняет саму кнопку с фокусом. Явная заливка или `.button_style(...)` могут закрыть стекло. У `.selection_glass(...)` собственный материал, поэтому индикатор вкладки работает независимо от кнопки.

## Что проверить в браузере

Повторите сценарий из начала руководства касанием и клавиатурой. Перемещайтесь клавишей Tab, меняйте выбор и значение ползунка стрелками, нажимайте кнопку пробелом. Проверьте доступные имена кнопки, рисунка и вкладок. Сравните читаемость подписи на обоих фонах в светлой и тёмной схемах. `Theme::hig().kit_colors()` использует исходные цвета набора HIG. Для более контрастных подписей можно оставить `Theme::hig()`.

- При уменьшении движения или экономии трафика хост останавливает анимацию. Через `cx.watch_display` модель получает настройки системы и отключает ползунок и переключатель блика. При возврате в обычный режим их значения сохраняются.
- Без WebGL 2 градиент и стекло остаются на CSS. Сила размытия зависит от браузера и поддержки `backdrop-filter`. Ползунок задаёт параметр шейдера, поэтому при статичном оформлении его перемещение не искажает фон.
- При повышенном контрасте, уменьшении прозрачности или принудительных цветах линза получает непрозрачный фон и контур. Проверьте, что кнопка по-прежнему работает и сохраняет фокус.
