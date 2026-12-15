const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn encode(input: &[u8]) -> String {
    let mut output = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let a = chunk[0];
        let b = chunk.get(1).copied().unwrap_or(0);
        let c = chunk.get(2).copied().unwrap_or(0);
        output.push(ALPHABET[(a >> 2) as usize] as char);
        output.push(ALPHABET[(((a & 0x03) << 4) | (b >> 4)) as usize] as char);
        if chunk.len() > 1 {
            output.push(ALPHABET[(((b & 0x0f) << 2) | (c >> 6)) as usize] as char);
        } else {
            output.push('=');
        }
        if chunk.len() > 2 {
            output.push(ALPHABET[(c & 0x3f) as usize] as char);
        } else {
            output.push('=');
        }
    }
    output
}

fn decode_value(byte: u8) -> Option<u8> {
    match byte {
        b'A'..=b'Z' => Some(byte - b'A'),
        b'a'..=b'z' => Some(byte - b'a' + 26),
        b'0'..=b'9' => Some(byte - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

pub fn decode(input: &str) -> Result<Vec<u8>, String> {
    let bytes = input.as_bytes();
    if bytes.is_empty() {
        return Ok(Vec::new());
    }
    if !bytes.len().is_multiple_of(4) {
        return Err("base64 payload length must be a multiple of 4".into());
    }
    let mut output = Vec::with_capacity(bytes.len() / 4 * 3);
    for (index, chunk) in bytes.chunks(4).enumerate() {
        let is_last = (index + 1) * 4 == bytes.len();
        let pad = chunk.iter().rev().take_while(|byte| **byte == b'=').count();
        if pad > 2 || (pad > 0 && !is_last) {
            return Err("base64 padding is only valid at the end".into());
        }
        let values: [u8; 4] = [
            decode_value(chunk[0]).ok_or_else(|| "invalid base64 character".to_string())?,
            decode_value(chunk[1]).ok_or_else(|| "invalid base64 character".to_string())?,
            if pad == 2 {
                0
            } else {
                decode_value(chunk[2]).ok_or_else(|| "invalid base64 character".to_string())?
            },
            if pad >= 1 {
                0
            } else {
                decode_value(chunk[3]).ok_or_else(|| "invalid base64 character".to_string())?
            },
        ];
        output.push((values[0] << 2) | (values[1] >> 4));
        if pad < 2 {
            output.push((values[1] << 4) | (values[2] >> 2));
        }
        if pad == 0 {
            output.push((values[2] << 6) | values[3]);
        }
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::{decode, encode};

    #[test]
    fn round_trips_standard_padding_and_rejects_invalid_payloads() {
        for value in [
            &b""[..],
            &b"f"[..],
            &b"fo"[..],
            &b"foo"[..],
            &b"foobar"[..],
            &[0, 255, 10, 13, 61][..],
        ] {
            assert_eq!(decode(&encode(value)).unwrap(), value);
        }
        assert_eq!(encode(b"foobar"), "Zm9vYmFy");
        assert_eq!(decode("Zm9vYmFy").unwrap(), b"foobar");
        assert!(decode("A").is_err());
        assert!(decode("====").is_err());
        assert!(decode("Zm9v*").is_err());
        assert!(decode("Zm==YQ==").is_err());
    }
}
