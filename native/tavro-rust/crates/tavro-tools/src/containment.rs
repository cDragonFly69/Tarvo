use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use thiserror::Error;

pub const MAX_DECLARED_ARTIFACTS: usize = 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ArtifactKind {
    File,
    Directory,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeclaredArtifactSpec {
    pub label: String,
    pub path: String,
    pub kind: ArtifactKind,
    #[serde(default)]
    pub max_bytes: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ArtifactValidationOutcome {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Error)]
pub enum ContainmentError {
    #[error("resolves outside the plugin directory")]
    OutsideRoot,
    #[error("is not a regular file")]
    NotRegularFile,
    #[error("is not a directory")]
    NotDirectory,
    #[error("exceeds the {0}-byte artifact limit")]
    ExceedsMaxBytes(u64),
    #[error("{0}")]
    ExactSpelling(String),
    #[error("{0}")]
    Io(#[from] std::io::Error),
}

/// Returns the relative path if `artifact_real` lies strictly inside `root_real`;
/// `None` if it equals `root_real` or escapes it.
pub fn path_inside_plugin_root(root_real: &Path, artifact_real: &Path) -> Option<PathBuf> {
    let rel = relative_path(root_real, artifact_real)?;
    if rel.as_os_str().is_empty() {
        return None;
    }
    if rel.is_absolute() {
        return None;
    }
    let mut comps = rel.components();
    if matches!(comps.next(), Some(Component::ParentDir)) {
        return None;
    }
    Some(rel)
}

fn relative_path(base: &Path, target: &Path) -> Option<PathBuf> {
    let base_comps: Vec<Component<'_>> = base.components().collect();
    let target_comps: Vec<Component<'_>> = target.components().collect();

    // Different prefixes (e.g. different Windows drives) cannot have a relative path.
    if matches!(
        (base_comps.first(), target_comps.first()),
        (Some(Component::Prefix(a)), Some(Component::Prefix(b))) if a != b
    ) {
        return None;
    }

    let mut common = 0usize;
    while common < base_comps.len()
        && common < target_comps.len()
        && base_comps[common] == target_comps[common]
    {
        common += 1;
    }

    let mut result = PathBuf::new();
    for comp in &base_comps[common..] {
        if !matches!(comp, Component::CurDir) {
            result.push("..");
        }
    }
    for comp in &target_comps[common..] {
        result.push(comp.as_os_str());
    }
    Some(result)
}

fn join_relative_segments(root_dir: &Path, relative_path: &str) -> PathBuf {
    let mut path = root_dir.to_path_buf();
    for segment in relative_path.split(['/', '\\']) {
        path.push(segment);
    }
    path
}

/// Resolves `relative_path` under `root_dir`, canonicalizes it, and verifies that it
/// stays strictly inside `root_real`, matches `kind`, and does not exceed `max_bytes`.
pub fn resolve_path_from_real_root(
    root_dir: &Path,
    root_real: &Path,
    relative_path: &str,
    kind: ArtifactKind,
    max_bytes: Option<u64>,
) -> Result<PathBuf, ContainmentError> {
    let candidate = join_relative_segments(root_dir, relative_path);
    let artifact_real = fs::canonicalize(&candidate)?;
    if path_inside_plugin_root(root_real, &artifact_real).is_none() {
        return Err(ContainmentError::OutsideRoot);
    }
    let meta = fs::metadata(&artifact_real)?;
    match kind {
        ArtifactKind::File => {
            if !meta.is_file() {
                return Err(ContainmentError::NotRegularFile);
            }
            if let Some(limit) = max_bytes
                && meta.len() > limit
            {
                return Err(ContainmentError::ExceedsMaxBytes(limit));
            }
        }
        ArtifactKind::Directory => {
            if !meta.is_dir() {
                return Err(ContainmentError::NotDirectory);
            }
        }
    }
    Ok(artifact_real)
}

pub fn resolve_contained_artifact(
    root_dir: &Path,
    relative_path: &str,
    kind: ArtifactKind,
    max_bytes: Option<u64>,
) -> Result<PathBuf, ContainmentError> {
    let root_real = fs::canonicalize(root_dir)?;
    resolve_path_from_real_root(root_dir, &root_real, relative_path, kind, max_bytes)
}

fn list_directory_names(
    dir: &Path,
    cache: &mut HashMap<PathBuf, Vec<String>>,
) -> Result<Vec<String>, std::io::Error> {
    if let Some(cached) = cache.get(dir) {
        return Ok(cached.clone());
    }
    let mut names = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if let Some(name) = entry.file_name().to_str() {
            names.push(name.to_owned());
        } else {
            names.push(entry.file_name().to_string_lossy().into_owned());
        }
    }
    cache.insert(dir.to_path_buf(), names.clone());
    Ok(names)
}

/// Verifies every segment of `relative_path` matches its exact on-disk spelling.
/// Prevents case-insensitive APFS/NTFS filesystems from hiding Linux breakages.
pub fn assert_exact_path_spelling(
    root_dir: &Path,
    relative_path: &str,
    cache: &mut HashMap<PathBuf, Vec<String>>,
) -> Result<(), ContainmentError> {
    let mut dir = if root_dir.is_absolute() {
        root_dir.to_path_buf()
    } else {
        std::env::current_dir()?.join(root_dir)
    };
    for segment in relative_path.split(['/', '\\']) {
        let names = list_directory_names(&dir, cache)?;
        if !names.iter().any(|name| name == segment) {
            let lower = segment.to_lowercase();
            let actual = names.iter().find(|name| name.to_lowercase() == lower);
            let message = match actual {
                Some(actual_name) => format!(
                    "\"{segment}\" is spelled \"{actual_name}\" on disk; paths are case-sensitive on Linux"
                ),
                None => format!(
                    "\"{segment}\" does not match its on-disk name (check case and Unicode normalization)"
                ),
            };
            return Err(ContainmentError::ExactSpelling(message));
        }
        dir = dir.join(segment);
    }
    Ok(())
}

pub fn validate_declared_artifacts(
    root_dir: &Path,
    artifacts: &[DeclaredArtifactSpec],
    allow_case_mismatch: bool,
) -> ArtifactValidationOutcome {
    if artifacts.is_empty() {
        return ArtifactValidationOutcome {
            ok: true,
            error: None,
        };
    }
    if artifacts.len() > MAX_DECLARED_ARTIFACTS {
        return ArtifactValidationOutcome {
            ok: false,
            error: Some(format!(
                "declared artifact count {} exceeds limit {MAX_DECLARED_ARTIFACTS}",
                artifacts.len()
            )),
        };
    }
    let root_real = match fs::canonicalize(root_dir) {
        Ok(path) => path,
        Err(err) => {
            return ArtifactValidationOutcome {
                ok: false,
                error: Some(err.to_string()),
            };
        }
    };
    let mut seen = HashSet::new();
    let mut dir_cache: HashMap<PathBuf, Vec<String>> = HashMap::new();
    for artifact in artifacts {
        if !seen.insert(artifact.path.as_str()) {
            continue;
        }
        let max_bytes = match artifact.kind {
            ArtifactKind::File => artifact.max_bytes,
            ArtifactKind::Directory => None,
        };
        if let Err(err) = resolve_path_from_real_root(
            root_dir,
            &root_real,
            &artifact.path,
            artifact.kind,
            max_bytes,
        ) {
            return ArtifactValidationOutcome {
                ok: false,
                error: Some(format!("{} {}: {err}", artifact.label, artifact.path)),
            };
        }
        if !allow_case_mismatch
            && let Err(err) = assert_exact_path_spelling(root_dir, &artifact.path, &mut dir_cache)
        {
            return ArtifactValidationOutcome {
                ok: false,
                error: Some(format!("{} {}: {err}", artifact.label, artifact.path)),
            };
        }
    }
    ArtifactValidationOutcome {
        ok: true,
        error: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;
    use std::io::Write;
    use tempfile::tempdir;

    #[test]
    fn rejects_same_directory_and_parent_escape() {
        let dir = tempdir().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        assert_eq!(path_inside_plugin_root(&root, &root), None);
        assert_eq!(path_inside_plugin_root(&root, root.parent().unwrap()), None);
        let child = root.join("assets/icon.png");
        assert_eq!(
            path_inside_plugin_root(&root, &child),
            Some(PathBuf::from("assets/icon.png"))
        );
    }

    #[test]
    fn enforces_max_bytes_and_file_kind() {
        let dir = tempdir().unwrap();
        let sub = dir.path().join("dist");
        fs::create_dir(&sub).unwrap();
        let file = sub.join("entry.js");
        let mut f = File::create(&file).unwrap();
        f.write_all(b"console.log('hi')").unwrap();

        let ok = resolve_contained_artifact(dir.path(), "dist/entry.js", ArtifactKind::File, Some(64));
        assert!(ok.is_ok());

        let too_big =
            resolve_contained_artifact(dir.path(), "dist/entry.js", ArtifactKind::File, Some(4));
        assert!(matches!(too_big, Err(ContainmentError::ExceedsMaxBytes(4))));

        let wrong_kind =
            resolve_contained_artifact(dir.path(), "dist", ArtifactKind::File, Some(64));
        assert!(matches!(wrong_kind, Err(ContainmentError::NotRegularFile)));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_escaping_plugin_root() {
        let dir = tempdir().unwrap();
        let plugin_root = dir.path().join("plugin");
        let outside = dir.path().join("secret.txt");
        fs::create_dir(&plugin_root).unwrap();
        fs::write(&outside, "secret").unwrap();
        std::os::unix::fs::symlink(&outside, plugin_root.join("leak.txt")).unwrap();

        let err = resolve_contained_artifact(&plugin_root, "leak.txt", ArtifactKind::File, None);
        assert!(matches!(err, Err(ContainmentError::OutsideRoot)));
    }

    #[test]
    fn validates_case_spelling_on_disk() {
        let dir = tempdir().unwrap();
        fs::create_dir(dir.path().join("locales")).unwrap();
        fs::write(dir.path().join("locales/pt-BR.json"), "{}").unwrap();

        let specs = vec![DeclaredArtifactSpec {
            label: "language pack \"pt-BR\"".to_string(),
            path: "locales/pt-br.json".to_string(),
            kind: ArtifactKind::File,
            max_bytes: Some(1024),
        }];

        let strict = validate_declared_artifacts(dir.path(), &specs, false);
        assert!(!strict.ok);

        // On case-insensitive filesystems (APFS), allow_case_mismatch=true succeeds.
        if dir.path().join("locales/pt-br.json").exists() {
            let relaxed = validate_declared_artifacts(dir.path(), &specs, true);
            assert!(relaxed.ok, "expected ok, got {:?}", relaxed.error);
        }
    }
}
