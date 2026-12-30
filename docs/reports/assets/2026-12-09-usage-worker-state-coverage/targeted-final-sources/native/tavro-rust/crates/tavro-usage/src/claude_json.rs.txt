use crate::{UsageError, codex_json::Key};
use serde::{
    Deserialize, Deserializer,
    de::{DeserializeSeed, IgnoredAny, MapAccess, SeqAccess, Visitor},
};
use serde_json::value::RawValue;
use std::fmt;

#[derive(Default)]
pub(crate) struct ClaudeObject<'a> {
    fields: [Option<&'a RawValue>; 14],
    invalid: u8,
}

const FIELDS: [&str; 14] = [
    "type",
    "sessionId",
    "timestamp",
    "cwd",
    "gitBranch",
    "requestId",
    "uuid",
    "id",
    "model",
    "input_tokens",
    "output_tokens",
    "cache_read_input_tokens",
    "cache_creation_input_tokens",
    "ephemeral_1h_input_tokens",
];

#[derive(Clone, Copy)]
enum Shape {
    Record,
    Message,
    Usage,
    Cache,
}

impl Shape {
    fn range(self) -> std::ops::Range<usize> {
        match self {
            Self::Record => 0..7,
            Self::Message => 7..9,
            Self::Usage => 9..13,
            Self::Cache => 13..14,
        }
    }
    fn mask(self) -> u8 {
        match self {
            Self::Record => 1,
            Self::Message => 2,
            Self::Usage => 4,
            Self::Cache => 8,
        }
    }
    fn invalid(self) -> ClaudeObject<'static> {
        ClaudeObject {
            invalid: self.mask(),
            ..Default::default()
        }
    }
    fn child(self) -> Option<(&'static str, Self)> {
        match self {
            Self::Record => Some(("message", Self::Message)),
            Self::Message => Some(("usage", Self::Usage)),
            Self::Usage => Some(("cache_creation", Self::Cache)),
            Self::Cache => None,
        }
    }
}

impl<'de> DeserializeSeed<'de> for Shape {
    type Value = ClaudeObject<'de>;
    fn deserialize<D: Deserializer<'de>>(self, deserializer: D) -> Result<Self::Value, D::Error> {
        deserializer.deserialize_any(self)
    }
}

impl<'de> Visitor<'de> for Shape {
    type Value = ClaudeObject<'de>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("a Claude source value")
    }
    fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<Self::Value, M::Error> {
        let mut object = ClaudeObject::default();
        while let Some(Key(key)) = map.next_key::<Key<'de>>()? {
            if let Some((_, child)) = self.child().filter(|(field, _)| *field == key.as_ref()) {
                let nested = map.next_value_seed(child)?;
                // A repeated nested object replaces its whole subtree, as JSON.parse does.
                let subtree = child.range().start..FIELDS.len();
                object.fields[subtree.clone()].copy_from_slice(&nested.fields[subtree]);
                object.invalid = (object.invalid & (child.mask() - 1)) | nested.invalid;
            } else if let Some(index) = self.range().find(|index| FIELDS[*index] == key.as_ref()) {
                object.fields[index] = Some(map.next_value()?);
            } else {
                map.next_value::<IgnoredAny>()?;
            }
        }
        Ok(object)
    }
    fn visit_unit<E>(self) -> Result<Self::Value, E> {
        Ok(ClaudeObject::default())
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
        Ok(self.invalid())
    }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
        Ok(self.invalid())
    }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
        Ok(self.invalid())
    }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
        Ok(self.invalid())
    }
    fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
        Ok(self.invalid())
    }
    fn visit_seq<S: SeqAccess<'de>>(self, mut sequence: S) -> Result<Self::Value, S::Error> {
        while sequence.next_element::<IgnoredAny>()?.is_some() {}
        Ok(self.invalid())
    }
}

impl<'de> Deserialize<'de> for ClaudeObject<'de> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        Shape::Record.deserialize(deserializer)
    }
}

impl<'a> ClaudeObject<'a> {
    pub(crate) fn get(&self, key: &str) -> Option<&&'a RawValue> {
        FIELDS
            .iter()
            .position(|field| *field == key)
            .and_then(|index| self.fields[index].as_ref())
    }
    pub(crate) fn child(&self, field: &str) -> Result<&Self, UsageError> {
        let shape = match field {
            "message" => Shape::Message,
            "usage" => Shape::Usage,
            "cache_creation" => Shape::Cache,
            _ => unreachable!(),
        };
        if self.invalid & shape.mask() != 0 {
            return Err(UsageError::InvalidEvent(format!(
                "Claude {field} must be an object or null"
            )));
        }
        Ok(self)
    }
}
