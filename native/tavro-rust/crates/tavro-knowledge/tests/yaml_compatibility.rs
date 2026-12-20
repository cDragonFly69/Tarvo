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
fn radix_integers_round_once_and_preserve_distant_low_bits_on_rewrite() {
    for (literal, expected_bits) in [
        ("0x100000000000007ff", 0x43f0_0000_0000_0000),
        ("0x10000000000000800", 0x43f0_0000_0000_0000),
        ("0x10000000000000801", 0x43f0_0000_0000_0001),
        ("0x100000000000017ff", 0x43f0_0000_0000_0001),
        ("0x10000000000001800", 0x43f0_0000_0000_0002),
        ("0o2000000000000000004001", 0x43f0_0000_0000_0001),
        ("0x100000000000008000000000000000001", 0x47f0_0000_0000_0001),
    ] {
        for scalar in [literal.to_owned(), format!("!!int '{literal}'")] {
            let input = markdown("rounding").replace(
                "\n---\n",
                &format!("\npersonalMemory: {{value: {scalar}}}\n---\n"),
            );
            let parsed = parse_knowledge_card(&input).unwrap();
            let rewritten = parse_knowledge_card(&render_knowledge_card(&parsed).unwrap()).unwrap();
            for card in [parsed, rewritten] {
                assert_eq!(
                    card.personal_memory.unwrap()["value"]
                        .as_f64()
                        .unwrap()
                        .to_bits(),
                    expected_bits,
                    "{scalar}"
                );
            }
        }
    }
    for literal in [
        format!("0x1{}", "0".repeat(256)),
        format!("0o1{}", "0".repeat(342)),
    ] {
        let input = markdown("overflow").replace(
            "\n---\n",
            &format!("\npersonalMemory: {{value: {literal}}}\n---\n"),
        );
        assert!(
            parse_knowledge_card(&input)
                .unwrap()
                .personal_memory
                .unwrap()["value"]
                .is_null()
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

#[test]
fn explicit_core_tags_block_scalars_merge_keys_and_directives_match_legacy_semantics() {
    // Explicit core tags on quoted & block scalars
    for rev in [
        "!<tag:yaml.org,2002:int> 001",
        "!!int |-\n  001",
        "!!int >-\n  001",
        "!!int &rev 001",
    ] {
        let input = markdown("!<tag:yaml.org,2002:str> 123")
            .replace("revision: 1", &format!("revision: {rev}"));
        let parsed = parse_knowledge_card(&input).unwrap_or_else(|e| panic!("{rev}: {e}"));
        assert_eq!(parsed.title, "123");
        assert_eq!(parsed.revision, 1);
    }

    // !!null "" and !!bool "true" and !!float '0.6' in personalMemory / importance
    let tagged_mem = markdown("plain")
        .replace("importance: 0.6", "importance: !!float |-\n  0.6")
        .replace(
            "\n---\n",
            "\npersonalMemory: {n1: !!null ~, n2: !!null \"\", n3: !!null null, n4: !!null bad, b1: !!bool \"true\", b2: !!bool FALSE, b3: !!bool yes}\n---\n",
        );
    let parsed = parse_knowledge_card(&tagged_mem).unwrap();
    let mem = parsed.personal_memory.as_ref().unwrap();
    assert_eq!(parsed.importance, 0.6);
    assert!(mem["n1"].is_null());
    assert!(mem["n2"].is_null());
    assert!(mem["n3"].is_null());
    assert_eq!(mem["n4"], "bad");
    assert_eq!(mem["b1"], true);
    assert_eq!(mem["b2"], false);
    assert_eq!(mem["b3"], "yes");

    // !!seq and !!map and non-matching !!str on seq / !!map on scalar
    let seq_map = markdown("!!map 123")
        .replace("tags: []", "tags: !!seq [a, b]")
        .replace("\n---\n", "\npersonalMemory: !!map {k: 1}\n---\n");
    let parsed = parse_knowledge_card(&seq_map).unwrap();
    assert_eq!(parsed.title, "123");
    assert_eq!(parsed.tags, ["a", "b"]);
    assert_eq!(parsed.personal_memory.as_ref().unwrap()["k"], 1);

    // %TAG directive requires a `---` document start, which closes frontmatter in both legacy TS and Rust; !!unknown stays string
    let directive =
        markdown("!e!foo 123").replacen("---\n", "---\n%TAG !e! tag:example.com,2026:\n---\n", 1);
    assert!(parse_knowledge_card(&directive).is_err());
    assert_eq!(
        parse_knowledge_card(&markdown("!!unknown 123"))
            .unwrap()
            .title,
        "123"
    );

    // Non-JSON YAML 1.1 extension tags are explicitly rejected
    for (label, input) in [
        (
            "timestamp-createdAt",
            markdown("ok").replace(
                "createdAt: '2026-12-08T00:00:00Z'",
                "createdAt: !!timestamp 2026-12-08T00:00:00Z",
            ),
        ),
        (
            "timestamp-uri",
            markdown("!<tag:yaml.org,2002:timestamp> 2026-12-08T00:00:00Z"),
        ),
        ("binary", markdown("!!binary SGVsbG8=")),
        (
            "set",
            markdown("ok").replace("\n---\n", "\npersonalMemory: !!set {a: null}\n---\n"),
        ),
        (
            "omap",
            markdown("ok").replace("\n---\n", "\npersonalMemory: !!omap [{a: 1}]\n---\n"),
        ),
        (
            "pairs",
            markdown("ok").replace("\n---\n", "\npersonalMemory: !!pairs [{a: 1}]\n---\n"),
        ),
    ] {
        assert!(
            parse_knowledge_card(&input).is_err(),
            "{label} should be rejected"
        );
    }

    // Merge key << is preserved as literal key (YAML 1.2), not merged
    let merge = markdown("original").replace("\n---\n", "\n<<: {title: \"merged\"}\n---\n");
    let parsed = parse_knowledge_card(&merge).unwrap();
    assert_eq!(parsed.title, "original");
    assert!(parsed.extra.iter().any(|line| line.starts_with("<<:")));

    // Document end marker `...` is allowed; multi-document header (`...` followed by second doc) is rejected
    let doc_end = markdown("ok").replace("\n---\n", "\n...\n---\n");
    assert_eq!(parse_knowledge_card(&doc_end).unwrap().title, "ok");
    let multi_doc = markdown("ok").replace("\n---\n", "\n...\nid: second\n---\n");
    assert!(parse_knowledge_card(&multi_doc).is_err());

    // Anchors without aliases (before/after tag) are allowed
    for title in ["&a \"anchored\"", "!custom &a 123", "&a !custom 123"] {
        assert!(parse_knowledge_card(&markdown(title)).is_ok(), "{title}");
    }
}

#[test]
fn special_numbers_huge_integers_negative_zero_and_unicode_boundaries() {
    // Negative zero in importance normalizes to 0 on render; revision -0 rejected
    for imp in ["-0", "-0.0", "-0e0", "0e0", "1e-7", "1e-6"] {
        let input = markdown("ok").replace("importance: 0.6", &format!("importance: {imp}"));
        let parsed = parse_knowledge_card(&input).unwrap_or_else(|e| panic!("{imp}: {e}"));
        let rendered = render_knowledge_card(&parsed).unwrap();
        assert_eq!(
            parse_knowledge_card(&rendered).unwrap().importance,
            parsed.importance
        );
    }
    assert!(parse_knowledge_card(&markdown("ok").replace("revision: 1", "revision: -0")).is_err());

    // Safe integer boundary on revision
    let max_safe = markdown("ok").replace("revision: 1", "revision: 9007199254740991");
    assert_eq!(
        parse_knowledge_card(&max_safe).unwrap().revision,
        9_007_199_254_740_991
    );
    for bad_rev in [
        "9007199254740992",
        "18446744073709551616",
        "\"1\"",
        ".inf",
        ".nan",
    ] {
        let input = markdown("ok").replace("revision: 1", &format!("revision: {bad_rev}"));
        assert!(
            parse_knowledge_card(&input).is_err(),
            "revision {bad_rev} must fail"
        );
    }

    // Huge integer (> u64::MAX), overflow (1e309), .nan/.inf/-.inf, octal/hex in personalMemory
    let mem_input = markdown("ok").replace(
        "\n---\n",
        "\npersonalMemory: {huge: 999999999999999999999999999999, over: 1e309, nan: .nan, inf: .inf, ninf: -.inf, oct: 0o77, hex: 0x1a, badHex: 0X10, lz: 007}\n---\n",
    );
    let parsed = parse_knowledge_card(&mem_input).unwrap();
    let mem = parsed.personal_memory.as_ref().unwrap();
    assert_eq!(mem["huge"].as_f64().unwrap(), 1e30_f64);
    assert!(mem["over"].is_null());
    assert!(mem["nan"].is_null());
    assert!(mem["inf"].is_null());
    assert!(mem["ninf"].is_null());
    assert_eq!(mem["oct"], 63);
    assert_eq!(mem["hex"], 26);
    assert_eq!(mem["badHex"], "0X10");
    assert_eq!(mem["lz"], 7);

    // Lone UTF-16 surrogate escape in YAML is explicitly rejected
    assert!(parse_knowledge_card(&markdown("\"\\ud800\"")).is_err());

    // Double BOM rejected; single BOM + CRLF accepted; bare CR preserved in body; NFC/NFD & non-ASCII keys preserved
    assert!(parse_knowledge_card(&format!("\u{feff}\u{feff}{}", markdown("ok"))).is_err());
    let unicode_card = format!(
        "\u{feff}{}",
        markdown("\"café vs cafe\u{0301}\"")
            .replace("\n---\n", "\n中文扩展: 123\ncafé: \"值\"\n---\n")
            .replace("正文\n", "line1\rline2\n")
            .replace('\n', "\r\n")
    );
    let parsed = parse_knowledge_card(&unicode_card).unwrap();
    assert_eq!(parsed.title, "café vs cafe\u{0301}");
    assert_eq!(parsed.body, "line1\rline2");
    assert!(parsed.extra.iter().any(|l| l.starts_with("中文扩展:")));
    assert!(parsed.extra.iter().any(|l| l.starts_with("café:")));
}
