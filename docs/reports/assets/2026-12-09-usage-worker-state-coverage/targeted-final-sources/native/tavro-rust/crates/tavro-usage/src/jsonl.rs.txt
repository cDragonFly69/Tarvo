use crate::{Event, UsageError};
use std::io::BufRead;

pub const MAX_EVENT_BYTES: usize = 8 * 1024 * 1024;

/// The caller owns the reader. A malformed record fails the entire projection.
pub fn read_events<R: BufRead>(reader: R) -> impl Iterator<Item = Result<Event, UsageError>> {
    read_records(reader, parse_line)
}

pub(crate) fn read_records<R: BufRead, T, F: FnMut(usize, &[u8]) -> Result<T, UsageError>>(
    reader: R,
    parse: F,
) -> impl Iterator<Item = Result<T, UsageError>> {
    Lines {
        reader,
        line: 0,
        ended: false,
        buffer: Vec::new(),
        parse,
    }
}

struct Lines<R, F> {
    reader: R,
    line: usize,
    ended: bool,
    buffer: Vec<u8>,
    parse: F,
}

fn parse_line(line: usize, slice: &[u8]) -> Result<Event, UsageError> {
    serde_json::from_slice::<Event>(slice)
        .map_err(|error| UsageError::InvalidLine {
            line,
            message: error.to_string(),
        })
        .and_then(|event| {
            event.validate()?;
            Ok(event)
        })
}

impl<R: BufRead, T, F: FnMut(usize, &[u8]) -> Result<T, UsageError>> Iterator for Lines<R, F> {
    type Item = Result<T, UsageError>;

    fn next(&mut self) -> Option<Self::Item> {
        if self.ended {
            return None;
        }
        self.buffer.clear();
        self.line += 1;
        loop {
            let chunk = match self.reader.fill_buf() {
                Ok(value) => value,
                Err(error) => {
                    self.ended = true;
                    return Some(Err(error.into()));
                }
            };
            if chunk.is_empty() {
                self.ended = true;
                if self.buffer.is_empty() {
                    return None;
                }
                break;
            }
            let newline = memchr::memchr(b'\n', chunk);
            let amount = newline.map_or(chunk.len(), |index| index + 1);
            if self.buffer.len() + amount > MAX_EVENT_BYTES {
                self.ended = true;
                return Some(Err(UsageError::InvalidLine {
                    line: self.line,
                    message: "record exceeds the 8 MiB limit".into(),
                }));
            }
            if self.buffer.is_empty() && newline.is_some() {
                let parsed = (self.parse)(self.line, &chunk[..amount]);
                self.reader.consume(amount);
                if parsed.is_err() {
                    self.ended = true;
                }
                return Some(parsed);
            }
            self.buffer.extend_from_slice(&chunk[..amount]);
            self.reader.consume(amount);
            if newline.is_some() {
                break;
            }
        }
        let parsed = (self.parse)(self.line, &self.buffer);
        if parsed.is_err() {
            self.ended = true;
        }
        Some(parsed)
    }
}
