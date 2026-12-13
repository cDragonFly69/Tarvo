use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

/// Matches TS `TERMINAL_SCROLLBACK_SESSION_BUFFER_BYTE_LIMIT` (512 KiB).
pub const DEFAULT_SCROLLBACK_MAX_BYTES: usize = 512 * 1024;
/// Matches TS `TERMINAL_SCROLLBACK_REPLAY_BYTE_LIMIT` (512 KiB).
pub const DEFAULT_SCROLLBACK_REPLAY_MAX_BYTES: usize = 512 * 1024;
/// Matches TS `TERMINAL_SCROLLBACK_STORE_BYTE_LIMIT` (5 MiB).
pub const MAX_SCROLLBACK_STORE_BYTES: usize = 5 * 1024 * 1024;
/// Hard safety cap per scrollback buffer to keep daemon memory strictly bounded (16 MiB).
pub const HARD_MAX_SCROLLBACK_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollbackStats {
    pub max_bytes: usize,
    pub retained_bytes: usize,
    pub total_bytes_written: u64,
    pub dropped_bytes: u64,
    pub truncated: bool,
    pub start_offset: u64,
    pub end_offset: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollbackSlice {
    pub data: String,
    pub byte_len: usize,
    pub start_offset: u64,
    pub end_offset: u64,
    pub gap_bytes: u64,
    pub has_more: bool,
    pub retained_bytes: usize,
    pub dropped_bytes: u64,
    pub truncated: bool,
}

#[inline]
pub fn is_utf8_continuation(byte: u8) -> bool {
    (byte & 0xC0) == 0x80
}

#[inline]
fn utf8_lead_byte_width(byte: u8) -> usize {
    if byte < 0x80 {
        1
    } else if (byte & 0xE0) == 0xC0 {
        2
    } else if (byte & 0xF0) == 0xE0 {
        3
    } else if (byte & 0xF8) == 0xF0 {
        4
    } else {
        1
    }
}

/// Returns the index of the first non-continuation UTF-8 byte in `bytes`.
pub fn first_utf8_boundary(bytes: &[u8]) -> usize {
    let mut start = 0;
    while start < bytes.len() && is_utf8_continuation(bytes[start]) {
        start += 1;
    }
    start
}

/// Returns the largest prefix length that does not end with a truncated multi-byte UTF-8 sequence.
pub fn last_complete_utf8_end(bytes: &[u8]) -> usize {
    if bytes.is_empty() {
        return 0;
    }
    let len = bytes.len();
    let mut lead_idx = len - 1;
    let mut continuations = 0usize;
    while continuations < 3 && is_utf8_continuation(bytes[lead_idx]) {
        if lead_idx == 0 {
            return len;
        }
        lead_idx -= 1;
        continuations += 1;
    }
    let expected_width = utf8_lead_byte_width(bytes[lead_idx]);
    if expected_width > 1 && lead_idx + expected_width > len {
        lead_idx
    } else {
        len
    }
}

/// Keeps at most `max_bytes` from the tail of `bytes`, aligned to the first valid UTF-8 boundary.
pub fn trim_trailing_utf8_bytes(bytes: &[u8], max_bytes: usize) -> &[u8] {
    if max_bytes == 0 {
        return &[];
    }
    if bytes.len() <= max_bytes {
        return bytes;
    }
    let tail = &bytes[bytes.len() - max_bytes..];
    let skip = first_utf8_boundary(tail);
    &tail[skip..]
}

/// Decodes a tail slice, skipping leading continuation bytes of a split UTF-8 character.
pub fn decode_from_first_utf8_boundary(bytes: &[u8]) -> String {
    let skip = first_utf8_boundary(bytes);
    String::from_utf8_lossy(&bytes[skip..]).into_owned()
}

/// Bounded byte-level rolling scrollback buffer with monotonic stream offsets and UTF-8 alignment.
#[derive(Debug, Clone)]
pub struct PtyScrollbackBuffer {
    max_bytes: usize,
    ring: VecDeque<u8>,
    total_bytes_written: u64,
    dropped_bytes: u64,
}

impl PtyScrollbackBuffer {
    pub fn new(max_bytes: usize) -> Self {
        let bounded = max_bytes.min(HARD_MAX_SCROLLBACK_BYTES);
        Self {
            max_bytes: bounded,
            ring: VecDeque::new(),
            total_bytes_written: 0,
            dropped_bytes: 0,
        }
    }

    pub fn max_bytes(&self) -> usize {
        self.max_bytes
    }

    pub fn retained_bytes(&self) -> usize {
        self.ring.len()
    }

    pub fn start_offset(&self) -> u64 {
        self.total_bytes_written
            .saturating_sub(self.ring.len() as u64)
    }

    pub fn end_offset(&self) -> u64 {
        self.total_bytes_written
    }

    pub fn stats(&self) -> ScrollbackStats {
        ScrollbackStats {
            max_bytes: self.max_bytes,
            retained_bytes: self.ring.len(),
            total_bytes_written: self.total_bytes_written,
            dropped_bytes: self.dropped_bytes,
            truncated: self.dropped_bytes > 0,
            start_offset: self.start_offset(),
            end_offset: self.total_bytes_written,
        }
    }

    /// Appends raw bytes, evicting oldest bytes when `max_bytes` is exceeded and aligning the head
    /// to a valid UTF-8 lead byte. Trailing partial UTF-8 bytes are preserved across chunk boundaries.
    pub fn append(&mut self, bytes: &[u8]) -> ScrollbackStats {
        if bytes.is_empty() {
            return self.stats();
        }
        self.total_bytes_written = self.total_bytes_written.saturating_add(bytes.len() as u64);

        if self.max_bytes == 0 {
            self.dropped_bytes = self.dropped_bytes.saturating_add(bytes.len() as u64);
            return self.stats();
        }

        if bytes.len() >= self.max_bytes {
            let evicted_existing = self.ring.len() as u64;
            let excess_new = (bytes.len() - self.max_bytes) as u64;
            let raw_tail = &bytes[bytes.len() - self.max_bytes..];
            let utf8_skip = first_utf8_boundary(raw_tail);
            self.dropped_bytes = self
                .dropped_bytes
                .saturating_add(evicted_existing)
                .saturating_add(excess_new)
                .saturating_add(utf8_skip as u64);
            self.ring.clear();
            self.ring.extend(&raw_tail[utf8_skip..]);
            return self.stats();
        }

        let overflow = self
            .ring
            .len()
            .saturating_add(bytes.len())
            .saturating_sub(self.max_bytes);
        if overflow > 0 {
            self.ring.drain(..overflow);
            self.dropped_bytes = self.dropped_bytes.saturating_add(overflow as u64);
        }
        self.ring.extend(bytes);
        if overflow > 0 {
            self.align_front_to_utf8_boundary();
        }
        self.stats()
    }

    pub fn clear(&mut self) -> ScrollbackStats {
        self.dropped_bytes = self.dropped_bytes.saturating_add(self.ring.len() as u64);
        self.ring.clear();
        self.stats()
    }

    pub fn resize_limit(&mut self, new_max_bytes: usize) -> ScrollbackStats {
        let bounded = new_max_bytes.min(HARD_MAX_SCROLLBACK_BYTES);
        self.max_bytes = bounded;
        if self.ring.len() > bounded {
            let excess = self.ring.len() - bounded;
            self.ring.drain(..excess);
            self.dropped_bytes = self.dropped_bytes.saturating_add(excess as u64);
            self.align_front_to_utf8_boundary();
        }
        self.stats()
    }

    pub fn read_tail(&self, max_bytes: Option<usize>) -> ScrollbackSlice {
        let requested = max_bytes.unwrap_or(self.ring.len()).min(self.ring.len());
        if requested == 0 {
            return ScrollbackSlice {
                data: String::new(),
                byte_len: 0,
                start_offset: self.total_bytes_written,
                end_offset: self.total_bytes_written,
                gap_bytes: 0,
                has_more: false,
                retained_bytes: self.ring.len(),
                dropped_bytes: self.dropped_bytes,
                truncated: self.dropped_bytes > 0,
            };
        }

        let rel_start = self.ring.len() - requested;
        let raw = self.copy_range(rel_start, requested);
        let skip = first_utf8_boundary(&raw);
        let aligned = &raw[skip..];
        let start_offset = self.total_bytes_written - aligned.len() as u64;
        ScrollbackSlice {
            data: String::from_utf8_lossy(aligned).into_owned(),
            byte_len: aligned.len(),
            start_offset,
            end_offset: self.total_bytes_written,
            gap_bytes: 0,
            has_more: false,
            retained_bytes: self.ring.len(),
            dropped_bytes: self.dropped_bytes,
            truncated: self.dropped_bytes > 0,
        }
    }

    pub fn read_slice(&self, offset: u64, max_bytes: usize) -> ScrollbackSlice {
        let available_start = self.start_offset();
        let available_end = self.total_bytes_written;

        if offset >= available_end || max_bytes == 0 {
            let clamped = offset.min(available_end);
            return ScrollbackSlice {
                data: String::new(),
                byte_len: 0,
                start_offset: clamped,
                end_offset: clamped,
                gap_bytes: 0,
                has_more: offset < available_end,
                retained_bytes: self.ring.len(),
                dropped_bytes: self.dropped_bytes,
                truncated: self.dropped_bytes > 0,
            };
        }

        let clamped_start = offset.max(available_start);
        let gap_bytes = clamped_start.saturating_sub(offset);
        let rel_start = (clamped_start - available_start) as usize;
        let remaining = self.ring.len().saturating_sub(rel_start);
        let take_len = remaining.min(max_bytes);
        let raw = self.copy_range(rel_start, take_len);

        let lead_skip = first_utf8_boundary(&raw);
        let body = &raw[lead_skip..];
        let hits_stream_end = rel_start + take_len >= self.ring.len();
        let end_len = if hits_stream_end {
            body.len()
        } else {
            last_complete_utf8_end(body)
        };
        let aligned = &body[..end_len];
        let slice_start = clamped_start + lead_skip as u64;
        let slice_end = slice_start + aligned.len() as u64;

        ScrollbackSlice {
            data: String::from_utf8_lossy(aligned).into_owned(),
            byte_len: aligned.len(),
            start_offset: slice_start,
            end_offset: slice_end,
            gap_bytes,
            has_more: slice_end < available_end,
            retained_bytes: self.ring.len(),
            dropped_bytes: self.dropped_bytes,
            truncated: self.dropped_bytes > 0,
        }
    }

    fn align_front_to_utf8_boundary(&mut self) {
        while let Some(&front) = self.ring.front() {
            if is_utf8_continuation(front) {
                self.ring.pop_front();
                self.dropped_bytes = self.dropped_bytes.saturating_add(1);
            } else {
                break;
            }
        }
    }

    fn copy_range(&self, start: usize, len: usize) -> Vec<u8> {
        let mut out = Vec::with_capacity(len);
        let (first, second) = self.ring.as_slices();
        if start < first.len() {
            let take_first = (first.len() - start).min(len);
            out.extend_from_slice(&first[start..start + take_first]);
            let rem = len - take_first;
            if rem > 0 {
                out.extend_from_slice(&second[..rem]);
            }
        } else {
            let second_start = start - first.len();
            out.extend_from_slice(&second[second_start..second_start + len]);
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retains_all_bytes_within_capacity() {
        let mut buf = PtyScrollbackBuffer::new(64);
        let stats = buf.append(b"hello world\n");
        assert_eq!(stats.retained_bytes, 12);
        assert_eq!(stats.total_bytes_written, 12);
        assert_eq!(stats.dropped_bytes, 0);
        assert!(!stats.truncated);

        let tail = buf.read_tail(None);
        assert_eq!(tail.data, "hello world\n");
        assert_eq!(tail.start_offset, 0);
        assert_eq!(tail.end_offset, 12);
    }

    #[test]
    fn evicts_oldest_bytes_and_aligns_utf8_head_boundary() {
        // "A中B文" => 'A'(1) + '中'(3) + 'B'(1) + '文'(3) = 8 bytes
        let mut buf = PtyScrollbackBuffer::new(6);
        let stats = buf.append("A中B文".as_bytes());
        // Last 6 bytes would start inside '中' (continuation bytes 0xB8, 0xAD), so '中' is skipped.
        assert!(stats.truncated);
        assert_eq!(stats.total_bytes_written, 8);
        assert_eq!(stats.retained_bytes, 4);
        assert_eq!(stats.dropped_bytes, 4);

        let tail = buf.read_tail(None);
        assert_eq!(tail.data, "B文");
        assert_eq!(tail.start_offset, 4);
        assert_eq!(tail.end_offset, 8);
    }

    #[test]
    fn reassembles_multibyte_utf8_split_across_appends() {
        let mut buf = PtyScrollbackBuffer::new(32);
        let emoji = "🚀".as_bytes(); // 4 bytes
        buf.append(b"ok:");
        buf.append(&emoji[..2]);
        buf.append(&emoji[2..]);
        buf.append(b"!");

        let tail = buf.read_tail(None);
        assert_eq!(tail.data, "ok:🚀!");
        assert_eq!(tail.byte_len, 8);
    }

    #[test]
    fn incremental_eviction_preserves_utf8_boundary() {
        let mut buf = PtyScrollbackBuffer::new(7);
        buf.append("中".as_bytes()); // 3 bytes
        buf.append("文".as_bytes()); // 6 bytes
        // Adding "!" (1 byte) fits (7 bytes)
        buf.append(b"!");
        assert_eq!(buf.read_tail(None).data, "中文!");

        // Adding "x" (1 byte) forces eviction of 1 byte (0xE4), leaving 2 continuation bytes of '中'
        // which must also be evicted to keep UTF-8 boundary intact.
        let stats = buf.append(b"x");
        assert_eq!(buf.read_tail(None).data, "文!x");
        assert_eq!(stats.dropped_bytes, 3);
        assert_eq!(stats.retained_bytes, 5);
    }

    #[test]
    fn read_slice_avoids_splitting_multibyte_char_and_reports_gaps() {
        let mut buf = PtyScrollbackBuffer::new(10);
        // "01234" (5) + "中" (3) + "文" (3) = 11 bytes -> evicts '0' (1 byte), retains "1234中文" (10 bytes)
        buf.append("01234中文".as_bytes());

        // Reading from offset 0 should report gap_bytes = 1 and start at offset 1.
        // max_bytes = 5 would land 1 byte into '中' ("1234" + 0xE4), so it trims back to "1234".
        let s1 = buf.read_slice(0, 5);
        assert_eq!(s1.gap_bytes, 1);
        assert_eq!(s1.start_offset, 1);
        assert_eq!(s1.end_offset, 5);
        assert_eq!(s1.data, "1234");
        assert!(s1.has_more);

        // Continue from s1.end_offset with max_bytes = 4 -> gets "中" (3 bytes), avoids splitting '文'.
        let s2 = buf.read_slice(s1.end_offset, 4);
        assert_eq!(s2.gap_bytes, 0);
        assert_eq!(s2.data, "中");
        assert_eq!(s2.start_offset, 5);
        assert_eq!(s2.end_offset, 8);
        assert!(s2.has_more);

        // Final slice reads "文".
        let s3 = buf.read_slice(s2.end_offset, 16);
        assert_eq!(s3.data, "文");
        assert_eq!(s3.start_offset, 8);
        assert_eq!(s3.end_offset, 11);
        assert!(!s3.has_more);
    }

    #[test]
    fn clear_and_resize_limit_maintain_monotonic_offsets() {
        let mut buf = PtyScrollbackBuffer::new(32);
        buf.append(b"abcdefghij"); // 10 bytes
        let resized = buf.resize_limit(4);
        assert_eq!(resized.retained_bytes, 4);
        assert_eq!(resized.dropped_bytes, 6);
        assert_eq!(buf.read_tail(None).data, "ghij");

        let cleared = buf.clear();
        assert_eq!(cleared.retained_bytes, 0);
        assert_eq!(cleared.dropped_bytes, 10);
        assert_eq!(cleared.total_bytes_written, 10);

        buf.append(b"XY");
        let tail = buf.read_tail(None);
        assert_eq!(tail.data, "XY");
        assert_eq!(tail.start_offset, 10);
        assert_eq!(tail.end_offset, 12);
    }

    #[test]
    fn trim_trailing_utf8_matches_ts_snapshot_semantics() {
        let text = "abc中文def";
        let trimmed = trim_trailing_utf8_bytes(text.as_bytes(), 7);
        // 'c'(1) + '中'(3) + '文'(3) + 'd'(1) + 'e'(1) + 'f'(1) -> tail 7 bytes starts inside '中'
        // Wait: "中文def" is 3+3+3=9 bytes; last 7 bytes = [0xAD, '文'(3), 'd', 'e', 'f'] -> skips 0xAD -> "文def"
        assert_eq!(std::str::from_utf8(trimmed).unwrap(), "文def");
    }
}
