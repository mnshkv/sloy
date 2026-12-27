//! Normalize visible metadata once, then reuse one substring matcher per
//! query. Keep these derived keys out of snapshots and indexedDB records.
use memchr::memmem::Finder;

/// Lowercase text for searching and stable, locale-independent sorting.
/// Rebuild when the corresponding title or description changes.
#[derive(Default, Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct SearchKey(Box<str>);
impl SearchKey {
    pub fn new(value: &str) -> Self {
        Self(value.to_lowercase().into_boxed_str())
    }
}

/// Match a case-insensitive literal substring. Whitespace at the ends of
/// the query is ignored. An empty query accepts all keys.
pub struct TextQuery(Finder<'static>);
impl TextQuery {
    pub fn new(input: &str) -> Self {
        Self(Finder::new(input.trim().to_lowercase().as_bytes()).into_owned())
    }
    pub fn matches(&self, key: &SearchKey) -> bool {
        self.0.find(key.0.as_bytes()).is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compares_only_whole_substrings_with_unicode_lowercase() {
        let key = SearchKey::new("Ёжики 🦔 и еда");
        assert!(TextQuery::new(" ёЖИКИ 🦔 ").matches(&key));
        assert!(TextQuery::new(" ").matches(&key));
        assert!(!TextQuery::new("ежики").matches(&key));
        assert_eq!(SearchKey::new("А"), SearchKey::new("а"));
    }
}
