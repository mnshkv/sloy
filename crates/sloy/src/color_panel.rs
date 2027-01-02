use crate::View;
use serde::Serialize;

/// A color well that opens an in-app color panel. The RGB binding uses
/// `Input(on, "#rrggbb")`, just like `View::color_well`. Optionally bind
/// opacity separately so that editing either value preserves the other.
///
/// ```
/// use sloy::prelude::*;
/// let paint: View<_> = ColorPanel::new("Colors", 0xaf52de, "tint")
///     .opacity("Opacity", 100, "alpha")
///     .swatches([0x34c759, 0x0088ff])
///     .save_action("Save color", "save")
///     .into();
/// ```
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColorPanel<M> {
    pub(crate) label: String,
    pub(crate) value: u32,
    pub(crate) on: M,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) opacity: Option<(String, u8, M)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    swatches: Option<Vec<u32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) save: Option<(String, M)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    modes: Option<[String; 3]>,
}

impl<M> ColorPanel<M> {
    /// Bind a 24-bit sRGB value. The label names both the well and its panel.
    pub fn new(label: impl Into<String>, value: u32, on: M) -> Self {
        Self {
            label: label.into(),
            value: value & 0xffffff,
            on,
            opacity: None,
            swatches: None,
            save: None,
            modes: None,
        }
    }

    /// A second binding, `Input(on, "0")` through `Input(on, "100")` in percent.
    pub fn opacity(mut self, label: impl Into<String>, percent: u8, on: M) -> Self {
        self.opacity = Some((label.into(), percent.min(100), on));
        self
    }

    /// Replace the suggested colors. Up to nine swatches fit next to Add.
    pub fn swatches(mut self, colors: impl IntoIterator<Item = u32>) -> Self {
        self.swatches = Some(colors.into_iter().take(9).map(|c| c & 0xffffff).collect());
        self
    }

    /// Deliver `Action(on)` when Add is pressed. Return the updated swatches
    /// from the model to persist them in your app. Without a handler, new
    /// colors stay local to this mounted well.
    pub fn save_action(mut self, label: impl Into<String>, on: M) -> Self {
        self.save = Some((label.into(), on));
        self
    }

    /// Localize the three editing modes without changing their identities.
    pub fn mode_labels(
        mut self,
        grid: impl Into<String>,
        spectrum: impl Into<String>,
        sliders: impl Into<String>,
    ) -> Self {
        self.modes = Some([grid.into(), spectrum.into(), sliders.into()]);
        self
    }

    pub(crate) fn map<N>(self, f: &mut impl FnMut(M) -> N) -> ColorPanel<N> {
        ColorPanel {
            label: self.label,
            value: self.value,
            on: f(self.on),
            opacity: self.opacity.map(|(label, value, on)| (label, value, f(on))),
            swatches: self.swatches,
            save: self.save.map(|(label, on)| (label, f(on))),
            modes: self.modes,
        }
    }
}

impl<M> From<ColorPanel<M>> for View<M> {
    fn from(value: ColorPanel<M>) -> Self {
        Self::ColorPanel(Box::new(value))
    }
}

use crate::wire_out::{Wire, Writer, k};

impl<M: serde::Serialize> Wire for ColorPanel<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> ColorPanel<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>) {
        w.field_str(k!("label"), &self.label);
        w.field_u64(k!("value"), u64::from(self.value));
        w.field_serde(k!("on"), &self.on);
        if let Some((label, opacity, action)) = &self.opacity {
            w.key(k!("opacity"));
            w.byte(b'[');
            w.str_val(label);
            w.sep();
            w.u64_val(u64::from(*opacity));
            w.sep();
            w.serde_val(action);
            w.byte(b']');
        }
        w.field_opt_val(k!("swatches"), self.swatches.as_ref());
        w.field_opt_str_action(k!("save"), &self.save);
        w.field_opt_val(k!("modes"), self.modes.as_ref());
    }
}

#[cfg(test)]
mod tests {
    use crate::prelude::*;
    use crate::testing::TestApp;

    #[test]
    fn panel_bounds_and_actions_survive_mapping() {
        let panel: View<_> = ColorPanel::new("Tint", 0xf0123456, 1)
            .opacity("Opacity", 250, 2)
            .swatches([0xabffffff; 100])
            .mode_labels("Palette", "Wheel", "RGB")
            .save_action("Add", 3)
            .into();
        let json = serde_json::to_value(panel.map(|x| x + 10)).unwrap();
        assert_eq!(json["kind"], "colorPanel");
        assert_eq!(json["value"], 0x123456);
        assert_eq!(json["on"], 11);
        assert_eq!(json["opacity"], serde_json::json!(["Opacity", 100, 12]));
        assert_eq!(json["swatches"].as_array().unwrap().len(), 9);
        assert_eq!(json["swatches"][8], 0xffffff);
        assert_eq!(json["modes"][2], "RGB");
        assert_eq!(json["save"], serde_json::json!(["Add", 13]));
    }

    #[test]
    fn color_percentage_and_add_have_independent_test_bindings() -> AppResult {
        #[derive(Default)]
        struct Paint(Vec<UiEvent<String>>);
        impl Application for Paint {
            type Action = String;
            type Record = ();
            fn view(&self) -> Scene<String> {
                let panel: View<_> = ColorPanel::new("Colors", 0x0000ff, "tint")
                    .opacity("Opacity", 64, "alpha")
                    .save_action("Add", "save")
                    .into();
                Page::new("Paint", panel.test_id("ink"))
                    .map(String::from)
                    .into()
            }
            fn update(&mut self, event: UiEvent<String>, _: &mut Context<Self>) -> AppResult {
                self.0.push(event);
                Ok(())
            }
        }
        let mut app = TestApp::<Paint>::start()?;
        app.set_color("Colors", 0xff)?;
        app.set_color("Colors", 0x0088ff)?;
        assert!(app.set_slider("Opacity", 101).is_err());
        app.set_slider("Opacity", 32)?;
        app.tap("Add")?;
        assert_eq!(app.model().0.len(), 3);
        assert!(matches!(&app.model().0[0],UiEvent::Input(k,s) if k=="tint" && s=="#0088ff"));
        assert!(matches!(&app.model().0[1],UiEvent::Input(k,s) if k=="alpha" && s=="32"));
        assert!(matches!(&app.model().0[2],UiEvent::Action(k) if k=="save"));
        Ok(())
    }
}
