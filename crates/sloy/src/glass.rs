//! Optical material behind live content. All sampling and animation belong
//! to the optional host. Changing the material never changes the child's key.
use crate::{ColorRole, ControlSize, View};
use serde::Serialize;

/// A translucent surface with optional refraction and a pressure highlight.
/// The CSS fallback follows the same shape and system contrast preferences.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Glass {
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    clear: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    prominent: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<ControlSize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    active: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tint: Option<ColorRole>,
    #[serde(skip_serializing_if = "Option::is_none")]
    radius: Option<u16>,
    refraction: u8,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    interactive: bool,
}

impl Default for Glass {
    fn default() -> Self {
        Self::regular()
    }
}

impl Glass {
    /// A light or dark backing for labels and controls.
    pub fn regular() -> Self {
        Self {
            clear: false,
            prominent: false,
            size: None,
            active: None,
            tint: None,
            radius: None,
            refraction: 70,
            interactive: false,
        }
    }
    /// A thinner material for imagery. Check foreground contrast on the
    /// intended background, or choose regular for unpredictable content.
    pub fn clear() -> Self {
        Self {
            clear: true,
            ..Self::regular()
        }
    }
    /// Regular glass over an accent backing. Use tint(ColorRole::Danger)
    /// for destructive actions. The backing sits below the interactive
    /// light, leaving the original control in charge of input and focus.
    pub fn prominent() -> Self {
        Self {
            prominent: true,
            ..Self::regular()
        }
    }
    /// Choose a regular material independently of the content's hit target.
    /// Small is the control material. Medium and Large share the panel
    /// optics in iOS 27. Clear has its own optics at every size.
    pub fn size(mut self, size: ControlSize) -> Self {
        self.size = Some(size);
        self
    }
    /// Suspend the optics and keep a neutral backing. This is a material
    /// state, independent of whether a button accepts input.
    pub fn active(mut self, active: bool) -> Self {
        self.active = (!active).then_some(false);
        self
    }
    /// Use a role from the active theme, including any local overrides.
    pub fn tint(mut self, role: ColorRole) -> Self {
        self.tint = Some(role);
        self
    }
    /// Corner radius in CSS pixels. Without an explicit radius, the host
    /// chooses the active theme's shape for this control or surface.
    pub fn radius(mut self, px: u16) -> Self {
        self.radius = Some(px);
        self
    }
    /// Fully round the shorter dimension, including circular buttons.
    pub fn capsule(self) -> Self {
        self.radius(u16::MAX)
    }
    /// Strength of the optical distortion, from 0 to 100.
    pub fn refraction(mut self, percent: u8) -> Self {
        self.refraction = percent.min(100);
        self
    }
    /// Follow local touches and pointer motion without intercepting input.
    pub fn interactive(mut self, enabled: bool) -> Self {
        self.interactive = enabled;
        self
    }
}

impl<M> View<M> {
    /// Put glass behind this view. Pass None to keep the same control and
    /// focus while switching off the material. Use the full UI profile.
    ///
    /// ```
    /// use sloy::prelude::*;
    /// let send = View::icon_button("Send", Icon::Send, 1)
    ///     .glass_effect(Glass::regular().interactive(true).capsule());
    /// let card = View::mesh_gradient(180, [0x291a63, 0x0088ff, 0xf45a97, 0xffc07a], false)
    ///     .overlay(Anchor::Center, send).fill_width();
    /// ```
    pub fn glass_effect(self, material: impl Into<Option<Glass>>) -> Self {
        self.wrap_layout(|body| Self::Glass {
            material: material.into(),
            body: Box::new(body),
        })
    }
}

use crate::wire_out::{Wire, Writer, k};

impl Wire for Glass {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_true(k!("clear"), self.clear);
        w.field_true(k!("prominent"), self.prominent);
        w.field_opt_val(k!("size"), self.size.as_ref());
        w.field_opt_bool(k!("active"), &self.active);
        w.field_opt_val(k!("tint"), self.tint.as_ref());
        w.field_opt_u16(k!("radius"), &self.radius);
        w.field_u64(k!("refraction"), u64::from(self.refraction));
        w.field_true(k!("interactive"), self.interactive);
        w.byte(b'}');
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::GrowingEditor;
    use serde_json::json;

    #[test]
    fn a_dormant_material_keeps_the_control_and_can_resume_its_own_tint() {
        let film = Glass::prominent().size(ControlSize::Small).active(false);
        assert_eq!(
            serde_json::to_value(film).unwrap(),
            json!({
                "size":"small", "prominent":true, "active":false, "refraction":70
            })
        );
        assert_eq!(
            film.active(true),
            Glass::prominent().size(ControlSize::Small)
        );
        let wire = serde_json::to_value(View::button("OK", 1).glass_effect(film)).unwrap();
        assert_eq!(wire["body"]["on"], 1);
        assert!(wire["body"].get("disabled").is_none());
    }

    #[test]
    fn glass_keeps_action_mapping_keys_and_child_bindings() {
        let input: View<_> = GrowingEditor::new("Send", "Hello", 1).into();
        let control = input
            .key("input")
            .glass_effect(
                Glass::clear()
                    .capsule()
                    .tint(ColorRole::Accent)
                    .refraction(255)
                    .interactive(true),
            )
            .on_submit(2)
            .map(|i| i + 10);
        let wire = serde_json::to_value(control).unwrap();
        assert_eq!(wire["key"], "input");
        assert_eq!(wire["body"]["kind"], "glass");
        assert_eq!(
            wire["body"]["material"],
            json!({
                "clear": true, "tint": "accent", "radius": 65535, "refraction": 100, "interactive": true
            })
        );
        assert_eq!(wire["body"]["body"]["on"], 11);
        assert_eq!(wire["body"]["body"]["submit"], 12);
        let plain = View::<()>::text("Text").glass_effect(None);
        let wire = serde_json::to_value(plain).unwrap();
        assert_eq!(wire["kind"], "glass");
        assert!(wire.get("material").is_none());
        assert_eq!(
            serde_json::to_value(Glass::default()).unwrap(),
            json!({"refraction":70})
        );
        assert_eq!(
            serde_json::to_value(Glass::clear()).unwrap(),
            json!({"clear":true, "refraction":70})
        );
        assert_eq!(
            serde_json::to_value(Glass::prominent().tint(ColorRole::Danger)).unwrap(),
            json!({"prominent":true, "tint":"danger", "refraction":70})
        );
    }
}
