//! Small, explicit requests for device capabilities. The host starts an
//! operation during the initiating event. It never emulates a user choice.
use super::{Application, Command, Completion, Context};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ShareContent {
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

impl ShareContent {
    pub fn new(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            title: None,
            url: None,
        }
    }
    pub fn title(mut self, title: impl Into<String>) -> Self {
        self.title = Some(title.into());
        self
    }
    /// HTTP(S) or relative to the app's base URL.
    pub fn url(mut self, url: impl Into<String>) -> Self {
        self.url = Some(url.into());
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PlatformRequest {
    Share(ShareContent),
    CopyText(String),
    SetBadge(u32),
    KeepScreenAwake,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PlatformError {
    Unavailable,
    Denied,
    Cancelled,
    InvalidData,
    Busy,
    Failed,
}

pub type PlatformResult = Result<(), PlatformError>;

impl<A: Application> Context<A> {
    fn platform(
        &mut self,
        key: impl Into<String>,
        request: PlatformRequest,
        action: impl FnOnce(PlatformResult) -> A::Action + 'static,
    ) {
        self.schedule(
            key.into(),
            |id| Command::Platform(id, request),
            move |result| match result {
                Completion::Platform(error) => Some(action(error.map_or(Ok(()), Err))),
                _ => None,
            },
        );
    }

    /// Ask the user to choose a share destination. Call from a tap, before
    /// any async work. Success does not guarantee delivery by the recipient.
    pub fn share(
        &mut self,
        key: impl Into<String>,
        content: ShareContent,
        action: impl FnOnce(PlatformResult) -> A::Action + 'static,
    ) {
        self.platform(key, PlatformRequest::Share(content), action);
    }

    /// Write plain text on a user action. The host never reads the clipboard.
    pub fn copy_text(
        &mut self,
        key: impl Into<String>,
        text: impl Into<String>,
        action: impl FnOnce(PlatformResult) -> A::Action + 'static,
    ) {
        self.platform(key, PlatformRequest::CopyText(text.into()), action);
    }

    /// Request that the screen stays on until cancelled or released by the
    /// system. The callback runs when the lock ends or the request fails,
    /// not when acquired. Cancel by key when leaving the relevant screen.
    pub fn keep_screen_awake(
        &mut self,
        key: impl Into<String>,
        ended: impl FnOnce(PlatformResult) -> A::Action + 'static,
    ) {
        self.platform(key, PlatformRequest::KeepScreenAwake, ended);
    }

    /// Request an app-icon count. Zero clears it. The system decides whether
    /// to display the badge. This command never asks for notification access.
    pub fn set_badge(
        &mut self,
        key: impl Into<String>,
        count: u32,
        action: impl FnOnce(PlatformResult) -> A::Action + 'static,
    ) {
        self.platform(key, PlatformRequest::SetBadge(count), action);
    }
}

/// Preferred source for the system image chooser. Web hosts may show
/// the normal picker even when a particular camera was requested.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PhotoSource {
    Library,
    RearCamera,
    FrontCamera,
}

impl crate::wire_out::Wire for ShareContent {
    fn write_wire(&self, w: &mut crate::wire_out::Writer<'_>) {
        use crate::wire_out::k;
        w.byte(b'{');
        w.field_str(k!("text"), &self.text);
        w.field_opt_str(k!("title"), &self.title);
        w.field_opt_str(k!("url"), &self.url);
        w.byte(b'}');
    }
}

impl crate::wire_out::Wire for PlatformRequest {
    fn write_wire(&self, w: &mut crate::wire_out::Writer<'_>) {
        match self {
            Self::Share(content) => {
                w.raw(b"{\"share\":");
                content.write_wire(w);
                w.byte(b'}');
            }
            Self::CopyText(text) => {
                w.raw(b"{\"copyText\":");
                w.str_val(text);
                w.byte(b'}');
            }
            Self::SetBadge(n) => {
                w.raw(b"{\"setBadge\":");
                w.u64_val(u64::from(*n));
                w.byte(b'}');
            }
            Self::KeepScreenAwake => w.raw(b"\"keepScreenAwake\""),
        }
    }
}

crate::wire_out::unit_enum_wire!(PhotoSource {
    Library => "library",
    RearCamera => "rearCamera",
    FrontCamera => "frontCamera",
});

/// A session-local preview. The URL belongs to one mounted application
/// and one key. Do not save it in a durable record or send it to a server.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct PickedPhoto {
    pub url: String,
    pub name: String,
    pub mime: String,
    pub size: u64,
    pub width: u32,
    pub height: u32,
}

pub type PhotoResult = Result<PickedPhoto, PlatformError>;

impl<A: Application> Context<A> {
    /// Open the system picker from a user action. The host owns the photo.
    /// A successful replacement retires this key's previous URL. Cancelling
    /// the picker or choosing an unreadable image leaves that preview intact.
    pub fn pick_photo(
        &mut self,
        key: impl Into<String>,
        source: PhotoSource,
        action: impl FnOnce(PhotoResult) -> A::Action + 'static,
    ) {
        let key = key.into();
        self.schedule(
            key.clone(),
            |id| Command::PickPhoto(id, key, source),
            move |result| match result {
                Completion::Photo(value) => Some(action(value)),
                _ => None,
            },
        );
    }

    /// Cancel the task and release the preview owned by this key.
    /// Remove it from the model in the same update.
    pub fn release_photo(&mut self, key: impl Into<String>) {
        let key = key.into();
        self.cancel(key.clone());
        self.commands.push(Command::ReleasePhoto(key));
    }
}
