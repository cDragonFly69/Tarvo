use serde_json::json;
use tavro_knowledge::{parse_knowledge_card, render_knowledge_card};

fn markdown(memory: &str) -> String {
    format!(
        "---\nid: json-tags\ntype: note\ntitle: test\ntags: []\nsources: []\nlinks: []\nimportance: 0.6\ncreatedBy: user\nrevision: 1\ncreatedAt: '2026-12-08T00:00:00Z'\nupdatedAt: '2026-12-08T00:00:00Z'\npersonalMemory: {memory}\n---\nbody\n"
    )
}

#[test]
fn extension_scalars_preserve_legacy_json_values_through_rewrite() {
    let input = markdown(
        "{nested: [{ts: !!timestamp '2001-2-3 04:05:06.12399 +5:30'}, [!!binary AAH/]], date: !<tag:yaml.org,2002:timestamp> 2026-12-08, bin: !<tag:yaml.org,2002:binary> SGVsbG8=, overflow: !!timestamp '9999-99-99T99:99:99Z', plain: 2026-12-08}",
    );
    let expected = json!({
        "nested": [{"ts": "2001-02-02T22:35:06.123Z"}, [{"type":"Buffer","data":[0,1,255]}]],
        "date":"2026-12-08T00:00:00.000Z",
        "bin":{"type":"Buffer","data":[72,101,108,108,111]},
        "overflow":"+010007-06-11T04:40:39.000Z",
        "plain":"2026-12-08"
    });
    let parsed = parse_knowledge_card(&input).unwrap();
    assert_eq!(json!(parsed.personal_memory), expected);
    let rewritten = parse_knowledge_card(&render_knowledge_card(&parsed).unwrap()).unwrap();
    assert_eq!(json!(rewritten.personal_memory), expected);
}

#[test]
fn json_tag_conversion_keeps_schema_and_yaml_rejection_boundaries() {
    for memory in [
        "!!timestamp 2026-12-08",
        "!!binary SGVsbG8=",
        "{ts: !!timestamp bad}",
        "{ts: !!timestamp 2026-12-08, ts: other}",
        "{ts: &date !!timestamp 2026-12-08, other: *date}",
    ] {
        assert!(parse_knowledge_card(&markdown(memory)).is_err(), "{memory}");
    }
    for field in ["title: test", "createdAt: '2026-12-08T00:00:00Z'"] {
        let key = field.split(':').next().unwrap();
        let input = markdown("{}").replace(field, &format!("{key}: !!timestamp 2026-12-08"));
        assert!(parse_knowledge_card(&input).is_err(), "{key}");
    }
}
