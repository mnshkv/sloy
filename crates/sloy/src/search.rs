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
/// matches. Edits can reuse shorter prefixes with fewer than one additional
/// index per source row in total. A new source revision drops all prefixes.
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
    // Byte lengths refer to UTF-8 boundaries in the current query. Only
    // indices are saved, never labels or copies of earlier search strings.
    prefixes: Vec<(usize, Vec<usize>)>,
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
        if !same || query.is_empty() {
            self.prefixes.clear();
        }
        if query.is_empty() {
            self.matches.clear();
        } else {
            let mut find = matcher(&query);
            let mut matches = |item: &T| find(label(item));
            // Pop back to the longest known prefix shared by both queries.
            let mut prefix_len = if same { self.query.len() } else { 0 };
            while !query
                .as_bytes()
                .starts_with(&self.query.as_bytes()[..prefix_len])
            {
                let Some((prefix, rows)) = self.prefixes.pop() else {
                    prefix_len = 0;
                    break;
                };
                prefix_len = prefix;
                self.matches = rows;
            }
            if prefix_len == 0 {
                self.matches.clear();
                self.matches.extend(
                    source
                        .iter()
                        .enumerate()
                        .filter_map(|(index, item)| matches(item).then_some(index)),
                );
            } else if query.len() != prefix_len {
                // Geometric spacing bounds every saved list combined by
                // n/2 + n/4 + ... < n, even for very long, common prefixes.
                let previous = self
                    .prefixes
                    .last()
                    .map_or(source.len(), |(_, rows)| rows.len());
                if !self.matches.is_empty() && self.matches.len() <= previous / 2 {
                    self.prefixes.push((prefix_len, self.matches.clone()));
                }
                self.matches.retain(|&index| matches(&source[index]));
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

// Two overlapping words cover a short label without padding, unaligned
// pointer reads or a byte-by-byte tail. Keep the standard search for other
// lengths, including long strings with platform-specific vector paths.
fn contains_byte(value: &[u8], needle: u8) -> bool {
    if !(8..=16).contains(&value.len()) {
        return value.contains(&needle);
    }
    let repeated = u64::from_ne_bytes([needle; 8]);
    let matches = |block: &[u8; 8]| {
        // XOR turns a match into a zero byte. Subtracting one sets its
        // high bit. A borrow into an adjacent byte already implies a match.
        let x = u64::from_ne_bytes(*block) ^ repeated;
        x.wrapping_sub(0x0101_0101_0101_0101) & !x & 0x8080_8080_8080_8080 != 0
    };
    matches(value.first_chunk().unwrap()) | matches(value.last_chunk().unwrap())
}

// Whole UTF-8 queries can only match on character boundaries. For larger
// inputs, build one two-way searcher on first use. Keep it together with
// its original needle so the two cannot diverge during an update.
fn matcher(query: &str) -> impl FnMut(&str) -> bool + '_ {
    let bytes = query.as_bytes();
    let mut finder = None;
    move |label| {
        let value = label.as_bytes();
        match bytes {
            [] => true,
            [ch] => contains_byte(value, *ch),
            [_, _] if value.len() <= 128 => value.windows(2).any(|s| s == bytes),
            [_, _, _] if value.len() <= 128 => value.windows(3).any(|s| s == bytes),
            [_, _, _, _] if value.len() <= 128 => value.windows(4).any(|s| s == bytes),
            [first, tail @ ..] if bytes.len() <= 8 && value.len() <= 128 => value
                .windows(bytes.len())
                .any(|s| s[0] == *first && &s[1..] == tail),
            _ if value.len() < bytes.len() => false,
            _ => finder
                .get_or_insert_with(|| memchr::arch::all::twoway::Finder::new(bytes))
                .find(value, bytes)
                .is_some(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn short_byte_search_matches_slices_at_every_position_and_size_boundary() {
        for size in 0..=24 {
            for needle in 0..=u8::MAX {
                let mut label: Vec<_> = (0..size)
                    .map(|i| needle.wrapping_add([1, 127, 128, 255][i % 4]))
                    .collect();
                assert!(!contains_byte(&label, needle));
                for i in 0..size {
                    let saved = label[i];
                    label[i] = needle;
                    assert!(
                        contains_byte(&label, needle),
                        "length {size}, offset {i}, byte {needle}"
                    );
                    label[i] = saved;
                }
            }
        }
    }

    #[test]
    fn narrowing_and_backspace_reuse_matches_until_the_source_changes() {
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
        assert_eq!(calls.replace(0), 0);
        assert_eq!(filter.len(), 2);
        assert!(update(&mut filter, &labels, 0, "ber"));
        assert_eq!(calls.replace(0), 2);
        labels[3] = "beret";
        assert!(update(&mut filter, &labels, 1, "ber"));
        assert_eq!(calls.replace(0), 4);
        assert_eq!(filter.position(3), Some(1));
        assert!(update(&mut filter, &labels, 1, "be"));
        assert_eq!(calls.replace(0), 4);
        assert_eq!(filter.position(3), Some(2));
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
    fn prefix_history_is_bounded_and_preserves_positions_across_edits() {
        let labels: Vec<_> = (0..1024).map(|i| format!("猫{i:010b}")).collect();
        let mut filter = LiteralFilter::new(labels.len());
        let mut query = String::from("猫");
        let mut edits = vec![query.clone()];
        for _ in 0..32 {
            query.push('0');
            edits.push(query.clone());
        }
        edits.extend(
            [
                "猫0000001",
                "猫000",
                "猫00",
                "猫01",
                "猫",
                "猫1",
                "猫11",
                "猫10",
                "猫101",
                "猫0",
                "猫00",
                "",
                "猫0",
                "🐾",
                "",
            ]
            .map(String::from),
        );
        for text in edits {
            filter.update(&labels, 0, &text, String::as_str);
            let expected: Vec<_> = labels
                .iter()
                .enumerate()
                .filter_map(|(i, label)| label.contains(&text).then_some(i))
                .collect();
            assert_eq!(filter.query(), text);
            assert_eq!(filter.len(), expected.len());
            for (position, &index) in expected.iter().enumerate() {
                assert_eq!(filter.position(index), Some(position));
                assert_eq!(filter.source_index(position), Some(index));
            }
            let mut saved = 0;
            let mut previous = labels.len();
            for (len, rows) in &filter.prefixes {
                assert!(text.is_char_boundary(*len));
                assert!(*len < text.len());
                assert!(rows.len() <= previous / 2);
                saved += rows.len();
                previous = rows.len();
            }
            assert!(saved < labels.len());
            if text.is_empty() {
                assert!(filter.prefixes.is_empty());
            }
        }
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
        assert!(matcher("cab")(&"abc".repeat(50)));
    }

    #[test]
    fn reuses_a_literal_across_short_and_long_unicode_labels() {
        let periodic = "ab".repeat(96);
        let text = format!("{periodic}🎧 café {periodic}b");
        for query in [
            "ab",
            "🎧",
            "🎧 café",
            "é",
            "é ",
            "ababababab",
            "ababababb",
            &periodic,
            &text,
        ] {
            let mut find = matcher(query);
            for value in ["", "é", &text, "🎧 café", &periodic, "x", &text] {
                assert_eq!(find(value), value.contains(query), "{query:?} in {value:?}");
            }
        }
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
