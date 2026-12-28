use super::*;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::BTreeMap, fmt::Debug};

fn compare<T: DeserializeOwned + Debug + PartialEq>(input: &str) {
    let expected = serde_json::from_str::<T>(input);
    let value = from_slice::<T>(input.as_bytes());
    assert_eq!(value.ok(), expected.ok(), "{input:?}");
}

fn round_trip<T: Serialize + DeserializeOwned + Debug + PartialEq>(value: T) {
    let bytes = serde_json::to_vec(&value).unwrap();
    assert_eq!(from_slice::<T>(&bytes).unwrap(), value);
}

#[derive(Deserialize, Serialize, PartialEq, Debug)]
enum Action {
    Reload,
    Edit(String),
    Select(u64, Option<char>),
    Move { id: String, before: Option<String> },
}

#[derive(Deserialize, Serialize, PartialEq, Debug)]
struct Event {
    action: Action,
    #[serde(default)]
    sequence: u64,
}

#[test]
fn events_and_unknown_fields() {
    for event in [
        Action::Reload,
        Action::Edit("ё⚠ 中文 🚀\n\\\"".repeat(10_000)),
        Action::Select(u64::MAX, Some('🎶')),
        Action::Select(0, None),
        Action::Move {
            id: String::from("名"),
            before: Some(String::new()),
        },
    ] {
        round_trip(Event {
            action: event,
            sequence: 1,
        });
    }
    for raw in [
        r#"{ "other": [1.0, true, false, "x\n", {"a": null}], "action": "Reload" }"#,
        r#"{"action":{"Reload":null}}"#,
        r#"[{"Move":["x",null]},1]"#,
        r#"{"action":{"Select":[1,"🔔"]},"sequence": 1}"#,
        r#"{"action":{"Edit":"X","Edit":"Y"}}"#,
        r#"{"action":"Reload","action":"Reload"}"#,
        r#"{"action": "Missing"}"#,
        r#"{"action":"Reload", "other":[{"a":true,}]}"#,
        r#"{"action":"Reload", "other":[{}] "b":0}"#,
        r#"{"action":{"Select":[1,"ab"]}}"#,
        r#"{"action":{"Select":[1]}}"#,
        r#"{"action":{"Select":[1,null,0]}}"#,
        r#"{"action": {"Move": {"before":null}}}"#,
    ] {
        compare::<Event>(raw);
    }
}

#[derive(Deserialize, Serialize, PartialEq, Debug)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum Patch {
    Delete {
        ids: Vec<String>,
    },
    Change {
        #[serde(flatten)]
        props: BTreeMap<String, Value>,
    },
}

#[derive(Deserialize, Serialize, PartialEq, Debug)]
#[serde(untagged)]
enum Changes {
    Single(Patch),
    Bulk(Vec<Patch>),
}

#[derive(Deserialize, Serialize, PartialEq, Debug, PartialOrd, Eq, Ord)]
struct Id(i32);

#[test]
fn tagged_untagged_and_maps() {
    round_trip(Changes::Single(Patch::Delete {
        ids: vec!["a".into(), "б".into()],
    }));
    round_trip(Changes::Bulk(vec![Patch::Change {
        props: BTreeMap::from([
            ("x".into(), json!([123, -2.25, null, false])),
            ("🖌".into(), json!({"nested":"λ"})),
        ]),
    }]));
    round_trip(BTreeMap::from([(Id(i32::MIN), true), (Id(9), false)]));
    round_trip(BTreeMap::from([
        (false, "no".to_string()),
        (true, "yes".to_string()),
    ]));
    round_trip(BTreeMap::from([('☁', vec![1, 2]), ('\n', vec![-1])]));
    #[derive(Deserialize, Serialize, PartialEq, Debug, PartialOrd, Eq, Ord)]
    enum Key {
        White,
        Black,
    }
    round_trip(BTreeMap::from([(Key::Black, ()), (Key::White, ())]));
    for raw in [
        r#"{"":0}"#,
        r#"{"01":1}"#,
        r#"{"-2":3}"#,
        r#"{"4":11,"4":22}"#,
        r#"{"2 ":5}"#,
        r#"{"\u0032":5}"#,
        r#"{"1.0":1}"#,
        r#"{"-0":0}"#,
        r#"{"false":1}"#,
    ] {
        compare::<BTreeMap<i32, u8>>(raw);
        compare::<BTreeMap<bool, u8>>(raw);
        compare::<BTreeMap<String, u8>>(raw);
    }
}

#[test]
fn custom_enum_visitors_can_borrow_names_and_request_typed_keys() {
    use serde::de::VariantAccess;
    struct Code<T>(std::marker::PhantomData<T>);
    impl<'de, T: Deserialize<'de>> Visitor<'de> for Code<T> {
        type Value = T;
        fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
            f.write_str("a unit variant")
        }
        fn visit_enum<A: de::EnumAccess<'de>>(self, access: A) -> std::result::Result<T, A::Error> {
            let (key, variant) = access.variant::<T>()?;
            variant.unit_variant()?;
            Ok(key)
        }
    }
    fn code<'de, T: Deserialize<'de>>(text: &'de str) -> Result<T> {
        let mut reader = Reader {
            rest: text,
            depth: 0,
            key: false,
        };
        reader.deserialize_enum("Event", &[], Code(std::marker::PhantomData))
    }
    assert_eq!(code::<&str>(r#""Reload""#).unwrap(), "Reload");
    assert_eq!(code::<u8>(r#"{"1":null}"#).unwrap(), 1);
    assert!(code::<u8>(r#""1""#).is_err());
    assert!(code::<u8>(r#"{"1":false}"#).is_err());
    assert!(from_str::<Action>(r#""Edit""#).is_err());
}

#[test]
fn strings_and_escapes() {
    let text = String::from_iter((0..=0x7f).filter_map(char::from_u32));
    round_trip(text);
    for raw in [
        r#""\b\f\n\r\t\\\/\"""#,
        r#""\u0000\u03c0\ud83e\udd80\uFFFF""#,
        r#""\uD800\uDC00\udbff\udfff""#,
        r#""é🇸🇰हिंदी""#,
        r#""\uDC00""#,
        r#""\uD800""#,
        r#""\ud800\ud800""#,
        r#""\ud800\ua001""#,
        r#""\u+abc""#,
        r#""\u000""#,
        r#""\u0🌸""#,
        r#""\☔""#,
        r#""\x00""#,
        "\"\u{0}\"",
        "\"raw\nnewline\"",
        "\"\\",
    ] {
        compare::<String>(raw);
        compare::<char>(raw);
    }
    assert!(from_slice::<String>(b"\"\xff\"").is_err());
    assert!(from_slice::<String>(b"\"\xf0\x9f\x9a\"").is_err());
}

#[test]
fn numbers_have_json_syntax_and_checked_ranges() {
    for s in [
        "0",
        "-0",
        "+1",
        "-",
        "-1",
        "0.0",
        "-0.0",
        ".1",
        "1.",
        "01",
        "00.1",
        "1e",
        "1e+",
        "1e-5",
        "1E+9",
        "1e300",
        "1e309",
        "25.5",
        "-128",
        "127",
        "128",
        "255",
        "256",
        "-9223372036854775808",
        "-9223372036854775809",
        "9223372036854775807",
        "9223372036854775808",
        "18446744073709551615",
        "18446744073709551616",
        "340282366920938463463374607431768211456",
        "NaN",
        "-Infinity",
        "0x10",
        "5_000",
    ] {
        compare::<i8>(s);
        compare::<u8>(s);
        compare::<i64>(s);
        compare::<u64>(s);
        compare::<std::num::Saturating<u8>>(s);
        compare::<std::num::Saturating<i64>>(s);
        compare::<i128>(s);
        compare::<u128>(s);
        assert_eq!(
            from_str::<f64>(s).is_ok(),
            serde_json::from_str::<f64>(s).is_ok(),
            "{s}"
        );
    }
    // Integer input to a float visitor must not round twice through f64.
    compare::<f32>("9007199791611905");
    compare::<f32>("-9007199791611905");
    round_trip((i128::MIN, i128::MAX, u128::MAX));
    round_trip((std::f64::consts::PI, f32::MIN, -123.5f32));
    assert!(from_str::<f64>("-0").unwrap().is_sign_negative());
    assert_eq!(from_str::<f64>("1e-1000").unwrap(), 0.0);
}

#[test]
fn no_trailing_data_and_bounded_nesting() {
    for raw in [
        "",
        "  ",
        "\u{feff}{}",
        " \t\r\n {} \t ",
        "true false",
        "nullx",
        "1[]",
        "[",
        "[1,",
        "[2 3]",
        "[,]",
        "[0,,2]",
        "[0,]",
        "{}",
        "{a:0}",
        r#"{ "a" }"#,
        r#"{"a":0,}"#,
        r#"{"a":[],,"b":1}"#,
        r#"{"1":1,"2":2}"#,
        r#"{1: "a"}"#,
    ] {
        compare::<Value>(raw);
    }
    for depth in [0, 1, 126, 127, 128, 129, 10_000] {
        let raw = format!("{}null{}", "[".repeat(depth), "]".repeat(depth));
        compare::<Value>(&raw);
        let event = format!(r#"{{"action":"Reload","extra":{raw}}}"#);
        assert_eq!(from_str::<Event>(&event).is_ok(), depth < 127);
    }
    let err = from_str::<Value>("[] trailing").unwrap_err();
    assert!(err.contains("byte 3"), "{err}");
}

#[test]
fn json_spaces_and_byte_offsets_are_preserved() {
    assert_eq!(std::mem::size_of::<Error>(), std::mem::size_of::<usize>());
    for ws in ["", " ", "\t", "\r", "\n", " \r\n\t"] {
        let raw = format!(
            r#"{ws}{{"action"{ws}:{ws}{{"Edit"{ws}:{ws}"💬"}},"extra":{{"x"{ws}:{ws}null}}}}{ws}"#
        );
        assert_eq!(
            from_str::<Event>(&raw).unwrap().action,
            Action::Edit("💬".into())
        );
    }
    for invalid in ['\u{0b}', '\u{0c}', '\u{a0}', '\u{2002}', '\u{feff}'] {
        for prefix in ["\r \n", r#"{"🌍" "#, r#"{"🌍": "#, r#"{"🌍":0} "#] {
            let text = format!("{prefix}{invalid}");
            assert_eq!(
                from_str::<Value>(&text).unwrap_err(),
                format!("Invalid JSON input at byte {}", prefix.len())
            );
        }
    }
    for raw in [r#""a\u+234""#, r#""a\u12xz""#, r#""a\u1🍎""#] {
        assert_eq!(
            from_str::<String>(raw).unwrap_err(),
            "Invalid JSON input at byte 4"
        );
    }
    let typed = from_str::<Event>(r#"{"action":"Reload","sequence":-1}"#).unwrap_err();
    assert!(typed.contains("expected u64"), "{typed}");
}

#[test]
fn every_truncated_prefix_rejected() {
    let envelope = r#"{"x":[null,{"id":3,"ok":true,"name":"🍓\u0031\n\t"}], "y":"Δ"}"#;
    for n in 0..envelope.len() {
        assert!(
            from_slice::<Value>(&envelope.as_bytes()[..n]).is_err(),
            "{n}"
        );
    }
    compare::<Value>(envelope);
}

#[test]
fn skipped_strings_still_validate_escapes() {
    let large = "Ω".repeat(100_000);
    let raw = format!(r#"{{"extr\u0061":"\n{large}\t","action":"Reload"}}"#);
    compare::<Event>(&raw);
    for raw in [
        r#"{"action":"Reload","extra":"\uZZZZ"}"#,
        r#"{"action":"Reload","extra":{"x":"\q"}}"#,
    ] {
        assert!(from_str::<Event>(raw).is_err());
    }
}

#[test]
fn byte_buffers_accept_strings_and_integer_arrays() {
    #[derive(Debug, PartialEq)]
    struct Bytes(Vec<u8>);
    impl<'de> Deserialize<'de> for Bytes {
        fn deserialize<D: Deserializer<'de>>(d: D) -> std::result::Result<Self, D::Error> {
            struct Buffer;
            impl<'de> Visitor<'de> for Buffer {
                type Value = Bytes;

                fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                    f.write_str("bytes")
                }
                fn visit_bytes<E>(self, bytes: &[u8]) -> std::result::Result<Self::Value, E> {
                    Ok(Bytes(bytes.into()))
                }
                fn visit_seq<A: de::SeqAccess<'de>>(
                    self,
                    mut items: A,
                ) -> std::result::Result<Self::Value, A::Error> {
                    let mut bytes = vec![];
                    while let Some(byte) = items.next_element::<u8>()? {
                        bytes.push(byte);
                    }
                    Ok(Bytes(bytes))
                }
            }
            d.deserialize_byte_buf(Buffer)
        }
    }
    for raw in [
        r#""xy""#,
        r#""а\n\u00FE""#,
        "[0,1,255]",
        "[-1]",
        "[256]",
        "[null]",
        "{}",
    ] {
        compare::<Bytes>(raw);
    }
}

#[test]
fn integer_boundaries_preserve_values_and_map_keys() {
    // The last digit can overflow even if multiplying the prefix by 10 fits.
    for prefix in [
        u64::MAX / 10 - 1,
        u64::MAX / 10,
        u64::MAX / 10 + 1,
        i64::MIN.unsigned_abs() / 10,
    ] {
        for digit in 0..=9 {
            let magnitude = format!("{prefix}{digit}");
            for literal in [magnitude.clone(), format!("-{magnitude}")] {
                compare::<i64>(&literal);
                compare::<u64>(&literal);
                compare::<std::num::Saturating<u8>>(&literal);
                compare::<BTreeMap<i64, u8>>(&format!(r#"{{"{literal}":0}}"#));
                compare::<BTreeMap<u64, u8>>(&format!(r#"{{"{literal}":0}}"#));
            }
        }
    }
    for raw in ["1e0", "2.0", "-0", "0.001", "-1e3"] {
        assert!(from_str::<i64>(raw).is_err());
        assert!(from_str::<f64>(raw).is_ok());
    }
}
