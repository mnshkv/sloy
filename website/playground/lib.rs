//! A small Sloy application. The host sends a tree of supported constructors,
//! never JavaScript, HTML, or executable Rust. Subsequent edits are UiEvents.
use serde::{Deserialize, Serialize};
use sloy::{App, ButtonStyle, UiEvent, View};

#[derive(Deserialize, Serialize, Clone, Copy)]
pub enum Action {
    Increment,
    Decrement,
    Reset,
    Set,
    Check(usize),
}

struct Model {
    count: i32,
    checks: [bool; 8],
}

impl Default for Model {
    fn default() -> Self {
        Self {
            count: 3,
            checks: [true, false, false, false, false, false, false, false],
        }
    }
}

impl Model {
    fn handle(&mut self, event: UiEvent<Action>) -> Result<(), String> {
        match event {
            UiEvent::Action(Action::Increment) => self.count = (self.count + 1).min(9999),
            UiEvent::Action(Action::Decrement) => self.count = (self.count - 1).max(0),
            UiEvent::Action(Action::Reset) => {
                self.count = 0;
                self.checks.fill(false);
            }
            UiEvent::Toggle(Action::Check(index), value) => {
                *self.checks.get_mut(index).ok_or("Нет такого пункта")? = value;
            }
            UiEvent::Input(Action::Set, value) => {
                self.count = value
                    .parse::<i32>()
                    .map_err(|_| "Ожидалось число")?
                    .clamp(0, 9999);
            }
            _ => return Err("Неизвестное действие".into()),
        }
        Ok(())
    }
}

#[derive(Deserialize)]
pub enum Text {
    Literal(String),
    Format(String),
}

#[derive(Deserialize)]
pub enum Number {
    Count,
    Done,
    Value(u32),
}

#[derive(Deserialize)]
pub enum Style {
    Plain,
    Prominent,
    Tinted,
    Bordered,
    Destructive,
}

#[derive(Deserialize)]
pub enum Expression {
    Column(Vec<Self>),
    Row(Vec<Self>),
    List(Vec<Self>),
    Section(Text, Vec<Self>),
    Heading(Text),
    Text(Text),
    Labeled(Text, Text),
    Button(Text, Action, Option<Style>),
    Toggle(Text, usize),
    Switch(Text, usize),
    Progress(Text, Number, u32),
    Stepper(Text, i32, i32),
    Slider(Text, i32, i32),
}

impl Model {
    fn done(&self) -> u32 {
        self.checks.iter().filter(|&&checked| checked).count() as u32
    }

    fn text(&self, text: &Text) -> String {
        match text {
            Text::Literal(text) => text.clone(),
            Text::Format(text) => text
                .replace("{count}", &self.count.to_string())
                .replace("{done}", &self.done().to_string()),
        }
    }

    fn view(&self, node: &Expression) -> View<Action> {
        use Expression::*;
        let render = |node| self.view(node);
        match node {
            Column(items) => View::column(items.iter().map(render)),
            Row(items) => View::row(items.iter().map(render)),
            List(items) => View::list(items.iter().map(render)),
            Section(label, items) => View::section(self.text(label), items.iter().map(render)),
            Heading(title) => View::heading(self.text(title)),
            Text(content) => View::text(self.text(content)),
            Labeled(label, value) => View::labeled(self.text(label), self.text(value)),
            Button(title, action, style) => {
                let button = View::button(self.text(title), *action);
                let Some(style) = style else {
                    return button;
                };
                button.button_style(match style {
                    Style::Plain => ButtonStyle::Plain,
                    Style::Prominent => ButtonStyle::Prominent,
                    Style::Tinted => ButtonStyle::Tinted,
                    Style::Bordered => ButtonStyle::Bordered,
                    Style::Destructive => ButtonStyle::Destructive,
                })
            }
            Toggle(label, index) | Switch(label, index) => {
                let checked = self.checks.get(*index).copied().unwrap_or(false);
                let action = Action::Check(*index);
                if matches!(node, Switch(..)) {
                    View::switch(self.text(label), checked, action)
                } else {
                    View::toggle(self.text(label), checked, action)
                }
            }
            Progress(label, number, total) => {
                let value = match number {
                    Number::Count => self.count as u32,
                    Number::Done => self.done(),
                    Number::Value(value) => *value,
                };
                View::progress(self.text(label), value, *total)
            }
            Stepper(label, min, max) => {
                View::stepper(self.text(label), self.count, *min..=*max, Action::Set)
            }
            Slider(label, min, max) => {
                View::slider(self.text(label), self.count, *min..=*max, Action::Set)
            }
        }
    }
}

#[derive(Default)]
pub struct Playground {
    model: Model,
    root: Option<Expression>,
}

#[derive(Deserialize)]
pub enum Message {
    Run(Expression),
    Event(UiEvent<Action>),
}

impl App for Playground {
    type Message = Message;
    type Frame = View<Action>;
    fn update(&mut self, message: Message) -> Result<Self::Frame, String> {
        match message {
            Message::Run(root) => {
                self.model = Model::default();
                self.root = Some(root);
            }
            Message::Event(event) => self.model.handle(event)?,
        }
        Ok(self.model.view(self.root.as_ref().ok_or("Нет выражения")?))
    }
}

sloy::export!(Playground);
