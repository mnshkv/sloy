//! A local conversation. The model knows stable IDs and ranges, never DOM
//! positions. No account, storage, network or custom web host is required.
use sloy::prelude::*;
use std::collections::{BTreeMap, BTreeSet};

mod screens;
#[cfg(test)]
mod tests;

#[derive(Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Room {
    #[default]
    Studio,
    Trip,
}
impl Room {
    fn title(self) -> &'static str {
        match self {
            Self::Studio => "Мастерская",
            Self::Trip => "Поездка",
        }
    }
    fn id(self) -> &'static str {
        match self {
            Self::Studio => "studio",
            Self::Trip => "trip",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Reaction {
    Heart,
    Fire,
    Thanks,
}

#[derive(Serialize, Deserialize)]
pub enum Action {
    Inbox,
    Saved,
    Select(Room),
    Back,
    Window(Room),
    Sync,
    Incoming,
    Draft,
    Attach,
    ClearAttachment,
    Paste,
    Send,
    Quote(i64),
    ClearQuote,
    Discuss(i64),
    Bookmark(i64),
    Remove(i64),
    React(i64, Reaction),
}

#[derive(Default)]
struct Draft {
    text: String,
    quote: Option<i64>,
    attachment: Option<String>,
}
impl Draft {
    fn empty(&self) -> bool {
        self.text.trim().is_empty() && self.attachment.is_none()
    }
    fn take_message(&mut self) -> String {
        let draft = std::mem::take(self);
        [
            draft.quote.map(|id| format!("Ответ на №{id}")),
            draft.attachment.map(|name| format!("Вложение · {name}")),
            Some(draft.text.trim().to_owned()),
        ]
        .into_iter()
        .flatten()
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
    }
}

// Generate the demo text only for requested IDs. An actual app can use the
// same index over cached records and fetch missing pages in update().
struct History {
    ids: Vec<i64>,
    first: i64,
    next: i64,
    sent: BTreeMap<i64, String>,
}

impl History {
    fn new(count: i64) -> Self {
        Self {
            ids: (1..=count).collect(),
            first: 1,
            next: count + 1,
            sent: BTreeMap::new(),
        }
    }
    fn index(&self, id: i64) -> Option<usize> {
        self.ids.binary_search(&id).ok()
    }
    fn append(&mut self, message: Option<String>) {
        if let Some(text) = message {
            self.sent.insert(self.next, text);
        }
        self.ids.push(self.next);
        self.next += 1;
    }
    fn sync(&mut self) {
        self.ids.splice(0..0, self.first - 50..self.first);
        self.first -= 50;
        self.append(None);
    }
    fn text(&self, room: Room, id: i64) -> &str {
        if let Some(text) = self.sent.get(&id) {
            return text;
        }
        let samples = match room {
            Room::Studio => [
                "Собрал первые отпечатки. Вечером посмотрим их вместе?",
                "Мне нравится вариант на тёплой бумаге.",
                "Оставлю образцы на полке у окна. На обороте подписаны плотность и оттенок.",
                "Кто заберёт рамки?",
                "Завтра приду к десяти и развешу фотографии вдоль длинной стены.",
                "Можем оставить место для двух больших портретов?",
            ],
            Room::Trip => [
                "Пойдём вдоль реки?",
                "Утром там почти нет людей, а свет как раз со стороны моста.",
                "Я взяла термос и воду.",
                "Встречаемся у старого вокзала в восемь.",
                "Дождь обещают только после обеда. Должны успеть до смотровой площадки и обратно.",
                "Пришлите потом фотографии!",
            ],
        };
        samples[id.rem_euclid(samples.len() as i64) as usize]
    }
}

struct Conversation {
    history: State<History>,
    range: State<ListRange>,
    draft: State<Draft>,
    bookmarks: State<BTreeSet<i64>>,
    reactions: State<BTreeMap<i64, Reaction>>,
}
impl Conversation {
    fn new(count: i64) -> Self {
        Self {
            history: State::new(History::new(count)),
            range: State::default(),
            draft: State::default(),
            bookmarks: State::default(),
            reactions: State::default(),
        }
    }
}

pub struct Model {
    studio: Conversation,
    trip: Conversation,
    room: State<Room>,
    column: State<Column>,
    thread: State<Option<i64>>,
    saved: State<bool>,
}
impl Default for Model {
    fn default() -> Self {
        Self {
            studio: Conversation::new(10_000),
            trip: Conversation::new(75),
            room: State::new(Room::Studio),
            column: State::new(Column::Detail),
            thread: State::new(None),
            saved: State::new(false),
        }
    }
}
impl Model {
    fn current(&self) -> &Conversation {
        self.conversation(*self.room.get())
    }
    fn conversation(&self, room: Room) -> &Conversation {
        match room {
            Room::Studio => &self.studio,
            Room::Trip => &self.trip,
        }
    }
    fn get_mut(&mut self, room: Room) -> &mut Conversation {
        match room {
            Room::Studio => &mut self.studio,
            Room::Trip => &mut self.trip,
        }
    }
}

impl Application for Model {
    type Action = Action;
    type Record = ();
    const TRACK_VIEW: bool = true;

    fn update(&mut self, event: UiEvent<Action>, _: &mut Context<Self>) -> AppResult {
        use Action::*;
        use UiEvent::{Action as Tap, Input};
        let room = *self.room.get();
        match event {
            Tap(Inbox) => {
                self.saved.set(false);
            }
            Tap(Saved) => {
                self.saved.set(true);
            }
            Tap(Select(next)) => {
                self.room.set(next);
                self.thread.set(None);
                self.column.set(Column::Detail);
            }
            Tap(Back) if self.thread.get().is_some() => {
                self.thread.set(None);
            }
            Tap(Back) => {
                self.column.set(match self.column.get() {
                    Column::Detail => Column::Content,
                    Column::Content => Column::Sidebar,
                    Column::Sidebar => Column::Content,
                });
            }
            Input(Window(channel), value) => {
                let conversation = self.get_mut(channel);
                let data = conversation.history.get();
                let range = ListRange::anchored(&value, data.ids.len(), |key| {
                    data.index(key.parse().ok()?)
                })?;
                conversation.range.set(range);
            }
            Tap(Sync) => self.get_mut(room).history.update(History::sync),
            Tap(Incoming) => self.get_mut(room).history.update(|h| h.append(None)),
            Input(Draft, value) if self.current().draft.get().text != value => {
                self.get_mut(room).draft.update(|d| d.text = value)
            }
            Tap(Attach) => self
                .get_mut(room)
                .draft
                .update(|d| d.attachment = Some("Образец.txt".into())),
            Tap(ClearAttachment) => self.get_mut(room).draft.update(|d| d.attachment = None),
            Input(Paste, payload) => {
                let files = PastedFile::parse(&payload)?;
                // Keep only the name in this local example. An app can consume
                // the temporary URL here, before the next paste or unmount.
                self.get_mut(room)
                    .draft
                    .update(|d| d.attachment = files.into_iter().next().map(|file| file.name));
            }
            Tap(Send) if !self.current().draft.get().empty() => {
                let conv = self.get_mut(room);
                let text = conv.draft.update(|d| d.take_message());
                conv.history.update(|h| h.append(Some(text)));
            }
            Tap(ClearQuote) => self.get_mut(room).draft.update(|d| d.quote = None),
            Tap(Quote(id)) if self.current().history.get().index(id).is_some() => {
                self.get_mut(room).draft.update(|d| d.quote = Some(id));
            }
            Tap(Discuss(id)) if self.current().history.get().index(id).is_some() => {
                self.thread.set(Some(id));
                self.saved.set(false);
                self.column.set(Column::Detail);
            }
            Tap(Bookmark(id)) if self.current().history.get().index(id).is_some() => {
                self.get_mut(room).bookmarks.update(|saved| {
                    if !saved.remove(&id) {
                        saved.insert(id);
                    }
                })
            }
            Tap(Remove(id)) => {
                let conv = self.get_mut(room);
                conv.history.update(|h| {
                    if let Some(index) = h.index(id) {
                        h.ids.remove(index);
                    }
                    h.sent.remove(&id);
                });
                if conv.reactions.get().contains_key(&id) {
                    conv.reactions.update(|items| items.remove(&id));
                }
                if conv.bookmarks.get().contains(&id) {
                    conv.bookmarks.update(|saved| saved.remove(&id));
                }
                if conv.draft.get().quote == Some(id) {
                    conv.draft.update(|d| d.quote = None);
                }
                if *self.thread.get() == Some(id) {
                    self.thread.set(None);
                }
            }
            Tap(React(id, reaction)) if self.current().history.get().index(id).is_some() => {
                self.get_mut(room).reactions.update(|items| {
                    if items.insert(id, reaction) == Some(reaction) {
                        items.remove(&id);
                    }
                })
            }
            _ => {}
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        self.scene("Мой проект")
    }
}
sloy::app!(Model);
