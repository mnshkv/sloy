# Системные команды и графика

Установленная PWA использует возможности браузера. Rust описывает действие, веб-слой обращается к системе, а результат возвращается в модель. Работа приложения не должна зависеть от наличия системного меню или графического ускорения.

## Рабочий пример

Создайте проект из исходников или распакованного SDK.

```sh
npm run new -- ../Invitation --theme material3 --shaders
cd ../Invitation
npm ci
```

Замените содержимое `src/lib.rs`. Все элементы примера входят в Sloy. Для проверки в браузере запустите `npm run dev`.

```rust
use sloy::prelude::*;

const INVITE: &str = "Экскурсия по набережной · суббота, 11:00";

#[derive(Default)]
pub struct Model {
    hig: bool,
    still: bool,
    offer_motion: bool,
    show_text: bool,
    cover: Option<PickedPhoto>,
}

#[derive(Serialize, Deserialize)]
pub enum Action {
    Appearance,
    #[serde(skip)]
    Display(DisplaySettings),
    Still,
    Pick(PhotoSource),
    Clear,
    #[serde(skip)]
    Picked(PhotoResult),
    Share,
    HideText,
    #[serde(skip)]
    Shared(PlatformResult),
}

impl Application for Model {
    type Action = Action;
    type Record = ();

    fn start(&mut self, _: Records<()>, cx: &mut Context<Self>) -> AppResult {
        cx.watch_display("display", Action::Display);
        Ok(())
    }

    fn update(&mut self, event: UiEvent<Action>, cx: &mut Context<Self>) -> AppResult {
        use Action::*;
        match event {
            UiEvent::Action(Display(settings)) => {
                let offer = settings.allows_mesh_animation();
                if self.offer_motion == offer || self.cover.is_some() {
                    cx.preserve_scene();
                }
                self.offer_motion = offer;
            }
            UiEvent::Action(Appearance) => self.hig = !self.hig,
            UiEvent::Toggle(Still, value) => self.still = value,
            UiEvent::Action(Pick(source)) => {
                cx.pick_photo("cover", source, Picked);
                cx.preserve_scene();
            }
            UiEvent::Action(Picked(Ok(photo))) => self.cover = Some(photo),
            UiEvent::Action(Picked(Err(PlatformError::Cancelled))) => cx.preserve_scene(),
            UiEvent::Action(Picked(Err(_))) => {
                cx.toast("Не удалось открыть фото");
                cx.preserve_scene();
            }
            UiEvent::Action(Clear) => {
                self.cover = None;
                cx.release_photo("cover");
            }
            UiEvent::Action(HideText) => self.show_text = false,
            UiEvent::Action(Share) => {
                cx.share("invite", ShareContent::new(INVITE), Shared);
                cx.preserve_scene();
            }
            UiEvent::Action(Shared(Ok(()) | Err(PlatformError::Cancelled))) => {
                cx.preserve_scene();
            }
            UiEvent::Action(Shared(Err(_))) => self.show_text = true,
            _ => {}
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        use PhotoSource::*;
        let mut choices = vec![
            MenuAction::new("Выбрать фото", Action::Pick(Library)).symbol(Icon::Photo),
            MenuAction::new("Снять фото", Action::Pick(RearCamera)).symbol(Icon::Camera),
        ];
        let cover = if let Some(photo) = &self.cover {
            choices.push(MenuAction::new("Вернуть градиент", Action::Clear).symbol(Icon::Restore));
            View::image(&photo.url, "Обложка экскурсии", 184, ImageFit::Cover)
        } else {
            View::mesh_gradient(184, [0x302566, 0x197cce, 0xec728f, 0xffcf86], !self.still)
        };
        let menu = View::menu("Обложка", choices)
            .glass_effect(Glass::regular().capsule().interactive(true))
            .padding(12);
        let mut items = vec![
            cover.overlay(Anchor::BottomEnd, menu).fill_width(),
            View::heading("Экскурсия по набережной"),
            View::label("Суббота, 11:00", Icon::Calendar),
        ];
        if self.show_text {
            items.push(View::copyable_text(INVITE, [
                "Скопировать", "Скопировано", "Текст выделен",
            ]));
            items.push(View::button("Скрыть текст", Action::HideText));
        } else {
            items.push(View::button("Поделиться текстом", Action::Share)
                .button_style(ButtonStyle::Prominent));
        }
        if self.cover.is_none() && self.offer_motion {
            items.push(View::switch("Остановить анимацию", self.still, Action::Still));
        }
        let theme = if self.hig { Theme::hig() } else { Theme::material3() };
        let page = Page::new("Приглашение", View::column(items).gap(12)).toolbar([
            ToolbarItem::new(
                Placement::Primary,
                if self.hig { "Включить Material 3" } else { "Включить HIG" },
                Icon::Palette,
                Action::Appearance,
            ),
        ]);
        Scene::from(page).theme(theme)
    }
}

sloy::app!(Model);
```

Кнопка с палитрой переключает тему между HIG и Material 3. В меню «Обложка» можно выбрать своё фото или снять новое. Оно остаётся в текущем сеансе. Кнопка «Поделиться текстом» передаёт только текст приглашения. Если отправка недоступна, появляется текст с кнопкой копирования. Закрытие системного меню ничего не копирует. Пример в [шаблоне с вкладками](../templates/tabs/src/lib.rs) дополнительно показывает обработку отказа буфера обмена, системный счётчик и удержание экрана.

## Команды из Rust

Все команды используют те же ключи задач, что `request_json` и `after`. У каждой независимой операции должен быть свой ключ. Повторный запуск с тем же ключом заменяет предыдущую задачу. `cx.cancel(key)` убирает обработчик результата. Если пользователь уже открыл системное меню отправки, браузер не сможет закрыть его по этой команде.

| Команда внутри `update` | Как обрабатывать |
| --- | --- |
| `cx.share("share", ShareContent::new(text).title(title).url(url), Action::Shared)` | Вызывайте непосредственно по нажатию. Заголовок и ссылка необязательны. Относительные ссылки считаются от адреса страницы. Принимаются HTTP и HTTPS без учётных данных. Успех не подтверждает доставку. [Web Share](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share) |
| `cx.copy_text("copy", text, Action::Copied)` | Только запись простого текста по отдельному действию пользователя. При отказе оставьте текст доступным для выделения. [Clipboard](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText) |
| `cx.set_badge("count", count, Action::Updated)` | Число на иконке приложения, ноль убирает его. Sloy не запрашивает разрешение на уведомления. На iOS видимость зависит от установки и разрешения, даже если команда прошла успешно. [WebKit о Badging API](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) |
| `cx.keep_screen_awake("reading", Action::Released)` | Включайте по выбору пользователя на время чтения или показа билета. Задача остаётся активной до освобождения экрана. При выходе со страницы вызовите `cx.cancel("reading")` и сбросьте переключатель. [Screen Wake Lock](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API) |

Для этих команд нужен защищённый контекст. Доступность зависит от браузера и настроек устройства. Обработчик получает `PlatformResult`. Варианты `PlatformError` — `Unavailable`, `Denied`, `Cancelled`, `InvalidData`, `Busy` и `Failed`. Используйте `#[serde(skip)]` у действий, результат которых должна создавать только модель.

У `keep_screen_awake` обработчик вызывается при отказе или **по окончании** удержания. Операционная система может освободить экран досрочно. Веб-слой освобождает его при скрытии окна и при завершении приложения, включая разрешение, полученное уже после отмены. После возврата новое включение требует нового запроса. Не сохраняйте этот выбор в настройках по умолчанию.

[Тесты на Rust](../templates/tabs/src/tests.rs) используют `app.platform("share")` и `app.reply_platform("share", Err(PlatformError::Cancelled))?`. Они работают без устройства, подключения к сети и доступа к личным данным. При проверке на телефоне отдельно проверьте запуск с иконки, разрешения, сворачивание, отмену и режим энергосбережения.

## Настройки экрана

Вызовите `cx.watch_display("display", Action::Display)` в `start` или при открытии нужного экрана. Для вложенного компонента можно передать замыкание, например `move |settings| Action::Panel(id, settings)`. Первое сообщение содержит текущие настройки. Последующие приходят, только когда значения меняются. В обработчике можно сохранить нужные поля в модели и вызвать `cx.preserve_scene()`, если вид экрана не изменился.

| Поле `DisplaySettings` | Сигнал |
| --- | --- |
| `dark` | Системное предпочтение [тёмной схемы](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-color-scheme). Локальная тема Sloy может отличаться. |
| `more_contrast` | Пользователь запросил [повышенный контраст](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-contrast). |
| `reduced_motion` | Включено [уменьшение движения](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion). |
| `save_data` | Браузер сообщает об [экономии трафика](https://developer.mozilla.org/en-US/docs/Web/API/NetworkInformation/saveData). Если сигнал недоступен, поле равно `false`. |
| `mesh_enabled` | Модуль анимации включён и не сообщил об ошибке или потере контекста. WebGL создаётся только при появлении видимого фона. |

Для кнопки паузы используйте `settings.allows_mesh_animation()`. Она учитывает движение, экономию трафика и состояние модуля. Пауза по кнопке хранится отдельно в модели. После возврата системных настроек пользователь может продолжить анимацию. Рендерер сам останавливает невидимые поверхности.

При уходе с экрана вызовите `cx.cancel("display")`. Замена задачи с тем же ключом и закрытие приложения также удаляют слушатели. Без подписки Sloy не передаёт эти значения в Rust. В тесте отправьте снимок через `app.display_changed("display", settings)?`. Для веб-слоя есть `watchDisplay` из `@sloy/ui`. Он возвращает функцию отписки и получает [события медиазапросов](https://developer.mozilla.org/en-US/docs/Web/API/MediaQueryList/change_event) без цикла опроса.

Из TypeScript можно пометить свою панель для контрастных стилей. При отключении панели вызовите `stop()`.

```ts
import { watchDisplay } from '@sloy/ui'

const panel = document.querySelector<HTMLElement>('[role="toolbar"]')
const stop = watchDisplay(({ moreContrast }) => {
  panel?.toggleAttribute('data-high-contrast', moreContrast)
})
```

## Медиатека и камера

Вызовите `cx.pick_photo("cover", source, Action::Picked)` в обработчике кнопки или пункта меню. Обработчик результата пометьте `#[serde(skip)]`. Тип `PhotoResult` содержит `PickedPhoto` или `PlatformError`. При успехе доступны поля `url`, `name`, `mime`, `size` в байтах, `width` и `height` в пикселях.

| Источник | Запрос к системе |
| --- | --- |
| `PhotoSource::Library` | Выбор одного изображения |
| `PhotoSource::RearCamera` | Основная камера |
| `PhotoSource::FrontCamera` | Фронтальная камера |

Предпочтение камеры задаёт [атрибут capture](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/capture). Конкретное меню выбирает браузер. Вызывайте команду прямо из события пользователя. После таймера или ответа сервера браузер может отказать в открытии. На старте запросов доступа нет. [При отмене выбора](https://developer.mozilla.org/en-US/docs/Web/API/HTMLInputElement/cancel_event) результат — `Cancelled`. `Busy` означает, что в приложении уже открыт выбор фото. Пока активен один ключ, другой не открывает второе окно. Новый запрос с тем же ключом отменяет обработку старого ответа.

Браузер проверяет MIME-тип и загрузку изображения. Повреждённый или неподдерживаемый файл даёт `InvalidData`. Фильтр [accept](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/file) помогает выбрать тип файла. Для загрузки файлов на сервер нужна отдельная проверка на принимающей стороне.

Для предпросмотра передайте `&photo.url` в `View::image` или `View::avatar_image`. Файл остаётся в браузере, через Wasm проходят только метаданные и временная ссылка `blob:`. Не сохраняйте её в базе и не пересылайте другому человеку. Успешная замена освобождает прошлую ссылку того же ключа. При отказе или выходе из диалога прежняя ссылка продолжает работать. Убирая фото из модели, вызывайте `cx.release_photo("cover")`. При закрытии приложения хост сам освобождает оставшиеся ссылки.

Для тестов на Rust используйте `app.photo_source("cover")`, `app.reply_photo("cover", Err(PlatformError::Cancelled))?` и `app.released_photos()`.

## Жидкое стекло

В полном профиле `.glass_effect(...)` подставляет материал под содержимое. У кнопки сохраняются фокус, доступная подпись и обычное действие. Чтобы временно выключить материал, передайте `None` в тот же модификатор. В примере выше стекло находится под кнопкой «Обложка» и работает как с градиентом, так и с фотографией.

```rust
use sloy::prelude::*;

fn cover() -> View<String> {
    let save = View::button("Сохранить", "save".into())
        .glass_effect(Glass::regular().capsule().tint(ColorRole::Accent).interactive(true))
        .padding(16);
    View::mesh_gradient(154, [0x291a63, 0x0088ff, 0xf45a97, 0xffc07a], true)
        .overlay(Anchor::BottomEnd, save)
        .fill_width()
}
```

| Настройка | Результат |
| --- | --- |
| `Glass::regular()` | Подложка цвета панели текущей темы для текста и действий |
| `Glass::prominent()` | Акцентная подложка под бликом. У отключённой кнопки остаётся обычное стекло |
| `.size(ControlSize::Small)` | Оптика для компактной группы команд. В HIG у неё размытие 6 пунктов. Для панелей Medium и Large используется один профиль с размытием 16 пунктов. Размер зоны нажатия задаётся отдельно |
| `.active(false)` | Плоская нейтральная заливка без шейдера, размытия и подсветки. Доступность вложенной кнопки задаётся через `.disabled(...)` |
| `Glass::clear()` | Более прозрачная линза для изображений. Проверьте контраст подписи на своём фоне |
| `.radius(20)`, `.capsule()` | Радиус в логических пикселях или скругление до половины меньшей стороны. По умолчанию действует радиус темы |
| `.tint(ColorRole::Accent)` | Оттенок из локальной палитры, включая тёмную тему |
| `.refraction(75)` | Сила преломления от 0 до 100. При нуле блики остаются |
| `.interactive(true)` | Свет следует за пальцем или указателем. Обработчик не захватывает жест и не посылает координаты в Wasm |

При `.padding(12).glass_effect(...)` отступ окажется внутри стекла. Обратный порядок оставит его снаружи. Обычные кнопки и карточки пропускают материал. Явный `button_style` или собственная заливка могут перекрыть его.

**Где работает преломление.** Поместите линзу поверх `View::mesh_gradient` или `View::image` через `.overlay` либо соседним слоем в `View::zstack`. Можно обернуть линзу в отступы, ряд или колонку. Изображение должно закрывать линзу целиком. Учитываются режимы `Cover` и `Contain`. Подходят уже загруженные изображения с того же источника, включая местные `blob:` и `data:image`. Повторного запроса за фотографией нет. У движущегося градиента совпадает фаза с фоном. Над текстом, другими элементами и недоступными для выборки картинками используются блики и системное размытие CSS, если браузер его поддерживает. Снимок страницы не создаётся.

**Как включить.** Передайте `--shaders` при создании проекта или выполните `npm pkg set sloy.shaders=true --json` и пересоберите приложение из текущего шаблона. Если после обновления в вашем `main.ts` остался `enableMeshGradients()`, замените имя импорта и вызова на `enableShaders`. Для собственного хоста доступен отдельный импорт `enableLiquidGlass`. Выберите один способ подключения.

```ts
import { enableShaders } from '@sloy/ui/shaders'

const effects = enableShaders({
  glass: { maxSurfaces: 8, maxPixels: 192_000 },
  mesh: { maxPixels: 96_000, frameRate: 30 },
})
// При размонтировании приложения вызовите effects.dispose()
```

Общий для линз контекст WebGL 2 создаётся при появлении первого видимого материала. Лимиты в примере действуют по умолчанию. Можно задать до 16 видимых линз и 512 000 пикселей суммарно. Размер текстуры фотографии по длинной стороне ограничен 1024 пикселями. Для отключения одного из эффектов задайте `glass: false` или `mesh: false`. Без движения, изменения компоновки или активного градиента линзам не нужен постоянный цикл кадров.

Без `--shaders`, вне лимита, при потере графического контекста, экономии трафика или уменьшении движения остаётся оформление CSS. При повышенном контрасте, принудительных цветах или уменьшении прозрачности подложка становится сплошной. Проверьте подписи и фокус в светлом и тёмном режимах. В проектах с `Application` команда `node agent.mjs ui "жидкое стекло" --json` указывает на локальный пример `docs/glass.md` с тестом нажатия.

## Анимация градиента

`View::mesh_gradient(height, [a, b, c, d], animated)` задаёт высоту в CSS-пикселях и четыре цвета `0xRRGGBB`. Компонент декоративный, подписи и действия размещайте отдельными элементами. Без подключения шейдеров всегда отображается статичный фон на CSS.

- В новых проектах флаг `--shaders` работает с `new` и `create`. В уже созданном проекте с этим шаблоном выполните `npm pkg set sloy.shaders=true --json` и перезапустите сборку. Для отключения используйте `npm pkg delete sloy.shaders`.
- Vite исключает модуль из обычной сборки. При включении динамический импорт идёт после запуска приложения. Исходники веб-слоя в `vendor` остаются полными в обоих случаях.
- Для своего веб-слоя доступны отдельная точка входа и настройка пределов. Подключите `@sloy/ui/base.css`. Вызовите `dispose()` при окончательном отключении хоста.

```ts
import { enableMeshGradients } from '@sloy/ui/shaders'

const effects = enableMeshGradients({ maxPixels: 96_000, frameRate: 30 })
// effects.dispose()
```

Первый видимый анимированный градиент получает общий холст WebGL 2. Остальные сохраняют фон CSS. Повторный вызов возвращает действующий экземпляр с прежними настройками. При нехватке места, потере контекста или выходе элемента из видимой области остаётся статичный фон. Скрытая вкладка, закрытая сцена, модальный диалог поверх страницы, системное сокращение движения и доступный браузеру режим экономии трафика останавливают отрисовку.

Размер буфера ограничен числом пикселей и длиной стороны 1024. Коэффициент плотности экрана его не увеличивает. Максимальные настройки — 512 000 пикселей и 60 отрисовок в секунду. Один треугольник покрывает фон, положение цветовых пятен вычисляется вершинным шейдером. Нет пересылки кадра через Wasm или чтения пикселей в JavaScript. Если доступно [параллельное завершение компиляции](https://developer.mozilla.org/en-US/docs/Web/API/KHR_parallel_shader_compile), веб-слой проверяет готовность программы на следующих кадрах. [Рекомендации для WebGL](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices).

## Как проверить производительность

В корне исходников после установки Playwright выполните `npm run build:ui` и `npm run bench:shaders -- 240`. Скрипт использует изолированный локальный адрес и выводит по одной строке JSON для WebKit и Chromium. Во всех режимах размер окна 390 × 844, плотность 3. Варианты — статичный CSS, обычная анимация, сниженный предел и отрисовка в полном размере окна при 60 Гц.

- `displayMs` измеряет интервал между вызовами `requestAnimationFrame`, `drawIntervalMs` — между отрисовками эффекта. При целевых 30 Гц на дисплее 60 Гц второй интервал обычно вдвое больше первого.
- `submissionMs` измеряет время JavaScript при отправке команд. При грубой точности часов возможен ноль. Эти числа не показывают время работы GPU.
- `megapixelsPerSecond` — площадь буфера, умноженная на фактическую частоту отрисовки. Эта величина помогает выбирать разрешение. Она не измеряет нагрев или расход аккумулятора.

Для оценки на устройстве включите `onFrame(timestamp, submissionMs)` в параметрах эффекта и собирайте значения в памяти. Запись в консоль на каждом кадре и синхронное чтение буфера могут исказить результат.
