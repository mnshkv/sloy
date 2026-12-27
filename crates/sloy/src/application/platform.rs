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
