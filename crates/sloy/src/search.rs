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

/// Case-sensitive, literal search over a collection in source order. Only
/// matching indices are stored. Appending to a query narrows the previous
/// matches. Shortening it or changing the source searches the full collection.
///
/// ```
/// use sloy::LiteralFilter;
/// let names = ["Ocean", "Oasis", "Hill"];
/// let mut visible = LiteralFilter::new(names.len());
/// visible.update(&names, 1, "O", |name| *name);
/// assert_eq!(visible.len(), 2);
/// visible.update(&names, 1, "Oa", |name| *name);
/// assert_eq!(visible.source_index(0), Some(1));
/// assert_eq!(visible.position(0), None);
/// ```
#[derive(Default)]
pub struct LiteralFilter {
    count: usize,
    revision: u64,
    query: String,
    matches: Vec<usize>,
}

impl LiteralFilter {
    /// Initially every record is visible, without allocating an index.
    pub fn new(count: usize) -> Self {
        Self {
            count,
            ..Self::default()
        }
    }

    /// Change `revision` when records, their order or the label function change.
    /// Returns true if the data or query changed.
    pub fn update<T>(
        &mut self,
        source: &[T],
        revision: u64,
        query: impl Into<String>,
        label: impl Fn(&T) -> &str,
    ) -> bool {
        let query = query.into();
        let same = self.count == source.len() && self.revision == revision;
        if same && self.query == query {
            return false;
        }
        if query.is_empty() {
            self.matches.clear();
        } else {
            let matches = |item: &T| contains(label(item), &query);
            if same && !self.query.is_empty() && query.starts_with(&self.query) {
                self.matches.retain(|&index| matches(&source[index]));
            } else {
                self.matches.clear();
                self.matches.extend(
                    source
                        .iter()
                        .enumerate()
                        .filter_map(|(index, item)| matches(item).then_some(index)),
                );
            }
        }
        self.revision = revision;
        self.query = query;
        self.count = source.len();
        true
    }

    pub fn query(&self) -> &str {
        &self.query
    }

    pub fn len(&self) -> usize {
        if self.query.is_empty() {
            self.count
        } else {
            self.matches.len()
        }
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Convert a visible row into the index in the original collection.
    pub fn source_index(&self, position: usize) -> Option<usize> {
        if self.query.is_empty() {
            (position < self.count).then_some(position)
        } else {
            self.matches.get(position).copied()
        }
    }

    /// Find the visible position of a source record, e.g. for selection.
    pub fn position(&self, index: usize) -> Option<usize> {
        if self.query.is_empty() {
            (index < self.count).then_some(index)
        } else {
            self.matches.binary_search(&index).ok()
        }
    }
}

// Avoid repeating substring searcher setup for short labels. A match of
// complete UTF-8 bytes is also a character-aligned substring. Keep the
// standard search algorithm for long needles and multi-line bodies.
fn contains(label: &str, query: &str) -> bool {
    let bytes = query.as_bytes();
    let value = label.as_bytes();
    match bytes {
        [] => true,
        [ch] => value.contains(ch),
        [first, tail @ ..] if bytes.len() <= 8 && value.len() <= 128 => value
            .windows(bytes.len())
            .any(|s| s[0] == *first && &s[1..] == tail),
        _ => label.contains(query),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn narrowing_reuses_matches_but_new_data_and_backspace_scan_all_labels() {
        let mut labels = ["beet", "berry", "apple", "peach"];
        let mut filter = LiteralFilter::new(labels.len());
        let calls = Cell::new(0);
        let update = |filter: &mut LiteralFilter, source: &[&str], revision, query: &str| {
            filter.update(source, revision, query, |item| {
                calls.set(calls.get() + 1);
                *item
            })
        };
        assert_eq!(filter.source_index(3), Some(3));
        assert_eq!(filter.position(4), None);
        assert!(update(&mut filter, &labels, 0, "be"));
        assert_eq!(calls.replace(0), 4);
        assert!(update(&mut filter, &labels, 0, "ber"));
        assert_eq!(calls.replace(0), 2);
        assert!(!update(&mut filter, &labels, 0, "ber"));
        assert_eq!(calls.get(), 0);
        assert_eq!(filter.source_index(0), Some(1));
        assert_eq!(filter.position(1), Some(0));
        assert_eq!(filter.position(3), None);
        assert!(update(&mut filter, &labels, 0, "be"));
        assert_eq!(calls.replace(0), 4);
        labels[3] = "beret";
        assert!(update(&mut filter, &labels, 1, "ber"));
        assert_eq!(calls.replace(0), 4);
        assert_eq!(filter.position(3), Some(1));
        assert!(update(&mut filter, &labels[..2], 1, "ber"));
        assert_eq!(filter.len(), 1);
        assert!(update(&mut filter, &labels, 1, " "));
        assert!(filter.is_empty());
        assert!(update(&mut filter, &labels, 1, ""));
        assert_eq!(filter.query(), "");
        assert_eq!(filter.len(), 4);
        assert_eq!(filter.source_index(4), None);
    }

    #[test]
    fn literal_filter_preserves_native_string_matching() {
        let labels = [
            "чай 🍵",
            "チョコ",
            "café",
            "Cafe\u{301}",
            "xaaaax",
            "Straße",
            "Лес",
            "",
            "☕",
        ];
        let mut filter = LiteralFilter::default();
        for q in [
            "ч",
            "ча",
            "чай",
            "чай ",
            "чай 🍵",
            "🍵",
            "チ",
            "fé",
            "Cafe",
            "Café",
            "e\u{301}",
            "a",
            "aaa",
            "aaaaa",
            "aa",
            "Straße",
            "stra",
            "☕",
            "Л",
            "лес",
            "",
            "0123456789",
        ] {
            filter.update(&labels, 0, q, |label| *label);
            let expected = labels
                .iter()
                .enumerate()
                .filter_map(|(index, label)| label.contains(q).then_some(index))
                .collect::<Vec<_>>();
            assert_eq!(filter.len(), expected.len());
            for (position, &index) in expected.iter().enumerate() {
                assert_eq!(filter.position(index), Some(position));
                assert_eq!(filter.source_index(position), Some(index));
            }
        }
        assert!(contains(&"abc".repeat(50), "cab"));
    }
    #[test]
    fn compares_only_whole_substrings_with_unicode_lowercase() {
        let key = SearchKey::new("Ёжики 🦔 и еда");
        assert!(TextQuery::new(" ёЖИКИ 🦔 ").matches(&key));
        assert!(TextQuery::new(" ").matches(&key));
        assert!(!TextQuery::new("ежики").matches(&key));
        assert_eq!(SearchKey::new("А"), SearchKey::new("а"));
    }
}
