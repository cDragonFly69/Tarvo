use std::io::{self, Write};

/// stdin is the already authorized file. Never resolve a path in the child.
#[cfg(unix)]
pub fn serve_workspace_local_read(mut writer: impl Write) -> io::Result<()> {
    use std::os::fd::AsFd;

    let file = std::fs::File::from(io::stdin().as_fd().try_clone_to_owned()?);
    unix::read_file(&file, &mut writer)?;
    writer.flush()
}

#[cfg(not(unix))]
pub fn serve_workspace_local_read(_: impl Write) -> io::Result<()> {
    Err(io::ErrorKind::Unsupported.into())
}

#[cfg(unix)]
mod unix {
    use super::*;
    use std::fs::File;
    use std::os::unix::fs::FileExt;

    const LIMIT: usize = 50 * 1024 * 1024;
    const PROBE: usize = 8192;
    const CHUNK: usize = 1024 * 1024;

    // One tag, one little-endian u64, then exactly the declared bytes for T.
    fn header(out: &mut impl Write, tag: u8, value: u64) -> io::Result<()> {
        out.write_all(&[tag])?;
        out.write_all(&value.to_le_bytes())
    }

    pub(super) fn read_file(file: &File, out: &mut impl Write) -> io::Result<()> {
        let metadata = file.metadata()?;
        if !metadata.is_file() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Not a regular file",
            ));
        }
        if metadata.len() > LIMIT as u64 {
            return header(out, b'L', metadata.len());
        }
        read_bounded(file, out, LIMIT, metadata.len() as usize)
    }

    fn read_bounded(
        file: &File,
        out: &mut impl Write,
        limit: usize,
        expected: usize,
    ) -> io::Result<()> {
        let mut bytes = Vec::new();
        let mut chunk = PROBE.min(expected + 1);
        loop {
            let start = bytes.len();
            let requested = chunk.min(limit + 1 - start);
            bytes.resize(start + requested, 0);
            let count = match file.read_at(&mut bytes[start..], start as u64) {
                Ok(count) => count,
                Err(err) if err.kind() == io::ErrorKind::Interrupted => {
                    bytes.truncate(start);
                    continue;
                }
                Err(err) => {
                    return match err.raw_os_error() {
                        Some(errno) => header(out, b'E', errno as u64),
                        None => Err(err),
                    };
                }
            };
            bytes.truncate(start + count);
            if bytes.len() > limit {
                return header(out, b'L', bytes.len() as u64);
            }
            if count == 0 {
                header(out, b'T', start as u64)?;
                return out.write_all(&bytes);
            }
            if start < PROBE && bytes[start..].contains(&0) {
                return header(out, b'B', 0);
            }
            chunk = if count < requested || bytes.len() == expected {
                1
            } else if bytes.len() < PROBE {
                PROBE - bytes.len()
            } else {
                CHUNK
            };
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::io::{Seek, SeekFrom};

        #[test]
        fn reads_original_inode_without_moving_cursor() -> io::Result<()> {
            let dir = tempfile::tempdir()?;
            let path = dir.path().join("document");
            std::fs::write(&path, b"a\xff")?;
            let mut file = File::open(&path)?;
            file.seek(SeekFrom::Start(1))?;
            std::fs::remove_file(&path)?;
            std::fs::write(path, b"replacement")?;
            let mut result = Vec::new();
            read_file(&file, &mut result)?;
            assert_eq!(result, b"T\x02\0\0\0\0\0\0\0a\xff");
            assert_eq!(file.stream_position()?, 1);
            assert!(read_file(&File::open(dir.path())?, &mut Vec::new()).is_err());
            Ok(())
        }

        #[test]
        fn enforces_probe_boundary_and_limit_even_without_size_hint() -> io::Result<()> {
            let mut file = tempfile::tempfile()?;
            file.write_all(&[b'a'; 8192])?;
            file.write_all(&[0])?;
            let mut result = Vec::new();
            read_bounded(&file, &mut result, 8193, 0)?;
            assert_eq!(result[0], b'T');
            assert_eq!(result.len(), 8202);
            result.clear();
            read_bounded(&file, &mut result, 8192, 0)?;
            assert_eq!(result, b"L\x01\x20\0\0\0\0\0\0");
            file.write_all_at(&[0], 8191)?;
            result.clear();
            read_file(&file, &mut result)?;
            assert_eq!(result, b"B\0\0\0\0\0\0\0\0");
            file.set_len(50 * 1024 * 1024 + 1)?;
            result.clear();
            read_file(&file, &mut result)?;
            assert_eq!(result[0], b'L');
            Ok(())
        }
    }
}
