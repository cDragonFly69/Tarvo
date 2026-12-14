//! Bounded POSIX shell command wrapping with `printf %b` chunking and pure-Rust
//! RFC 1952 gzip + RFC 1951 dynamic-Huffman DEFLATE compression.
//!
//! Matches `src/main/ssh/remote-exec/ssh-posix-command-wrapper.ts` and
//! `src/shared/shell/launch/posix-printf-encoding.ts`.

use crate::ssh_host_keys::encode_base64;
use std::collections::BinaryHeap;

pub const POSIX_PRINTF_RECORD_MAX_BYTES: usize = 1_024;
pub const REMOTE_COMMAND_COMPRESSION_THRESHOLD_BYTES: usize = 8_000;
pub const REMOTE_COMMAND_DECODER_UNAVAILABLE_EXIT: u8 = 125;
pub const REMOTE_COMMAND_DECODER_UNAVAILABLE: &str = "TAVRO_COMMAND_DECODER_UNAVAILABLE";
pub const MAX_REMOTE_COMMAND_BYTES: usize = 8 * 1024 * 1024;

/// POSIX sh single-quoting: each `'` closes the quote, is escaped, and reopens it (`'\''`).
pub fn quote_posix_shell(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('\'');
    for ch in value.chars() {
        if ch == '\'' {
            out.push_str("'\\''");
        } else {
            out.push(ch);
        }
    }
    out.push('\'');
    out
}

/// Splits a command into byte-bounded `printf %b` records (<= 1,024 UTF-8 bytes each).
pub fn encode_posix_printf_records(command: &str) -> Vec<String> {
    let mut chunks = Vec::new();
    let mut chunk = String::new();
    let mut chunk_bytes = 0usize;

    for ch in command.chars() {
        let cp = ch as u32;
        let is_safe_printable_ascii =
            (0x20..=0x7E).contains(&cp) && !matches!(cp, 0x21 | 0x27 | 0x5C);
        let (encoded_ascii, encoded_bytes) = if cp > 0x7F || is_safe_printable_ascii {
            (None, ch.len_utf8())
        } else {
            let esc = format!("\\0{cp:03o}");
            let len = esc.len();
            (Some(esc), len)
        };

        if chunk_bytes + encoded_bytes > POSIX_PRINTF_RECORD_MAX_BYTES {
            chunks.push(std::mem::take(&mut chunk));
            chunk_bytes = 0;
        }
        if let Some(esc) = encoded_ascii {
            chunk.push_str(&esc);
        } else {
            chunk.push(ch);
        }
        chunk_bytes += encoded_bytes;
    }

    chunks.push(chunk);
    chunks
}

/// Wraps a command for POSIX `/bin/sh` execution, optionally compressing long commands
/// with gzip + base64 when compression reduces the wrapped byte size.
pub fn wrap_remote_command_for_posix_shell(
    command: &str,
    compress: bool,
) -> Result<String, String> {
    if command.len() > MAX_REMOTE_COMMAND_BYTES {
        return Err(format!(
            "Remote command length {} exceeds limit {MAX_REMOTE_COMMAND_BYTES}",
            command.len()
        ));
    }

    let encoded_chunks = encode_posix_printf_records(command);
    let run_decoded = r#"decoded=${decoded%_}; exec /bin/sh -c "$decoded""#;
    let decode_and_run = format!(r#"decoded=$(printf %b "$@" && printf _) || exit $?; {run_decoded}"#);
    let chunk_arguments = encoded_chunks
        .iter()
        .map(|c| quote_posix_shell(c))
        .collect::<Vec<_>>()
        .join(" ");
    let wrapped = format!(
        "exec /bin/sh -c {} tavro-command {}",
        quote_posix_shell(&decode_and_run),
        chunk_arguments
    );

    if !compress || wrapped.len() <= REMOTE_COMMAND_COMPRESSION_THRESHOLD_BYTES {
        return Ok(wrapped);
    }

    let compressed_b64 = encode_base64(&gzip_compress(command.as_bytes()));
    let compressed_arguments = encode_posix_printf_records(&compressed_b64)
        .iter()
        .map(|c| quote_posix_shell(c))
        .collect::<Vec<_>>()
        .join(" ");

    let decompress_and_run = format!(
        "command -v base64 >/dev/null 2>&1 && command -v gzip >/dev/null 2>&1 || \
         {{ echo {REMOTE_COMMAND_DECODER_UNAVAILABLE} >&2; exit {REMOTE_COMMAND_DECODER_UNAVAILABLE_EXIT}; }}; \
         decoded=$(printf %s \"$@\" | {{ base64 -d 2>/dev/null || base64 -D; }} | gzip -dc && printf _) || \
         exit $?; {run_decoded}"
    );
    let compressed_wrapped = format!(
        "exec /bin/sh -c {} tavro-command {}",
        quote_posix_shell(&decompress_and_run),
        compressed_arguments
    );

    if compressed_wrapped.len() < wrapped.len() {
        Ok(compressed_wrapped)
    } else {
        Ok(wrapped)
    }
}

// ---------------------------------------------------------------------------
// Pure-Rust RFC 1952 Gzip + RFC 1951 Dynamic Huffman + LZ77 Compressor
// ---------------------------------------------------------------------------

pub fn gzip_compress(data: &[u8]) -> Vec<u8> {
    let crc = crc32(data);
    let deflate = deflate_compress(data);
    let mut out = Vec::with_capacity(10 + deflate.len() + 8);
    // RFC 1952 minimal gzip header: ID1, ID2, CM=deflate, FLG=0, MTIME=0, XFL=0, OS=255
    out.extend_from_slice(&[0x1F, 0x8B, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xFF]);
    out.extend_from_slice(&deflate);
    out.extend_from_slice(&crc.to_le_bytes());
    out.extend_from_slice(&(data.len() as u32).to_le_bytes());
    out
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &byte in data {
        crc ^= byte as u32;
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    !crc
}

#[derive(Clone, Copy)]
enum Token {
    Literal(u8),
    Match { length: u16, distance: u16 },
}

const WINDOW_SIZE: usize = 32_768;
const HASH_BITS: usize = 15;
const HASH_SIZE: usize = 1 << HASH_BITS;
const MAX_CHAIN: usize = 32;

fn lz77_tokenize(data: &[u8]) -> Vec<Token> {
    let n = data.len();
    let mut tokens = Vec::with_capacity(n / 2 + 16);
    let mut head = vec![u32::MAX; HASH_SIZE];
    let mut prev = vec![u32::MAX; WINDOW_SIZE];

    let hash3 = |pos: usize| -> usize {
        (((data[pos] as usize) << 10) ^ ((data[pos + 1] as usize) << 5) ^ (data[pos + 2] as usize))
            & (HASH_SIZE - 1)
    };

    let mut pos = 0usize;
    while pos < n {
        let mut best_len = 0usize;
        let mut best_dist = 0usize;

        if pos + 3 <= n {
            let h = hash3(pos);
            let mut candidate = head[h];
            prev[pos & (WINDOW_SIZE - 1)] = candidate;
            head[h] = pos as u32;

            let max_len = (n - pos).min(258);
            let mut chain = 0usize;
            while candidate != u32::MAX && chain < MAX_CHAIN {
                let cpos = candidate as usize;
                let dist = pos.saturating_sub(cpos);
                if dist == 0 || dist > WINDOW_SIZE {
                    break;
                }
                if data[cpos] == data[pos]
                    && data[cpos + best_len.min(max_len - 1)]
                        == data[pos + best_len.min(max_len - 1)]
                {
                    let mut len = 0usize;
                    while len < max_len && data[cpos + len] == data[pos + len] {
                        len += 1;
                    }
                    if len >= 3 && len > best_len {
                        best_len = len;
                        best_dist = dist;
                        if len == max_len {
                            break;
                        }
                    }
                }
                let next = prev[cpos & (WINDOW_SIZE - 1)];
                if next >= candidate {
                    break;
                }
                candidate = next;
                chain += 1;
            }
        }

        if best_len >= 3 {
            tokens.push(Token::Match {
                length: best_len as u16,
                distance: best_dist as u16,
            });
            let end = (pos + best_len).min(n);
            for p in (pos + 1)..end {
                if p + 3 <= n {
                    let h = hash3(p);
                    prev[p & (WINDOW_SIZE - 1)] = head[h];
                    head[h] = p as u32;
                }
            }
            pos = end;
        } else {
            tokens.push(Token::Literal(data[pos]));
            pos += 1;
        }
    }

    tokens
}

struct BitWriter {
    bytes: Vec<u8>,
    acc: u64,
    bits: u32,
}

impl BitWriter {
    fn new() -> Self {
        Self {
            bytes: Vec::new(),
            acc: 0,
            bits: 0,
        }
    }

    fn write_bits(&mut self, value: u32, count: u8) {
        self.acc |= (value as u64) << self.bits;
        self.bits += count as u32;
        while self.bits >= 8 {
            self.bytes.push((self.acc & 0xFF) as u8);
            self.acc >>= 8;
            self.bits -= 8;
        }
    }

    fn write_huffman(&mut self, code: u16, len: u8) {
        // RFC 1951 Huffman codes are written MSB-first (bit-reversed into LSB-first stream).
        let mut rev = 0u32;
        for i in 0..len {
            if (code & (1 << (len - 1 - i))) != 0 {
                rev |= 1 << i;
            }
        }
        self.write_bits(rev, len);
    }

    fn finish(mut self) -> Vec<u8> {
        if self.bits > 0 {
            self.bytes.push((self.acc & 0xFF) as u8);
        }
        self.bytes
    }
}

fn length_symbol(length: u16) -> (usize, u8, u16) {
    const BASE: [u16; 29] = [
        3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115,
        131, 163, 195, 227, 258,
    ];
    const EXTRA: [u8; 29] = [
        0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
    ];
    for i in (0..29).rev() {
        if length >= BASE[i] {
            return (257 + i, EXTRA[i], length - BASE[i]);
        }
    }
    (257, 0, 0)
}

fn distance_symbol(distance: u16) -> (usize, u8, u16) {
    const BASE: [u16; 30] = [
        1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537,
        2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
    ];
    const EXTRA: [u8; 30] = [
        0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12,
        13, 13,
    ];
    for i in (0..30).rev() {
        if distance >= BASE[i] {
            return (i, EXTRA[i], distance - BASE[i]);
        }
    }
    (0, 0, 0)
}

#[derive(Eq, PartialEq)]
struct HeapNode {
    freq: u64,
    idx: usize,
}

impl Ord for HeapNode {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        // Min-heap by frequency, then index.
        other
            .freq
            .cmp(&self.freq)
            .then_with(|| other.idx.cmp(&self.idx))
    }
}

impl PartialOrd for HeapNode {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

/// Builds length-limited canonical Huffman bit lengths satisfying Kraft's inequality.
fn build_huffman_lengths(freqs: &[u64], max_bits: u8) -> Vec<u8> {
    let n = freqs.len();
    let mut lengths = vec![0u8; n];
    let active: Vec<usize> = (0..n).filter(|&i| freqs[i] > 0).collect();

    if active.is_empty() {
        return lengths;
    }
    if active.len() == 1 {
        lengths[active[0]] = 1;
        return lengths;
    }

    // Standard Huffman tree construction.
    let mut parent = vec![usize::MAX; n * 2];
    let mut heap = BinaryHeap::new();
    for &sym in &active {
        heap.push(HeapNode {
            freq: freqs[sym],
            idx: sym,
        });
    }
    let mut next_internal = n;
    while heap.len() > 1 {
        let left = heap.pop().unwrap();
        let right = heap.pop().unwrap();
        let node = next_internal;
        next_internal += 1;
        parent[left.idx] = node;
        parent[right.idx] = node;
        heap.push(HeapNode {
            freq: left.freq + right.freq,
            idx: node,
        });
    }

    let mut overflow = false;
    for &sym in &active {
        let mut depth = 0u8;
        let mut cur = sym;
        while parent[cur] != usize::MAX {
            depth = depth.saturating_add(1);
            cur = parent[cur];
        }
        if depth > max_bits {
            lengths[sym] = max_bits;
            overflow = true;
        } else {
            lengths[sym] = depth;
        }
    }

    if overflow {
        let target: i64 = 1i64 << max_bits;
        let mut kraft: i64 = active
            .iter()
            .map(|&s| 1i64 << (max_bits - lengths[s]))
            .sum();

        // First reduce excess by deepening symbols below max_bits.
        while kraft > target {
            let mut best: Option<usize> = None;
            for &sym in &active {
                if lengths[sym] < max_bits {
                    match best {
                        None => best = Some(sym),
                        Some(b) if lengths[sym] > lengths[b] => best = Some(sym),
                        _ => {}
                    }
                }
            }
            let sym = best.expect("valid Huffman alphabet fits within max_bits");
            lengths[sym] += 1;
            kraft -= 1i64 << (max_bits - lengths[sym]);
        }

        // If we undershot, shorten symbols to restore exact Kraft equality.
        while kraft < target {
            let deficit = target - kraft;
            let mut best: Option<usize> = None;
            for &sym in &active {
                if lengths[sym] > 1 {
                    let gain = 1i64 << (max_bits - lengths[sym]);
                    if gain <= deficit {
                        match best {
                            None => best = Some(sym),
                            Some(b) if lengths[sym] < lengths[b] => best = Some(sym),
                            _ => {}
                        }
                    }
                }
            }
            let Some(sym) = best else {
                break;
            };
            kraft += 1i64 << (max_bits - lengths[sym]);
            lengths[sym] -= 1;
        }
    }

    lengths
}

fn build_canonical_codes(lengths: &[u8], max_bits: usize) -> Vec<u16> {
    let mut bl_count = vec![0u16; max_bits + 1];
    for &len in lengths {
        if len > 0 {
            bl_count[len as usize] += 1;
        }
    }
    let mut next_code = vec![0u16; max_bits + 1];
    let mut code = 0u16;
    for bits in 1..=max_bits {
        code = code.wrapping_add(bl_count[bits - 1]) << 1;
        next_code[bits] = code;
    }
    let mut codes = vec![0u16; lengths.len()];
    for (sym, &len) in lengths.iter().enumerate() {
        if len > 0 {
            codes[sym] = next_code[len as usize];
            next_code[len as usize] = next_code[len as usize].wrapping_add(1);
        }
    }
    codes
}

fn rle_encode_code_lengths(lengths: &[u8]) -> Vec<(u8, u8, u8)> {
    // Returns tuples of (symbol 0..=18, extra_bits_count, extra_bits_value).
    let mut out = Vec::new();
    let mut i = 0;
    while i < lengths.len() {
        let len = lengths[i];
        let mut run = 1usize;
        while i + run < lengths.len() && lengths[i + run] == len {
            run += 1;
        }
        if len == 0 {
            let mut rem = run;
            while rem >= 11 {
                let take = rem.min(138);
                out.push((18, 7, (take - 11) as u8));
                rem -= take;
            }
            while rem >= 3 {
                let take = rem.min(10);
                out.push((17, 3, (take - 3) as u8));
                rem -= take;
            }
            for _ in 0..rem {
                out.push((0, 0, 0));
            }
        } else {
            out.push((len, 0, 0));
            let mut rem = run - 1;
            while rem >= 3 {
                let take = rem.min(6);
                out.push((16, 2, (take - 3) as u8));
                rem -= take;
            }
            for _ in 0..rem {
                out.push((len, 0, 0));
            }
        }
        i += run;
    }
    out
}

fn deflate_compress(data: &[u8]) -> Vec<u8> {
    let tokens = lz77_tokenize(data);

    let mut lit_freqs = [0u64; 286];
    let mut dist_freqs = [0u64; 30];
    for &tok in &tokens {
        match tok {
            Token::Literal(b) => lit_freqs[b as usize] += 1,
            Token::Match { length, distance } => {
                let (lsym, _, _) = length_symbol(length);
                let (dsym, _, _) = distance_symbol(distance);
                lit_freqs[lsym] += 1;
                dist_freqs[dsym] += 1;
            }
        }
    }
    lit_freqs[256] = 1; // End-of-block

    let lit_lengths = build_huffman_lengths(&lit_freqs, 15);
    let mut dist_lengths = build_huffman_lengths(&dist_freqs, 15);
    if dist_lengths.iter().all(|&l| l == 0) {
        dist_lengths[0] = 1;
    }

    let lit_codes = build_canonical_codes(&lit_lengths, 15);
    let dist_codes = build_canonical_codes(&dist_lengths, 15);

    let mut hlit = 286usize;
    while hlit > 257 && lit_lengths[hlit - 1] == 0 {
        hlit -= 1;
    }
    let mut hdist = 30usize;
    while hdist > 1 && dist_lengths[hdist - 1] == 0 {
        hdist -= 1;
    }

    let mut combined = Vec::with_capacity(hlit + hdist);
    combined.extend_from_slice(&lit_lengths[..hlit]);
    combined.extend_from_slice(&dist_lengths[..hdist]);
    let rle = rle_encode_code_lengths(&combined);

    let mut cl_freqs = [0u64; 19];
    for &(sym, _, _) in &rle {
        cl_freqs[sym as usize] += 1;
    }
    let cl_lengths = build_huffman_lengths(&cl_freqs, 7);
    let cl_codes = build_canonical_codes(&cl_lengths, 7);

    const CL_ORDER: [usize; 19] = [
        16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
    ];
    let mut hclen = 19usize;
    while hclen > 4 && cl_lengths[CL_ORDER[hclen - 1]] == 0 {
        hclen -= 1;
    }

    let mut writer = BitWriter::new();
    writer.write_bits(1, 1); // BFINAL = 1
    writer.write_bits(2, 2); // BTYPE = 10 (dynamic Huffman)
    writer.write_bits((hlit - 257) as u32, 5);
    writer.write_bits((hdist - 1) as u32, 5);
    writer.write_bits((hclen - 4) as u32, 4);

    for &sym in CL_ORDER.iter().take(hclen) {
        writer.write_bits(cl_lengths[sym] as u32, 3);
    }
    for &(sym, extra_bits, extra_val) in &rle {
        writer.write_huffman(cl_codes[sym as usize], cl_lengths[sym as usize]);
        if extra_bits > 0 {
            writer.write_bits(extra_val as u32, extra_bits);
        }
    }

    for &tok in &tokens {
        match tok {
            Token::Literal(b) => {
                writer.write_huffman(lit_codes[b as usize], lit_lengths[b as usize]);
            }
            Token::Match { length, distance } => {
                let (lsym, lextra_bits, lextra_val) = length_symbol(length);
                let (dsym, dextra_bits, dextra_val) = distance_symbol(distance);
                writer.write_huffman(lit_codes[lsym], lit_lengths[lsym]);
                if lextra_bits > 0 {
                    writer.write_bits(lextra_val as u32, lextra_bits);
                }
                writer.write_huffman(dist_codes[dsym], dist_lengths[dsym]);
                if dextra_bits > 0 {
                    writer.write_bits(dextra_val as u32, dextra_bits);
                }
            }
        }
    }

    writer.write_huffman(lit_codes[256], lit_lengths[256]);
    writer.finish()
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};

    #[test]
    fn printf_records_are_byte_bounded_and_escape_specials() {
        assert_eq!(encode_posix_printf_records(""), vec![""]);
        let long = format!("{}🌊\n\0'\\!abc", "x".repeat(1023));
        let chunks = encode_posix_printf_records(&long);
        assert!(chunks.iter().all(|c| c.len() <= POSIX_PRINTF_RECORD_MAX_BYTES));
        assert!(chunks.iter().all(|c| !c.contains('\n') && !c.contains('\0')));
        let joined = chunks.concat();
        assert!(joined.contains("\\0012"));
        assert!(joined.contains("\\0000"));
        assert!(joined.contains("\\0047")); // '
        assert!(joined.contains("\\0134")); // \
        assert!(joined.contains("\\0041")); // !
    }

    #[test]
    fn compresses_repetitive_and_hex_commands_below_original_size() {
        let repetitive = "line '$`\\ ! ☃\n".repeat(1_000);
        let wrapped = wrap_remote_command_for_posix_shell(&repetitive, true).unwrap();
        assert!(wrapped.contains("gzip -dc"));
        assert!(wrapped.len() < 10 * 1024);

        // 200 sha256 hex digests (12,800 bytes of 16-symbol random hex): must compress smaller!
        let mut hex_payload = String::new();
        for i in 0..200 {
            let digest = Sha256::digest(i.to_string().as_bytes());
            for b in digest {
                hex_payload.push_str(&format!("{b:02x}"));
            }
        }
        let command = format!("printf '%s' {}", quote_posix_shell(&hex_payload));
        let wrapped_hex = wrap_remote_command_for_posix_shell(&command, true).unwrap();
        assert!(wrapped_hex.contains("gzip -dc"));
        assert!(
            wrapped_hex.len() < command.len(),
            "expected compressed wrapper ({}) < command ({})",
            wrapped_hex.len(),
            command.len()
        );
    }

    #[cfg(unix)]
    #[test]
    fn gzip_output_round_trips_through_system_gzip() {
        use std::io::Write;
        use std::process::{Command, Stdio};

        let mut payload = Vec::new();
        payload.extend_from_slice("line '$`\\ ! ☃\n".repeat(300).as_bytes());
        for i in 0..100 {
            payload.extend_from_slice(&Sha256::digest(i.to_string().as_bytes()));
        }
        let gz = gzip_compress(&payload);

        let mut child = Command::new("gzip")
            .arg("-dc")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("spawn gzip -dc");
        child.stdin.as_mut().unwrap().write_all(&gz).unwrap();
        let output = child.wait_with_output().unwrap();
        assert!(output.status.success(), "gzip -dc failed");
        assert_eq!(output.stdout, payload);
    }
}
