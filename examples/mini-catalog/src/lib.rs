//! A network-backed Stack. Only a page window, its favorite groups and one
//! open product live in memory. The durable index is deliberately small.
use sloy::prelude::*;
use std::collections::{BTreeMap, BTreeSet};

mod feed;
mod screens;
mod storage;

use feed::{Batch, Feed, PageRequest};
use storage::{Cache, ReadStage, Record};

const LIMIT: usize = 50;
const MAX_ITEMS: usize = 10_000;
const SEARCH: &str = "search";
const DETAIL: &str = "detail";

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
struct Product {
    id: u32,
    title: String,
    price: u32,
}

impl Product {
    fn valid(&self) -> bool {
        (1..=MAX_ITEMS as u32).contains(&self.id)
            && self.price > 0
            && !self.title.trim().is_empty()
            && self.title.len() <= 256
            && !self.title.chars().any(char::is_control)
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub struct Detail {
    #[serde(flatten)]
    product: Product,
    description: String,
    image: String,
    revision: u32,
}

impl Detail {
    fn valid(&self, id: u32) -> bool {
        self.product.id == id
            && self.product.valid()
            && self.revision > 0
            && !self.description.trim().is_empty()
            && self.description.len() <= 8192
            && self.image == format!("/api/images/{id}.svg")
    }
}

struct Card {
    id: u32,
    stage: ReadStage,
    detail: Option<Detail>,
    loading: bool,
    failure: Option<HttpError>,
}

#[derive(Serialize, Deserialize)]
pub enum Action {
    Search,
    Submit,
    Clear,
    Window(u64),
    Open(u32),
    Back,
    Favorite(u32),
    Refresh,
    // Only pending effects may supply replies, not a UI event.
    #[serde(skip)]
    Page(PageRequest, Result<Batch, HttpError>),
    #[serde(skip)]
    Details(u64, u32, Result<Detail, HttpError>),
}

#[derive(Default)]
pub struct Model {
    feed: Feed,
    search: String,
    online: bool,
    route: u64,
    card: Option<Card>,
    cache: Cache,
    refresh_on_back: bool,
}

impl Model {
    fn request_detail(&mut self, cx: &mut Context<Self>) {
        let Some(card) = &mut self.card else { return };
        if !self.online || card.loading {
            return;
        }
        card.failure = None;
        card.loading = true;
        let id = card.id;
        let route = self.route;
        cx.request_json(
            DETAIL,
            Request::get(format!("/api/items/{id}")).timeout(Duration::from_secs(8)),
            move |response| Action::Details(route, id, response),
        );
    }

    fn receive_detail(
        &mut self,
        route: u64,
        id: u32,
        result: Result<Detail, HttpError>,
        cx: &mut Context<Self>,
    ) {
        let Some(card) = self
            .card
            .as_mut()
            .filter(|card| card.id == id && self.route == route && card.loading)
        else {
            cx.preserve_scene();
            return;
        };
        card.loading = false;
        match result {
            Ok(detail)
                if detail.valid(id)
                    && detail.revision >= self.feed.revision
                    && card
                        .detail
                        .as_ref()
                        .is_none_or(|old| old.revision <= detail.revision) =>
            {
                if self.feed.revision != detail.revision {
                    self.refresh_on_back = true;
                }
                if card.detail.as_ref() != Some(&detail) {
                    self.cache.save(&detail, cx);
                }
                card.detail = Some(detail);
                card.failure = None;
            }
            Ok(_) => card.failure = Some(HttpError::InvalidJson),
            Err(HttpError::Status(404)) => {
                self.refresh_on_back = true;
                self.cache.remove(id, cx);
                card.detail = None;
                card.failure = Some(HttpError::Status(404));
            }
            Err(error) => card.failure = Some(error),
        }
    }

    fn open(&mut self, id: u32, cx: &mut Context<Self>) {
        if !(1..=MAX_ITEMS as u32).contains(&id)
            || self.card.as_ref().is_some_and(|card| card.id == id)
        {
            cx.preserve_scene();
            return;
        }
        self.route += 1;
        self.card = Some(Card {
            id,
            stage: ReadStage::Favorites,
            detail: None,
            loading: false,
            failure: None,
        });
        self.request_detail(cx);
        self.read_next(cx);
    }

    fn back(&mut self, cx: &mut Context<Self>) {
        if self.card.take().is_none() {
            cx.preserve_scene();
            return;
        }
        self.route += 1;
        cx.cancel(DETAIL);
        if std::mem::take(&mut self.refresh_on_back) {
            self.feed.refresh(cx);
        }
        self.read_next(cx);
    }

    fn apply_search(&mut self, cx: &mut Context<Self>) {
        cx.cancel(SEARCH);
        let query = self.search.trim();
        if self.feed.query != query {
            self.feed.reset(query, cx);
            self.feed.refresh(cx);
        } else {
            self.feed.sync(cx);
        }
        self.read_next(cx);
    }
}

impl Application for Model {
    type Action = Action;
    type Record = Record;

    fn start(&mut self, rows: Records<Record>, cx: &mut Context<Self>) -> AppResult {
        self.online = cx.environment().online;
        self.restore(rows);
        self.feed.refresh(cx);
        self.read_next(cx);
        Ok(())
    }

    fn environment_changed(&mut self, previous: Environment, cx: &mut Context<Self>) -> AppResult {
        self.online = cx.environment().online;
        if self.online == previous.online {
            cx.preserve_scene();
        } else if self.online {
            if !cx.pending(SEARCH) {
                self.feed.refresh(cx);
            }
            self.request_detail(cx);
        } else {
            self.feed.cancel(cx);
            cx.cancel(DETAIL);
            if let Some(card) = &mut self.card {
                card.loading = false;
            }
        }
        Ok(())
    }

    fn update(&mut self, event: UiEvent<Action>, cx: &mut Context<Self>) -> AppResult {
        use Action::*;
        use UiEvent::{Action as Tap, Input};
        match event {
            Input(Search, text) => {
                self.search = text;
                self.feed.cancel(cx);
                cx.after(SEARCH, Duration::from_millis(180), Submit);
                cx.preserve_scene();
            }
            Tap(Clear) => {
                self.search.clear();
                self.apply_search(cx);
            }
            Tap(Submit) => self.apply_search(cx),
            Input(Window(generation), payload) if generation == self.feed.generation => {
                self.feed.set_window(&payload)?;
                if !cx.pending(SEARCH) {
                    self.feed.sync(cx);
                }
                self.read_next(cx);
            }
            Tap(Page(request, result)) => {
                self.feed.receive(request, result, cx);
                self.read_next(cx);
            }
            Tap(Open(id)) => self.open(id, cx),
            Tap(Back) => self.back(cx),
            Tap(Favorite(id)) => self.toggle(id, cx),
            Tap(Details(route, id, result)) => self.receive_detail(route, id, result, cx),
            Tap(Refresh) if self.card.is_some() => self.request_detail(cx),
            Tap(Refresh) => {
                if cx.pending(SEARCH) {
                    self.apply_search(cx);
                } else {
                    self.feed.refresh(cx);
                }
            }
            _ => cx.preserve_scene(),
        }
        Ok(())
    }

    fn loaded(
        &mut self,
        collection: String,
        rows: Records<Record>,
        cx: &mut Context<Self>,
    ) -> AppResult {
        self.receive_records(collection, rows, cx);
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        self.view_with(&Retained::default())
    }

    fn view_with(&self, retained: &Retained) -> Scene<Action> {
        screens::view(self, retained)
    }
}

sloy::app!(Model);

#[cfg(test)]
mod tests;
