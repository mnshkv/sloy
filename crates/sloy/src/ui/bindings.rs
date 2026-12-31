//! Hidden value writers used by [`bindings!`](crate::bindings).
use crate::State;
use std::mem::take;

impl State<String> {
    #[doc(hidden)]
    pub fn __sloy_bind_input(&mut self, value: &mut String) -> Result<bool, String> {
        self.set(take(value));
        Ok(true)
    }

    #[doc(hidden)]
    pub fn __sloy_bind_toggle(&mut self, _value: bool) -> Result<bool, String> {
        Ok(false)
    }
}

impl State<i32> {
    #[doc(hidden)]
    pub fn __sloy_bind_input(&mut self, value: &str) -> Result<bool, String> {
        let parsed: i32 = value.parse().map_err(|_| String::from("Invalid integer"))?;
        self.set(parsed);
        Ok(true)
    }

    #[doc(hidden)]
    pub fn __sloy_bind_toggle(&mut self, _value: bool) -> Result<bool, String> {
        Ok(false)
    }
}

impl State<bool> {
    #[doc(hidden)]
    pub fn __sloy_bind_input(&mut self, _value: &str) -> Result<bool, String> {
        Ok(false)
    }

    #[doc(hidden)]
    pub fn __sloy_bind_toggle(&mut self, value: bool) -> Result<bool, String> {
        self.set(value);
        Ok(true)
    }
}
