use serde::{
    Deserialize, Deserializer,
    de::{Error, Visitor},
};
use std::{
    borrow::{Borrow, Cow},
    fmt,
};

#[derive(Eq, PartialEq, Ord, PartialOrd)]
pub(crate) struct SqliteText<'a>(pub(crate) Cow<'a, str>);

impl Borrow<str> for SqliteText<'_> {
    fn borrow(&self) -> &str {
        self.0.as_ref()
    }
}

impl<'de> Deserialize<'de> for SqliteText<'de> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct TextVisitor;
        impl<'de> Visitor<'de> for TextVisitor {
            type Value = SqliteText<'de>;
            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a JavaScript JSON string")
            }
            fn visit_borrowed_bytes<E: Error>(self, bytes: &'de [u8]) -> Result<Self::Value, E> {
                sqlite_text(bytes).map(SqliteText).map_err(E::custom)
            }
            fn visit_bytes<E: Error>(self, bytes: &[u8]) -> Result<Self::Value, E> {
                sqlite_text(bytes)
                    .map(|text| SqliteText(Cow::Owned(text.into_owned())))
                    .map_err(E::custom)
            }
        }
        deserializer.deserialize_bytes(TextVisitor)
    }
}

fn sqlite_text(bytes: &[u8]) -> Result<Cow<'_, str>, std::string::FromUtf8Error> {
    if let Ok(text) = std::str::from_utf8(bytes) {
        return Ok(Cow::Borrowed(text));
    }
    let mut normalized = bytes.to_vec();
    let mut index = 0;
    // Node SQLite binds each unpaired UTF-16 surrogate as one replacement code point.
    while index + 2 < normalized.len() {
        if normalized[index] == 0xed
            && normalized[index + 1] >= 0xa0
            && normalized[index + 1] <= 0xbf
            && normalized[index + 2] & 0xc0 == 0x80
        {
            normalized[index..index + 3].copy_from_slice(&[0xef, 0xbf, 0xbd]);
            index += 3;
        } else {
            index += 1;
        }
    }
    String::from_utf8(normalized).map(Cow::Owned)
}
