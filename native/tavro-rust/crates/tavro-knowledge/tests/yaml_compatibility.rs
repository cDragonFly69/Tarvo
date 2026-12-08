use tavro_knowledge::{parse_knowledge_card, render_knowledge_card};

fn markdown(title: &str) -> String {
    format!(
        "---\nid: yaml-card\ntype: note\ntitle: {title}\ntags: []\nsources: []\nlinks: []\nimportance: 0.6\ncreatedBy: user\nrevision: 1\ncreatedAt: '2026-12-08T00:00:00Z'\nupdatedAt: '2026-12-08T00:00:00Z'\n---\n正文\n"
    )
}

#[test]
fn local_tags_preserve_legacy_scalar_values_without_erasing_duplicate_keys() {
    for (title, expected) in [
        ("!custom hello", "hello"),
        ("!custom 123", "123"),
        ("! 123", "123"),
    ] {
        let parsed = parse_knowledge_card(&markdown(title))
            .unwrap_or_else(|error| panic!("{title}: {error}"));
        assert_eq!(parsed.title, expected);
    }
    let duplicate = markdown("plain").replace("type: note", "type: note\n!custom type: project");
    assert!(parse_knowledge_card(&duplicate).is_err());
    let nested = markdown("中文 😀").replace("tags: []", "tags: !custom [one, !inner 012, ! 123]");
    let parsed = parse_knowledge_card(&nested).unwrap();
    assert_eq!(parsed.title, "中文 😀");
    assert_eq!(parsed.tags, ["one", "012", "123"]);
    for revision in [
        "001",
        "+001",
        "!!int 001",
        "!!int '001'",
        "!!int \"\\x30\\x30\\x31\"",
    ] {
        let input = markdown("!!str 001").replace("revision: 1", &format!("revision: {revision}"));
        let parsed = parse_knowledge_card(&input).unwrap();
        assert_eq!(parsed.title, "001");
        assert_eq!(parsed.revision, 1);
    }
}

#[test]
fn core_scalar_resolution_does_not_accept_values_rejected_by_legacy_schema() {
    for revision in ["+0x1", "-0o1", "0b1", "!!float 1", "!!int 1.0"] {
        let input = markdown("plain").replace("revision: 1", &format!("revision: {revision}"));
        assert!(parse_knowledge_card(&input).is_err(), "{revision}");
    }
    for (title, expected) in [("0b1", "0b1"), ("+0x1", "+0x1"), ("!!float 1", "1")] {
        assert_eq!(
            parse_knowledge_card(&markdown(title)).unwrap().title,
            expected
        );
    }
}

#[test]
fn unicode_length_uses_the_legacy_schema_code_point_limit() {
    let title = "😀".repeat(1000);
    assert_eq!(
        parse_knowledge_card(&markdown(&title)).unwrap().title,
        title
    );
    assert!(parse_knowledge_card(&markdown(&"😀".repeat(1001))).is_err());
}

#[test]
fn multiline_title_survives_scalar_normalization_and_rendering() {
    for (style, expected) in [
        ("|-", "中文 😀\nsecond line"),
        (">-", "中文 😀 second line"),
    ] {
        let input = markdown(&format!("{style}\n  中文 😀\n  second line"))
            .replace("tags: []", "tags: [!custom 001]");
        let parsed = parse_knowledge_card(&input).unwrap();
        assert_eq!(parsed.title, expected);
        assert_eq!(parsed.tags, ["001"]);
        let rendered = render_knowledge_card(&parsed).unwrap();
        assert_eq!(parse_knowledge_card(&rendered).unwrap(), parsed);
    }
}
