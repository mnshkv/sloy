# История и поле ввода в одной колонке

Для нового проекта в полном профиле есть шаблон `conversation`. Он открывает две переписки, показывает 10 000 локальных сообщений в первой и хранит черновик каждой переписки в памяти. Команда «Обновить историю» добавляет 50 старых записей в начало и одну новую в конец. «Входящее сообщение» добавляет только одну новую запись. При удержании доступны ответ, обсуждение и реакции. В примере вложение представлено именем файла. Отправки на сервер и хранения после перезапуска нет.

В сгенерированном шаблоне `conversation` включён `TRACK_VIEW`. У каждой переписки есть своя область `self.select_region`. Она отслеживает, есть ли текст черновика. Первый символ меняет пометку в списке и обновляет редактор. При дальнейшем наборе обновляется только редактор. Очистка поля возвращает текст последнего сообщения. История и редактор получают текущую модель через `self.region`. Индикатор вкладки читает через `select_value`, есть ли сохранённые записи. В открытом разговоре корень меняется при добавлении первой и удалении последней закладки. Промежуточные изменения обновляют только затронутые строки. Для проверки выполните `node agent.mjs test track_draft_and_bookmarks --json` в новом проекте из этого шаблона. В [руководстве по реактивности](reactivity.md) описано, как сверять обновления в собственных тестах.

В существующем проекте с `Application` можно проверить только привязки. Скопируйте блок в `tests/conversation.rs` и выполните `node agent.mjs test reply_in_feed --json`. Для запуска в новом пустом приложении положите блок в `src/lib.rs` и добавьте `sloy::app!(Feed);`.

```rust
use sloy::prelude::*;

pub struct Feed {
    messages: State<Vec<(u64, String)>>,
    range: State<ListRange>,
    draft: String,
    reply: Option<u64>,
}

impl Default for Feed {
    fn default() -> Self {
        Self {
            messages: State::new(vec![(42, "Кто привезёт макет?".into())]),
            range: State::default(),
            draft: String::new(),
            reply: None,
        }
    }
}

#[derive(Serialize, Deserialize)]
pub enum Action {
    Window,
    Reply(u64),
    Draft,
    Send,
}

impl Application for Feed {
    type Action = Action;
    type Record = ();

    fn update(&mut self, event: UiEvent<Action>, _: &mut Context<Self>) -> AppResult {
        use Action::*;
        match event {
            UiEvent::Input(Window, data) => {
                let rows = self.messages.get();
                self.range.set(ListRange::anchored(&data, rows.len(), |key| {
                    let id: u64 = key.parse().ok()?;
                    rows.binary_search_by_key(&id, |row| row.0).ok()
                })?);
            }
            UiEvent::Input(Draft, text) => self.draft = text,
            UiEvent::Action(Reply(id)) => self.reply = Some(id),
            UiEvent::Action(Send) if !self.draft.trim().is_empty() => {
                let mut text = std::mem::take(&mut self.draft);
                if let Some(id) = self.reply.take() {
                    text = format!("Ответ на №{id} · {text}");
                }
                self.messages.update(|rows| {
                    let id = rows.last().map_or(1, |row| row.0 + 1);
                    rows.push((id, text));
                });
            }
            _ => {}
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        use Action::*;
        let history = View::component("history", || {
            let rows = self.messages.get();
            View::anchored_list(
                "",
                ListAnchor::new("workshop").follow_end(),
                RowHeight::estimated(72),
                rows.len(),
                *self.range.get(),
                Window,
                |i| {
                    let (id, text) = &rows[i];
                    let status = View::text(format!("№{id}")).text_style(TextStyle::Caption);
                    View::rich_text([TextRun::new(text)], status)
                        .anchored_menu(
                            *id,
                            format!("Запись {id}"),
                            [ActionItem::new("reply", "Ответить", Reply(*id))],
                            MenuPanel::new().preview(View::text(text)),
                        )
                },
            )
        });
        let mut panel = Vec::new();
        if let Some(id) = self.reply {
            panel.push(View::text(format!("Ответ на №{id}")).key("quote"));
        }
        let editor: View<_> = GrowingEditor::new("Сообщение", &self.draft, Draft)
            .height(24, 128)
            .submit(Send)
            .into();
        panel.push(View::row([
            editor.weight(1),
            View::icon_button("Отправить", Icon::Send, Send)
                .disabled(self.draft.trim().is_empty()),
        ]).key("composer"));
        Page::new("Мастерская", history)
            .inline_title()
            .bottom_bar(View::column(panel))
            .into()
    }
}

#[test]
fn reply_in_feed() -> AppResult {
    use sloy::testing::{Target, TestApp};
    let mut app = TestApp::<Feed>::start()?;
    app.input(Action::Window, r#"{"start":0,"end":10,"anchors":["42"]}"#)?;
    app.tap(Target::action_in("42", "reply"))?;
    app.fill("Сообщение", "Я")?;
    app.submit("Сообщение")?;
    assert_eq!(app.model().messages.get()[1].1, "Ответ на №42 · Я");
    assert!(!app.control("Отправить")?.enabled);
    Ok(())
}
```

## Что хранить в модели

В шаблоне `conversation` реакция и закладка выбираются вместе через `View::select` по идентификатору сообщения. Текст и автор в шаблоне неизменны. Если добавите редактирование, включите в результат выбора версию текста и другие меняющиеся данные строки. [Отдельный пример с тестом](reactivity.md) показывает, как выбрать значение из общего `State`.

- Задайте свой `ListAnchor::new` для каждого списка, включая раздел и фильтр. Внутри списка ключ строки должен быть уникальным и постоянным. `anchored_menu` сам задаёт его по первому аргументу. Без меню используйте `.key(id)`. Индекс элемента после вставки может измениться.
- В каждой области прокрутки используйте один список с опорой. Передавайте запрос окна в `ListRange::anchored`. Замыкание возвращает **текущий** индекс по ключу или `None` для удалённой записи. Двоичный поиск в примере требует сортировки по ID. Для другого порядка храните свой индекс. Хост проверяет следующие видимые записи, затем предыдущую, и запоминает позиции до 20 списков в сеансе.
- `follow_end()` открывает конец ленты и следует за ним, пока пользователь внизу. Можно читать выше и вернуться к последней записи вручную. Без `follow_end` начальная позиция вверху. `RowHeight::estimated` разрешает измерять разновысотные строки после загрузки изображений и смены ширины.
- Черновик держите вне зависимостей `View::component` с историей. Разместите поле, цитату и вложения в `Page::bottom_bar`. Стабильный ключ у ряда ввода сохраняет поле при вставке цитаты. Для разделов передайте `Split` в `Tabs::new` и задайте `Tabs::bottom_bar(TabBar::new().button_size(64).icon_size(24).padding(12).gap(12))`. Хост учитывает высоту панели и системный отступ. `Tab::indicator` добавляет к названию доступное описание точки.
- У `GrowingEditor` обычный ввод меняет строку, `submit` отправляет действие по Enter. Shift+Enter оставляет перевод строки. Подтверждение варианта IME не отправляет сообщение. Для `on_replace` и `on_paste_files` задайте отдельные действия `UiEvent::Input`. `TextReplacement::parse` даёт удалённый и вставленный текст, а также границы выделения в единицах UTF-16. В Rust не используйте эти числа как байтовые индексы.
- Границы замены измеряются в кодовых единицах UTF-16. При программном выделении не разделяйте суррогатную пару. Если после правки осталась одна половина, веб-слой передаёт в Rust символ замены `U+FFFD` на той же позиции. Это правило действует и для данных `on_replace`. Правильные пары и буквальный текст вида `\ud800` сохраняются.
- `PastedFile::parse` возвращает метаданные и временные URL. Получите содержимое до следующей вставки файлов или удаления редактора. Ссылку `blob:` нельзя сохранять как постоянный адрес. Проверяйте размер и тип до использования. Выбор из галереи и разрешения камеры требуют отдельной интеграции.

## Оформление и доступность

`View::rich_text` принимает фрагменты `TextRun`, каждый со своей разметкой, ссылкой или действием. Последний аргумент занимает свободное место в конце строки или переносится ниже. Передайте `None`, если статус уже стоит в ряду реакций. В ряду `View::flow` прижмите последний элемент к краю через `push_to_end()`. Для своих карточек используйте `list_style(ListStyle::Plain)`.

У `content_row` и `content_button` одно доступное имя. Включите важные подробности в `ControlLabel::new`, укажите `selected`, оставьте `leading` и `trailing` декоративными. Самостоятельные кнопки вынесите из подписи. Для `Symbol::asset("paperclip")` передайте в параметры хоста `icons: { paperclip: new URL('./paperclip.svg', import.meta.url).href }`. Файл поставляет приложение. Маска принимает текущий цвет.

У `MenuPanel` превью инертно. Независимые кнопки добавляйте через `accessory`. Удержание, кнопка действий, контекстное меню и Shift+F10 используют одно описание. Не подключайте второй таймер удержания. [Команды, свайпы и клавиатура](actions.md).

## Что проверить в браузере

1. Прокрутите ленту в середину. Запомните ключ и положение сообщения. Обновите историю, откройте обсуждение, вернитесь и измените ширину окна. Сверьте ту же запись с точностью до одного CSS-пикселя.
2. Перейдите вниз, добавьте входящее сообщение и цитату. Выделите слово в черновике. Разверните вторую колонку и сверните обратно. Последняя запись должна остаться видна над полем, выделение сохраниться.
3. Проверьте удержание и закрытие меню в обеих колонках. При удалении записи проверьте возврат фокуса к соседней. На устройстве отдельно проверьте клавиатуру, IME, вставку файлов и произношение VoiceOver в Safari и установленной PWA. `TestApp` проверяет события модели и привязки, браузерные тесты проверяют разметку.
