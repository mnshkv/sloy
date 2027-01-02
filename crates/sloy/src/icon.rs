use serde::Serialize;

wire_enum! {
    /// Built-in, scalable, monochrome glyphs for actions and destinations.
    #[derive(Debug, Clone, Copy, Eq, PartialEq)]
    pub enum Icon {
        Home,
        Person,
        Camera,
        Photo,
        Palette,
        Settings,
        Calendar,
        Bookmark,
        Star,
        Heart,
        Refresh,
        Plus,
        Filter,
        Clock,
        Back,
        Sidebar,
        Folder,
        FolderPlus,
        Compose,
        Share,
        Checklist,
        Attach,
        Draw,
        Document,
        Pin,
        Unpin,
        Trash,
        Sort,
        Table,
        Format,
        Undo,
        Redo,
        Search,
        Done,
        Tag,
        Copy,
        Restore,
        Move,
        List,
        Send,
        Close,
    }
}

/// Arbitrary text remains a valid decorative glyph. It is never parsed as markup.
#[derive(Debug, Clone, Eq, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Symbol {
    Text(String),
    Icon { icon: Icon },
    Asset { asset: String },
}
impl Symbol {
    /// A monochrome local asset registered by the host under this name.
    /// Its current color comes from the enclosing control, including states.
    pub fn asset(key: impl Into<String>) -> Self {
        Self::Asset { asset: key.into() }
    }
}
impl From<Icon> for Symbol {
    fn from(icon: Icon) -> Self {
        Self::Icon { icon }
    }
}
impl From<String> for Symbol {
    fn from(text: String) -> Self {
        Self::Text(text)
    }
}
impl From<&str> for Symbol {
    fn from(text: &str) -> Self {
        Self::Text(text.into())
    }
}
impl From<&String> for Symbol {
    fn from(text: &String) -> Self {
        Self::Text(text.clone())
    }
}

impl crate::wire_out::Wire for Symbol {
    fn write_wire(&self, w: &mut crate::wire_out::Writer<'_>) {
        use crate::wire_out::k;
        match self {
            Self::Text(text) => w.str_val(text),
            Self::Icon { icon } => {
                w.byte(b'{');
                w.field_val(k!("icon"), icon);
                w.byte(b'}');
            }
            Self::Asset { asset } => {
                w.byte(b'{');
                w.field_str(k!("asset"), asset);
                w.byte(b'}');
            }
        }
    }
}
