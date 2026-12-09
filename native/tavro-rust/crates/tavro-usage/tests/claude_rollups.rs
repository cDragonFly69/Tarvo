use std::io::BufReader;
use tavro_usage::{Projection, aggregate_claude_input};

#[test]
fn rollup_protocol_rejects_truncated_and_conflicting_frames() {
    let valid = "{\"turn\":[[\"s\",\"2026-12-07T00:00:00Z\",null,null,null,null,\"2026-12-07\",\"p\",\"P\",null,null,[1.5,0.1,0,0,0]],null,null,null]}\n";
    let result =
        aggregate_claude_input(valid.as_bytes(), Projection::Sessions, false, "en-US").unwrap();
    assert_eq!(
        serde_json::to_value(result).unwrap()["sessions"][0][9][0],
        1.5
    );
    for input in [
        "{\"session\":[]}\n",
        "{\"daily\":null}\n",
        valid.trim_end(),
        valid,
    ] {
        for capacity in [1, 65536] {
            assert!(
                aggregate_claude_input(
                    BufReader::with_capacity(capacity, input.as_bytes()),
                    Projection::Sessions,
                    true,
                    "en-US",
                )
                .is_err()
            );
        }
    }
}

fn merge(bytes: &[u8], capacity: usize) -> Result<serde_json::Value, tavro_usage::UsageError> {
    let result = aggregate_claude_input(
        BufReader::with_capacity(capacity, bytes),
        Projection::Sessions,
        true,
        "en-US",
    )?;
    Ok(serde_json::to_value(result).unwrap())
}

fn daily_frame() -> Vec<u8> {
    let mut bytes = b"TCM\x01\x02".to_vec();
    for text in [
        Some("2026-12-07"),
        None,
        Some("位置😀"),
        Some("项目"),
        None,
        None,
    ] {
        if let Some(text) = text {
            bytes.extend([255, 255, 255, 255, 15, text.len() as u8]);
            bytes.extend(text.as_bytes());
        } else {
            bytes.push(0);
        }
    }
    bytes.extend([128, 1, 0, 1]); // 128 turns, no zero-cache turns, explicit token vector.
    for number in [1.5f64, 0.25, 0.0, 4.0, 0.5] {
        bytes.extend(number.to_le_bytes());
    }
    bytes.extend([0, 0]); // No long-context share; end of request.
    bytes
}

#[test]
fn binary_merge_preserves_values_at_every_buffer_boundary_and_requires_complete_input() {
    let bytes = daily_frame();
    for capacity in [1, 2, 3, 7, 64, 65536] {
        let value = merge(&bytes, capacity).unwrap();
        assert_eq!(
            value["dailyAggregates"][0],
            serde_json::json!([
                "2026-12-07",
                null,
                "位置😀",
                "项目",
                null,
                null,
                128,
                0,
                [1.5, 0.25, 0.0, 4.0, 0.5],
                null
            ])
        );
        for end in 0..bytes.len() {
            assert!(
                merge(&bytes[..end], capacity).is_err(),
                "accepted prefix {end}"
            );
        }
    }
    let mut trailing = bytes.clone();
    trailing.push(0);
    assert!(merge(&trailing, 1).is_err());
}

#[test]
fn binary_merge_rejects_invalid_references_numbers_counts_utf8_and_expansion() {
    let bytes = daily_frame();
    let tokens = bytes.len() - 42;
    let mut cases = vec![
        b"TCM\x01\x02\x01\x00".to_vec(),
        b"TCM\x01\x01\x00\x00".to_vec(),
        b"TCM\x01\x02\xff\xff\xff\xff\x1f".to_vec(),
        b"TCM\x01\x02\xff\xff\xff\xff\x0f\x01\xff".to_vec(),
        b"TCM\x01\x02\xff\xff\xff\xff\x0f\x81\x80\x80\x04".to_vec(),
    ];
    for value in [f64::NAN, f64::INFINITY] {
        let mut invalid = bytes.clone();
        invalid[tokens..tokens + 8].copy_from_slice(&value.to_le_bytes());
        cases.push(invalid);
    }
    for marker in [0, 2] {
        let mut invalid = bytes.clone();
        invalid[tokens - 1] = marker;
        cases.push(invalid);
    }
    for value in [-1.0f64, 0.5, (1u64 << 53) as f64] {
        let mut invalid = bytes.clone();
        invalid.splice(
            tokens - 4..tokens - 2,
            [255, 255, 255, 255, 15]
                .into_iter()
                .chain(value.to_le_bytes()),
        );
        cases.push(invalid);
    }
    let mut marker = bytes.clone();
    marker[bytes.len() - 2] = 2;
    cases.push(marker);
    for invalid in cases {
        assert!(merge(&invalid, 1).is_err(), "accepted {invalid:?}");
    }
}

fn v2_session_frame() -> Vec<u8> {
    let mut bytes = b"TCM\x02\x01".to_vec();
    let sid = "会话😀".as_bytes();
    bytes.push(sid.len() as u8);
    bytes.extend_from_slice(sid);
    // mask = 0xfb: sameTs=1, firstTs=1, lastTs(unused)=0, model..repo=1
    bytes.push(0xfb);
    let ts = b"2026-12-07T00:00:00Z";
    bytes.extend([255, 255, 255, 255, 15, ts.len() as u8]);
    bytes.extend_from_slice(ts);
    bytes.extend([0, 0, 0, 0, 0]); // model, cwd, branch, worktree, repo = null
    bytes.push(3); // turnCount = 3
    bytes.push(2); // u32 token vector marker
    for v in [100u32, 20, 5, 10, 2] {
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    bytes.push(1); // 1 location
    bytes.push(0); // define location
    for text in [Some("p0"), Some("项目😀"), None, None] {
        if let Some(t) = text {
            bytes.extend([255, 255, 255, 255, 15, t.len() as u8]);
            bytes.extend_from_slice(t.as_bytes());
        } else {
            bytes.push(0);
        }
    }
    bytes.push(0); // single-location fast-path: matches session counts & tokens, no longContext
    bytes.push(0); // end of request
    bytes
}

#[test]
fn binary_merge_v2_preserves_values_across_buffers_and_rejects_malformed() {
    let bytes = v2_session_frame();
    for capacity in [1, 2, 7, 64, 65536] {
        let value = merge(&bytes, capacity).unwrap();
        assert_eq!(value["sessions"][0][0], "会话😀");
        assert_eq!(value["sessions"][0][1], "2026-12-07T00:00:00Z");
        assert_eq!(value["sessions"][0][2], "2026-12-07T00:00:00Z");
        assert_eq!(value["sessions"][0][8], 3);
        assert_eq!(
            value["sessions"][0][9],
            serde_json::json!([100.0, 20.0, 5.0, 10.0, 2.0])
        );
        assert_eq!(value["sessions"][0][10][0][1], "项目😀");
        for end in 0..bytes.len() {
            assert!(
                merge(&bytes[..end], capacity).is_err(),
                "accepted v2 prefix {end}"
            );
        }
    }
    let mut bad_loc_flag = bytes.clone();
    bad_loc_flag[bytes.len() - 2] = 2;
    let mut bad_mask = bytes.clone();
    bad_mask[5 + "会话😀".len()] = 0x00;
    let mut bad_utf8_sid = b"TCM\x02\x01\x01\xff\xfb\x00".to_vec();
    bad_utf8_sid.push(0);
    let mut trailing = bytes.clone();
    trailing.push(0);
    for invalid in [bad_loc_flag, bad_mask, bad_utf8_sid, trailing] {
        assert!(merge(&invalid, 1).is_err(), "accepted invalid v2 frame");
    }
}
