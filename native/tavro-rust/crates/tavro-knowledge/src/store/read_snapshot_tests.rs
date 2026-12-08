use rusqlite::hooks::{AuthAction, AuthContext, Authorization};
use rusqlite::params;
use tempfile::TempDir;

use super::{KnowledgeStore, put_card};
use crate::{KnowledgeError, SaveInput, content_sha256, render_knowledge_card};

fn save(revision: u64, body: &str) -> SaveInput {
    SaveInput {
        id: "card".into(),
        expected_revision: revision,
        title: "snapshot".into(),
        body: body.into(),
    }
}

#[test]
fn details_keep_body_and_history_in_one_snapshot_during_an_external_commit() {
    let directory = TempDir::new().unwrap();
    let path = directory.path().join("knowledge.sqlite");
    let mut writer = KnowledgeStore::open(&path).unwrap();
    writer.save(&save(0, "original body")).unwrap();
    let reader = KnowledgeStore::open_read_only(&path).unwrap();
    let mut pending_writer = Some(writer);
    reader.db.authorizer(Some(move |context: AuthContext<'_>| {
        if matches!(
            context.action,
            AuthAction::Read {
                table_name: "knowledge_sources",
                ..
            }
        ) && let Some(mut writer) = pending_writer.take()
        {
            writer.save(&save(1, "committed body")).unwrap();
        }
        Authorization::Allow
    }));

    let original = reader.read("card").unwrap();
    assert_eq!(original.body, "original body");
    assert_eq!(original.summary.revision, 1);
    assert_eq!(
        original
            .history
            .iter()
            .map(|entry| entry.revision)
            .collect::<Vec<_>>(),
        [1]
    );
    let updated = reader.read("card").unwrap();
    assert_eq!(updated.body, "committed body");
    assert_eq!(updated.summary.revision, 2);
    assert_eq!(
        updated
            .history
            .iter()
            .map(|entry| entry.revision)
            .collect::<Vec<_>>(),
        [2, 1]
    );
    assert!(reader.db.is_autocommit());
}

#[test]
fn source_authorization_and_content_use_one_snapshot_and_release_it_on_failure() {
    let directory = TempDir::new().unwrap();
    let path = directory.path().join("knowledge.sqlite");
    let mut writer = KnowledgeStore::open(&path).unwrap();
    let created = writer.save(&save(0, "original source")).unwrap();
    let source_id = created.sources[0].id.clone();
    let reader = KnowledgeStore::open_read_only(&path).unwrap();
    let mut pending_writer = Some(writer);
    reader.db.authorizer(Some(move |context: AuthContext<'_>| {
        if matches!(
            context.action,
            AuthAction::Read {
                table_name: "knowledge_sources",
                ..
            }
        ) && let Some(mut writer) = pending_writer.take()
        {
            let mut record = writer.record("card").unwrap();
            let source_id = record.card.sources.remove(0);
            record.card.revision += 1;
            record.markdown = render_knowledge_card(&record.card).unwrap();
            record.sha256 = content_sha256(&record.markdown);
            let transaction = writer.db.transaction().unwrap();
            put_card(&transaction, &record).unwrap();
            transaction
                .execute(
                    "UPDATE knowledge_sources SET content = ?, sha256 = ? WHERE id = ?",
                    params![
                        b"unrelated content".as_slice(),
                        content_sha256("unrelated content"),
                        source_id
                    ],
                )
                .unwrap();
            transaction.commit().unwrap();
        }
        Authorization::Allow
    }));

    assert_eq!(
        reader.source("card", &source_id).unwrap(),
        "original source"
    );
    assert!(matches!(
        reader.source("card", &source_id),
        Err(KnowledgeError::UnauthorizedSource)
    ));
    assert!(reader.db.is_autocommit());
    assert_eq!(reader.read("card").unwrap().summary.revision, 2);
    assert!(matches!(
        reader.read("missing"),
        Err(KnowledgeError::NotFound)
    ));
    assert!(reader.db.is_autocommit());
}
