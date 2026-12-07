use tavro_knowledge::{KnowledgeStore, SaveInput};
use tempfile::TempDir;

#[test]
fn saved_cards_and_original_sources_never_retain_complete_credentials() {
    let cases: &[(&str, &[&str], &[&str])] = &[
        (
            r#"{"refresh_token":"synthetic-refresh","accessToken":"synthetic-access","client_secret":"synthetic-client","token":"synthetic-token\"private-suffix","max_tokens":42,"token_count":3,"tokenCount":4,"cause":"harness unavailable"}"#,
            &[
                "synthetic-refresh",
                "synthetic-access",
                "synthetic-client",
                "private-suffix",
            ],
            &[
                "\"max_tokens\":42",
                "\"token_count\":3",
                "harness unavailable",
            ],
        ),
        (
            r#"body: {\"token\":\"synthetic-token\\\"private-suffix\",\"refresh_token\":\"synthetic-escaped\"} harness unavailable"#,
            &["synthetic-token", "private-suffix", "synthetic-escaped"],
            &["body:", "harness unavailable"],
        ),
        (
            "refresh_token=\"synthetic with private spaces\nharness unavailable tokenCount=4",
            &["synthetic", "private spaces"],
            &["harness unavailable tokenCount=4"],
        ),
        (
            "denied Authorization: Basic c3ludGhldGlj next Authorization=Token synthetic-token next Bearer opaque~+/=; harness unavailable; token expired",
            &["c3ludGhldGlj", "synthetic-token", "opaque~+/="],
            &["denied", "harness unavailable", "token expired"],
        ),
        (
            "private_key: -----BEGIN PRIVATE KEY-----\nsynthetic-private-body\n-----END PRIVATE KEY-----\nbetween evidence\nsecret: -----BEGIN RSA PRIVATE KEY-----\nsynthetic-bare-body\n-----END RSA PRIVATE KEY-----\n-----BEGIN PRIVATE KEY-----\nsynthetic-unlabelled-body\n-----END PRIVATE KEY-----\nharness evidence",
            &[
                "synthetic-private-body",
                "synthetic-bare-body",
                "synthetic-unlabelled-body",
            ],
            &["between evidence", "harness evidence"],
        ),
        (
            "harness evidence token: aws_secret_access_key=\nAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA next evidence",
            &["AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"],
            &["harness evidence", "next evidence"],
        ),
        (
            "harness evidence private_key: -----BEGIN PRIVATE KEY-----\nsynthetic-unfinished-body\nsynthetic-final-line\n",
            &["synthetic-unfinished-body", "synthetic-final-line"],
            &["harness evidence"],
        ),
        (
            "https://user:synthetic-private@host/path\nPLAIN_VALUE=synthetic-env-value\nordinary evidence",
            &["synthetic-private", "synthetic-env-value"],
            &[
                "https://[redacted]@host/path",
                "PLAIN_VALUE=[redacted:env-value]",
                "ordinary evidence",
            ],
        ),
    ];
    let directory = TempDir::new().unwrap();
    let mut store = KnowledgeStore::open(directory.path().join("knowledge.sqlite")).unwrap();
    for (index, (input, secrets, evidence)) in cases.iter().enumerate() {
        let id = format!("kc_security_{index}");
        let first = store
            .save(&SaveInput {
                id: id.clone(),
                expected_revision: 0,
                title: "凭据边界".into(),
                body: (*input).into(),
            })
            .unwrap();
        let source = store.source(&id, &first.sources[0].id).unwrap();
        let record = store.record(&id).unwrap();
        for secret in *secrets {
            assert!(
                !record.markdown.contains(secret),
                "credential retained in case {index}"
            );
            assert!(
                !source.contains(secret),
                "source retained credential in case {index}"
            );
        }
        for keep in *evidence {
            assert!(
                first.body.contains(keep),
                "evidence missing in case {index}: {keep}"
            );
        }
        let second = store
            .save(&SaveInput {
                id,
                expected_revision: 1,
                title: "凭据边界".into(),
                body: first.body.clone(),
            })
            .unwrap();
        assert_eq!(
            second.summary.revision, 1,
            "redaction is not idempotent in case {index}"
        );
    }
}
