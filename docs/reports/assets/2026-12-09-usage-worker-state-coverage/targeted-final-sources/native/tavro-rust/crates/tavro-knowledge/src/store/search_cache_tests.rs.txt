use rusqlite::hooks::{AuthAction, AuthContext, Authorization};
use tempfile::TempDir;

use super::KnowledgeStore;
use crate::{KnowledgeError, SaveInput, SearchInput};

fn search(query: &str) -> SearchInput {
    SearchInput {
        query: query.into(),
        card_type: None,
    }
}

fn save(id: &str, revision: u64, body: &str) -> SaveInput {
    SaveInput {
        id: id.into(),
        expected_revision: revision,
        title: "cache invariant".into(),
        body: body.into(),
    }
}

#[test]
fn cached_queries_avoid_card_reads_but_cannot_hide_a_failed_external_refresh() {
    let directory = TempDir::new().unwrap();
    let path = directory.path().join("knowledge.sqlite");
    let mut writer = KnowledgeStore::open(&path).unwrap();
    let reader = KnowledgeStore::open_read_only(&path).unwrap();
    writer.save(&save("card", 0, "original content")).unwrap();
    let initial = reader.search(&search("")).unwrap();
    assert_eq!(initial.total, 1);
    assert_eq!(initial.cards[0].revision, 1);

    reader.db.authorizer(Some(|context: AuthContext<'_>| {
        if matches!(
            context.action,
            AuthAction::Read {
                table_name: "knowledge_cards",
                ..
            }
        ) {
            Authorization::Deny
        } else {
            Authorization::Allow
        }
    }));
    let cached = reader.search(&search("original")).unwrap();
    assert_eq!(cached.cards[0].id, "card");
    assert!(reader.search(&search("missing")).unwrap().cards.is_empty());

    writer.save(&save("card", 1, "committed update")).unwrap();
    for _ in 0..2 {
        assert!(matches!(
            reader.search(&search("")),
            Err(KnowledgeError::Sqlite(_))
        ));
    }
    reader
        .db
        .authorizer(None::<fn(AuthContext<'_>) -> Authorization>);
    let refreshed = reader.search(&search("committed")).unwrap();
    assert_eq!(refreshed.cards[0].revision, 2);
    assert!(reader.search(&search("original")).unwrap().cards.is_empty());
}

#[test]
fn refresh_uses_one_snapshot_and_observes_a_commit_during_the_next_search() {
    let directory = TempDir::new().unwrap();
    let path = directory.path().join("knowledge.sqlite");
    let mut writer = KnowledgeStore::open(&path).unwrap();
    writer.save(&save("first", 0, "first body")).unwrap();
    let reader = KnowledgeStore::open_read_only(&path).unwrap();
    let mut pending_writer = Some(writer);
    reader.db.authorizer(Some(move |context: AuthContext<'_>| {
        if matches!(
            context.action,
            AuthAction::Read {
                table_name: "knowledge_cards",
                column_name: "id"
            }
        ) && let Some(mut writer) = pending_writer.take()
        {
            writer.save(&save("second", 0, "second body")).unwrap();
        }
        Authorization::Allow
    }));

    let snapshot = reader.search(&search("")).unwrap();
    assert_eq!(snapshot.total, 1);
    assert_eq!(snapshot.cards.len(), 1);
    assert_eq!(snapshot.cards[0].id, "first");
    let refreshed = reader.search(&search("")).unwrap();
    assert_eq!(refreshed.total, 2);
    assert_eq!(refreshed.cards.len(), 2);
    assert_eq!(refreshed.cards[0].id, "second");
}

#[test]
fn read_only_store_neither_creates_nor_changes_database_contents_or_mode() {
    let directory = TempDir::new().unwrap();
    let missing = directory.path().join("missing/knowledge.sqlite");
    assert!(KnowledgeStore::open_read_only(&missing).is_err());
    assert!(!missing.parent().unwrap().exists());
    let path = directory.path().join("knowledge.sqlite");
    let mut writer = KnowledgeStore::open(&path).unwrap();
    writer.save(&save("card", 0, "original content")).unwrap();
    writer
        .db
        .execute_batch("PRAGMA journal_mode=DELETE;")
        .unwrap();
    drop(writer);
    let before = std::fs::read(&path).unwrap();
    let mut reader = KnowledgeStore::open_read_only(&path).unwrap();
    assert_eq!(
        reader.search(&search("original")).unwrap().cards[0].revision,
        1
    );
    assert!(reader.save(&save("card", 1, "forbidden update")).is_err());
    let mode: String = reader
        .db
        .query_row("PRAGMA journal_mode", [], |row| row.get(0))
        .unwrap();
    assert_eq!(mode, "delete");
    assert_eq!(reader.record("card").unwrap().card.body, "original content");
    drop(reader);
    assert_eq!(std::fs::read(&path).unwrap(), before);
    assert_eq!(std::fs::read_dir(directory.path()).unwrap().count(), 1);
}
