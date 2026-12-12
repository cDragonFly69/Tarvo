use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum OutputCapture {
    #[default]
    Head,
    Tail,
}

/// Bounded byte sink preserving either the leading (`Head`) or trailing (`Tail`) `max_bytes`.
#[derive(Debug, Clone)]
pub struct BoundedOutputSink {
    max_bytes: usize,
    capture: OutputCapture,
    total_bytes: usize,
    head_buf: Vec<u8>,
    tail_buf: VecDeque<u8>,
}

impl BoundedOutputSink {
    pub fn new(max_bytes: usize, capture: OutputCapture) -> Self {
        Self {
            max_bytes,
            capture,
            total_bytes: 0,
            head_buf: Vec::new(),
            tail_buf: VecDeque::new(),
        }
    }

    pub fn write(&mut self, chunk: &[u8]) {
        self.total_bytes = self.total_bytes.saturating_add(chunk.len());
        if self.max_bytes == 0 || chunk.is_empty() {
            return;
        }
        match self.capture {
            OutputCapture::Head => {
                let remaining = self.max_bytes.saturating_sub(self.head_buf.len());
                if remaining > 0 {
                    let take = remaining.min(chunk.len());
                    self.head_buf.extend_from_slice(&chunk[..take]);
                }
            }
            OutputCapture::Tail => {
                if chunk.len() >= self.max_bytes {
                    self.tail_buf.clear();
                    self.tail_buf
                        .extend(&chunk[chunk.len() - self.max_bytes..]);
                    return;
                }
                let overflow = (self.tail_buf.len() + chunk.len()).saturating_sub(self.max_bytes);
                for _ in 0..overflow {
                    self.tail_buf.pop_front();
                }
                self.tail_buf.extend(chunk.iter().copied());
            }
        }
    }

    pub fn total_bytes(&self) -> usize {
        self.total_bytes
    }

    pub fn truncated(&self) -> bool {
        self.total_bytes > self.max_bytes
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        match self.capture {
            OutputCapture::Head => self.head_buf.clone(),
            OutputCapture::Tail => self.tail_buf.iter().copied().collect(),
        }
    }

    pub fn to_string_lossy(&self) -> String {
        String::from_utf8_lossy(&self.to_bytes()).into_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn head_capture_truncates_after_max_bytes() {
        let mut sink = BoundedOutputSink::new(5, OutputCapture::Head);
        sink.write(b"abc");
        sink.write(b"defgh");
        assert!(sink.truncated());
        assert_eq!(sink.total_bytes(), 8);
        assert_eq!(sink.to_bytes(), b"abcde");
    }

    #[test]
    fn tail_capture_retains_latest_bytes() {
        let mut sink = BoundedOutputSink::new(5, OutputCapture::Tail);
        sink.write(b"abc");
        sink.write(b"defgh");
        assert!(sink.truncated());
        assert_eq!(sink.total_bytes(), 8);
        assert_eq!(sink.to_bytes(), b"defgh");
    }

    #[test]
    fn zero_max_bytes_drops_payload_but_tracks_truncation() {
        let mut sink = BoundedOutputSink::new(0, OutputCapture::Tail);
        sink.write(b"x");
        assert!(sink.truncated());
        assert!(sink.to_bytes().is_empty());
    }
}
