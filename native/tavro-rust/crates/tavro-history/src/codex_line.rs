use memchr::memchr;

pub(crate) const MAX_RECORD_BYTES: usize = 16 * 1024 * 1024;
const HEAD_CAPTURE_CHARS: usize = 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FramedLine {
    pub(crate) line: String,
    pub(crate) byte_length: usize,
    pub(crate) terminated: bool,
}

/// Streaming raw-byte line framer matching Node's `splitTranscriptStreamLines` semantics:
/// - Tracks exact physical source bytes (including `\n`) separately from lossy UTF-8 decoded size.
/// - Preserves `\r` (strips only `\n`), matching `splitTranscriptStreamLines`.
/// - Decodes invalid UTF-8 with Unicode maximal-subpart `\u{FFFD}` replacement across chunk splits.
/// - Replaces oversized `compacted` checkpoint lines via `COMPACTED_RECORD_HEAD` without buffering.
pub(crate) struct CodexLineFramer {
    max_record_bytes: usize,
    allow_compacted_stand_in: bool,
    pending_utf8: [u8; 4],
    pending_utf8_len: usize,
    decoded_line: String,
    decoded_bytes: usize,
    source_bytes: usize,
    stand_in: Option<String>,
}

impl CodexLineFramer {
    pub(crate) fn new(max_record_bytes: usize) -> Self {
        Self::with_options(max_record_bytes, true)
    }

    pub(crate) fn new_strict(max_record_bytes: usize) -> Self {
        Self::with_options(max_record_bytes, false)
    }

    fn with_options(max_record_bytes: usize, allow_compacted_stand_in: bool) -> Self {
        Self {
            max_record_bytes,
            allow_compacted_stand_in,
            pending_utf8: [0; 4],
            pending_utf8_len: 0,
            decoded_line: String::new(),
            decoded_bytes: 0,
            source_bytes: 0,
            stand_in: None,
        }
    }

    pub(crate) fn push_chunk(
        &mut self,
        chunk: &[u8],
        mut emit: impl FnMut(FramedLine) -> Result<(), String>,
    ) -> Result<(), String> {
        let mut cursor = 0;
        while cursor < chunk.len() {
            if let Some(rel_nl) = memchr(b'\n', &chunk[cursor..]) {
                let nl_pos = cursor + rel_nl;
                self.push_line_bytes(&chunk[cursor..nl_pos])?;
                self.flush_pending_utf8()?;
                self.source_bytes += (nl_pos - cursor) + 1;
                let line = self
                    .stand_in
                    .take()
                    .unwrap_or_else(|| std::mem::take(&mut self.decoded_line));
                let byte_length = self.source_bytes;
                self.decoded_line.clear();
                self.decoded_bytes = 0;
                self.source_bytes = 0;
                emit(FramedLine {
                    line,
                    byte_length,
                    terminated: true,
                })?;
                cursor = nl_pos + 1;
            } else {
                self.push_line_bytes(&chunk[cursor..])?;
                self.source_bytes += chunk.len() - cursor;
                break;
            }
        }
        Ok(())
    }

    pub(crate) fn finish(
        &mut self,
        mut emit: impl FnMut(FramedLine) -> Result<(), String>,
    ) -> Result<(), String> {
        self.flush_pending_utf8()?;
        let line = self
            .stand_in
            .take()
            .unwrap_or_else(|| std::mem::take(&mut self.decoded_line));
        let byte_length = self.source_bytes;
        self.decoded_line.clear();
        self.decoded_bytes = 0;
        self.source_bytes = 0;
        emit(FramedLine {
            line,
            byte_length,
            terminated: false,
        })
    }

    fn push_line_bytes(&mut self, bytes: &[u8]) -> Result<(), String> {
        let mut slice = bytes;
        while !slice.is_empty() {
            if self.stand_in.is_some() {
                // Oversized compacted record already replaced; discard remaining line bytes.
                self.pending_utf8_len = 0;
                return Ok(());
            }
            if self.pending_utf8_len > 0 {
                let mut combined = [0u8; 8];
                let take = slice.len().min(4);
                combined[..self.pending_utf8_len]
                    .copy_from_slice(&self.pending_utf8[..self.pending_utf8_len]);
                combined[self.pending_utf8_len..self.pending_utf8_len + take]
                    .copy_from_slice(&slice[..take]);
                let total = self.pending_utf8_len + take;
                let consumed = self.decode_streaming(&combined[..total])?;
                let rem_len = total - consumed;
                debug_assert!(rem_len < 4);
                self.pending_utf8[..rem_len].copy_from_slice(&combined[consumed..total]);
                self.pending_utf8_len = rem_len;
                slice = &slice[take..];
            } else {
                let consumed = self.decode_streaming(slice)?;
                let rem = &slice[consumed..];
                debug_assert!(rem.len() < 4);
                self.pending_utf8[..rem.len()].copy_from_slice(rem);
                self.pending_utf8_len = rem.len();
                break;
            }
        }
        Ok(())
    }

    /// Decodes valid UTF-8 and complete invalid sequences; leaves only an incomplete trailing
    /// multi-byte sequence (< 4 bytes) unconsumed for the next chunk or EOF.
    fn decode_streaming(&mut self, bytes: &[u8]) -> Result<usize, String> {
        let mut pos = 0;
        while pos < bytes.len() {
            match std::str::from_utf8(&bytes[pos..]) {
                Ok(valid) => {
                    self.append_decoded(valid)?;
                    pos = bytes.len();
                }
                Err(error) => {
                    let valid_len = error.valid_up_to();
                    if valid_len > 0 {
                        // SAFETY: `valid_up_to()` guarantees valid UTF-8.
                        let valid =
                            std::str::from_utf8(&bytes[pos..pos + valid_len]).expect("valid utf8");
                        self.append_decoded(valid)?;
                        pos += valid_len;
                    }
                    if let Some(error_len) = error.error_len() {
                        self.append_decoded("\u{FFFD}")?;
                        pos += error_len;
                    } else {
                        // Incomplete multi-byte sequence at the end of `bytes`.
                        break;
                    }
                }
            }
        }
        Ok(pos)
    }

    fn flush_pending_utf8(&mut self) -> Result<(), String> {
        if self.pending_utf8_len == 0 {
            return Ok(());
        }
        let len = self.pending_utf8_len;
        self.pending_utf8_len = 0;
        if self.stand_in.is_some() {
            return Ok(());
        }
        let mut buf = [0u8; 4];
        buf[..len].copy_from_slice(&self.pending_utf8[..len]);
        let decoded = String::from_utf8_lossy(&buf[..len]);
        self.append_decoded(&decoded)
    }

    fn append_decoded(&mut self, text: &str) -> Result<(), String> {
        if self.stand_in.is_some() {
            return Ok(());
        }
        self.decoded_bytes += text.len();
        if self.decoded_bytes > self.max_record_bytes {
            if self.allow_compacted_stand_in {
                let mut head = String::new();
                for ch in self.decoded_line.chars().chain(text.chars()).take(HEAD_CAPTURE_CHARS) {
                    head.push(ch);
                }
                self.decoded_line.clear();
                if let Some(replacement) = replace_oversized_compacted(&head) {
                    self.stand_in = Some(replacement);
                    return Ok(());
                }
            } else {
                self.decoded_line.clear();
            }
            return Err(format!(
                "Session transcript record exceeds {} byte limit",
                self.max_record_bytes
            ));
        }
        self.decoded_line.push_str(text);
        Ok(())
    }
}

/// Matches `^\{"timestamp":"[^"\\]*",(?:"ordinal":\d+,)?"type":"compacted","payload":\{`
/// and returns `<matched>}}`, matching `codex-local-history.ts`.
pub(crate) fn replace_oversized_compacted(head: &str) -> Option<String> {
    let bytes = head.as_bytes();
    let mut i = 0;
    let prefix = b"{\"timestamp\":\"";
    if !bytes.starts_with(prefix) {
        return None;
    }
    i += prefix.len();
    while i < bytes.len() && bytes[i] != b'"' && bytes[i] != b'\\' {
        i += 1;
    }
    if i >= bytes.len() || bytes[i] != b'"' {
        return None;
    }
    i += 1;
    if i >= bytes.len() || bytes[i] != b',' {
        return None;
    }
    i += 1;
    let ordinal_prefix = b"\"ordinal\":";
    if bytes[i..].starts_with(ordinal_prefix) {
        i += ordinal_prefix.len();
        let digits_start = i;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
        if i == digits_start || i >= bytes.len() || bytes[i] != b',' {
            return None;
        }
        i += 1;
    }
    let tail = b"\"type\":\"compacted\",\"payload\":{";
    if !bytes[i..].starts_with(tail) {
        return None;
    }
    i += tail.len();
    let mut out = String::with_capacity(i + 2);
    out.push_str(&head[..i]);
    out.push_str("}}");
    Some(out)
}
