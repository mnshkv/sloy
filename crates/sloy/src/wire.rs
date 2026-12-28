//! Typed UTF-8 JSON input for the Sloy bridge. Keep floating point support
//! out of apps whose messages only contain strings, booleans and integer IDs.
//! Serde still derives all application schemas. The `serde-json-input` feature
//! substitutes serde_json for apps requiring its extended data model.
#![forbid(unsafe_code)]

use serde::de::{self, DeserializeOwned, DeserializeSeed, Deserializer, Visitor};
use std::{borrow::Cow, fmt};

type Result<T> = std::result::Result<T, Error>;

// Keep the error half of every Serde Result one word wide. The extra
// allocation only happens for rejected input.
#[derive(Debug)]
struct Error(Box<Cow<'static, str>>);

#[cold]
fn error(text: impl Into<Cow<'static, str>>) -> Error {
    Error(Box::new(text.into()))
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Error {}
impl de::Error for Error {
    #[cold]
    fn custom<T: fmt::Display>(message: T) -> Self {
        error(message.to_string())
    }

    // Formatting Unexpected would link a full floating-point printer even
    // into apps with no floating-point values. Keep the expected type.
    #[cold]
    fn invalid_type(_: de::Unexpected, expected: &dyn de::Expected) -> Self {
        error(format!("Invalid type, expected {expected}"))
    }

    #[cold]
    fn invalid_value(_: de::Unexpected, expected: &dyn de::Expected) -> Self {
        error(format!("Invalid value, expected {expected}"))
    }
}

#[cold]
fn invalid() -> Error {
    error("Invalid JSON input")
}

pub(super) fn from_slice<T: DeserializeOwned>(bytes: &[u8]) -> std::result::Result<T, String> {
    from_str(std::str::from_utf8(bytes).map_err(|e| e.to_string())?)
}

pub(super) fn from_str<T: DeserializeOwned>(input: &str) -> std::result::Result<T, String> {
    let mut reader = Reader {
        rest: input,
        depth: 0,
        key: false,
    };
    reader.ws();
    let value =
        T::deserialize(&mut reader).map_err(|err| at(err, input.len() - reader.rest.len()))?;
    reader.ws();
    if !reader.rest.is_empty() {
        return Err(at(invalid(), input.len() - reader.rest.len()));
    }
    Ok(value)
}

#[cold]
fn at(err: Error, offset: usize) -> String {
    format!("{err} at byte {offset}")
}

struct Reader<'a> {
    rest: &'a str,
    depth: u8,
    key: bool,
}

impl<'a> Reader<'a> {
    // Every typed visitor consumes separators. Keep one copy of the scan
    // in Wasm, including for apps built with opt-level = 2.
    #[inline(never)]
    fn ws(&mut self) {
        // JSON allows four ASCII whitespace bytes. Each byte skipped here
        // ends on a UTF-8 boundary, even before a multibyte token.
        let n = self
            .rest
            .bytes()
            .take_while(|b| matches!(b, b' ' | b'\t' | b'\r' | b'\n'))
            .count();
        self.rest = self.rest.get(n..).unwrap_or(self.rest);
    }

    // Shared by every map value and enum payload type.
    #[inline(never)]
    fn colon(&mut self) -> Result<()> {
        self.ws();
        self.expect(":")?;
        self.ws();
        Ok(())
    }

    fn head(&self) -> u8 {
        self.rest.as_bytes().first().copied().unwrap_or(0)
    }

    // Share the prefix check across the many token and visitor paths.
    #[inline(never)]
    fn eat(&mut self, token: &str) -> bool {
        if let Some(rest) = self.rest.strip_prefix(token) {
            self.rest = rest;
            return true;
        }
        false
    }

    fn expect(&mut self, token: &str) -> Result<()> {
        if self.eat(token) {
            Ok(())
        } else {
            Err(invalid())
        }
    }

    fn enter(&mut self, token: &str) -> Result<()> {
        self.expect(token)?;
        if self.depth == 127 {
            return Err(error("JSON nesting limit exceeded"));
        }
        self.depth += 1;
        self.ws();
        Ok(())
    }

    fn leave(&mut self, token: &str) -> Result<()> {
        self.ws();
        self.expect(token)?;
        self.depth -= 1;
        Ok(())
    }

    fn code_unit(&mut self) -> Result<u32> {
        let (digits, rest) = self.rest.split_at_checked(4).ok_or_else(invalid)?;
        let mut code = 0;
        for digit in digits.bytes() {
            let n = char::from(digit).to_digit(16).ok_or_else(invalid)?;
            code = code * 16 + n;
        }
        self.rest = rest;
        Ok(code)
    }

    fn escape(&mut self) -> Result<char> {
        let b = self.head();
        if b == 0 || !b.is_ascii() {
            return Err(invalid());
        }
        self.rest = self.rest.get(1..).ok_or_else(invalid)?;
        match b {
            b'"' | b'/' | b'\\' => Ok(b as char),
            b'b' => Ok('\x08'),
            b'f' => Ok('\x0c'),
            b'n' => Ok('\n'),
            b'r' => Ok('\r'),
            b't' => Ok('\t'),
            b'u' => {
                let mut code = self.code_unit()?;
                if (0xd800..0xdc00).contains(&code) {
                    self.expect("\\u")?;
                    let lo = self.code_unit()?;
                    if !(0xdc00..0xe000).contains(&lo) {
                        return Err(invalid());
                    }
                    code = 0x10000 + ((code - 0xd800) << 10) + (lo - 0xdc00);
                }
                char::from_u32(code).ok_or_else(invalid)
            }
            _ => Err(invalid()),
        }
    }

    fn string(&mut self) -> Result<Cow<'a, str>> {
        let mut decoded = String::new();
        let tail = self.string_tail(Some(&mut decoded))?;
        if decoded.is_empty() {
            Ok(Cow::Borrowed(tail))
        } else {
            decoded.push_str(tail);
            Ok(Cow::Owned(decoded))
        }
    }

    // Validate every escape, including in ignored fields. Only copy runs
    // before escapes into a requested buffer. The final run can be borrowed.
    fn string_tail(&mut self, mut output: Option<&mut String>) -> Result<&'a str> {
        self.expect("\"")?;
        loop {
            let n = self
                .rest
                .bytes()
                .position(|b| b < 32 || b == b'"' || b == b'\\')
                .ok_or_else(invalid)?;
            let (run, rest) = self.rest.split_at_checked(n).ok_or_else(invalid)?;
            self.rest = rest.get(1..).ok_or_else(invalid)?;
            match rest.as_bytes()[0] {
                b'"' => return Ok(run),
                b'\\' => {
                    let ch = self.escape()?;
                    if let Some(buffer) = &mut output {
                        buffer.push_str(run);
                        buffer.push(ch);
                    }
                }
                _ => return Err(invalid()),
            }
        }
    }

    fn digits(&mut self) -> Result<()> {
        let n = self.rest.bytes().take_while(u8::is_ascii_digit).count();
        if n == 0 {
            return Err(invalid());
        }
        self.rest = self.rest.get(n..).ok_or_else(invalid)?;
        Ok(())
    }

    // Scan the grammar before parsing. Rust's FromStr alone also accepts
    // leading plus signs, leading zeroes and non-JSON floating point values.
    fn number(&mut self) -> Result<&'a str> {
        if self.key {
            self.expect("\"")?;
        }
        let start = self.rest;
        self.eat("-");
        if !self.eat("0") {
            self.digits()?;
        }
        if self.eat(".") {
            self.digits()?;
        }
        if self.eat("e") || self.eat("E") {
            if !self.eat("-") {
                self.eat("+");
            }
            self.digits()?;
        }
        let literal = start
            .get(..start.len() - self.rest.len())
            .ok_or_else(invalid)?;
        if self.key {
            self.expect("\"")?;
        }
        Ok(literal)
    }

    fn skip(&mut self) -> Result<()> {
        self.ws();
        match self.head() {
            b'[' | b'{' => {
                let map = self.head() == b'{';
                let (open, close) = if map { ("{", "}") } else { ("[", "]") };
                self.enter(open)?;
                if !self.rest.starts_with(close) {
                    loop {
                        if map {
                            self.string_tail(None)?;
                            self.ws();
                            self.expect(":")?;
                        }
                        self.skip()?;
                        self.ws();
                        if !self.eat(",") {
                            break;
                        }
                        self.ws();
                    }
                }
                self.leave(close)?;
            }
            b'"' => {
                self.string_tail(None)?;
            }
            b'n' => self.expect("null")?,
            b't' => self.expect("true")?,
            b'f' => self.expect("false")?,
            _ => {
                self.number()?;
            }
        }
        Ok(())
    }
}

struct Items<'r, 'a> {
    reader: &'r mut Reader<'a>,
    first: bool,
}

impl Items<'_, '_> {
    fn next(&mut self, close: u8) -> Result<bool> {
        self.reader.ws();
        if self.reader.head() == close {
            return Ok(false);
        }
        if !self.first {
            self.reader.expect(",")?;
            self.reader.ws();
        }
        self.first = false;
        Ok(true)
    }
}

impl<'de> de::SeqAccess<'de> for Items<'_, 'de> {
    type Error = Error;
    fn next_element_seed<T: DeserializeSeed<'de>>(&mut self, seed: T) -> Result<Option<T::Value>> {
        if !self.next(b']')? {
            return Ok(None);
        }
        seed.deserialize(&mut *self.reader).map(Some)
    }
}

impl<'de> de::MapAccess<'de> for Items<'_, 'de> {
    type Error = Error;
    fn next_key_seed<K: DeserializeSeed<'de>>(&mut self, seed: K) -> Result<Option<K::Value>> {
        if !self.next(b'}')? {
            return Ok(None);
        }
        if self.reader.head() != b'"' {
            return Err(invalid());
        }
        self.reader.key = true;
        let value = seed.deserialize(&mut *self.reader)?;
        self.reader.key = false;
        Ok(Some(value))
    }

    fn next_value_seed<V: DeserializeSeed<'de>>(&mut self, seed: V) -> Result<V::Value> {
        self.reader.colon()?;
        seed.deserialize(&mut *self.reader)
    }
}

// Both "Reload" and {"Reload":null} select a unit variant. Keeping the
// original reader lets borrowed variant names and typed map keys work.
struct Variant<'r, 'de> {
    reader: &'r mut Reader<'de>,
    unit: bool,
}

impl<'r, 'de> Variant<'r, 'de> {
    fn payload(self) -> Result<&'r mut Reader<'de>> {
        if self.unit {
            Err(invalid())
        } else {
            Ok(self.reader)
        }
    }
}

impl<'de> de::EnumAccess<'de> for Variant<'_, 'de> {
    type Error = Error;
    type Variant = Self;
    fn variant_seed<V: DeserializeSeed<'de>>(self, seed: V) -> Result<(V::Value, Self)> {
        let reader = &mut *self.reader;
        if reader.head() != b'"' {
            return Err(invalid());
        }
        reader.key = !self.unit;
        let value = seed.deserialize(&mut *reader)?;
        reader.key = false;
        if !self.unit {
            reader.colon()?;
        }
        Ok((value, self))
    }
}

impl<'de> de::VariantAccess<'de> for Variant<'_, 'de> {
    type Error = Error;
    fn unit_variant(self) -> Result<()> {
        if self.unit {
            Ok(())
        } else {
            self.reader.expect("null")
        }
    }
    fn newtype_variant_seed<T: DeserializeSeed<'de>>(self, seed: T) -> Result<T::Value> {
        seed.deserialize(self.payload()?)
    }
    fn tuple_variant<V: Visitor<'de>>(self, _: usize, visitor: V) -> Result<V::Value> {
        self.payload()?.deserialize_seq(visitor)
    }
    fn struct_variant<V: Visitor<'de>>(
        self,
        _: &'static [&'static str],
        visitor: V,
    ) -> Result<V::Value> {
        self.payload()?.deserialize_struct("", &[], visitor)
    }
}

// JSON chooses signed or unsigned dispatch by the literal, independently
// of the requested type. This matters for saturating and float visitors.
// Integer-only schemas must not link the float parser.
fn visit_number<'de, const FLOAT: bool, V: Visitor<'de>>(
    raw: &str,
    visitor: V,
) -> Result<V::Value> {
    // The tokenizer has already checked the JSON number grammar. Accumulate
    // the magnitude once for both signed and unsigned visitors.
    let digits = raw.strip_prefix('-').unwrap_or(raw);
    if let Some(value) = integer_magnitude(digits) {
        if digits.len() == raw.len() {
            return visitor.visit_u64(value);
        }
        // Keep negative zero on the float path. Negating the unsigned
        // magnitude before casting also represents i64::MIN exactly.
        if value != 0 && value <= i64::MIN.unsigned_abs() {
            return visitor.visit_i64(value.wrapping_neg() as i64);
        }
    }
    if FLOAT {
        visitor.visit_f64(float(raw)?)
    } else {
        Err(invalid())
    }
}

fn integer_magnitude(digits: &str) -> Option<u64> {
    let mut value = 0u64;
    for byte in digits.bytes() {
        let digit = byte.wrapping_sub(b'0');
        // A decimal point or exponent also selects the floating-point path.
        if digit > 9 || value > u64::MAX / 10 {
            return None;
        }
        value = (value * 10).checked_add(u64::from(digit))?;
    }
    Some(value)
}

macro_rules! integers {
    ($($method:ident),+) => {
        $(fn $method<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
            visit_number::<false, _>(self.number()?, visitor)
        })+
    };
}

impl<'de> Deserializer<'de> for &mut Reader<'de> {
    type Error = Error;

    fn deserialize_any<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        match self.head() {
            b'n' => self.deserialize_unit(visitor),
            b't' | b'f' => self.deserialize_bool(visitor),
            b'"' => self.deserialize_str(visitor),
            b'[' => self.deserialize_seq(visitor),
            b'{' => self.deserialize_map(visitor),
            _ => visit_number::<true, _>(self.number()?, visitor),
        }
    }

    fn deserialize_bool<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        if self.key {
            self.expect("\"")?;
        }
        let value = if self.eat("true") {
            true
        } else {
            self.expect("false")?;
            false
        };
        if self.key {
            self.expect("\"")?;
        }
        visitor.visit_bool(value)
    }

    integers!(
        deserialize_i8,
        deserialize_i16,
        deserialize_i32,
        deserialize_i64,
        deserialize_u8,
        deserialize_u16,
        deserialize_u32,
        deserialize_u64
    );
    // Like serde_json, i128 parses the integer directly, including -0.
    fn deserialize_i128<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        visitor.visit_i128(self.number()?.parse().map_err(|_| invalid())?)
    }
    fn deserialize_u128<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        visitor.visit_u128(self.number()?.parse().map_err(|_| invalid())?)
    }

    fn deserialize_f32<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        self.deserialize_f64(visitor)
    }

    fn deserialize_f64<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        visit_number::<true, _>(self.number()?, visitor)
    }

    fn deserialize_char<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        self.deserialize_str(visitor)
    }
    fn deserialize_str<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        match self.string()? {
            Cow::Borrowed(s) => visitor.visit_borrowed_str(s),
            Cow::Owned(s) => visitor.visit_string(s),
        }
    }
    fn deserialize_string<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        self.deserialize_str(visitor)
    }
    fn deserialize_identifier<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        self.deserialize_str(visitor)
    }

    fn deserialize_bytes<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        if self.head() == b'[' {
            return self.deserialize_seq(visitor);
        }
        match self.string()? {
            Cow::Borrowed(s) => visitor.visit_borrowed_bytes(s.as_bytes()),
            Cow::Owned(s) => visitor.visit_byte_buf(s.into_bytes()),
        }
    }
    fn deserialize_byte_buf<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        self.deserialize_bytes(visitor)
    }

    fn deserialize_unit<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        self.expect("null")?;
        visitor.visit_unit()
    }
    fn deserialize_option<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        if self.eat("null") {
            visitor.visit_none()
        } else {
            visitor.visit_some(self)
        }
    }
    fn deserialize_unit_struct<V: Visitor<'de>>(
        self,
        _: &'static str,
        visitor: V,
    ) -> Result<V::Value> {
        self.deserialize_unit(visitor)
    }
    fn deserialize_newtype_struct<V: Visitor<'de>>(
        self,
        _: &'static str,
        visitor: V,
    ) -> Result<V::Value> {
        visitor.visit_newtype_struct(self)
    }
    fn deserialize_seq<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        self.enter("[")?;
        let result = visitor.visit_seq(Items {
            reader: self,
            first: true,
        })?;
        self.leave("]")?;
        Ok(result)
    }
    fn deserialize_tuple<V: Visitor<'de>>(self, _: usize, visitor: V) -> Result<V::Value> {
        self.deserialize_seq(visitor)
    }
    fn deserialize_tuple_struct<V: Visitor<'de>>(
        self,
        _: &'static str,
        _: usize,
        visitor: V,
    ) -> Result<V::Value> {
        self.deserialize_seq(visitor)
    }
    fn deserialize_map<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        self.enter("{")?;
        let result = visitor.visit_map(Items {
            reader: self,
            first: true,
        })?;
        self.leave("}")?;
        Ok(result)
    }
    fn deserialize_struct<V: Visitor<'de>>(
        self,
        _: &'static str,
        _: &'static [&'static str],
        visitor: V,
    ) -> Result<V::Value> {
        if self.head() == b'[' {
            self.deserialize_seq(visitor)
        } else {
            self.deserialize_map(visitor)
        }
    }
    fn deserialize_enum<V: Visitor<'de>>(
        self,
        _: &'static str,
        _: &'static [&'static str],
        visitor: V,
    ) -> Result<V::Value> {
        let unit = self.head() == b'"';
        if !unit {
            self.enter("{")?;
        }
        let result = visitor.visit_enum(Variant { reader: self, unit })?;
        if !unit {
            self.leave("}")?;
        }
        Ok(result)
    }
    fn deserialize_ignored_any<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value> {
        self.skip()?;
        visitor.visit_unit()
    }
}

fn float(s: &str) -> Result<f64> {
    let n = s.parse::<f64>().map_err(|_| invalid())?;
    if n.is_finite() { Ok(n) } else { Err(invalid()) }
}

#[cfg(test)]
mod tests;
