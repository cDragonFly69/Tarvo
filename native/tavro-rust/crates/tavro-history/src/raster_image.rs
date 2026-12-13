use crate::chat_types::is_js_whitespace_char;

const MAX_RASTER_IMAGE_PREVIEW_DIMENSION_PX: u32 = 32_768;
const MAX_RASTER_IMAGE_PREVIEW_PIXELS: u64 = 32 * 1024 * 1024;
const RASTER_IMAGE_PREVIEW_HEADER_MAX_BYTES: usize = 8 * 1024 * 1024;
const RASTER_IMAGE_HEADER_PROBE_BYTES: usize = 64;
const RASTER_IMAGE_HEADER_PROBE_GROWTH: usize = 16;
const ICO_MAX_IMAGES: usize = 1_024;
const PNG_SIGNATURE: [u8; 8] = [137, 80, 78, 71, 13, 10, 26, 10];

const BASE64_PADDING: i8 = -2;
const INVALID_BASE64: i8 = -1;

pub fn build_image_data_uri(mime_type: Option<&str>, base64_content: &str) -> Option<String> {
    let mime = mime_type?;
    if !mime.starts_with("image/") {
        return None;
    }
    let cleaned: String = base64_content
        .chars()
        .filter(|c| !is_js_whitespace_char(*c))
        .collect();
    if cleaned.is_empty() {
        return None;
    }
    if exceeds_raster_image_preview_limits(&cleaned, Some(mime)) {
        return None;
    }
    Some(format!("data:{mime};base64,{cleaned}"))
}

fn is_known_raster_image_mime_type(mime_type: Option<&str>) -> bool {
    let Some(raw) = mime_type else {
        return false;
    };
    let normalized = raw
        .split(';')
        .next()
        .unwrap_or("")
        .trim_matches(is_js_whitespace_char)
        .to_ascii_lowercase();
    matches!(
        normalized.as_str(),
        "image/apng"
            | "image/bmp"
            | "image/gif"
            | "image/ico"
            | "image/jpeg"
            | "image/jpg"
            | "image/pjpeg"
            | "image/png"
            | "image/vnd.microsoft.icon"
            | "image/webp"
            | "image/x-bmp"
            | "image/x-icon"
            | "image/x-ms-bmp"
    )
}

fn is_raster_image_preview_dimensions(width: u32, height: u32) -> bool {
    width > 0
        && height > 0
        && width <= MAX_RASTER_IMAGE_PREVIEW_DIMENSION_PX
        && height <= MAX_RASTER_IMAGE_PREVIEW_DIMENSION_PX
        && u64::from(width) <= MAX_RASTER_IMAGE_PREVIEW_PIXELS / u64::from(height)
}

fn base64_value(byte: u8) -> i8 {
    match byte {
        b'A'..=b'Z' => (byte - b'A') as i8,
        b'a'..=b'z' => (byte - b'a' + 26) as i8,
        b'0'..=b'9' => (byte - b'0' + 52) as i8,
        b'+' => 62,
        b'/' => 63,
        b'=' => BASE64_PADDING,
        _ => INVALID_BASE64,
    }
}

fn is_base64_whitespace(byte: u8) -> bool {
    matches!(byte, 9 | 10 | 12 | 13 | 32)
}

fn write_quartet(
    output: &mut [u8],
    offset: usize,
    quartet: &[i8; 4],
    quartet_len: usize,
) -> Option<(usize, bool)> {
    let a = quartet[0];
    let b = quartet[1];
    let c = if quartet_len > 2 {
        quartet[2]
    } else {
        BASE64_PADDING
    };
    let d = if quartet_len > 3 {
        quartet[3]
    } else {
        BASE64_PADDING
    };
    if quartet_len < 2 || a < 0 || b < 0 {
        return None;
    }
    let a = a as u8;
    let b = b as u8;
    if c == BASE64_PADDING {
        if d != BASE64_PADDING {
            return None;
        }
        if offset < output.len() {
            output[offset] = (a << 2) | (b >> 4);
        }
        return Some((1.min(output.len().saturating_sub(offset)), true));
    }
    if c < 0 {
        return None;
    }
    let c = c as u8;
    if offset < output.len() {
        output[offset] = (a << 2) | (b >> 4);
    }
    if offset + 1 < output.len() {
        output[offset + 1] = ((b & 15) << 4) | (c >> 2);
    }
    if d == BASE64_PADDING {
        return Some((2.min(output.len().saturating_sub(offset)), true));
    }
    if d < 0 {
        return None;
    }
    let d = d as u8;
    if offset + 2 < output.len() {
        output[offset + 2] = ((c & 3) << 6) | d;
    }
    Some((3.min(output.len().saturating_sub(offset)), false))
}

fn decode_base64_prefix(content: &str, max_bytes: usize) -> Option<Vec<u8>> {
    let capacity = max_bytes.min(content.len().div_ceil(4).saturating_mul(3));
    let mut output = vec![0u8; capacity];
    let mut quartet = [0i8; 4];
    let mut quartet_len = 0usize;
    let mut output_len = 0usize;
    let mut padded = false;

    for &byte in content.as_bytes() {
        if output_len >= capacity {
            break;
        }
        if is_base64_whitespace(byte) {
            continue;
        }
        if padded {
            return None;
        }
        let val = base64_value(byte);
        if val == INVALID_BASE64 {
            return None;
        }
        quartet[quartet_len] = val;
        quartet_len += 1;
        if quartet_len != 4 {
            continue;
        }
        let (written, is_padded) = write_quartet(&mut output, output_len, &quartet, 4)?;
        output_len += written;
        padded = is_padded;
        quartet_len = 0;
    }

    if !padded && output_len < capacity && quartet_len > 0 {
        if quartet[..quartet_len].contains(&BASE64_PADDING) {
            return None;
        }
        let (written, _) = write_quartet(&mut output, output_len, &quartet, quartet_len)?;
        output_len += written;
    }
    output.truncate(output_len);
    Some(output)
}

fn exceeds_raster_image_preview_limits(content: &str, mime_type: Option<&str>) -> bool {
    if !is_known_raster_image_mime_type(mime_type) {
        return false;
    }
    let mut probe_bytes = RASTER_IMAGE_HEADER_PROBE_BYTES;
    loop {
        let Some(prefix) = decode_base64_prefix(content, probe_bytes) else {
            return false;
        };
        let exhausted =
            prefix.len() < probe_bytes || probe_bytes >= RASTER_IMAGE_PREVIEW_HEADER_MAX_BYTES;
        if let Some((w, h)) = read_raster_image_dimensions(&prefix) {
            let within = is_raster_image_preview_dimensions(w, h);
            if within || exhausted {
                return !within;
            }
            probe_bytes = RASTER_IMAGE_PREVIEW_HEADER_MAX_BYTES;
            continue;
        }
        if exhausted {
            return false;
        }
        probe_bytes = probe_bytes
            .saturating_mul(RASTER_IMAGE_HEADER_PROBE_GROWTH)
            .min(RASTER_IMAGE_PREVIEW_HEADER_MAX_BYTES);
    }
}

fn has_bytes(bytes: &[u8], offset: usize, len: usize) -> bool {
    offset.checked_add(len).is_some_and(|end| end <= bytes.len())
}

fn read_u16_le(bytes: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([bytes[offset], bytes[offset + 1]])
}

fn read_u16_be(bytes: &[u8], offset: usize) -> u16 {
    u16::from_be_bytes([bytes[offset], bytes[offset + 1]])
}

fn read_u24_le(bytes: &[u8], offset: usize) -> u32 {
    u32::from(bytes[offset])
        | (u32::from(bytes[offset + 1]) << 8)
        | (u32::from(bytes[offset + 2]) << 16)
}

fn read_u32_le(bytes: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes([
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
    ])
}

fn read_u32_be(bytes: &[u8], offset: usize) -> u32 {
    u32::from_be_bytes([
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
    ])
}

fn positive_dims(w: u32, h: u32) -> Option<(u32, u32)> {
    (w > 0 && h > 0).then_some((w, h))
}

fn read_png_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if !has_bytes(bytes, 0, 24)
        || bytes[0..8] != PNG_SIGNATURE
        || read_u32_be(bytes, 8) != 13
        || &bytes[12..16] != b"IHDR"
    {
        return None;
    }
    positive_dims(read_u32_be(bytes, 16), read_u32_be(bytes, 20))
}

fn read_gif_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if !has_bytes(bytes, 0, 10) || (&bytes[0..6] != b"GIF87a" && &bytes[0..6] != b"GIF89a") {
        return None;
    }
    positive_dims(u32::from(read_u16_le(bytes, 6)), u32::from(read_u16_le(bytes, 8)))
}

fn is_jpeg_sof_marker(marker: u8) -> bool {
    matches!(
        marker,
        0xc0 | 0xc1
            | 0xc2
            | 0xc3
            | 0xc5
            | 0xc6
            | 0xc7
            | 0xc9
            | 0xca
            | 0xcb
            | 0xcd
            | 0xce
            | 0xcf
    )
}

fn read_jpeg_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if !has_bytes(bytes, 0, 4) || bytes[0] != 0xff || bytes[1] != 0xd8 {
        return None;
    }
    let mut offset = 2usize;
    let scan_end = bytes.len();
    while offset < scan_end {
        while offset < scan_end && bytes[offset] != 0xff {
            offset += 1;
        }
        while offset < scan_end && bytes[offset] == 0xff {
            offset += 1;
        }
        if offset >= scan_end {
            return None;
        }
        let marker = bytes[offset];
        offset += 1;
        if marker == 0x00 || marker == 0xd9 || marker == 0xda {
            return None;
        }
        if marker == 0x01 || (0xd0..=0xd8).contains(&marker) {
            continue;
        }
        if !has_bytes(bytes, offset, 2) {
            return None;
        }
        let seg_len = usize::from(read_u16_be(bytes, offset));
        if seg_len < 2 || !has_bytes(bytes, offset, seg_len) {
            return None;
        }
        if is_jpeg_sof_marker(marker) {
            return if seg_len >= 7 {
                positive_dims(
                    u32::from(read_u16_be(bytes, offset + 5)),
                    u32::from(read_u16_be(bytes, offset + 3)),
                )
            } else {
                None
            };
        }
        offset += seg_len;
    }
    None
}

fn read_webp_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if !has_bytes(bytes, 0, 20) || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
        return None;
    }
    let mut offset = 12usize;
    while has_bytes(bytes, offset, 8) {
        let chunk_size = read_u32_le(bytes, offset + 4) as usize;
        let data_offset = offset + 8;
        let data_end = data_offset.checked_add(chunk_size)?;
        if &bytes[offset..offset + 4] == b"VP8X"
            && chunk_size >= 10
            && has_bytes(bytes, data_offset, 10)
        {
            return positive_dims(
                read_u24_le(bytes, data_offset + 4) + 1,
                read_u24_le(bytes, data_offset + 7) + 1,
            );
        }
        if &bytes[offset..offset + 4] == b"VP8L"
            && chunk_size >= 5
            && has_bytes(bytes, data_offset, 5)
            && bytes[data_offset] == 0x2f
        {
            let b0 = u32::from(bytes[data_offset + 1]);
            let b1 = u32::from(bytes[data_offset + 2]);
            let b2 = u32::from(bytes[data_offset + 3]);
            let b3 = u32::from(bytes[data_offset + 4]);
            return positive_dims(
                1 + (((b1 & 0x3f) << 8) | b0),
                1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
            );
        }
        if &bytes[offset..offset + 4] == b"VP8 "
            && chunk_size >= 10
            && has_bytes(bytes, data_offset, 10)
            && bytes[data_offset + 3] == 0x9d
            && bytes[data_offset + 4] == 0x01
            && bytes[data_offset + 5] == 0x2a
        {
            return positive_dims(
                u32::from(read_u16_le(bytes, data_offset + 6) & 0x3fff),
                u32::from(read_u16_le(bytes, data_offset + 8) & 0x3fff),
            );
        }
        if data_end > bytes.len() {
            return None;
        }
        offset = data_end + (chunk_size % 2);
    }
    None
}

fn read_dib_dimensions(bytes: &[u8], offset: usize) -> Option<(u32, u32)> {
    if !has_bytes(bytes, offset, 12) {
        return None;
    }
    let header_size = read_u32_le(bytes, offset);
    if header_size == 12 {
        return positive_dims(
            u32::from(read_u16_le(bytes, offset + 4)),
            u32::from(read_u16_le(bytes, offset + 6)),
        );
    }
    if header_size < 40 {
        return None;
    }
    let w = (read_u32_le(bytes, offset + 4) as i32).unsigned_abs();
    let h = (read_u32_le(bytes, offset + 8) as i32).unsigned_abs();
    positive_dims(w, h)
}

fn read_bmp_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if has_bytes(bytes, 0, 2) && &bytes[0..2] == b"BM" {
        read_dib_dimensions(bytes, 14)
    } else {
        None
    }
}

fn read_ico_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if !has_bytes(bytes, 0, 6) || read_u16_le(bytes, 0) != 0 || read_u16_le(bytes, 2) != 1 {
        return None;
    }
    let count = usize::from(read_u16_le(bytes, 4));
    if count == 0 || count > ICO_MAX_IMAGES || !has_bytes(bytes, 6, count * 16) {
        return None;
    }
    let mut max_w = 0u32;
    let mut max_h = 0u32;
    for idx in 0..count {
        let entry = 6 + idx * 16;
        let encoded_size = read_u32_le(bytes, entry + 8) as usize;
        let image_offset = read_u32_le(bytes, entry + 12) as usize;
        if encoded_size == 0 || !has_bytes(bytes, image_offset, encoded_size) {
            return None;
        }
        let payload = &bytes[image_offset..image_offset + encoded_size];
        let embedded = read_png_dimensions(payload).or_else(|| read_dib_dimensions(payload, 0));
        let w = embedded.map_or_else(
            || {
                if bytes[entry] == 0 {
                    256
                } else {
                    u32::from(bytes[entry])
                }
            },
            |(w, _)| w,
        );
        let h = embedded.map_or_else(
            || {
                if bytes[entry + 1] == 0 {
                    256
                } else {
                    u32::from(bytes[entry + 1])
                }
            },
            |(_, h)| h,
        );
        max_w = max_w.max(w);
        max_h = max_h.max(h);
    }
    positive_dims(max_w, max_h)
}

fn read_raster_image_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    read_png_dimensions(bytes)
        .or_else(|| read_gif_dimensions(bytes))
        .or_else(|| read_jpeg_dimensions(bytes))
        .or_else(|| read_webp_dimensions(bytes))
        .or_else(|| read_bmp_dimensions(bytes))
        .or_else(|| read_ico_dimensions(bytes))
}
