//! Mobile/Web E2EE v2 protocol, NaCl XSalsa20-Poly1305 & X25519 primitives,
//! HKDF-SHA256 key schedule, auth classification, and unpaired-device throttle.

use crate::ssh_host_keys::{decode_canonical_base64, encode_base64};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub const MOBILE_E2EE_V2_PROTOCOL: &str = "tavro-mobile-e2ee";
pub const MOBILE_E2EE_V2_TRANSCRIPT_DOMAIN: &str = "tavro-mobile-e2ee/v2/transcript";
pub const DEVICE_PROOF_DOMAIN: &str = "tavro-device-proof/v1";

pub const NONCE_LENGTH: usize = 24;
pub const SESSION_ID_LENGTH: usize = 32;
pub const V2_HEADER_LENGTH: usize = SESSION_ID_LENGTH + 1 + 1 + 8; // 42
pub const V2_FRAME_VERSION: u8 = 2;
pub const SECRETBOX_OVERHEAD_LENGTH: usize = 16;
pub const MOBILE_E2EE_V2_FRAME_OVERHEAD_BYTES: usize = 82; // 24 + 16 + 42
pub const REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES: usize = 16 * 1024 * 1024;
pub const REMOTE_RUNTIME_MAX_OUTBOUND_BINARY_FRAME_BYTES: usize = 16 * 1024 * 1024;
pub const MAX_MOBILE_E2EE_V2_TEXT_FRAME_BASE64_CHARACTERS: usize =
    (REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES + MOBILE_E2EE_V2_FRAME_OVERHEAD_BYTES).div_ceil(3) * 4;

const SALT_LABEL: &[u8] = b"tavro-mobile-e2ee/v2/salt\0";
const INFO_LABEL: &[u8] = b"tavro-mobile-e2ee/v2/session\0";
const SIGMA: &[u8; 16] = b"expand 32-byte k";

// --- Pure-Rust HMAC-SHA256 & HKDF-SHA256 ---

pub fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut key_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = Sha256::digest(key);
        key_block[..32].copy_from_slice(&hashed);
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= key_block[i];
        opad[i] ^= key_block[i];
    }
    let mut inner = Sha256::new();
    inner.update(ipad);
    inner.update(data);
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner_hash);
    outer.finalize().into()
}

pub fn hkdf_sha256(ikm: &[u8], salt: &[u8], info: &[u8], len: usize) -> Vec<u8> {
    let actual_salt = if salt.is_empty() { &[0u8; 32][..] } else { salt };
    let prk = hmac_sha256(actual_salt, ikm);
    let n = len.div_ceil(32);
    let mut okm = Vec::with_capacity(n * 32);
    let mut prev: Vec<u8> = Vec::new();
    for counter in 1..=n {
        let mut msg = Vec::with_capacity(prev.len() + info.len() + 1);
        msg.extend_from_slice(&prev);
        msg.extend_from_slice(info);
        msg.push(counter as u8);
        let t = hmac_sha256(&prk, &msg);
        okm.extend_from_slice(&t);
        prev = t.to_vec();
    }
    okm.truncate(len);
    okm
}

// --- Pure-Rust Curve25519 (X25519) & NaCl box.before / secretbox ---

type Gf = [i64; 16];

fn gf_car(o: &mut Gf) {
    for i in 0..16 {
        o[i] += 1i64 << 16;
        let c = o[i] >> 16;
        if i < 15 {
            o[i + 1] += c - 1;
        } else {
            o[0] += 38 * (c - 1);
        }
        o[i] -= c << 16;
    }
}

fn gf_sel25519(p: &mut Gf, q: &mut Gf, b: i64) {
    let c = !(b - 1);
    for i in 0..16 {
        let t = c & (p[i] ^ q[i]);
        p[i] ^= t;
        q[i] ^= t;
    }
}

fn gf_add(a: &Gf, b: &Gf) -> Gf {
    let mut o = [0i64; 16];
    for i in 0..16 {
        o[i] = a[i] + b[i];
    }
    o
}

fn gf_sub(a: &Gf, b: &Gf) -> Gf {
    let mut o = [0i64; 16];
    for i in 0..16 {
        o[i] = a[i] - b[i];
    }
    o
}

fn gf_mul(a: &Gf, b: &Gf) -> Gf {
    let mut t = [0i64; 31];
    for i in 0..16 {
        for j in 0..16 {
            t[i + j] += a[i] * b[j];
        }
    }
    for i in 0..15 {
        t[i] += 38 * t[i + 16];
    }
    let mut o = [0i64; 16];
    o.copy_from_slice(&t[..16]);
    gf_car(&mut o);
    gf_car(&mut o);
    o
}

fn gf_sqr(a: &Gf) -> Gf {
    gf_mul(a, a)
}

fn gf_inv(i: &Gf) -> Gf {
    let mut c = *i;
    for a in (0..=253).rev() {
        c = gf_sqr(&c);
        if a != 2 && a != 4 {
            c = gf_mul(&c, i);
        }
    }
    c
}

fn gf_unpack(n: &[u8; 32]) -> Gf {
    let mut o = [0i64; 16];
    for i in 0..16 {
        o[i] = i64::from(n[2 * i]) + (i64::from(n[2 * i + 1]) << 8);
    }
    o[15] &= 0x7fff;
    o
}

fn gf_pack(n: &Gf) -> [u8; 32] {
    let mut m = [0i64; 16];
    let mut t = *n;
    gf_car(&mut t);
    gf_car(&mut t);
    gf_car(&mut t);
    for _ in 0..2 {
        m[0] = t[0] - 0xffed;
        for i in 1..15 {
            m[i] = t[i] - 0xffff - ((m[i - 1] >> 16) & 1);
            m[i - 1] &= 0xffff;
        }
        m[15] = t[15] - 0x7fff - ((m[14] >> 16) & 1);
        let b = (m[15] >> 16) & 1;
        m[14] &= 0xffff;
        gf_sel25519(&mut t, &mut m, 1 - b);
    }
    let mut o = [0u8; 32];
    for i in 0..16 {
        o[2 * i] = (t[i] & 0xff) as u8;
        o[2 * i + 1] = (t[i] >> 8) as u8;
    }
    o
}

pub fn x25519(n: &[u8; 32], p: &[u8; 32]) -> [u8; 32] {
    let mut z = *n;
    z[0] &= 248;
    z[31] &= 127;
    z[31] |= 64;

    let x = gf_unpack(p);
    let mut a: Gf = [0; 16];
    let mut b = x;
    let mut c: Gf = [0; 16];
    let mut d: Gf = [0; 16];
    a[0] = 1;
    d[0] = 1;
    let c121665: Gf = {
        let mut g = [0i64; 16];
        g[0] = 0xdb41;
        g[1] = 1;
        g
    };

    for i in (0..=254).rev() {
        let r = i64::from((z[i >> 3] >> (i & 7)) & 1);
        gf_sel25519(&mut a, &mut b, r);
        gf_sel25519(&mut c, &mut d, r);
        let e = gf_add(&a, &c);
        let a_sub = gf_sub(&a, &c);
        let c_add = gf_add(&b, &d);
        let b_sub = gf_sub(&b, &d);
        let d_sq = gf_sqr(&e);
        let f_sq = gf_sqr(&a_sub);
        let a_mul = gf_mul(&c_add, &a_sub);
        let c_mul = gf_mul(&b_sub, &e);
        let e_add = gf_add(&a_mul, &c_mul);
        let a_sub2 = gf_sub(&a_mul, &c_mul);
        let b_sq = gf_sqr(&a_sub2);
        let c_sub = gf_sub(&d_sq, &f_sq);
        let a_mul2 = gf_mul(&c_sub, &c121665);
        let a_add = gf_add(&a_mul2, &d_sq);
        c = gf_mul(&c_sub, &a_add);
        a = gf_mul(&d_sq, &f_sq);
        d = gf_mul(&b_sq, &x);
        b = gf_sqr(&e_add);
        gf_sel25519(&mut a, &mut b, r);
        gf_sel25519(&mut c, &mut d, r);
    }

    let inv_c = gf_inv(&c);
    let out = gf_mul(&a, &inv_c);
    gf_pack(&out)
}

pub fn x25519_public_key(secret_key: &[u8; 32]) -> [u8; 32] {
    let mut basepoint = [0u8; 32];
    basepoint[0] = 9;
    x25519(secret_key, &basepoint)
}

fn salsa20_core(input: &[u8; 16], key: &[u8; 32], hsalsa: bool) -> [u8; 64] {
    let load32 = |b: &[u8]| u32::from_le_bytes([b[0], b[1], b[2], b[3]]);
    let mut x = [
        load32(&SIGMA[0..4]),
        load32(&key[0..4]),
        load32(&key[4..8]),
        load32(&key[8..12]),
        load32(&key[12..16]),
        load32(&SIGMA[4..8]),
        load32(&input[0..4]),
        load32(&input[4..8]),
        load32(&input[8..12]),
        load32(&input[12..16]),
        load32(&SIGMA[8..12]),
        load32(&key[16..20]),
        load32(&key[20..24]),
        load32(&key[24..28]),
        load32(&key[28..32]),
        load32(&SIGMA[12..16]),
    ];
    let orig = x;

    for _ in 0..10 {
        macro_rules! qr {
            ($a:expr, $b:expr, $c:expr, $d:expr) => {
                x[$b] ^= x[$a].wrapping_add(x[$d]).rotate_left(7);
                x[$c] ^= x[$b].wrapping_add(x[$a]).rotate_left(9);
                x[$d] ^= x[$c].wrapping_add(x[$b]).rotate_left(13);
                x[$a] ^= x[$d].wrapping_add(x[$c]).rotate_left(18);
            };
        }
        // Column rounds
        qr!(0, 4, 8, 12);
        qr!(5, 9, 13, 1);
        qr!(10, 14, 2, 6);
        qr!(15, 3, 7, 11);
        // Row rounds
        qr!(0, 1, 2, 3);
        qr!(5, 6, 7, 4);
        qr!(10, 11, 8, 9);
        qr!(15, 12, 13, 14);
    }

    let mut out = [0u8; 64];
    if hsalsa {
        let indices = [0, 5, 10, 15, 6, 7, 8, 9];
        for (idx, &src) in indices.iter().enumerate() {
            out[idx * 4..idx * 4 + 4].copy_from_slice(&x[src].to_le_bytes());
        }
    } else {
        for i in 0..16 {
            let v = x[i].wrapping_add(orig[i]);
            out[i * 4..i * 4 + 4].copy_from_slice(&v.to_le_bytes());
        }
    }
    out
}

fn hsalsa20(input: &[u8; 16], key: &[u8; 32]) -> [u8; 32] {
    let full = salsa20_core(input, key, true);
    let mut out = [0u8; 32];
    out.copy_from_slice(&full[..32]);
    out
}

pub fn nacl_box_before(peer_public_key: &[u8; 32], our_secret_key: &[u8; 32]) -> [u8; 32] {
    let shared_point = x25519(our_secret_key, peer_public_key);
    hsalsa20(&[0u8; 16], &shared_point)
}

fn xsalsa20_stream_xor(key: &[u8; 32], nonce: &[u8; 24], input: &[u8]) -> Vec<u8> {
    let mut n16 = [0u8; 16];
    n16.copy_from_slice(&nonce[..16]);
    let subkey = hsalsa20(&n16, key);

    let mut out = vec![0u8; input.len()];
    let mut block_input = [0u8; 16];
    block_input[..8].copy_from_slice(&nonce[16..24]);

    let mut offset = 0usize;
    let mut counter: u64 = 0;
    while offset < input.len() {
        block_input[8..16].copy_from_slice(&counter.to_le_bytes());
        let block = salsa20_core(&block_input, &subkey, false);
        let take = (input.len() - offset).min(64);
        for i in 0..take {
            out[offset + i] = input[offset + i] ^ block[i];
        }
        offset += take;
        counter = counter.wrapping_add(1);
    }
    out
}

fn poly1305_mac(key: &[u8; 32], msg: &[u8]) -> [u8; 16] {
    let mut r_bytes = [0u8; 16];
    r_bytes.copy_from_slice(&key[..16]);
    r_bytes[3] &= 15;
    r_bytes[7] &= 15;
    r_bytes[11] &= 15;
    r_bytes[15] &= 15;
    r_bytes[4] &= 252;
    r_bytes[8] &= 252;
    r_bytes[12] &= 252;

    let r0 = u32::from_le_bytes([r_bytes[0], r_bytes[1], r_bytes[2], r_bytes[3]]) as u64 & 0x3ffffff;
    let r1 = (u32::from_le_bytes([r_bytes[3], r_bytes[4], r_bytes[5], r_bytes[6]]) >> 2) as u64
        & 0x3ffff03;
    let r2 = (u32::from_le_bytes([r_bytes[6], r_bytes[7], r_bytes[8], r_bytes[9]]) >> 4) as u64
        & 0x3ffc0ff;
    let r3 = (u32::from_le_bytes([r_bytes[9], r_bytes[10], r_bytes[11], r_bytes[12]]) >> 6) as u64
        & 0x3f03fff;
    let r4 = (u32::from_le_bytes([r_bytes[12], r_bytes[13], r_bytes[14], r_bytes[15]]) >> 8) as u64
        & 0x00fffff;

    let s1 = r1 * 5;
    let s2 = r2 * 5;
    let s3 = r3 * 5;
    let s4 = r4 * 5;

    let mut h0: u64 = 0;
    let mut h1: u64 = 0;
    let mut h2: u64 = 0;
    let mut h3: u64 = 0;
    let mut h4: u64 = 0;

    for chunk in msg.chunks(16) {
        let mut block = [0u8; 17];
        block[..chunk.len()].copy_from_slice(chunk);
        block[chunk.len()] = 1;
        let hibit = if chunk.len() == 16 { 1u64 << 24 } else { 0 };

        h0 += u32::from_le_bytes([block[0], block[1], block[2], block[3]]) as u64 & 0x3ffffff;
        h1 += (u32::from_le_bytes([block[3], block[4], block[5], block[6]]) >> 2) as u64 & 0x3ffffff;
        h2 += (u32::from_le_bytes([block[6], block[7], block[8], block[9]]) >> 4) as u64 & 0x3ffffff;
        h3 +=
            (u32::from_le_bytes([block[9], block[10], block[11], block[12]]) >> 6) as u64 & 0x3ffffff;
        h4 += ((u32::from_le_bytes([block[12], block[13], block[14], block[15]]) >> 8) as u64)
            | hibit;

        let d0 = h0 * r0 + h1 * s4 + h2 * s3 + h3 * s2 + h4 * s1;
        let mut d1 = h0 * r1 + h1 * r0 + h2 * s4 + h3 * s3 + h4 * s2;
        let mut d2 = h0 * r2 + h1 * r1 + h2 * r0 + h3 * s4 + h4 * s3;
        let mut d3 = h0 * r3 + h1 * r2 + h2 * r1 + h3 * r0 + h4 * s4;
        let mut d4 = h0 * r4 + h1 * r3 + h2 * r2 + h3 * r1 + h4 * r0;

        let mut c = d0 >> 26;
        h0 = d0 & 0x3ffffff;
        d1 += c;
        c = d1 >> 26;
        h1 = d1 & 0x3ffffff;
        d2 += c;
        c = d2 >> 26;
        h2 = d2 & 0x3ffffff;
        d3 += c;
        c = d3 >> 26;
        h3 = d3 & 0x3ffffff;
        d4 += c;
        c = d4 >> 26;
        h4 = d4 & 0x3ffffff;
        h0 += c * 5;
        c = h0 >> 26;
        h0 &= 0x3ffffff;
        h1 += c;
    }

    let mut c = h1 >> 26;
    h1 &= 0x3ffffff;
    h2 += c;
    c = h2 >> 26;
    h2 &= 0x3ffffff;
    h3 += c;
    c = h3 >> 26;
    h3 &= 0x3ffffff;
    h4 += c;
    c = h4 >> 26;
    h4 &= 0x3ffffff;
    h0 += c * 5;
    c = h0 >> 26;
    h0 &= 0x3ffffff;
    h1 += c;

    let mut g0 = h0 + 5;
    c = g0 >> 26;
    g0 &= 0x3ffffff;
    let mut g1 = h1 + c;
    c = g1 >> 26;
    g1 &= 0x3ffffff;
    let mut g2 = h2 + c;
    c = g2 >> 26;
    g2 &= 0x3ffffff;
    let mut g3 = h3 + c;
    c = g3 >> 26;
    g3 &= 0x3ffffff;
    let g4 = (h4 + c).wrapping_sub(1 << 26);

    let mask = (g4 >> 63).wrapping_sub(1);
    g0 &= mask;
    g1 &= mask;
    g2 &= mask;
    g3 &= mask;
    let g4_masked = g4 & mask;
    let nmask = !mask;
    h0 = (h0 & nmask) | g0;
    h1 = (h1 & nmask) | g1;
    h2 = (h2 & nmask) | g2;
    h3 = (h3 & nmask) | g3;
    h4 = (h4 & nmask) | g4_masked;

    h0 |= h1 << 26;
    h1 = (h1 >> 6) | (h2 << 20);
    h2 = (h2 >> 12) | (h3 << 14);
    h3 = (h3 >> 18) | (h4 << 8);

    let mut f = (h0 & 0xffffffff) + u32::from_le_bytes([key[16], key[17], key[18], key[19]]) as u64;
    let f0 = f as u32;
    f = (h1 & 0xffffffff)
        + u32::from_le_bytes([key[20], key[21], key[22], key[23]]) as u64
        + (f >> 32);
    let f1 = f as u32;
    f = (h2 & 0xffffffff)
        + u32::from_le_bytes([key[24], key[25], key[26], key[27]]) as u64
        + (f >> 32);
    let f2 = f as u32;
    f = (h3 & 0xffffffff)
        + u32::from_le_bytes([key[28], key[29], key[30], key[31]]) as u64
        + (f >> 32);
    let f3 = f as u32;

    let mut tag = [0u8; 16];
    tag[0..4].copy_from_slice(&f0.to_le_bytes());
    tag[4..8].copy_from_slice(&f1.to_le_bytes());
    tag[8..12].copy_from_slice(&f2.to_le_bytes());
    tag[12..16].copy_from_slice(&f3.to_le_bytes());
    tag
}

pub fn nacl_secretbox_seal(plaintext: &[u8], nonce: &[u8; 24], key: &[u8; 32]) -> Vec<u8> {
    let mut padded = vec![0u8; 32 + plaintext.len()];
    padded[32..].copy_from_slice(plaintext);
    let stream = xsalsa20_stream_xor(key, nonce, &padded);
    let mut poly_key = [0u8; 32];
    poly_key.copy_from_slice(&stream[..32]);
    let ciphertext = &stream[32..];
    let tag = poly1305_mac(&poly_key, ciphertext);
    let mut out = Vec::with_capacity(16 + ciphertext.len());
    out.extend_from_slice(&tag);
    out.extend_from_slice(ciphertext);
    out
}

pub fn nacl_secretbox_open(boxed: &[u8], nonce: &[u8; 24], key: &[u8; 32]) -> Option<Vec<u8>> {
    if boxed.len() < SECRETBOX_OVERHEAD_LENGTH {
        return None;
    }
    let zeros = [0u8; 32];
    let poly_key_vec = xsalsa20_stream_xor(key, nonce, &zeros);
    let mut poly_key = [0u8; 32];
    poly_key.copy_from_slice(&poly_key_vec);

    let ciphertext = &boxed[16..];
    let expected_tag = poly1305_mac(&poly_key, ciphertext);
    let mut diff = 0u8;
    for i in 0..16 {
        diff |= expected_tag[i] ^ boxed[i];
    }
    if diff != 0 {
        return None;
    }

    let mut padded = vec![0u8; 32 + ciphertext.len()];
    padded[32..].copy_from_slice(ciphertext);
    let decrypted = xsalsa20_stream_xor(key, nonce, &padded);
    Some(decrypted[32..].to_vec())
}

// --- Mobile E2EE v2 Handshake, Transcript & Key Schedule ---

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileE2EEV2Context {
    pub protocol: String,
    pub initiator: String,
    pub responder: String,
    pub transport: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub relay_host_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileE2EEV2Capabilities {
    pub framing: Vec<u32>,
    pub payload_kinds: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileE2EEV2Selection {
    pub framing: u32,
    pub payload_kinds: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileE2EEV2Hello {
    #[serde(rename = "type")]
    pub msg_type: String,
    pub v: u32,
    pub client_public_key_b64: String,
    pub client_nonce_b64: String,
    pub capabilities: MobileE2EEV2Capabilities,
    pub context: MobileE2EEV2Context,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileE2EEV2Ready {
    #[serde(rename = "type")]
    pub msg_type: String,
    pub v: u32,
    pub desktop_public_key_b64: String,
    pub client_nonce_b64: String,
    pub desktop_nonce_b64: String,
    pub selection: MobileE2EEV2Selection,
    pub context: MobileE2EEV2Context,
}

#[derive(Debug, Clone)]
pub struct ValidatedMobileE2EEV2Handshake {
    pub hello: MobileE2EEV2Hello,
    pub ready: MobileE2EEV2Ready,
    pub client_public_key: [u8; 32],
    pub desktop_public_key: [u8; 32],
    pub client_nonce: [u8; 32],
    pub desktop_nonce: [u8; 32],
}

fn is_base64url_16(s: &str) -> bool {
    s.len() == 16
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn has_exact_keys(obj: &serde_json::Map<String, Value>, expected: &[&str]) -> bool {
    obj.len() == expected.len() && expected.iter().all(|k| obj.contains_key(*k))
}

fn parse_context_value(val: &Value) -> Option<MobileE2EEV2Context> {
    let obj = val.as_object()?;
    let transport = obj.get("transport")?.as_str()?;
    let expected: &[&str] = if transport == "relay" {
        &["protocol", "initiator", "responder", "transport", "relayHostId"]
    } else if transport == "direct" {
        &["protocol", "initiator", "responder", "transport"]
    } else {
        return None;
    };
    if !has_exact_keys(obj, expected) {
        return None;
    }
    let protocol = obj.get("protocol")?.as_str()?;
    let initiator = obj.get("initiator")?.as_str()?;
    let responder = obj.get("responder")?.as_str()?;
    if protocol != MOBILE_E2EE_V2_PROTOCOL || initiator != "mobile" || responder != "desktop" {
        return None;
    }
    let relay_host_id = if transport == "relay" {
        let id = obj.get("relayHostId")?.as_str()?;
        if !is_base64url_16(id) {
            return None;
        }
        Some(id.to_string())
    } else {
        None
    };
    Some(MobileE2EEV2Context {
        protocol: protocol.to_string(),
        initiator: initiator.to_string(),
        responder: responder.to_string(),
        transport: transport.to_string(),
        relay_host_id,
    })
}

fn has_exact_capabilities(val: &Value) -> bool {
    let Some(obj) = val.as_object() else {
        return false;
    };
    if !has_exact_keys(obj, &["framing", "payloadKinds"]) {
        return false;
    }
    let Some(framing) = obj.get("framing").and_then(|v| v.as_array()) else {
        return false;
    };
    let Some(kinds) = obj.get("payloadKinds").and_then(|v| v.as_array()) else {
        return false;
    };
    framing.len() == 1
        && framing[0].as_u64() == Some(2)
        && kinds.len() == 2
        && kinds[0].as_str() == Some("text")
        && kinds[1].as_str() == Some("binary")
}

fn has_exact_selection(val: &Value) -> bool {
    let Some(obj) = val.as_object() else {
        return false;
    };
    if !has_exact_keys(obj, &["framing", "payloadKinds"]) {
        return false;
    }
    let framing_ok = obj.get("framing").and_then(|v| v.as_u64()) == Some(2);
    let Some(kinds) = obj.get("payloadKinds").and_then(|v| v.as_array()) else {
        return false;
    };
    framing_ok
        && kinds.len() == 2
        && kinds[0].as_str() == Some("text")
        && kinds[1].as_str() == Some("binary")
}

pub fn validate_mobile_e2ee_v2_handshake(
    hello_val: &Value,
    ready_val: &Value,
) -> Option<ValidatedMobileE2EEV2Handshake> {
    let hello_obj = hello_val.as_object()?;
    let ready_obj = ready_val.as_object()?;
    if !has_exact_keys(
        hello_obj,
        &[
            "type",
            "v",
            "clientPublicKeyB64",
            "clientNonceB64",
            "capabilities",
            "context",
        ],
    ) {
        return None;
    }
    if !has_exact_keys(
        ready_obj,
        &[
            "type",
            "v",
            "desktopPublicKeyB64",
            "clientNonceB64",
            "desktopNonceB64",
            "selection",
            "context",
        ],
    ) {
        return None;
    }
    if hello_obj.get("type")?.as_str()? != "e2ee_hello" || hello_obj.get("v")?.as_u64()? != 2 {
        return None;
    }
    if ready_obj.get("type")?.as_str()? != "e2ee_ready" || ready_obj.get("v")?.as_u64()? != 2 {
        return None;
    }
    if !has_exact_capabilities(hello_obj.get("capabilities")?)
        || !has_exact_selection(ready_obj.get("selection")?)
    {
        return None;
    }
    let hello_ctx = parse_context_value(hello_obj.get("context")?)?;
    let ready_ctx = parse_context_value(ready_obj.get("context")?)?;
    if hello_ctx != ready_ctx {
        return None;
    }
    let client_nonce_b64 = hello_obj.get("clientNonceB64")?.as_str()?;
    if ready_obj.get("clientNonceB64")?.as_str()? != client_nonce_b64 {
        return None;
    }
    let client_pub_b64 = hello_obj.get("clientPublicKeyB64")?.as_str()?;
    let desktop_pub_b64 = ready_obj.get("desktopPublicKeyB64")?.as_str()?;
    let desktop_nonce_b64 = ready_obj.get("desktopNonceB64")?.as_str()?;

    let client_pub_vec = decode_canonical_base64(client_pub_b64)?;
    let desktop_pub_vec = decode_canonical_base64(desktop_pub_b64)?;
    let client_nonce_vec = decode_canonical_base64(client_nonce_b64)?;
    let desktop_nonce_vec = decode_canonical_base64(desktop_nonce_b64)?;
    if client_pub_vec.len() != 32
        || desktop_pub_vec.len() != 32
        || client_nonce_vec.len() != 32
        || desktop_nonce_vec.len() != 32
    {
        return None;
    }

    let client_public_key: [u8; 32] = client_pub_vec.try_into().ok()?;
    let desktop_public_key: [u8; 32] = desktop_pub_vec.try_into().ok()?;
    let client_nonce: [u8; 32] = client_nonce_vec.try_into().ok()?;
    let desktop_nonce: [u8; 32] = desktop_nonce_vec.try_into().ok()?;

    let hello = MobileE2EEV2Hello {
        msg_type: "e2ee_hello".to_string(),
        v: 2,
        client_public_key_b64: client_pub_b64.to_string(),
        client_nonce_b64: client_nonce_b64.to_string(),
        capabilities: MobileE2EEV2Capabilities {
            framing: vec![2],
            payload_kinds: vec!["text".to_string(), "binary".to_string()],
        },
        context: hello_ctx,
    };
    let ready = MobileE2EEV2Ready {
        msg_type: "e2ee_ready".to_string(),
        v: 2,
        desktop_public_key_b64: desktop_pub_b64.to_string(),
        client_nonce_b64: client_nonce_b64.to_string(),
        desktop_nonce_b64: desktop_nonce_b64.to_string(),
        selection: MobileE2EEV2Selection {
            framing: 2,
            payload_kinds: vec!["text".to_string(), "binary".to_string()],
        },
        context: ready_ctx,
    };

    Some(ValidatedMobileE2EEV2Handshake {
        hello,
        ready,
        client_public_key,
        desktop_public_key,
        client_nonce,
        desktop_nonce,
    })
}

fn push_field(buf: &mut Vec<u8>, name: &str, value: &[u8]) {
    let name_bytes = name.as_bytes();
    buf.extend_from_slice(&(name_bytes.len() as u32).to_be_bytes());
    buf.extend_from_slice(name_bytes);
    buf.extend_from_slice(&(value.len() as u32).to_be_bytes());
    buf.extend_from_slice(value);
}

fn encode_u32_list(values: &[u32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(4 + values.len() * 4);
    out.extend_from_slice(&(values.len() as u32).to_be_bytes());
    for &v in values {
        out.extend_from_slice(&v.to_be_bytes());
    }
    out
}

fn encode_str_list(values: &[String]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(&(values.len() as u32).to_be_bytes());
    for v in values {
        let b = v.as_bytes();
        out.extend_from_slice(&(b.len() as u32).to_be_bytes());
        out.extend_from_slice(b);
    }
    out
}

pub fn encode_mobile_e2ee_v2_transcript(hs: &ValidatedMobileE2EEV2Handshake) -> Vec<u8> {
    let mut buf = Vec::with_capacity(1400);
    let h = &hs.hello;
    let r = &hs.ready;
    push_field(&mut buf, "domain", MOBILE_E2EE_V2_TRANSCRIPT_DOMAIN.as_bytes());
    push_field(&mut buf, "mobile-to-desktop.type", h.msg_type.as_bytes());
    push_field(&mut buf, "mobile-to-desktop.version", &h.v.to_be_bytes());
    push_field(&mut buf, "mobile-to-desktop.client-public-key", &hs.client_public_key);
    push_field(&mut buf, "mobile-to-desktop.client-nonce", &hs.client_nonce);
    push_field(
        &mut buf,
        "mobile-to-desktop.capabilities.framing",
        &encode_u32_list(&h.capabilities.framing),
    );
    push_field(
        &mut buf,
        "mobile-to-desktop.capabilities.payload-kinds",
        &encode_str_list(&h.capabilities.payload_kinds),
    );
    push_field(&mut buf, "mobile-to-desktop.context.protocol", h.context.protocol.as_bytes());
    push_field(&mut buf, "mobile-to-desktop.context.initiator", h.context.initiator.as_bytes());
    push_field(&mut buf, "mobile-to-desktop.context.responder", h.context.responder.as_bytes());
    push_field(&mut buf, "mobile-to-desktop.context.transport", h.context.transport.as_bytes());
    push_field(
        &mut buf,
        "mobile-to-desktop.context.relay-host-id",
        h.context.relay_host_id.as_deref().unwrap_or("").as_bytes(),
    );
    push_field(&mut buf, "desktop-to-mobile.type", r.msg_type.as_bytes());
    push_field(&mut buf, "desktop-to-mobile.version", &r.v.to_be_bytes());
    push_field(&mut buf, "desktop-to-mobile.desktop-public-key", &hs.desktop_public_key);
    push_field(&mut buf, "desktop-to-mobile.client-nonce-echo", &hs.client_nonce);
    push_field(&mut buf, "desktop-to-mobile.desktop-nonce", &hs.desktop_nonce);
    push_field(&mut buf, "desktop-to-mobile.selection.framing", &r.selection.framing.to_be_bytes());
    push_field(
        &mut buf,
        "desktop-to-mobile.selection.payload-kinds",
        &encode_str_list(&r.selection.payload_kinds),
    );
    push_field(&mut buf, "desktop-to-mobile.context.protocol", r.context.protocol.as_bytes());
    push_field(&mut buf, "desktop-to-mobile.context.initiator", r.context.initiator.as_bytes());
    push_field(&mut buf, "desktop-to-mobile.context.responder", r.context.responder.as_bytes());
    push_field(&mut buf, "desktop-to-mobile.context.transport", r.context.transport.as_bytes());
    push_field(
        &mut buf,
        "desktop-to-mobile.context.relay-host-id",
        r.context.relay_host_id.as_deref().unwrap_or("").as_bytes(),
    );
    buf
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MobileE2EEV2KeySchedule {
    pub mobile_to_desktop_key: [u8; 32],
    pub desktop_to_mobile_key: [u8; 32],
    pub session_id: [u8; 32],
    pub transcript_hash: [u8; 32],
}

pub fn derive_mobile_e2ee_v2_key_schedule(
    shared_secret: &[u8; 32],
    transcript: &[u8],
    client_nonce: &[u8; 32],
    desktop_nonce: &[u8; 32],
) -> MobileE2EEV2KeySchedule {
    let transcript_hash: [u8; 32] = Sha256::digest(transcript).into();

    let mut salt_input = Vec::with_capacity(SALT_LABEL.len() + 64);
    salt_input.extend_from_slice(SALT_LABEL);
    salt_input.extend_from_slice(client_nonce);
    salt_input.extend_from_slice(desktop_nonce);
    let salt: [u8; 32] = Sha256::digest(&salt_input).into();

    let mut info = Vec::with_capacity(INFO_LABEL.len() + 32);
    info.extend_from_slice(INFO_LABEL);
    info.extend_from_slice(&transcript_hash);

    let expanded = hkdf_sha256(shared_secret, &salt, &info, 96);
    let mut mobile_to_desktop_key = [0u8; 32];
    let mut desktop_to_mobile_key = [0u8; 32];
    let mut session_id = [0u8; 32];
    mobile_to_desktop_key.copy_from_slice(&expanded[0..32]);
    desktop_to_mobile_key.copy_from_slice(&expanded[32..64]);
    session_id.copy_from_slice(&expanded[64..96]);

    MobileE2EEV2KeySchedule {
        mobile_to_desktop_key,
        desktop_to_mobile_key,
        session_id,
        transcript_hash,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum E2EEDirection {
    MobileToDesktop,
    DesktopToMobile,
}

impl E2EEDirection {
    fn byte(self) -> u8 {
        match self {
            E2EEDirection::MobileToDesktop => 0,
            E2EEDirection::DesktopToMobile => 1,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum E2EEPayloadKind {
    Text,
    Binary,
}

impl E2EEPayloadKind {
    fn byte(self) -> u8 {
        match self {
            E2EEPayloadKind::Text => 0,
            E2EEPayloadKind::Binary => 1,
        }
    }
}

fn encode_v2_header(
    session_id: &[u8; 32],
    direction: E2EEDirection,
    payload_kind: E2EEPayloadKind,
    counter: u64,
) -> [u8; V2_HEADER_LENGTH] {
    let mut header = [0u8; V2_HEADER_LENGTH];
    header[..32].copy_from_slice(session_id);
    header[32] = direction.byte();
    header[33] = payload_kind.byte();
    header[34..42].copy_from_slice(&counter.to_be_bytes());
    header
}

fn encode_v2_nonce(
    session_id: &[u8; 32],
    direction: E2EEDirection,
    payload_kind: E2EEPayloadKind,
    counter: u64,
) -> [u8; NONCE_LENGTH] {
    let mut nonce = [0u8; NONCE_LENGTH];
    nonce[..12].copy_from_slice(&session_id[..12]);
    nonce[12] = V2_FRAME_VERSION;
    nonce[13] = direction.byte();
    nonce[14] = payload_kind.byte();
    nonce[15] = 0;
    nonce[16..24].copy_from_slice(&counter.to_be_bytes());
    nonce
}

pub fn seal_mobile_e2ee_v2_frame(
    payload: &[u8],
    key: &[u8; 32],
    session_id: &[u8; 32],
    direction: E2EEDirection,
    payload_kind: E2EEPayloadKind,
    counter: u64,
) -> Vec<u8> {
    let header = encode_v2_header(session_id, direction, payload_kind, counter);
    let nonce = encode_v2_nonce(session_id, direction, payload_kind, counter);
    let mut plaintext = Vec::with_capacity(V2_HEADER_LENGTH + payload.len());
    plaintext.extend_from_slice(&header);
    plaintext.extend_from_slice(payload);
    let ciphertext = nacl_secretbox_seal(&plaintext, &nonce, key);
    let mut frame = Vec::with_capacity(NONCE_LENGTH + ciphertext.len());
    frame.extend_from_slice(&nonce);
    frame.extend_from_slice(&ciphertext);
    frame
}

pub fn open_mobile_e2ee_v2_frame(
    frame: &[u8],
    key: &[u8; 32],
    session_id: &[u8; 32],
    direction: E2EEDirection,
    payload_kind: E2EEPayloadKind,
    expected_counter: u64,
) -> Option<Vec<u8>> {
    if frame.len() < NONCE_LENGTH + SECRETBOX_OVERHEAD_LENGTH + V2_HEADER_LENGTH {
        return None;
    }
    let nonce = encode_v2_nonce(session_id, direction, payload_kind, expected_counter);
    let mut nonce_diff = 0u8;
    for i in 0..NONCE_LENGTH {
        nonce_diff |= frame[i] ^ nonce[i];
    }
    if nonce_diff != 0 {
        return None;
    }
    let plaintext = nacl_secretbox_open(&frame[NONCE_LENGTH..], &nonce, key)?;
    if plaintext.len() < V2_HEADER_LENGTH {
        return None;
    }
    let header = encode_v2_header(session_id, direction, payload_kind, expected_counter);
    let mut header_diff = 0u8;
    for i in 0..V2_HEADER_LENGTH {
        header_diff |= plaintext[i] ^ header[i];
    }
    if header_diff != 0 {
        return None;
    }
    Some(plaintext[V2_HEADER_LENGTH..].to_vec())
}

#[derive(Debug, Clone)]
pub struct DesktopMobileE2EEV2SessionState {
    pub ready: MobileE2EEV2Ready,
    pub transcript_hash_b64: String,
    pub mobile_to_desktop_key: [u8; 32],
    pub desktop_to_mobile_key: [u8; 32],
    pub session_id: [u8; 32],
    pub inbound_counter: u64,
    pub outbound_counter: u64,
}

impl DesktopMobileE2EEV2SessionState {
    pub fn create(
        hello_val: &Value,
        server_secret_key: &[u8; 32],
        expected_transport: &str,
        expected_relay_host_id: Option<&str>,
        desktop_nonce: &[u8; 32],
    ) -> Option<Self> {
        let hello_ctx = hello_val.get("context")?.as_object()?;
        if hello_ctx.get("transport")?.as_str()? != expected_transport {
            return None;
        }
        let actual_relay = hello_ctx.get("relayHostId").and_then(|v| v.as_str());
        if actual_relay != expected_relay_host_id {
            return None;
        }

        let desktop_public_key = x25519_public_key(server_secret_key);
        let client_nonce_b64 = hello_val.get("clientNonceB64")?.as_str()?;
        let ready_val = json!({
            "type": "e2ee_ready",
            "v": 2,
            "desktopPublicKeyB64": encode_base64(&desktop_public_key),
            "clientNonceB64": client_nonce_b64,
            "desktopNonceB64": encode_base64(desktop_nonce),
            "selection": { "framing": 2, "payloadKinds": ["text", "binary"] },
            "context": hello_val.get("context")?
        });

        let handshake = validate_mobile_e2ee_v2_handshake(hello_val, &ready_val)?;
        let shared_secret = nacl_box_before(&handshake.client_public_key, server_secret_key);
        let transcript = encode_mobile_e2ee_v2_transcript(&handshake);
        let schedule = derive_mobile_e2ee_v2_key_schedule(
            &shared_secret,
            &transcript,
            &handshake.client_nonce,
            &handshake.desktop_nonce,
        );

        Some(Self {
            ready: handshake.ready,
            transcript_hash_b64: encode_base64(&schedule.transcript_hash),
            mobile_to_desktop_key: schedule.mobile_to_desktop_key,
            desktop_to_mobile_key: schedule.desktop_to_mobile_key,
            session_id: schedule.session_id,
            inbound_counter: 0,
            outbound_counter: 0,
        })
    }

    pub fn open_text(&mut self, frame_b64: &str) -> Option<String> {
        if frame_b64.len() > MAX_MOBILE_E2EE_V2_TEXT_FRAME_BASE64_CHARACTERS {
            return None;
        }
        let frame = decode_canonical_base64(frame_b64)?;
        let plaintext = open_mobile_e2ee_v2_frame(
            &frame,
            &self.mobile_to_desktop_key,
            &self.session_id,
            E2EEDirection::MobileToDesktop,
            E2EEPayloadKind::Text,
            self.inbound_counter,
        )?;
        let text = String::from_utf8(plaintext).ok()?;
        self.inbound_counter += 1;
        Some(text)
    }

    pub fn open_binary(&mut self, frame: &[u8]) -> Option<Vec<u8>> {
        let plaintext = open_mobile_e2ee_v2_frame(
            frame,
            &self.mobile_to_desktop_key,
            &self.session_id,
            E2EEDirection::MobileToDesktop,
            E2EEPayloadKind::Binary,
            self.inbound_counter,
        )?;
        self.inbound_counter += 1;
        Some(plaintext)
    }

    pub fn seal_text(&mut self, plaintext: &str) -> String {
        let frame = seal_mobile_e2ee_v2_frame(
            plaintext.as_bytes(),
            &self.desktop_to_mobile_key,
            &self.session_id,
            E2EEDirection::DesktopToMobile,
            E2EEPayloadKind::Text,
            self.outbound_counter,
        );
        self.outbound_counter += 1;
        encode_base64(&frame)
    }

    pub fn seal_binary(&mut self, plaintext: &[u8]) -> Vec<u8> {
        let frame = seal_mobile_e2ee_v2_frame(
            plaintext,
            &self.desktop_to_mobile_key,
            &self.session_id,
            E2EEDirection::DesktopToMobile,
            E2EEPayloadKind::Binary,
            self.outbound_counter,
        );
        self.outbound_counter += 1;
        frame
    }
}

// --- E2EE Auth Classification & Failure Copy ---

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum ClassifiedE2EEAuth {
    Token {
        #[serde(rename = "deviceToken")]
        device_token: String,
        #[serde(rename = "clientCapabilities", skip_serializing_if = "Option::is_none")]
        client_capabilities: Option<Value>,
    },
    DeviceKey {
        #[serde(rename = "deviceId")]
        device_id: String,
        #[serde(rename = "deviceProofB64")]
        device_proof_b64: String,
        #[serde(rename = "clientCapabilities", skip_serializing_if = "Option::is_none")]
        client_capabilities: Option<Value>,
    },
    Invalid,
}

pub fn is_device_proof_b64(value: &str) -> bool {
    if value.is_empty() || value.len() > 256 {
        return false;
    }
    decode_canonical_base64(value).is_some_and(|bytes| bytes.len() == 64)
}

pub fn classify_e2ee_auth(
    plaintext: &str,
    v2_transcript_hash_b64: Option<&str>,
    v2_token_capabilities: bool,
) -> ClassifiedE2EEAuth {
    let Ok(parsed) = serde_json::from_str::<Value>(plaintext) else {
        return ClassifiedE2EEAuth::Invalid;
    };
    let Some(auth) = parsed.as_object() else {
        return ClassifiedE2EEAuth::Invalid;
    };
    if auth.get("type").and_then(|v| v.as_str()) != Some("e2ee_auth") {
        return ClassifiedE2EEAuth::Invalid;
    }

    let Some(expected_transcript) = v2_transcript_hash_b64 else {
        let token_ok = auth
            .get("deviceToken")
            .and_then(|v| v.as_str())
            .is_some_and(|t| !t.is_empty());
        if token_ok
            && !auth.contains_key("v")
            && !auth.contains_key("transcriptHashB64")
            && !auth.contains_key("deviceId")
            && !auth.contains_key("deviceProofB64")
        {
            return ClassifiedE2EEAuth::Token {
                device_token: auth["deviceToken"].as_str().unwrap_or("").to_string(),
                client_capabilities: auth.get("clientCapabilities").cloned(),
            };
        }
        return ClassifiedE2EEAuth::Invalid;
    };

    if auth.get("v").and_then(|v| v.as_u64()) != Some(2)
        || auth.get("transcriptHashB64").and_then(|v| v.as_str()) != Some(expected_transcript)
    {
        return ClassifiedE2EEAuth::Invalid;
    }

    let mut token_keys: Vec<&str> = auth
        .keys()
        .map(String::as_str)
        .filter(|k| !(v2_token_capabilities && *k == "clientCapabilities"))
        .collect();
    token_keys.sort_unstable();
    if token_keys == ["deviceToken", "transcriptHashB64", "type", "v"]
        && auth
            .get("deviceToken")
            .and_then(|v| v.as_str())
            .is_some_and(|t| !t.is_empty())
    {
        return ClassifiedE2EEAuth::Token {
            device_token: auth["deviceToken"].as_str().unwrap_or("").to_string(),
            client_capabilities: auth.get("clientCapabilities").cloned(),
        };
    }

    let all_device_key_fields = auth
        .keys()
        .filter(|k| !matches!(k.as_str(), "type" | "v" | "transcriptHashB64"))
        .all(|k| matches!(k.as_str(), "clientCapabilities" | "deviceId" | "deviceProofB64"));
    let device_id = auth.get("deviceId").and_then(|v| v.as_str());
    let device_proof = auth.get("deviceProofB64").and_then(|v| v.as_str());
    if all_device_key_fields
        && let (Some(id), Some(proof)) = (device_id, device_proof)
        && !id.is_empty()
        && id.len() <= 128
        && is_device_proof_b64(proof)
    {
        return ClassifiedE2EEAuth::DeviceKey {
            device_id: id.to_string(),
            device_proof_b64: proof.to_string(),
            client_capabilities: auth.get("clientCapabilities").cloned(),
        };
    }

    ClassifiedE2EEAuth::Invalid
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileE2EEAuthFailureDescription {
    pub sealed_error: Value,
    pub close_reason: String,
}

pub fn describe_mobile_e2ee_auth_failure(
    code: &str,
    device_id: Option<&str>,
) -> MobileE2EEAuthFailureDescription {
    let close_reason = match code {
        "unauthorized" | "device_revoked" => "Unauthorized",
        "registry_unavailable" => "Device registry unavailable",
        _ => "Invalid e2ee_auth",
    }
    .to_string();

    let mut error_obj = serde_json::Map::new();
    error_obj.insert("code".to_string(), Value::String(code.to_string()));
    if let Some(id) = device_id {
        error_obj.insert("deviceId".to_string(), Value::String(id.to_string()));
    }

    MobileE2EEAuthFailureDescription {
        sealed_error: json!({
            "type": "e2ee_error",
            "error": Value::Object(error_obj)
        }),
        close_reason,
    }
}

pub fn encode_device_proof_message(purpose: &str, transcript_hash: &[u8; 32]) -> Vec<u8> {
    let prefix = format!("{DEVICE_PROOF_DOMAIN}\0{purpose}\0");
    let mut out = Vec::with_capacity(prefix.len() + 32);
    out.extend_from_slice(prefix.as_bytes());
    out.extend_from_slice(transcript_hash);
    out
}

pub fn sanitize_device_label(value: Option<&str>, fallback: &str) -> String {
    let Some(raw) = value else {
        return fallback.to_string();
    };
    let filtered: String = raw
        .chars()
        .filter(|&c| {
            !c.is_control()
                && !matches!(
                    c,
                    '\u{200B}'..='\u{200F}'
                        | '\u{202A}'..='\u{202E}'
                        | '\u{2066}'..='\u{2069}'
                        | '\u{FEFF}'
                )
        })
        .collect();
    let collapsed = filtered.split_whitespace().collect::<Vec<_>>().join(" ");
    let truncated: String = collapsed.chars().take(64).collect();
    if truncated.is_empty() {
        fallback.to_string()
    } else {
        truncated
    }
}

// --- Unpaired Device Auth Throttle ---

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnpairedDeviceAuthThrottleState {
    pub failure_threshold: usize,
    pub window_ms: u64,
    pub failure_timestamps: Vec<u64>,
    pub triggered: bool,
}

impl Default for UnpairedDeviceAuthThrottleState {
    fn default() -> Self {
        Self {
            failure_threshold: 3,
            window_ms: 60_000,
            failure_timestamps: Vec::new(),
            triggered: false,
        }
    }
}

impl UnpairedDeviceAuthThrottleState {
    pub fn record_failure(&mut self, now_ms: u64) -> bool {
        if self.triggered {
            return false;
        }
        self.failure_timestamps.push(now_ms);
        self.failure_timestamps
            .retain(|&ts| now_ms.saturating_sub(ts) <= self.window_ms);
        if self.failure_timestamps.len() >= self.failure_threshold {
            self.triggered = true;
            self.failure_timestamps.clear();
            return true;
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn golden_e2ee_v2_vector_matches_ts_fixtures() {
        let repeated = |byte: u8| encode_base64(&[byte; 32]);
        let context = json!({
            "protocol": "tavro-mobile-e2ee",
            "initiator": "mobile",
            "responder": "desktop",
            "transport": "relay",
            "relayHostId": "AbCdEf0123_-xyZ9"
        });
        let hello = json!({
            "type": "e2ee_hello",
            "v": 2,
            "clientPublicKeyB64": repeated(1),
            "clientNonceB64": repeated(2),
            "capabilities": { "framing": [2], "payloadKinds": ["text", "binary"] },
            "context": context
        });
        let ready = json!({
            "type": "e2ee_ready",
            "v": 2,
            "desktopPublicKeyB64": repeated(3),
            "clientNonceB64": repeated(2),
            "desktopNonceB64": repeated(4),
            "selection": { "framing": 2, "payloadKinds": ["text", "binary"] },
            "context": context
        });
        let hs = validate_mobile_e2ee_v2_handshake(&hello, &ready).expect("valid handshake");
        let transcript = encode_mobile_e2ee_v2_transcript(&hs);
        assert_eq!(transcript.len(), 1350);
        let schedule = derive_mobile_e2ee_v2_key_schedule(
            &[5u8; 32],
            &transcript,
            &hs.client_nonce,
            &hs.desktop_nonce,
        );
        let to_hex = |bytes: &[u8]| bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
        assert_eq!(
            to_hex(&schedule.transcript_hash),
            "946091213a03133aaab86258408d39a4c2d79361c286ec7e89e7f1f53c90374c"
        );
        assert_eq!(
            to_hex(&schedule.mobile_to_desktop_key),
            "b6d92c7c1c487e2c09a625976a3d4f1a2996eccea7a17c39b56eb0b3d7d9ff46"
        );
        assert_eq!(
            to_hex(&schedule.desktop_to_mobile_key),
            "18451b6e0e088474a85ae206fc3c1ad98412f79d714d2bfd8ab62b912c77804f"
        );
        assert_eq!(
            to_hex(&schedule.session_id),
            "ba1452094f3685ef2adffd1ade7490c343abde24127b4112e9f7212ff2274fda"
        );
    }

    #[test]
    fn x25519_and_secretbox_roundtrip_and_tamper_rejection() {
        let client_sk = [7u8; 32];
        let server_sk = [9u8; 32];
        let client_pk = x25519_public_key(&client_sk);
        let server_pk = x25519_public_key(&server_sk);

        let shared_c = nacl_box_before(&server_pk, &client_sk);
        let shared_s = nacl_box_before(&client_pk, &server_sk);
        assert_eq!(shared_c, shared_s);

        let nonce = [11u8; 24];
        let msg = b"hello tavro e2ee v2";
        let boxed = nacl_secretbox_seal(msg, &nonce, &shared_c);
        let opened = nacl_secretbox_open(&boxed, &nonce, &shared_s).expect("valid open");
        assert_eq!(opened, msg);

        let mut tampered = boxed.clone();
        tampered[20] ^= 1;
        assert!(nacl_secretbox_open(&tampered, &nonce, &shared_s).is_none());
    }

    #[test]
    fn desktop_v2_session_handshake_and_counter_sequencing() {
        let client_sk = [13u8; 32];
        let server_sk = [17u8; 32];
        let client_pk = x25519_public_key(&client_sk);
        let client_nonce = [21u8; 32];
        let desktop_nonce = [29u8; 32];

        let hello = json!({
            "type": "e2ee_hello",
            "v": 2,
            "clientPublicKeyB64": encode_base64(&client_pk),
            "clientNonceB64": encode_base64(&client_nonce),
            "capabilities": { "framing": [2], "payloadKinds": ["text", "binary"] },
            "context": {
                "protocol": "tavro-mobile-e2ee",
                "initiator": "mobile",
                "responder": "desktop",
                "transport": "direct"
            }
        });
        let mut session = DesktopMobileE2EEV2SessionState::create(
            &hello,
            &server_sk,
            "direct",
            None,
            &desktop_nonce,
        )
        .expect("session created");

        let ready_val = serde_json::to_value(&session.ready).unwrap();
        let hs = validate_mobile_e2ee_v2_handshake(&hello, &ready_val).unwrap();
        let shared = nacl_box_before(&hs.desktop_public_key, &client_sk);
        let transcript = encode_mobile_e2ee_v2_transcript(&hs);
        let sched = derive_mobile_e2ee_v2_key_schedule(
            &shared,
            &transcript,
            &client_nonce,
            &desktop_nonce,
        );

        let sealed_from_mobile = seal_mobile_e2ee_v2_frame(
            b"ping-from-mobile",
            &sched.mobile_to_desktop_key,
            &sched.session_id,
            E2EEDirection::MobileToDesktop,
            E2EEPayloadKind::Text,
            0,
        );
        let b64 = encode_base64(&sealed_from_mobile);
        assert_eq!(session.open_text(&b64).as_deref(), Some("ping-from-mobile"));
        // Replay at counter 0 must fail
        assert!(session.open_text(&b64).is_none());

        let reply_b64 = session.seal_text("pong-from-desktop");
        let reply_bytes = decode_canonical_base64(&reply_b64).unwrap();
        let opened_reply = open_mobile_e2ee_v2_frame(
            &reply_bytes,
            &sched.desktop_to_mobile_key,
            &sched.session_id,
            E2EEDirection::DesktopToMobile,
            E2EEPayloadKind::Text,
            0,
        )
        .unwrap();
        assert_eq!(opened_reply, b"pong-from-desktop");
    }
}
