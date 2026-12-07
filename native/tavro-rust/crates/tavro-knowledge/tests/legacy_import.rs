use std::fs;
use std::path::Path;

use rusqlite::{Connection, params};
use serde_json::json;
use tavro_knowledge::{
    ImportResult, KnowledgeStore, SearchInput, content_sha256, parse_knowledge_card,
};
use tempfile::TempDir;

const AT: &str = "2026-11-10T00:00:00.000Z";

fn markdown(id: &str, revision: u64, body: &str) -> String {
    format!(
        "---\nid: {id}\ntype: note\ntitle: \"本机工作台\"\ntags: [\"项目\"]\nsources: [\"src_original\"]\nlinks: []\nimportance: 0.6\ncreatedBy: \"user\"\nrevision: {revision}\ncreatedAt: \"{AT}\"\nupdatedAt: \"{AT}\"\n---\n{body}\n"
    )
}

fn add_record(db: &Connection, family: &str, id: &str, body: serde_json::Value) {
    db.execute(
        "INSERT INTO records VALUES (?, ?, 1, ?)",
        params![family, id, body.to_string()],
    )
    .unwrap();
}

fn workspace_fixture(root: &Path, bad_card: bool) -> Connection {
    let directory = root.join("knowledge/local");
    fs::create_dir_all(&directory).unwrap();
    let donor = Connection::open(root.join("workspace.sqlite")).unwrap();
    donor.execute_batch("PRAGMA user_version=1; PRAGMA application_id=1146246734; CREATE TABLE records (family TEXT, id TEXT, revision INTEGER, body TEXT);").unwrap();
    for (id, filename, body) in [
        (
            "kc_imported",
            "Guide-de-longévité-プログラマー.md",
            "中文检索与原始正文",
        ),
        ("kc_mismatch", "mismatch.md", "第二张正文"),
    ] {
        let text = markdown(id, 7, body);
        let card = parse_knowledge_card(&text).unwrap();
        add_record(
            &donor,
            "knowledge:card",
            &json!(["local", id]).to_string(),
            json!({"account":"local", "card":card, "path":filename, "markdown":text, "sha256":content_sha256(&text)}),
        );
        fs::write(
            directory.join(filename),
            if bad_card && id == "kc_mismatch" {
                "损坏的内容"
            } else {
                &text
            },
        )
        .unwrap();
    }
    add_record(
        &donor,
        "knowledge:source",
        "[\"local\",\"src_original\"]",
        json!({
            "account":"local", "id":"src_original", "kind":"note", "author":"user", "origin":"desktop:user", "captured_at":AT, "content_path":"source.md", "sha256":content_sha256("原始来源")
        }),
    );
    add_record(
        &donor,
        "knowledge:revision",
        "edited",
        json!({
            "account":"local", "action":"update", "before":parse_knowledge_card(&markdown("kc_imported", 6, "旧正文")).unwrap(),
            "after":parse_knowledge_card(&markdown("kc_imported", 7, "中文检索与原始正文")).unwrap(), "at":AT
        }),
    );
    fs::write(directory.join("source.md"), "原始来源").unwrap();
    donor
}

#[test]
fn workspace_import_is_atomic_idempotent_and_preserves_original_history() {
    let directory = TempDir::new().unwrap();
    let donor = workspace_fixture(directory.path(), true);
    let target = directory.path().join("knowledge.sqlite");
    let mut store = KnowledgeStore::open(&target).unwrap();
    let observer = KnowledgeStore::open(&target).unwrap();
    let donor_path = directory.path().join("workspace.sqlite");
    let all = SearchInput {
        query: String::new(),
        card_type: None,
    };
    assert_eq!(store.search(&all).unwrap().total, 0);
    let error = store.import_legacy(&donor_path).unwrap_err().to_string();
    assert!(error.contains("旧索引不一致"), "{error}");
    assert_eq!(store.search(&all).unwrap().total, 0);
    assert_eq!(
        observer
            .search(&SearchInput {
                query: "".into(),
                card_type: None
            })
            .unwrap()
            .total,
        0
    );
    fs::write(
        directory.path().join("knowledge/local/mismatch.md"),
        markdown("kc_mismatch", 7, "第二张正文"),
    )
    .unwrap();
    assert_eq!(
        store.import_legacy(&donor_path).unwrap(),
        ImportResult {
            imported: 2,
            already_present: 0
        }
    );
    assert_eq!(store.search(&all).unwrap().total, 2);
    assert_eq!(
        store.import_legacy(&donor_path).unwrap(),
        ImportResult {
            imported: 0,
            already_present: 2
        }
    );
    assert_eq!(
        observer
            .search(&SearchInput {
                query: "中文 检索".into(),
                card_type: None
            })
            .unwrap()
            .cards[0]
            .id,
        "kc_imported"
    );
    assert_eq!(
        store.source("kc_imported", "src_original").unwrap(),
        "原始来源"
    );
    assert!(
        store
            .revision("kc_imported", "edited")
            .unwrap()
            .before
            .unwrap()
            .contains("旧正文")
    );
    assert_eq!(store.read("kc_imported").unwrap().history[0].revision, 7);
    let check = Connection::open(&target).unwrap();
    assert_eq!(
        check
            .query_row("SELECT COUNT(*) FROM knowledge_sources", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
    drop(donor);
}

#[test]
fn index_database_import_checks_revision_identity_and_epoch_timestamps() {
    let directory = TempDir::new().unwrap();
    let local = directory.path().join("local");
    fs::create_dir(&local).unwrap();
    let path = local.join("index.sqlite");
    let donor = Connection::open(&path).unwrap();
    donor.execute_batch("PRAGMA user_version=1; CREATE TABLE cards (id TEXT, revision INTEGER, markdown TEXT, path TEXT, file_sha TEXT); CREATE TABLE sources (id TEXT, kind TEXT, origin TEXT, author TEXT, captured_at REAL, content_path TEXT, sha256 TEXT); CREATE TABLE revisions (seq INTEGER, card_id TEXT, before_revision INTEGER, after_revision INTEGER, before_markdown TEXT, after_markdown TEXT, action TEXT, actor TEXT, created_at REAL);").unwrap();
    let text = markdown("kc_index", 3, "索引正文");
    donor
        .execute(
            "INSERT INTO cards VALUES ('kc_index', 3, ?, 'card.md', ?)",
            params![text, content_sha256(&text)],
        )
        .unwrap();
    donor.execute("INSERT INTO sources VALUES ('src_original', 'note', 'desktop:user', 'user', 1794268800, 'source.md', ?)", [content_sha256("来源")]).unwrap();
    donor.execute("INSERT INTO revisions VALUES (4, 'kc_wrong', NULL, 3, NULL, ?, 'create', 'user', 1794268800)", [&text]).unwrap();
    fs::write(local.join("card.md"), &text).unwrap();
    fs::write(local.join("source.md"), "来源").unwrap();
    let mut store = KnowledgeStore::open(directory.path().join("knowledge.sqlite")).unwrap();
    let error = store.import_legacy(&path).unwrap_err().to_string();
    assert!(error.contains("修订身份或版本不一致"), "{error}");
    assert!(!store.has_card("kc_index").unwrap());
    donor
        .execute("UPDATE revisions SET card_id = 'kc_index'", [])
        .unwrap();
    assert_eq!(store.import_legacy(&path).unwrap().imported, 1);
    let details = store.read("kc_index").unwrap();
    assert_eq!(details.sources[0].captured_at, AT);
    assert_eq!(details.history[0].id, "legacy:4");
    assert_eq!(details.history[0].created_at, AT);
    assert_eq!(
        store
            .revision("kc_index", "legacy:4")
            .unwrap()
            .after
            .as_deref(),
        Some(text.as_str())
    );
}

#[test]
fn lexical_traversal_is_rejected_before_reading_external_files() {
    let directory = TempDir::new().unwrap();
    let donor = workspace_fixture(directory.path(), false);
    let raw: String = donor
        .query_row(
            "SELECT body FROM records WHERE family = 'knowledge:card' LIMIT 1",
            [],
            |row| row.get(0),
        )
        .unwrap();
    let mut value: serde_json::Value = serde_json::from_str(&raw).unwrap();
    value["path"] = json!("../../outside.md");
    donor.execute("UPDATE records SET body = ? WHERE family = 'knowledge:card' AND id = '[\"local\",\"kc_imported\"]'", [value.to_string()]).unwrap();
    let mut store = KnowledgeStore::open(directory.path().join("knowledge.sqlite")).unwrap();
    let error = store
        .import_legacy(directory.path().join("workspace.sqlite"))
        .unwrap_err()
        .to_string();
    assert!(error.contains("超出授权目录"), "{error}");
    assert!(!store.has_card("kc_imported").unwrap());
}

#[cfg(unix)]
#[test]
fn source_symlink_cannot_import_an_external_file_even_with_matching_checksum() {
    use std::os::unix::fs::symlink;
    let directory = TempDir::new().unwrap();
    let _donor = workspace_fixture(directory.path(), false);
    let original = directory.path().join("knowledge/local/source.md");
    let external = directory.path().join("outside.md");
    fs::rename(&original, &external).unwrap();
    symlink(&external, &original).unwrap();
    let mut store = KnowledgeStore::open(directory.path().join("knowledge.sqlite")).unwrap();
    let error = store
        .import_legacy(directory.path().join("workspace.sqlite"))
        .unwrap_err()
        .to_string();
    assert!(error.contains("路径或生成时间无法核实"), "{error}");
    assert!(!store.has_card("kc_imported").unwrap());
    assert_eq!(fs::read_to_string(&external).unwrap(), "原始来源");
}
