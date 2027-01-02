//! Keyed selection for check rows and batch commands. No row positions or
//! render-window state belong in the model.
use serde::{Deserialize, Serialize};
use std::{borrow::Borrow, collections::BTreeSet};

/// A mixed parent means that only part of its scope is checked. Activating
/// it requests true, just like an indeterminate HTML checkbox.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CheckState {
    #[default]
    Unchecked,
    Mixed,
    Checked,
}

impl From<bool> for CheckState {
    fn from(checked: bool) -> Self {
        if checked {
            Self::Checked
        } else {
            Self::Unchecked
        }
    }
}

impl CheckState {
    /// None represents a mixed state.
    pub fn as_bool(self) -> Option<bool> {
        match self {
            Self::Unchecked => Some(false),
            Self::Mixed => None,
            Self::Checked => Some(true),
        }
    }
}

/// Selection by stable record ID. Filtering the visible list does not remove
/// selections outside the filter. Call retain after deleting records.
///
/// ```
/// use sloy::{CheckState, MultiSelection};
/// let mut selected = MultiSelection::new();
/// selected.set(42, true);
/// selected.set_all([17, 23], true);
/// assert_eq!(selected.state([17, 19]), CheckState::Mixed);
/// selected.set_all([17, 23], false);
/// assert_eq!(selected.iter().copied().collect::<Vec<_>>(), [42]);
/// ```
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct MultiSelection<K: Ord>(BTreeSet<K>);

impl<K: Ord> Default for MultiSelection<K> {
    fn default() -> Self {
        Self::new()
    }
}

impl<K: Ord> MultiSelection<K> {
    pub fn new() -> Self {
        Self(BTreeSet::new())
    }

    pub fn len(&self) -> usize {
        self.0.len()
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub fn contains(&self, key: &K) -> bool {
        self.0.contains(key)
    }

    /// Set a single ID. Returns whether membership changed.
    pub fn set(&mut self, key: K, checked: bool) -> bool {
        if checked {
            self.0.insert(key)
        } else {
            self.0.remove(&key)
        }
    }

    /// Change only the given scope. Returns the number of changed IDs.
    /// Pass all filtered IDs, including rows outside the render window.
    pub fn set_all(&mut self, keys: impl IntoIterator<Item = K>, checked: bool) -> usize {
        let mut changed = 0;
        for key in keys {
            changed += usize::from(self.set(key, checked));
        }
        changed
    }

    /// Compute the parent state for the supplied scope. An empty scope is
    /// unchecked. The application can disable the parent in this case.
    pub fn state(&self, keys: impl IntoIterator<Item = impl Borrow<K>>) -> CheckState {
        let mut first = None;
        for key in keys {
            let checked = self.contains(key.borrow());
            if first.is_some_and(|previous| previous != checked) {
                return CheckState::Mixed;
            }
            first = Some(checked);
        }
        first.unwrap_or(false).into()
    }

    /// Selected IDs in key order, independent of the current display order.
    pub fn iter(&self) -> impl ExactSizeIterator<Item = &K> {
        self.0.iter()
    }

    pub fn retain(&mut self, keep: impl FnMut(&K) -> bool) {
        self.0.retain(keep);
    }

    pub fn clear(&mut self) {
        self.0.clear();
    }
}

crate::wire_out::unit_enum_wire!(CheckState {
    Unchecked => "unchecked",
    Mixed => "mixed",
    Checked => "checked",
});

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_or_filtered_scope_never_clears_hidden_ids() {
        let mut ids = MultiSelection::new();
        assert!(ids.is_empty());
        assert!(ids.set(500, true));
        assert!(!ids.set(500, true));
        assert!(!ids.set(200, false));
        assert_eq!(ids.state(std::iter::empty::<i32>()), CheckState::Unchecked);
        let visible = [19, 7, 19];
        assert_eq!(ids.state(visible.iter()), CheckState::Unchecked);
        assert_eq!(ids.set_all(visible, true), 2);
        assert_eq!(ids.state([7, 19]), CheckState::Checked);
        assert_eq!(ids.state([501, 500]), CheckState::Mixed);
        assert_eq!(ids.set_all(visible, false), 2);
        assert_eq!(ids.len(), 1);
        assert!(ids.contains(&500));
        ids.retain(|id| *id != 500);
        assert!(ids.is_empty());
    }

    #[test]
    fn restored_selection_deduplicates_and_preserves_keys_without_a_default_bound() {
        #[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
        struct Id(String);
        let mut ids: MultiSelection<Id> = crate::from_json(r#"["b","a","b"]"#).unwrap();
        assert_eq!(
            ids.iter().map(|key| key.0.as_str()).collect::<Vec<_>>(),
            ["a", "b"]
        );
        assert_eq!(serde_json::to_string(&ids).unwrap(), r#"["a","b"]"#);
        ids.clear();
        assert_eq!(ids, MultiSelection::default());
    }
}
