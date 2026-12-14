//! Bounded NDJSON-over-stdio protocol handler for `tavro-cli remote-mobile-bridge`.
//!
//! Covers Domain 9.5: Mobile/Web E2EE v2 handshake, key schedule, framing,
//! auth classification, pairing offer/link validation, relay protocol checks,
//! compressed frame headers, streaming relay decoder, and outbound memory budget.

use crate::{
    mobile_e2ee::{
        DesktopMobileE2EEV2SessionState, E2EEDirection, E2EEPayloadKind,
        UnpairedDeviceAuthThrottleState, classify_e2ee_auth, derive_mobile_e2ee_v2_key_schedule,
        describe_mobile_e2ee_auth_failure, encode_device_proof_message,
        encode_mobile_e2ee_v2_transcript, open_mobile_e2ee_v2_frame, sanitize_device_label,
        seal_mobile_e2ee_v2_frame, validate_mobile_e2ee_v2_handshake,
    },
    mobile_pairing_relay::{
        MobileE2EEOutboundBudgetState, RelayFrameDecoderState, classify_remote_pairing_hostname,
        encode_compressed_frame_header, encode_pairing_offer, parse_host_access_link,
        parse_pairing_code, read_compressed_frame_header, validate_relay_moved,
        validate_relay_phone_hello, verify_remote_pairing_runtime_status,
    },
    protocol::{MAX_REQUEST_BYTES, read_bounded_line, write_json_line},
    ssh_host_keys::{decode_canonical_base64, encode_base64},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::{BufRead, Write},
};

pub const MAX_MOBILE_BRIDGE_SESSIONS: usize = 256;

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
enum MobileBridgeRequest {
    E2eeV2ValidateHandshake {
        hello: Value,
        ready: Value,
    },
    E2eeV2DeriveKeySchedule {
        #[serde(rename = "sharedSecretB64")]
        shared_secret_b64: String,
        #[serde(rename = "transcriptB64")]
        transcript_b64: String,
        #[serde(rename = "clientNonceB64")]
        client_nonce_b64: String,
        #[serde(rename = "desktopNonceB64")]
        desktop_nonce_b64: String,
    },
    E2eeV2SessionCreate {
        #[serde(rename = "sessionId")]
        session_id: String,
        hello: Value,
        #[serde(rename = "serverSecretKeyB64")]
        server_secret_key_b64: String,
        #[serde(rename = "expectedTransport")]
        expected_transport: String,
        #[serde(rename = "expectedRelayHostId", default)]
        expected_relay_host_id: Option<String>,
        #[serde(rename = "desktopNonceB64")]
        desktop_nonce_b64: String,
    },
    E2eeV2SessionOpenText {
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(rename = "frameB64")]
        frame_b64: String,
    },
    E2eeV2SessionOpenBinary {
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(rename = "frameB64")]
        frame_b64: String,
    },
    E2eeV2SessionSealText {
        #[serde(rename = "sessionId")]
        session_id: String,
        plaintext: String,
    },
    E2eeV2SessionSealBinary {
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(rename = "plaintextB64")]
        plaintext_b64: String,
    },
    E2eeV2SessionClose {
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    E2eeV2OpenFrame {
        #[serde(rename = "frameB64")]
        frame_b64: String,
        #[serde(rename = "keyB64")]
        key_b64: String,
        #[serde(rename = "sessionIdB64")]
        session_id_b64: String,
        direction: String,
        #[serde(rename = "payloadKind")]
        payload_kind: String,
        #[serde(rename = "expectedCounter")]
        expected_counter: u64,
    },
    E2eeV2SealFrame {
        #[serde(rename = "payloadB64")]
        payload_b64: String,
        #[serde(rename = "keyB64")]
        key_b64: String,
        #[serde(rename = "sessionIdB64")]
        session_id_b64: String,
        direction: String,
        #[serde(rename = "payloadKind")]
        payload_kind: String,
        counter: u64,
    },
    E2eeClassifyAuth {
        plaintext: String,
        #[serde(rename = "v2TranscriptHashB64", default)]
        v2_transcript_hash_b64: Option<String>,
        #[serde(rename = "v2TokenCapabilities", default)]
        v2_token_capabilities: bool,
    },
    E2eeDescribeAuthFailure {
        code: String,
        #[serde(rename = "deviceId", default)]
        device_id: Option<String>,
    },
    E2eeEncodeDeviceProof {
        purpose: String,
        #[serde(rename = "transcriptHashB64")]
        transcript_hash_b64: String,
    },
    E2eeSanitizeDeviceLabel {
        #[serde(default)]
        value: Option<String>,
        fallback: String,
    },
    E2eeAuthThrottleRecord {
        #[serde(default)]
        state: UnpairedDeviceAuthThrottleState,
        #[serde(rename = "nowMs")]
        now_ms: u64,
    },
    PairingClassifyHostname {
        hostname: String,
    },
    PairingParseCode {
        input: String,
        #[serde(rename = "nowMs")]
        now_ms: u64,
    },
    PairingEncodeOffer {
        offer: Value,
        #[serde(rename = "nowMs")]
        now_ms: u64,
    },
    PairingParseHostAccessLink {
        input: String,
        #[serde(rename = "nowMs")]
        now_ms: u64,
    },
    PairingVerifyRuntimeStatus {
        value: Value,
        #[serde(rename = "clientProtocolVersion")]
        client_protocol_version: u64,
        #[serde(rename = "minCompatibleServerVersion")]
        min_compatible_server_version: u64,
    },
    RelayValidatePhoneHello {
        value: Value,
    },
    RelayValidateMoved {
        value: Value,
    },
    RelayReadCompressedHeader {
        #[serde(rename = "frameB64")]
        frame_b64: String,
    },
    RelayEncodeCompressedHeader {
        #[serde(rename = "payloadKind")]
        payload_kind: String,
        #[serde(rename = "inflatedByteLength")]
        inflated_byte_length: u32,
    },
    RelayDecoderCreate {
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    RelayDecoderFeed {
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(rename = "chunkB64")]
        chunk_b64: String,
    },
    RelayDecoderReset {
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    RelayDecoderClose {
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    OutboundBudgetClaim {
        #[serde(default)]
        state: MobileE2EEOutboundBudgetState,
        bytes: usize,
    },
    OutboundBudgetRelease {
        #[serde(default)]
        state: MobileE2EEOutboundBudgetState,
        bytes: usize,
    },
    OutboundBudgetCanSend {
        #[serde(default)]
        state: MobileE2EEOutboundBudgetState,
        bytes: usize,
    },
}

fn decode_fixed_32(b64: &str, label: &str) -> Result<[u8; 32], String> {
    let bytes = decode_canonical_base64(b64)
        .ok_or_else(|| format!("invalid canonical base64 for {label}"))?;
    bytes
        .try_into()
        .map_err(|_| format!("expected 32 bytes for {label}"))
}

fn parse_direction(s: &str) -> Result<E2EEDirection, String> {
    match s {
        "mobile-to-desktop" => Ok(E2EEDirection::MobileToDesktop),
        "desktop-to-mobile" => Ok(E2EEDirection::DesktopToMobile),
        _ => Err(format!("invalid direction: {s}")),
    }
}

fn parse_payload_kind(s: &str) -> Result<E2EEPayloadKind, String> {
    match s {
        "text" => Ok(E2EEPayloadKind::Text),
        "binary" => Ok(E2EEPayloadKind::Binary),
        _ => Err(format!("invalid payloadKind: {s}")),
    }
}

fn handle_request(
    req: MobileBridgeRequest,
    e2ee_sessions: &mut HashMap<String, DesktopMobileE2EEV2SessionState>,
    relay_decoders: &mut HashMap<String, RelayFrameDecoderState>,
) -> Result<Value, String> {
    match req {
        MobileBridgeRequest::E2eeV2ValidateHandshake { hello, ready } => {
            match validate_mobile_e2ee_v2_handshake(&hello, &ready) {
                Some(hs) => {
                    let transcript = encode_mobile_e2ee_v2_transcript(&hs);
                    Ok(json!({
                        "ok": true,
                        "transcriptB64": encode_base64(&transcript),
                        "clientPublicKeyB64": encode_base64(&hs.client_public_key),
                        "desktopPublicKeyB64": encode_base64(&hs.desktop_public_key),
                        "clientNonceB64": encode_base64(&hs.client_nonce),
                        "desktopNonceB64": encode_base64(&hs.desktop_nonce),
                    }))
                }
                None => Ok(json!({ "ok": false })),
            }
        }
        MobileBridgeRequest::E2eeV2DeriveKeySchedule {
            shared_secret_b64,
            transcript_b64,
            client_nonce_b64,
            desktop_nonce_b64,
        } => {
            let shared_secret = decode_fixed_32(&shared_secret_b64, "sharedSecretB64")?;
            let transcript = decode_canonical_base64(&transcript_b64)
                .ok_or_else(|| "invalid transcriptB64".to_string())?;
            let client_nonce = decode_fixed_32(&client_nonce_b64, "clientNonceB64")?;
            let desktop_nonce = decode_fixed_32(&desktop_nonce_b64, "desktopNonceB64")?;
            let schedule = derive_mobile_e2ee_v2_key_schedule(
                &shared_secret,
                &transcript,
                &client_nonce,
                &desktop_nonce,
            );
            Ok(json!({
                "mobileToDesktopKeyB64": encode_base64(&schedule.mobile_to_desktop_key),
                "desktopToMobileKeyB64": encode_base64(&schedule.desktop_to_mobile_key),
                "sessionIdB64": encode_base64(&schedule.session_id),
                "transcriptHashB64": encode_base64(&schedule.transcript_hash),
            }))
        }
        MobileBridgeRequest::E2eeV2SessionCreate {
            session_id,
            hello,
            server_secret_key_b64,
            expected_transport,
            expected_relay_host_id,
            desktop_nonce_b64,
        } => {
            if !e2ee_sessions.contains_key(&session_id)
                && e2ee_sessions.len() >= MAX_MOBILE_BRIDGE_SESSIONS
            {
                return Err(format!(
                    "e2ee session limit exceeded (max {MAX_MOBILE_BRIDGE_SESSIONS})"
                ));
            }
            let server_secret_key =
                decode_fixed_32(&server_secret_key_b64, "serverSecretKeyB64")?;
            let desktop_nonce = decode_fixed_32(&desktop_nonce_b64, "desktopNonceB64")?;
            let Some(session) = DesktopMobileE2EEV2SessionState::create(
                &hello,
                &server_secret_key,
                &expected_transport,
                expected_relay_host_id.as_deref(),
                &desktop_nonce,
            ) else {
                return Ok(json!({ "ok": false }));
            };
            let out = json!({
                "ok": true,
                "ready": session.ready,
                "transcriptHashB64": session.transcript_hash_b64,
                "mobileToDesktopKeyB64": encode_base64(&session.mobile_to_desktop_key),
                "desktopToMobileKeyB64": encode_base64(&session.desktop_to_mobile_key),
                "derivedSessionIdB64": encode_base64(&session.session_id),
            });
            e2ee_sessions.insert(session_id, session);
            Ok(out)
        }
        MobileBridgeRequest::E2eeV2SessionOpenText {
            session_id,
            frame_b64,
        } => {
            let session = e2ee_sessions
                .get_mut(&session_id)
                .ok_or_else(|| format!("unknown e2ee session: {session_id}"))?;
            Ok(json!({ "plaintext": session.open_text(&frame_b64) }))
        }
        MobileBridgeRequest::E2eeV2SessionOpenBinary {
            session_id,
            frame_b64,
        } => {
            let session = e2ee_sessions
                .get_mut(&session_id)
                .ok_or_else(|| format!("unknown e2ee session: {session_id}"))?;
            let frame = decode_canonical_base64(&frame_b64)
                .ok_or_else(|| "invalid frameB64".to_string())?;
            Ok(json!({
                "plaintextB64": session.open_binary(&frame).map(|b| encode_base64(&b))
            }))
        }
        MobileBridgeRequest::E2eeV2SessionSealText {
            session_id,
            plaintext,
        } => {
            let session = e2ee_sessions
                .get_mut(&session_id)
                .ok_or_else(|| format!("unknown e2ee session: {session_id}"))?;
            Ok(json!({ "frameB64": session.seal_text(&plaintext) }))
        }
        MobileBridgeRequest::E2eeV2SessionSealBinary {
            session_id,
            plaintext_b64,
        } => {
            let session = e2ee_sessions
                .get_mut(&session_id)
                .ok_or_else(|| format!("unknown e2ee session: {session_id}"))?;
            let plaintext = decode_canonical_base64(&plaintext_b64)
                .ok_or_else(|| "invalid plaintextB64".to_string())?;
            Ok(json!({ "frameB64": encode_base64(&session.seal_binary(&plaintext)) }))
        }
        MobileBridgeRequest::E2eeV2SessionClose { session_id } => {
            Ok(json!({ "closed": e2ee_sessions.remove(&session_id).is_some() }))
        }
        MobileBridgeRequest::E2eeV2OpenFrame {
            frame_b64,
            key_b64,
            session_id_b64,
            direction,
            payload_kind,
            expected_counter,
        } => {
            let frame = decode_canonical_base64(&frame_b64)
                .ok_or_else(|| "invalid frameB64".to_string())?;
            let key = decode_fixed_32(&key_b64, "keyB64")?;
            let sid = decode_fixed_32(&session_id_b64, "sessionIdB64")?;
            let dir = parse_direction(&direction)?;
            let kind = parse_payload_kind(&payload_kind)?;
            let opened = open_mobile_e2ee_v2_frame(&frame, &key, &sid, dir, kind, expected_counter);
            Ok(json!({ "plaintextB64": opened.map(|b| encode_base64(&b)) }))
        }
        MobileBridgeRequest::E2eeV2SealFrame {
            payload_b64,
            key_b64,
            session_id_b64,
            direction,
            payload_kind,
            counter,
        } => {
            let payload = decode_canonical_base64(&payload_b64)
                .ok_or_else(|| "invalid payloadB64".to_string())?;
            let key = decode_fixed_32(&key_b64, "keyB64")?;
            let sid = decode_fixed_32(&session_id_b64, "sessionIdB64")?;
            let dir = parse_direction(&direction)?;
            let kind = parse_payload_kind(&payload_kind)?;
            let sealed = seal_mobile_e2ee_v2_frame(&payload, &key, &sid, dir, kind, counter);
            Ok(json!({ "frameB64": encode_base64(&sealed) }))
        }
        MobileBridgeRequest::E2eeClassifyAuth {
            plaintext,
            v2_transcript_hash_b64,
            v2_token_capabilities,
        } => {
            let result = classify_e2ee_auth(
                &plaintext,
                v2_transcript_hash_b64.as_deref(),
                v2_token_capabilities,
            );
            Ok(serde_json::to_value(result).map_err(|e| e.to_string())?)
        }
        MobileBridgeRequest::E2eeDescribeAuthFailure { code, device_id } => {
            let desc = describe_mobile_e2ee_auth_failure(&code, device_id.as_deref());
            Ok(serde_json::to_value(desc).map_err(|e| e.to_string())?)
        }
        MobileBridgeRequest::E2eeEncodeDeviceProof {
            purpose,
            transcript_hash_b64,
        } => {
            let hash = decode_fixed_32(&transcript_hash_b64, "transcriptHashB64")?;
            let msg = encode_device_proof_message(&purpose, &hash);
            Ok(json!({ "messageB64": encode_base64(&msg) }))
        }
        MobileBridgeRequest::E2eeSanitizeDeviceLabel { value, fallback } => {
            Ok(json!({ "label": sanitize_device_label(value.as_deref(), &fallback) }))
        }
        MobileBridgeRequest::E2eeAuthThrottleRecord { mut state, now_ms } => {
            let fired = state.record_failure(now_ms);
            Ok(json!({ "fired": fired, "state": state }))
        }
        MobileBridgeRequest::PairingClassifyHostname { hostname } => {
            Ok(json!({ "endpointKind": classify_remote_pairing_hostname(&hostname) }))
        }
        MobileBridgeRequest::PairingParseCode { input, now_ms } => {
            Ok(json!({ "offer": parse_pairing_code(&input, now_ms) }))
        }
        MobileBridgeRequest::PairingEncodeOffer { offer, now_ms } => {
            let url = encode_pairing_offer(&offer, now_ms)?;
            Ok(json!({ "url": url }))
        }
        MobileBridgeRequest::PairingParseHostAccessLink { input, now_ms } => {
            Ok(parse_host_access_link(&input, now_ms))
        }
        MobileBridgeRequest::PairingVerifyRuntimeStatus {
            value,
            client_protocol_version,
            min_compatible_server_version,
        } => Ok(verify_remote_pairing_runtime_status(
            &value,
            client_protocol_version,
            min_compatible_server_version,
        )),
        MobileBridgeRequest::RelayValidatePhoneHello { value } => {
            Ok(json!({ "valid": validate_relay_phone_hello(&value) }))
        }
        MobileBridgeRequest::RelayValidateMoved { value } => {
            Ok(json!({ "valid": validate_relay_moved(&value) }))
        }
        MobileBridgeRequest::RelayReadCompressedHeader { frame_b64 } => {
            let frame = decode_canonical_base64(&frame_b64)
                .ok_or_else(|| "invalid frameB64".to_string())?;
            Ok(json!({ "header": read_compressed_frame_header(&frame) }))
        }
        MobileBridgeRequest::RelayEncodeCompressedHeader {
            payload_kind,
            inflated_byte_length,
        } => {
            let header = encode_compressed_frame_header(&payload_kind, inflated_byte_length)
                .ok_or_else(|| format!("invalid payloadKind: {payload_kind}"))?;
            Ok(json!({ "headerB64": encode_base64(&header) }))
        }
        MobileBridgeRequest::RelayDecoderCreate { session_id } => {
            if !relay_decoders.contains_key(&session_id)
                && relay_decoders.len() >= MAX_MOBILE_BRIDGE_SESSIONS
            {
                return Err(format!(
                    "relay decoder session limit exceeded (max {MAX_MOBILE_BRIDGE_SESSIONS})"
                ));
            }
            relay_decoders.insert(session_id, RelayFrameDecoderState::default());
            Ok(json!({ "created": true }))
        }
        MobileBridgeRequest::RelayDecoderFeed {
            session_id,
            chunk_b64,
        } => {
            let dec = relay_decoders
                .get_mut(&session_id)
                .ok_or_else(|| format!("unknown relay decoder session: {session_id}"))?;
            let chunk = decode_canonical_base64(&chunk_b64)
                .ok_or_else(|| "invalid chunkB64".to_string())?;
            let res = dec.feed(&chunk);
            Ok(serde_json::to_value(res).map_err(|e| e.to_string())?)
        }
        MobileBridgeRequest::RelayDecoderReset { session_id } => {
            let dec = relay_decoders
                .get_mut(&session_id)
                .ok_or_else(|| format!("unknown relay decoder session: {session_id}"))?;
            dec.reset();
            Ok(json!({ "reset": true }))
        }
        MobileBridgeRequest::RelayDecoderClose { session_id } => {
            Ok(json!({ "closed": relay_decoders.remove(&session_id).is_some() }))
        }
        MobileBridgeRequest::OutboundBudgetClaim { mut state, bytes } => {
            let granted = state.claim_queued_bytes(bytes);
            Ok(json!({ "granted": granted, "state": state }))
        }
        MobileBridgeRequest::OutboundBudgetRelease { mut state, bytes } => {
            state.release_queued_bytes(bytes);
            Ok(json!({ "state": state }))
        }
        MobileBridgeRequest::OutboundBudgetCanSend { state, bytes } => {
            Ok(json!({ "canSend": state.can_send(bytes) }))
        }
    }
}

pub fn serve_remote_mobile_bridge<R: BufRead, W: Write>(
    mut reader: R,
    writer: &mut W,
) -> Result<(), Box<dyn std::error::Error>> {
    let mut e2ee_sessions = HashMap::new();
    let mut relay_decoders = HashMap::new();
    while let Some(line) = read_bounded_line(&mut reader, MAX_REQUEST_BYTES)? {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req: MobileBridgeRequest = serde_json::from_str(trimmed)?;
        let resp = handle_request(req, &mut e2ee_sessions, &mut relay_decoders)?;
        write_json_line(writer, &resp)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mobile_e2ee::x25519_public_key;
    use std::io::Cursor;

    #[test]
    fn persistent_ndjson_roundtrip_covers_e2ee_and_pairing_ops() {
        let client_sk = [3u8; 32];
        let server_sk = [5u8; 32];
        let client_pk = x25519_public_key(&client_sk);
        let client_nonce = [8u8; 32];
        let desktop_nonce = [9u8; 32];

        let reqs = vec![
            json!({
                "op": "e2ee_v2_session_create",
                "sessionId": "s1",
                "hello": {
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
                },
                "serverSecretKeyB64": encode_base64(&server_sk),
                "expectedTransport": "direct",
                "desktopNonceB64": encode_base64(&desktop_nonce)
            }),
            json!({
                "op": "e2ee_v2_session_seal_text",
                "sessionId": "s1",
                "plaintext": "hello-mobile"
            }),
            json!({
                "op": "pairing_classify_hostname",
                "hostname": "100.64.12.34"
            }),
            json!({
                "op": "e2ee_v2_session_close",
                "sessionId": "s1"
            }),
        ];
        let input = reqs
            .into_iter()
            .map(|r| serde_json::to_string(&r).unwrap())
            .collect::<Vec<_>>()
            .join("\n")
            + "\n";
        let mut out = Vec::new();
        serve_remote_mobile_bridge(Cursor::new(input.as_bytes()), &mut out).unwrap();
        let lines: Vec<Value> = String::from_utf8(out)
            .unwrap()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(lines.len(), 4);
        assert_eq!(lines[0]["ok"], true);
        assert!(lines[1]["frameB64"].as_str().is_some());
        assert_eq!(lines[2]["endpointKind"], "tailscale");
        assert_eq!(lines[3]["closed"], true);
    }
}
