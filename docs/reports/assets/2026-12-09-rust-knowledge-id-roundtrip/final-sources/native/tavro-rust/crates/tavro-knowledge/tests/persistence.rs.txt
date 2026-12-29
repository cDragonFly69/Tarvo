use std::fs;

use rusqlite::{Connection, params};
use tavro_knowledge::{
    CardType, KnowledgeError, KnowledgeStore, SaveInput, SearchInput, content_sha256,
    parse_knowledge_card, render_knowledge_card,
};
use tempfile::TempDir;

const AT: &str = "2026-11-10T00:00:00.000Z";

fn markdown(id: &str, revision: u64, body: &str) -> String {
    format!(
        "---\nid: {id}\ntype: note\ntitle: \"本机工作台\"\ntags: [\"项目\"]\nsources: [\"src_original\"]\nlinks: []\nimportance: 0.6\ncreatedBy: \"user\"\nrevision: {revision}\ncreatedAt: \"{AT}\"\nupdatedAt: \"{AT}\"\n---\n{body}\n"
    )
}

fn save(id: &str, expected_revision: u64, body: &str) -> SaveInput {
    SaveInput {
        id: id.into(),
        expected_revision,
        title: "知识标题".into(),
        body: body.into(),
    }
}

fn all() -> SearchInput {
    SearchInput {
        query: String::new(),
        card_type: None,
    }
}

#[test]
fn persistence_cas_and_noop_preserve_original_source_and_revisions() {
    let directory = TempDir::new().unwrap();
    let path = directory.path().join("knowledge.sqlite");
    let mut writer = KnowledgeStore::open(&path).unwrap();
    let observer = KnowledgeStore::open(&path).unwrap();
    assert_eq!(writer.search(&all()).unwrap().total, 0);
    assert_eq!(observer.search(&all()).unwrap().total, 0);
    let created = writer.save(&save("kc_one", 0, "原始来源")).unwrap();
    assert_eq!(created.summary.revision, 1);
    assert_eq!(writer.search(&all()).unwrap().cards[0].revision, 1);
    assert_eq!(observer.search(&all()).unwrap().total, 1);
    let original_source = created.sources[0].id.clone();
    let unchanged = writer.save(&save("kc_one", 1, "原始来源")).unwrap();
    assert_eq!(unchanged.summary.revision, 1);
    assert_eq!(unchanged.history.len(), 1);
    let edited = writer.save(&save("kc_one", 1, "更新正文")).unwrap();
    assert_eq!(edited.summary.revision, 2);
    assert_eq!(writer.search(&all()).unwrap().cards[0].revision, 2);
    assert_eq!(observer.search(&all()).unwrap().cards[0].revision, 2);
    assert_eq!(
        writer.source("kc_one", &original_source).unwrap(),
        "原始来源"
    );
    assert!(matches!(
        writer.save(&save("kc_one", 1, "更新正文")),
        Err(KnowledgeError::RevisionConflict)
    ));
    assert_eq!(observer.read("kc_one").unwrap().body, "更新正文");
    drop(writer);
    let reopened = KnowledgeStore::open(&path).unwrap();
    let details = reopened.read("kc_one").unwrap();
    assert_eq!(
        details
            .history
            .iter()
            .map(|entry| entry.revision)
            .collect::<Vec<_>>(),
        [2, 1]
    );
    let revision = reopened.revision("kc_one", &details.history[0].id).unwrap();
    assert!(revision.before.unwrap().contains("原始来源"));
    assert!(revision.after.unwrap().contains("更新正文"));
    let conn = Connection::open(&path).unwrap();
    let (journal, sync, trusted): (String, i64, i64) = (
        conn.query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .unwrap(),
        conn.query_row("PRAGMA synchronous", [], |row| row.get(0))
            .unwrap(),
        conn.query_row("SELECT COUNT(*) FROM knowledge_sources", [], |row| {
            row.get(0)
        })
        .unwrap(),
    );
    assert_eq!((journal.as_str(), sync, trusted), ("wal", 2, 1));
}

#[test]
fn card_corruption_and_source_identity_abort_saves_without_partial_history() {
    let directory = TempDir::new().unwrap();
    let path = directory.path().join("knowledge.sqlite");
    let mut store = KnowledgeStore::open(&path).unwrap();
    let created = store.save(&save("kc_one", 0, "原文")).unwrap();
    let original = store.record("kc_one").unwrap();
    let conn = Connection::open(&path).unwrap();
    conn.execute(
        "UPDATE knowledge_cards SET sha256 = 'bad' WHERE id = 'kc_one'",
        [],
    )
    .unwrap();
    assert!(matches!(
        store.search(&all()),
        Err(KnowledgeError::CorruptCard)
    ));
    assert!(store.save(&save("kc_one", 1, "不应提交")).is_err());
    conn.execute(
        "UPDATE knowledge_cards SET sha256 = ? WHERE id = 'kc_one'",
        [&original.sha256],
    )
    .unwrap();
    let source = &created.sources[0];
    let metadata = serde_json::to_string(source).unwrap();
    let mut invalid_metadata = serde_json::to_value(source).unwrap();
    invalid_metadata["id"] = serde_json::json!("wrong_source");
    conn.execute(
        "UPDATE knowledge_sources SET metadata = ? WHERE id = ?",
        params![invalid_metadata.to_string(), source.id],
    )
    .unwrap();
    let before_failed_save = store.search(&all()).unwrap();
    assert!(matches!(
        store.save(&save("kc_one", 1, "不应提交")),
        Err(KnowledgeError::SourceIdentity)
    ));
    assert_eq!(
        store.search(&all()).unwrap().cards,
        before_failed_save.cards
    );
    assert_eq!(store.record("kc_one").unwrap().markdown, original.markdown);
    let count: u64 = conn
        .query_row("SELECT COUNT(*) FROM knowledge_revisions", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(count, 1);
    conn.execute(
        "UPDATE knowledge_sources SET metadata = ?, content = ? WHERE id = ?",
        params![metadata, b"changed".as_slice(), source.id],
    )
    .unwrap();
    assert!(store.read("kc_one").is_ok());
    assert!(matches!(
        store.source("kc_one", &source.id),
        Err(KnowledgeError::SourceChecksum)
    ));
    assert!(matches!(
        store.source("kc_one", "someone_else"),
        Err(KnowledgeError::UnauthorizedSource)
    ));
}

#[test]
fn persisted_search_window_keeps_total_and_rejects_corruption_before_filtering() {
    let directory = TempDir::new().unwrap();
    let path = directory.path().join("knowledge.sqlite");
    let store = KnowledgeStore::open(&path).unwrap();
    let mut conn = Connection::open(&path).unwrap();
    let transaction = conn.transaction().unwrap();
    for index in 0..61 {
        let id = format!("kc_{index:02}");
        let text = markdown(&id, 1, if index == 0 { "oldest only" } else { "recent" });
        transaction
            .execute(
                "INSERT INTO knowledge_cards VALUES (?, 1, ?, ?, ?)",
                params![id, AT, text, content_sha256(&text)],
            )
            .unwrap();
    }
    transaction.commit().unwrap();
    let recent = store.search(&all()).unwrap();
    assert_eq!(recent.total, 61);
    assert_eq!(recent.cards.len(), 60);
    assert_eq!(recent.cards[0].id, "kc_60");
    assert_eq!(recent.cards[59].id, "kc_01");
    assert!(
        store
            .search(&SearchInput {
                query: "oldest".into(),
                card_type: None
            })
            .unwrap()
            .cards
            .is_empty()
    );
    conn.execute(
        "UPDATE knowledge_cards SET sha256 = 'bad' WHERE id = 'kc_60'",
        [],
    )
    .unwrap();
    for _ in 0..2 {
        assert!(matches!(
            store.search(&SearchInput {
                query: "no match".into(),
                card_type: Some(CardType::Project)
            }),
            Err(KnowledgeError::CorruptCard)
        ));
    }
    let restored = markdown("kc_60", 1, "recent");
    conn.execute(
        "UPDATE knowledge_cards SET sha256 = ? WHERE id = 'kc_60'",
        [content_sha256(&restored)],
    )
    .unwrap();
    assert_eq!(store.search(&all()).unwrap().cards, recent.cards);
}

#[test]
fn yaml_roundtrip_preserves_extensions_and_rejects_aliases_and_duplicate_keys() {
    let original = markdown("kc_codec", 7, "正文\n第二行")
        .replace("\n---\n正文", "\nvendor:\n  retained: true\n---\n正文");
    let card = parse_knowledge_card(&original).unwrap();
    assert_eq!(card.extra, ["vendor:", "  retained: true"]);
    assert_eq!(
        render_knowledge_card(&card).unwrap(),
        original.replace("id: kc_codec", "id: \"kc_codec\"")
    );
    assert!(
        parse_knowledge_card(&original.replace("type: note", "type: note\ntype: project")).is_err()
    );
    assert!(
        parse_knowledge_card(
            &original.replace("tags: [\"项目\"]", "tags: &tags [\"项目\"]\nlinks: *tags")
        )
        .is_err()
    );
    assert!(parse_knowledge_card(&original.replace("revision: 7", "revision: 0")).is_err());
    assert!(parse_knowledge_card(&original.replace("importance: 0.6", "importance: 2")).is_err());
    let crlf = format!("\u{feff}{}", original.replace('\n', "\r\n"));
    assert_eq!(parse_knowledge_card(&crlf).unwrap(), card);
}

#[test]
fn serialized_snippet_preserves_javascript_utf16_slice_boundary() {
    let directory = TempDir::new().unwrap();
    let mut store = KnowledgeStore::open(directory.path().join("knowledge.sqlite")).unwrap();
    let ordinary = "中文😀 \"quote\" \\ path\tend";
    let details = store.save(&save("kc_unicode", 0, ordinary)).unwrap();
    let encoded = serde_json::to_string(&details).unwrap();
    let decoded: serde_json::Value = serde_json::from_str(&encoded).unwrap();
    assert_eq!(decoded["snippet"], ordinary);
    let body = format!("{}😀tail", "a".repeat(159));
    let details = store.save(&save("kc_utf16", 0, &body)).unwrap();
    let units = details.summary.snippet.code_units();
    assert_eq!(units.len(), 161);
    assert_eq!(units[159], 0xd83d);
    assert_eq!(units[160], '…' as u16);
    let json = serde_json::to_string(&details).unwrap();
    assert!(json.contains(r"\ud83d\u2026"));
}

#[cfg(unix)]
#[test]
fn database_and_journal_symlinks_cannot_redirect_storage() {
    use std::os::unix::fs::{PermissionsExt, symlink};
    let directory = TempDir::new().unwrap();
    let victim = directory.path().join("outside");
    fs::write(&victim, "unchanged").unwrap();
    let path = directory.path().join("knowledge.sqlite");
    symlink(&victim, &path).unwrap();
    assert!(KnowledgeStore::open(&path).is_err());
    fs::remove_file(&path).unwrap();
    symlink(&victim, directory.path().join("knowledge.sqlite-wal")).unwrap();
    assert!(KnowledgeStore::open(&path).is_err());
    assert_eq!(fs::read_to_string(&victim).unwrap(), "unchanged");
    fs::remove_file(directory.path().join("knowledge.sqlite-wal")).unwrap();
    drop(KnowledgeStore::open(&path).unwrap());
    assert_eq!(
        fs::metadata(path).unwrap().permissions().mode() & 0o777,
        0o600
    );
}
