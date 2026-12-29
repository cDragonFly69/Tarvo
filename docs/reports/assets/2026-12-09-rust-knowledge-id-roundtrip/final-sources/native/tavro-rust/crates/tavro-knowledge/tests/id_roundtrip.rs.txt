use rusqlite::{Connection, params};
use tavro_knowledge::{
    KnowledgeStore, SaveInput, content_sha256, parse_knowledge_card, render_knowledge_card,
};
use tempfile::TempDir;

const AT: &str = "2026-12-09T00:00:00.000Z";

#[test]
fn scalar_shaped_ids_remain_strings_across_create_reopen_and_edit() {
    for id in [
        "0",
        "001",
        "-17",
        "3.14",
        "1e3",
        "0x10",
        "0o10",
        "18446744073709551616",
        ".inf",
        ".nan",
        "true",
        "FALSE",
        "null",
        "Null",
        "-",
        "---",
        "kc_plain",
    ] {
        let directory = TempDir::new().unwrap();
        let path = directory.path().join("knowledge.sqlite");
        let mut writer = KnowledgeStore::open(&path).unwrap();
        let created = writer
            .save(&SaveInput {
                id: id.into(),
                expected_revision: 0,
                title: "新建".into(),
                body: "原始正文".into(),
            })
            .unwrap_or_else(|error| panic!("create {id}: {error}"));
        assert_eq!(created.summary.id, id);
        assert_eq!(created.summary.revision, 1);
        let initial = writer.record(id).unwrap();
        assert_yaml_string_id(&initial.markdown, id);
        drop(writer);

        let mut reopened = KnowledgeStore::open(&path).unwrap();
        assert_eq!(reopened.read(id).unwrap().summary.id, id);
        assert_eq!(reopened.read(id).unwrap().body, "原始正文");
        let edited = reopened
            .save(&SaveInput {
                id: id.into(),
                expected_revision: 1,
                title: "再次编辑".into(),
                body: "更新正文".into(),
            })
            .unwrap();
        assert_eq!(edited.summary.id, id);
        assert_eq!(edited.summary.revision, 2);
        let current = reopened.record(id).unwrap();
        assert_yaml_string_id(&current.markdown, id);
        let revision = reopened.revision(id, &edited.history[0].id).unwrap();
        assert_eq!(revision.before.as_deref(), Some(initial.markdown.as_str()));
        assert_eq!(revision.after.as_deref(), Some(current.markdown.as_str()));
        let reader = KnowledgeStore::open_read_only(&path).unwrap();
        let persisted = reader.read(id).unwrap();
        assert_eq!(persisted.summary.id, id);
        assert_eq!(persisted.summary.revision, 2);
        assert_eq!(persisted.body, "更新正文");
        assert_eq!(
            reader.source(id, &created.sources[0].id).unwrap(),
            "原始正文"
        );
    }
}

#[test]
fn existing_quoted_and_tagged_ids_keep_identity_and_original_revision_text() {
    for (scalar, id) in [
        ("'001'", "001"),
        ("\"true\"", "true"),
        ("!!str 0x10", "0x10"),
    ] {
        let directory = TempDir::new().unwrap();
        let path = directory.path().join("knowledge.sqlite");
        let mut store = KnowledgeStore::open(&path).unwrap();
        let markdown = format!(
            "---\nid: {scalar}\ntype: note\ntitle: \"旧记录\"\ntags: []\nsources: []\nlinks: []\nimportance: 0.6\ncreatedBy: user\nrevision: 1\ncreatedAt: \"{AT}\"\nupdatedAt: \"{AT}\"\n---\n旧正文\n"
        );
        let database = Connection::open(&path).unwrap();
        database
            .execute(
                "INSERT INTO knowledge_cards VALUES (?, 1, ?, ?, ?)",
                params![id, AT, markdown, content_sha256(&markdown)],
            )
            .unwrap();
        drop(database);
        assert_eq!(store.read(id).unwrap().summary.id, id);
        let edited = store
            .save(&SaveInput {
                id: id.into(),
                expected_revision: 1,
                title: "编辑旧记录".into(),
                body: "新正文".into(),
            })
            .unwrap_or_else(|error| panic!("edit {scalar}: {error}"));
        assert_eq!(edited.summary.id, id);
        assert_eq!(edited.summary.revision, 2);
        assert_yaml_string_id(&store.record(id).unwrap().markdown, id);
        let revision = store.revision(id, &edited.history[0].id).unwrap();
        assert_eq!(revision.before.as_deref(), Some(markdown.as_str()));
    }
}

fn assert_yaml_string_id(markdown: &str, id: &str) {
    let header = markdown
        .strip_prefix("---\n")
        .unwrap()
        .split("\n---\n")
        .next()
        .unwrap();
    let yaml: serde_yaml::Value = serde_yaml::from_str(header).unwrap();
    assert_eq!(yaml["id"], serde_yaml::Value::String(id.into()));
    let card = parse_knowledge_card(markdown).unwrap();
    assert_eq!(card.id, id);
    assert_eq!(
        parse_knowledge_card(&render_knowledge_card(&card).unwrap()).unwrap(),
        card
    );
}
