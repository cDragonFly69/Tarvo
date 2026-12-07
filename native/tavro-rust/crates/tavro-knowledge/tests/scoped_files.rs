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
