//! Read-only view revisions live for one request. The host sends them in
//! traversal order, often a single ascending or descending run of names.
use serde::{
    Deserialize, Deserializer,
    de::{MapAccess, Visitor},
};
use std::{borrow::Cow, cmp::Ordering, fmt};

#[derive(Deserialize)]
struct Token<'a>(#[serde(borrow)] Cow<'a, str>);

// Borrow unescaped tokens while parsing, then retain one allocation per
// name/version pair. Names and revisions may contain any Unicode or delimiter.
struct Entry {
    data: Box<str>,
    boundary: usize,
}

impl Entry {
    fn new(key: &str, version: &str) -> Self {
        let mut data = String::with_capacity(key.len() + version.len());
        data.push_str(key);
        data.push_str(version);
        Self {
            data: data.into_boxed_str(),
            boundary: key.len(),
        }
    }

    fn parts(&self) -> (&str, &str) {
        // The byte offset is always the original key's UTF-8 length.
        self.data.split_at_checked(self.boundary).unwrap()
    }
}

pub(crate) struct ViewVersions(Vec<Entry>);

impl ViewVersions {
    pub(crate) fn from_sorted<'a>(versions: impl Iterator<Item = (&'a str, &'a str)>) -> Self {
        Self(
            versions
                .map(|(name, token)| Entry::new(name, token))
                .collect(),
        )
    }

    pub(crate) fn get(&self, name: &str) -> Option<&str> {
        let i = self.0.partition_point(|row| row.parts().0 < name);
        let (key, version) = self.0.get(i)?.parts();
        (key == name).then_some(version)
    }

    #[cfg(test)]
    pub(crate) fn clear(&mut self) {
        self.0.clear();
    }
}

// Each input is sorted and unique. When both contain the same key, the
// later run wins, matching the duplicate-key semantics of serde's BTreeMap.
fn merge(earlier: Vec<Entry>, later: Vec<Entry>) -> Vec<Entry> {
    let mut left = earlier.into_iter();
    let mut right = later.into_iter();
    let mut joined = Vec::with_capacity(left.len() + right.len());
    while let (Some(a), Some(b)) = (left.as_slice().first(), right.as_slice().first()) {
        match a.parts().0.cmp(b.parts().0) {
            Ordering::Less => joined.push(left.next().unwrap()),
            Ordering::Equal => {
                left.next();
                joined.push(right.next().unwrap());
            }
            Ordering::Greater => joined.push(right.next().unwrap()),
        }
    }
    joined.extend(left);
    joined.extend(right);
    joined
}

struct Versions;

impl<'de> Visitor<'de> for Versions {
    type Value = ViewVersions;

    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("a map")
    }

    fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<ViewVersions, M::Error> {
        let mut runs: Vec<Vec<Entry>> = Vec::new();
        let mut rows: Vec<Entry> = Vec::new();
        let mut descending = false;
        while let Some((Token(key), Token(version))) = map.next_entry()? {
            if let Some(last) = rows.last_mut() {
                let previous = last.parts().0;
                if previous == key {
                    *last = Entry::new(&key, &version);
                    continue;
                }
                let less = key.as_ref() < previous;
                if rows.len() == 1 {
                    descending = less;
                } else if descending != less {
                    if descending {
                        rows.reverse();
                    }
                    // Older pending runs are >2x the next run. This keeps
                    // storage proportional to unique names even for long
                    // sequences of duplicate keys, without quadratic inserts.
                    while runs.last().is_some_and(|run| run.len() <= rows.len() * 2) {
                        rows = merge(runs.pop().unwrap(), rows);
                    }
                    runs.push(std::mem::take(&mut rows));
                    descending = false;
                }
            }
            rows.push(Entry::new(&key, &version));
        }
        if descending {
            rows.reverse();
        }
        while let Some(earlier) = runs.pop() {
            rows = merge(earlier, rows);
        }
        Ok(ViewVersions(rows))
    }
}

impl<'de> Deserialize<'de> for ViewVersions {
    fn deserialize<D: Deserializer<'de>>(decoder: D) -> Result<Self, D::Error> {
        decoder.deserialize_map(Versions)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Retained, from_json};
    use std::collections::BTreeMap;

    #[test]
    fn empty_and_missing_maps_have_distinct_meanings() {
        for json in ["{}", r#"{"views":null}"#] {
            assert!(from_json::<Retained>(json).unwrap().views.is_none());
        }
        let views = from_json::<Retained>(r#"{"views":{}}"#)
            .unwrap()
            .views
            .unwrap();
        assert!(views.get("").is_none());
        for json in [r#"[]"#, r#"{"row":1}"#, r#"{"row":"1","row":null}"#] {
            assert!(from_json::<ViewVersions>(json).is_err());
        }
    }

    #[test]
    fn unicode_keys_do_not_conflict_with_version_suffixes() {
        let json =
            r#"{"a":"b\u0000🆒","ab":"\u0000🆒","a\u0000":"b\n🆒","":"x","a\u0000b":"","🆒":"🐈"}"#;
        let expected: BTreeMap<String, String> = serde_json::from_str(json).unwrap();
        for rows in [
            from_json::<ViewVersions>(json).unwrap(),
            serde_json::from_value(serde_json::from_str(json).unwrap()).unwrap(),
        ] {
            assert_eq!(rows.0.len(), expected.len());
            for (key, value) in &expected {
                assert_eq!(rows.get(key), Some(value.as_str()));
            }
        }
    }

    #[test]
    fn last_value_wins_across_sort_boundaries() {
        for keys in [1, 2, 7, 32, 513, 4096] {
            let mut pairs: Vec<_> = (0..8192)
                .map(|i| format!(r#""Книга/📝/{}":"{}""#, (i * 7919) % keys, i))
                .collect();
            pairs.push(r#""":"first","__proto__":"1","constructor":"a""#.to_string());
            pairs.push(r#""":"last","__pr\u006fto__":"2""#.to_string());
            let payload = format!("{{{}}}", pairs.join(","));
            let expected: BTreeMap<String, String> = serde_json::from_str(&payload).unwrap();
            let actual: ViewVersions = from_json(&payload).unwrap();
            assert_eq!(actual.0.len(), expected.len());
            assert!(actual.0.capacity() <= (expected.len() * 4).max(64));
            for (key, value) in expected {
                assert_eq!(actual.get(&key), Some(value.as_str()));
            }
            assert!(actual.get("Книга/📝").is_none());
        }
    }

    #[test]
    fn ascending_and_descending_acknowledgements_allow_binary_lookup() {
        let mut keys: Vec<_> = (0..256).map(|i| format!("x{i:03}")).collect();
        for _ in 0..2 {
            let tokens = keys
                .iter()
                .map(|key| format!(r#""{key}":"a","{key}":"b""#))
                .collect::<Vec<_>>();
            let actual = from_json::<ViewVersions>(&format!("{{{}}}", tokens.join(","))).unwrap();
            for key in &keys {
                assert_eq!(actual.get(key), Some("b"));
                assert!(actual.get(&(key.clone() + "/")).is_none());
            }
            keys.reverse();
        }
    }
}
