use std::fs;

use tavro_knowledge::read_scoped_file;

#[test]
fn explicit_nested_unicode_text_is_readable_but_parent_traversal_is_not() {
    let temporary = tempfile::tempdir().unwrap();
    let root = temporary.path().canonicalize().unwrap();
    fs::create_dir(root.join("记忆")).unwrap();
    fs::write(root.join("记忆/café.md"), "approved notes").unwrap();
    assert_eq!(
        read_scoped_file(&root, "记忆/café.md", 64).unwrap(),
        b"approved notes"
    );
    assert!(read_scoped_file(&root, "记忆/../记忆/café.md", 64).is_err());
}

#[cfg(unix)]
#[test]
fn intermediate_symlinks_are_rejected_even_when_the_destination_is_inside_the_root() {
    use std::os::unix::fs::symlink;

    let temporary = tempfile::tempdir().unwrap();
    let root = temporary.path().canonicalize().unwrap();
    fs::create_dir(root.join("notes")).unwrap();
    fs::write(root.join("notes/MEMORY.md"), "approved notes").unwrap();
    symlink(root.join("notes"), root.join("alias")).unwrap();
    assert!(read_scoped_file(&root, "alias/MEMORY.md", 64).is_err());
}

#[test]
fn windows_drive_unc_and_traversal_paths_are_rejected_on_all_platforms() {
    let temporary = tempfile::tempdir().unwrap();
    let root = temporary.path().canonicalize().unwrap();
    fs::create_dir_all(root.join("notes/sub")).unwrap();
    fs::write(root.join("notes/sub/card.md"), "ok").unwrap();
    // Mixed slashes normalize and succeed
    assert_eq!(
        read_scoped_file(&root, r"notes\sub/card.md", 64).unwrap(),
        b"ok"
    );
    // Windows drive-qualified, UNC, traversal, empty, and NUL paths are always rejected
    for rejected in [
        r"C:\outside.md",
        "C:/outside.md",
        "C:outside.md",
        r"\\server\share\card.md",
        "//server/share/card.md",
        r"\\?\C:\outside.md",
        r"\\.\COM1",
        r"\outside.md",
        "../outside.md",
        r"..\outside.md",
        r"notes\..\notes\card.md",
        "./notes/sub/card.md",
        r".\notes\sub\card.md",
        "notes//sub/card.md",
        "notes/",
        r"notes\",
        "notes/sub/card\0.md",
    ] {
        assert!(
            read_scoped_file(&root, rejected, 64).is_err(),
            "{rejected} must be rejected"
        );
    }
}

#[cfg(unix)]
#[test]
fn case_mismatch_is_rejected_and_symlinked_root_alias_still_validates_inner_boundary() {
    use std::os::unix::fs::symlink;

    let temporary = tempfile::tempdir().unwrap();
    let real_root = temporary.path().join("real-root");
    fs::create_dir_all(real_root.join("notes")).unwrap();
    fs::write(real_root.join("notes/Card.md"), "cased").unwrap();

    // Case mismatch must be rejected even on case-insensitive macOS APFS
    assert!(read_scoped_file(&real_root, "notes/card.md", 64).is_err());
    assert_eq!(
        read_scoped_file(&real_root, "notes/Card.md", 64).unwrap(),
        b"cased"
    );

    // Symlinked root alias canonicalizes boundary, reads real inner files, and still rejects inner symlinks
    let root_alias = temporary.path().join("root-alias");
    symlink(&real_root, &root_alias).unwrap();
    assert_eq!(
        read_scoped_file(&root_alias, "notes/Card.md", 64).unwrap(),
        b"cased"
    );
    symlink(real_root.join("notes/Card.md"), real_root.join("notes/Link.md")).unwrap();
    assert!(read_scoped_file(&root_alias, "notes/Link.md", 64).is_err());
}

#[cfg(target_os = "linux")]
#[test]
fn unicode_equivalent_directory_names_cannot_expand_the_granted_root() {
    use std::os::unix::fs::symlink;

    let temporary = tempfile::tempdir().unwrap();
    let allowed = temporary.path().join("mem-\u{e9}");
    let other = temporary.path().join("mem-e\u{301}");
    fs::create_dir_all(other.join("notes")).unwrap();
    fs::create_dir(&allowed).unwrap();
    fs::write(other.join("notes/MEMORY.md"), "private notes").unwrap();
    symlink(other.join("notes"), allowed.join("notes")).unwrap();
    assert!(read_scoped_file(&allowed, "notes/MEMORY.md", 64).is_err());
}
