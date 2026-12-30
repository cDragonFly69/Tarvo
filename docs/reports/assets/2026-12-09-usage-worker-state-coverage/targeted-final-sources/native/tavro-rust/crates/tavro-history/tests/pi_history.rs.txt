use serde::Deserialize;
use serde_json::{Value, json};
use std::io::BufReader;
use tavro_history::serve_pi_history;

fn frame(line: &str, index: usize) -> String {
    let id = format!("历史:{index}");
    format!("@record {index} {} {}\n{id}{line}", id.len(), line.len())
}

fn project(lines: &[String], next_pages: usize, capacity: usize) -> Vec<Value> {
    let mut input = String::new();
    for (index, line) in lines.iter().enumerate() {
        input.push_str(&frame(line, index));
    }
    input.push_str("@project\n");
    input.push_str(&"@next\n".repeat(next_pages));
    let mut output = Vec::new();
    serve_pi_history(
        BufReader::with_capacity(capacity, input.as_bytes()),
        &mut output,
    )
    .unwrap();
    let mut result: Vec<Value> = std::str::from_utf8(&output)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_eq!(result.pop().unwrap(), json!({"kind":"piHistoryDone"}));
    assert_eq!(result.last().unwrap()["done"], true);
    result
}

#[test]
fn active_parent_chain_uses_latest_compaction_and_kept_ancestor() {
    let lines: Vec<String> = [
        json!({"type":"session", "version":3}),
        json!({"id":"a", "parentId":null}),
        json!({"type":"compaction", "id":"old", "parentId":"a", "firstKeptEntryId":"a"}),
        json!({"id":"b", "parentId":"old"}),
        json!({"id":"sibling", "parentId":"b"}),
        json!({"type":"compaction", "id":"cut", "parentId":"b", "firstKeptEntryId":"b"}),
        json!({"id":"leaf", "parentId":"cut"}),
    ]
    .into_iter()
    .map(|value| value.to_string())
    .collect();
    for capacity in [1, 3, 64, 65536] {
        let pages = project(&lines, 0, capacity);
        let indices: Vec<_> = pages[0]["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| row["lineIndex"].as_u64().unwrap())
            .collect();
        assert_eq!(indices, [5, 3, 6]);
        assert_eq!(pages[0]["entries"][0]["fallbackId"], "历史:5");
    }
}

#[test]
fn row_and_byte_pages_do_not_skip_or_duplicate_entries() {
    let mut lines = vec![json!({"type":"session", "version":3}).to_string()];
    for index in 0..600 {
        lines.push(json!({"id":index.to_string(), "parentId":if index == 0 { None } else { Some((index - 1).to_string()) }}).to_string());
    }
    let pages = project(&lines, 2, 65536);
    let sizes: Vec<_> = pages
        .iter()
        .map(|page| page["entries"].as_array().unwrap().len())
        .collect();
    assert_eq!(sizes, [256, 256, 88]);
    let indices: Vec<_> = pages
        .iter()
        .flat_map(|page| page["entries"].as_array().unwrap())
        .map(|row| row["lineIndex"].as_u64().unwrap())
        .collect();
    assert_eq!(indices, (1..=600).collect::<Vec<_>>());

    let payload = "字".repeat(25_000);
    let lines = vec![
        json!({"type":"session", "version":3}).to_string(),
        json!({"id":"keep", "parentId":null, "payload":payload}).to_string(),
        json!({"type":"compaction", "id":"cut", "parentId":"keep", "firstKeptEntryId":"keep", "summary":payload}).to_string(),
        json!({"id":"leaf", "parentId":"cut", "payload":"x".repeat(1_100_000)}).to_string(),
    ];
    let pages = project(&lines, 2, 65536);
    assert_eq!(
        pages
            .iter()
            .map(|page| page["entries"].as_array().unwrap().len())
            .collect::<Vec<_>>(),
        [1, 1, 1]
    );
    assert_eq!(
        pages
            .iter()
            .map(|page| page["entries"][0]["lineIndex"].as_u64().unwrap())
            .collect::<Vec<_>>(),
        [2, 1, 3]
    );
}

#[test]
fn legacy_indexes_count_parsed_headers_and_exclude_broken_json() {
    let lines = [
        "{\"type\":\"session\",\"version\":1}",
        "{\"id\":\"ignored\"}",
        "{broken",
        "{\"id\":\"kept\"}",
        "{\"type\":\"compaction\",\"firstKeptEntryIndex\":2}",
        "{\"id\":\"after\"}",
    ]
    .map(str::to_owned);
    let pages = project(&lines, 0, 3);
    assert_eq!(
        pages[0]["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["lineIndex"].as_u64().unwrap())
            .collect::<Vec<_>>(),
        [4, 3, 5]
    );
}

#[test]
fn malformed_protocol_and_ambiguous_branches_fail_explicitly() {
    #[derive(Deserialize)]
    struct Fixture {
        cases: Vec<Case>,
    }
    #[derive(Deserialize)]
    struct Case {
        lines: Vec<String>,
        error: Option<String>,
    }
    let fixture: Fixture = serde_json::from_str(include_str!("fixtures/pi-history.json")).unwrap();
    for case in fixture.cases.iter().filter(|case| case.error.is_some()) {
        let mut input = String::new();
        for (index, line) in case.lines.iter().enumerate() {
            input.push_str(&frame(line, index));
        }
        input.push_str("@project\n");
        let error = serve_pi_history(input.as_bytes(), Vec::new()).unwrap_err();
        assert_eq!(error.to_string(), *case.error.as_ref().unwrap());
    }
    for input in [
        "",
        "@next\n",
        "@record 0 0 4\n{}",
        "@record 0 0 16777217\n",
        "@record 0 65537 0\n",
        "@record 9007199254740992 0 0\n",
        "@project",
        "@unknown\n",
    ] {
        assert!(
            serve_pi_history(input.as_bytes(), Vec::new()).is_err(),
            "{input}"
        );
    }
}

#[test]
fn unselected_json_bodies_remain_lossless_and_keys_follow_json_parse() {
    let line = "{\"id\":\"old\",\"i\\u0064\":\"leaf\",\"parentId\":null,\"body\":\"\\ud800\",\"unused\":1e400}";
    let lines = [
        "{\"type\":\"session\",\"version\":3}".to_owned(),
        line.to_owned(),
    ];
    let pages = project(&lines, 0, 1);
    assert_eq!(pages[0]["entries"][0]["line"], line);
}
