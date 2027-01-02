//! Direct JSON writer for bridge replies. Public `Serialize` impls stay
//! unchanged for callers of `serde_json`, while the bridge writes frames
//! through shared non-generic helpers instead of monomorphizing a serde
//! serializer for every wire field type.
use serde::Serialize;

pub(crate) trait Wire {
    fn write_wire(&self, w: &mut Writer<'_>);
}

pub(crate) struct Writer<'a> {
    pub out: &'a mut Vec<u8>,
    pub failed: bool,
}

impl Writer<'_> {
    #[inline(never)]
    pub fn raw(&mut self, bytes: &[u8]) {
        self.out.extend_from_slice(bytes);
    }

    #[inline(never)]
    pub fn byte(&mut self, b: u8) {
        self.out.push(b);
    }

    #[inline(never)]
    pub fn sep(&mut self) {
        if !matches!(self.out.last(), None | Some(b'{') | Some(b'[')) {
            self.out.push(b',');
        }
    }

    // Open a `#[serde(tag = "kind")]` variant object and write its tag.
    #[inline(never)]
    pub fn tag(&mut self, label: &str) {
        self.out.extend_from_slice(b"{\"kind\":\"");
        self.out.extend_from_slice(label.as_bytes());
        self.out.push(b'"');
    }

    #[inline(never)]
    pub fn key(&mut self, k: &str) {
        self.sep();
        self.out.push(b'"');
        self.out.extend_from_slice(k.as_bytes());
        self.out.extend_from_slice(b"\":");
    }

    #[inline(never)]
    pub fn str_val(&mut self, value: &str) {
        const HEX: &[u8; 16] = b"0123456789abcdef";
        let bytes = value.as_bytes();
        self.out.push(b'"');
        let mut start = 0;
        let mut i = 0;
        while i < bytes.len() {
            let b = bytes[i];
            if b >= 0x20 && b != b'"' && b != b'\\' {
                i += 1;
                continue;
            }
            if i > start {
                self.out.extend_from_slice(&bytes[start..i]);
            }
            match b {
                b'"' => self.out.extend_from_slice(b"\\\""),
                b'\\' => self.out.extend_from_slice(b"\\\\"),
                8 => self.out.extend_from_slice(b"\\b"),
                9 => self.out.extend_from_slice(b"\\t"),
                10 => self.out.extend_from_slice(b"\\n"),
                12 => self.out.extend_from_slice(b"\\f"),
                13 => self.out.extend_from_slice(b"\\r"),
                _ => {
                    self.out.extend_from_slice(&[
                        b'\\',
                        b'u',
                        b'0',
                        b'0',
                        HEX[(b >> 4) as usize],
                        HEX[(b & 15) as usize],
                    ]);
                }
            }
            i += 1;
            start = i;
        }
        if i > start {
            self.out.extend_from_slice(&bytes[start..i]);
        }
        self.out.push(b'"');
    }

    #[inline(never)]
    pub fn char_val(&mut self, c: char) {
        let mut buf = [0u8; 4];
        self.str_val(c.encode_utf8(&mut buf));
    }

    #[inline(never)]
    pub fn u64_val(&mut self, mut value: u64) {
        let mut buf = [0u8; 20];
        let mut i = buf.len();
        loop {
            i -= 1;
            buf[i] = b'0' + (value % 10) as u8;
            value /= 10;
            if value == 0 {
                break;
            }
        }
        self.out.extend_from_slice(&buf[i..]);
    }

    #[inline(never)]
    pub fn i64_val(&mut self, value: i64) {
        if value < 0 {
            self.out.push(b'-');
        }
        self.u64_val(value.unsigned_abs());
    }

    #[inline(never)]
    pub fn bool_val(&mut self, value: bool) {
        if value {
            self.out.extend_from_slice(b"true");
        } else {
            self.out.extend_from_slice(b"false");
        }
    }

    pub fn serde_val<T: Serialize + ?Sized>(&mut self, value: &T) {
        if serde_json::to_writer(crate::ReplyWriter(self.out), value).is_err() {
            self.failed = true;
        }
    }

    // `&String` keeps a thin pointer at each call site instead of a fat `&str` on the Wasm stack.
    #[allow(clippy::ptr_arg)]
    #[inline(never)]
    pub fn field_str(&mut self, k: &str, v: &String) {
        self.key(k);
        self.str_val(v);
    }

    #[inline(never)]
    pub fn field_opt_str(&mut self, k: &str, v: &Option<String>) {
        if let Some(s) = v {
            self.field_str(k, s);
        }
    }

    pub fn field_null_str(&mut self, k: &str, v: Option<&str>) {
        self.key(k);
        match v {
            Some(s) => self.str_val(s),
            None => self.raw(b"null"),
        }
    }

    #[allow(clippy::ptr_arg)]
    #[inline(never)]
    pub fn field_nonempty_str(&mut self, k: &str, v: &String) {
        if !v.is_empty() {
            self.field_str(k, v);
        }
    }

    #[inline(never)]
    pub fn field_bool(&mut self, k: &str, v: bool) {
        self.key(k);
        self.bool_val(v);
    }

    #[inline(never)]
    pub fn field_true(&mut self, k: &str, v: bool) {
        if v {
            self.field_bool(k, true);
        }
    }

    #[inline(never)]
    pub fn field_opt_bool(&mut self, k: &str, v: &Option<bool>) {
        if let Some(b) = v {
            self.field_bool(k, *b);
        }
    }

    #[inline(never)]
    pub fn field_u64(&mut self, k: &str, v: u64) {
        self.key(k);
        self.u64_val(v);
    }

    #[inline(never)]
    pub fn field_opt_u64(&mut self, k: &str, v: Option<u64>) {
        if let Some(n) = v {
            self.field_u64(k, n);
        }
    }

    #[inline(never)]
    pub fn field_opt_u16(&mut self, k: &str, v: &Option<u16>) {
        if let Some(n) = v {
            self.field_u64(k, u64::from(*n));
        }
    }

    #[inline(never)]
    pub fn field_i64(&mut self, k: &str, v: i64) {
        self.key(k);
        self.i64_val(v);
    }

    #[inline(never)]
    pub fn field_opt_i64(&mut self, k: &str, v: Option<i64>) {
        if let Some(n) = v {
            self.field_i64(k, n);
        }
    }

    #[cfg(feature = "extended-ui")]
    #[inline(never)]
    pub fn field_char(&mut self, k: &str, v: char) {
        self.key(k);
        self.char_val(v);
    }

    pub fn field_val<T: Wire + ?Sized>(&mut self, k: &str, v: &T) {
        self.key(k);
        v.write_wire(self);
    }

    pub fn field_opt_val<T: Wire + ?Sized>(&mut self, k: &str, v: Option<&T>) {
        if let Some(v) = v {
            self.field_val(k, v);
        }
    }

    pub fn field_serde<T: Serialize + ?Sized>(&mut self, k: &str, v: &T) {
        self.key(k);
        self.serde_val(v);
    }

    pub fn field_opt_serde<T: Serialize + ?Sized>(&mut self, k: &str, v: Option<&T>) {
        if let Some(v) = v {
            self.field_serde(k, v);
        }
    }

    pub fn field_null_serde<T: Serialize + ?Sized>(&mut self, k: &str, v: Option<&T>) {
        self.key(k);
        match v {
            Some(v) => self.serde_val(v),
            None => self.raw(b"null"),
        }
    }

    #[cfg(feature = "extended-ui")]
    #[inline(never)]
    pub fn field_opt_str_action<T: Serialize>(&mut self, k: &str, v: &Option<(String, T)>) {
        if let Some((label, action)) = v {
            self.key(k);
            self.byte(b'[');
            self.str_val(label);
            self.sep();
            self.serde_val(action);
            self.byte(b']');
        }
    }

    #[inline(never)]
    pub fn field_opt_str_sym_action<T: Serialize>(
        &mut self,
        k: &str,
        v: &Option<(String, crate::Symbol, T)>,
    ) {
        if let Some((label, symbol, action)) = v {
            self.key(k);
            self.byte(b'[');
            self.str_val(label);
            self.sep();
            symbol.write_wire(self);
            self.sep();
            self.serde_val(action);
            self.byte(b']');
        }
    }

    #[cfg(feature = "extended-ui")]
    #[inline(never)]
    pub fn field_opt_str_bool_action<T: Serialize>(
        &mut self,
        k: &str,
        v: &Option<(String, bool, T)>,
    ) {
        if let Some((label, flag, action)) = v {
            self.key(k);
            self.byte(b'[');
            self.str_val(label);
            self.sep();
            self.bool_val(*flag);
            self.sep();
            self.serde_val(action);
            self.byte(b']');
        }
    }

    #[cfg(feature = "extended-ui")]
    #[inline(never)]
    pub fn field_opt_str2_action<T: Serialize>(
        &mut self,
        k: &str,
        v: &Option<(String, String, T)>,
    ) {
        if let Some((a, b, action)) = v {
            self.key(k);
            self.byte(b'[');
            self.str_val(a);
            self.sep();
            self.str_val(b);
            self.sep();
            self.serde_val(action);
            self.byte(b']');
        }
    }
}

impl<T: Wire + ?Sized> Wire for &T {
    fn write_wire(&self, w: &mut Writer<'_>) {
        (**self).write_wire(w);
    }
}

impl<T: Wire> Wire for [T] {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'[');
        for item in self {
            w.sep();
            item.write_wire(w);
        }
        w.byte(b']');
    }
}

impl<T: Wire> Wire for Vec<T> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        self.as_slice().write_wire(w);
    }
}

impl<T: Wire, const N: usize> Wire for [T; N] {
    fn write_wire(&self, w: &mut Writer<'_>) {
        self.as_slice().write_wire(w);
    }
}

impl<A: Wire, B: Wire> Wire for (A, B) {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'[');
        self.0.write_wire(w);
        w.sep();
        self.1.write_wire(w);
        w.byte(b']');
    }
}

impl<A: Wire, B: Wire, C: Wire> Wire for (A, B, C) {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'[');
        self.0.write_wire(w);
        w.sep();
        self.1.write_wire(w);
        w.sep();
        self.2.write_wire(w);
        w.byte(b']');
    }
}

macro_rules! uint_wire {
    ($($ty:ty),+ $(,)?) => {
        $(impl Wire for $ty {
            fn write_wire(&self, w: &mut Writer<'_>) {
                w.u64_val(*self as u64);
            }
        })+
    };
}
uint_wire!(u8, u16, u32, u64, usize);

macro_rules! int_wire {
    ($($ty:ty),+ $(,)?) => {
        $(impl Wire for $ty {
            fn write_wire(&self, w: &mut Writer<'_>) {
                w.i64_val(*self as i64);
            }
        })+
    };
}
int_wire!(i8, i16, i32, i64, isize);

impl Wire for bool {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.bool_val(*self);
    }
}

impl Wire for char {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.char_val(*self);
    }
}

impl Wire for str {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.str_val(self);
    }
}

impl Wire for String {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.str_val(self);
    }
}

macro_rules! unit_enum_wire {
    ($ty:ident { $($value:ident => $label:literal),+ $(,)? }) => {
        impl $crate::wire_out::Wire for $ty {
            fn write_wire(&self, w: &mut $crate::wire_out::Writer<'_>) {
                let label: &str = match self {
                    $(Self::$value => $label,)+
                };
                w.str_val(label);
            }
        }
    };
}
pub(crate) use unit_enum_wire;

macro_rules! k {
    ($name:literal) => {
        $name
    };
}
pub(crate) use k;

#[cfg(test)]
mod tests;
