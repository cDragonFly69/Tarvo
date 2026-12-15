use crate::pty_scrollback::last_complete_utf8_end;
use std::collections::BTreeMap;
use std::ffi::CString;
use std::fs;
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
#[cfg(not(target_os = "macos"))]
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[cfg(target_os = "linux")]
type PtyIoctl = libc::Ioctl;
#[cfg(not(target_os = "linux"))]
type PtyIoctl = libc::c_ulong;

#[cfg(not(target_os = "macos"))]
static PTY_NAME_LOCK: Mutex<()> = Mutex::new(());

pub const DEFAULT_COLS: u16 = 80;
pub const DEFAULT_ROWS: u16 = 24;

#[derive(Debug, Clone)]
pub struct PtySpawnSpec {
    pub shell_path: String,
    pub shell_args: Vec<String>,
    pub cwd: String,
    pub env: BTreeMap<String, String>,
    pub cols: u16,
    pub rows: u16,
}

#[derive(Debug, Clone)]
pub struct SpawnedPty {
    pub master_fd: i32,
    pub pid: i32,
}

#[derive(Debug)]
pub enum PtyWriteError {
    InputClosed,
    TimedOut,
    Failed(String),
}

#[derive(Debug, Clone, Copy)]
pub enum ProcessExit {
    Exited(i32),
    Signaled(i32),
}

pub fn normalize_size(cols: u64, rows: u64) -> (u16, u16) {
    if cols == 0 || rows == 0 || cols > 65_535 || rows > 65_535 {
        (DEFAULT_COLS, DEFAULT_ROWS)
    } else {
        (cols as u16, rows as u16)
    }
}

fn cstring(value: &str, label: &str) -> Result<CString, String> {
    CString::new(value).map_err(|_| format!("{label} contains a NUL byte"))
}

fn executable_file(path: &Path) -> bool {
    match fs::metadata(path) {
        Ok(meta) => meta.is_file() && (meta.permissions().mode() & 0o111) != 0,
        Err(_) => false,
    }
}

pub fn resolve_executable(candidate: &str, env: &BTreeMap<String, String>) -> Option<String> {
    let trimmed = candidate.trim();
    if trimmed.is_empty() {
        return None;
    }
    let path = Path::new(trimmed);
    if trimmed.contains('/') {
        return executable_file(path).then(|| trimmed.to_string());
    }
    let search_path = env
        .get("PATH")
        .cloned()
        .or_else(|| std::env::var("PATH").ok())?;
    for dir in search_path.split(':') {
        if dir.is_empty() {
            continue;
        }
        let candidate_path = PathBuf::from(dir).join(trimmed);
        if executable_file(&candidate_path) {
            return Some(candidate_path.to_string_lossy().into_owned());
        }
    }
    None
}

fn set_winsize(fd: i32, cols: u16, rows: u16) -> io::Result<()> {
    let winsize = libc::winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    // SAFETY: fd is an open PTY master and winsize points to a valid stack value.
    let rc = unsafe { libc::ioctl(fd, libc::TIOCSWINSZ, &winsize) };
    if rc < 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

pub fn resize_pty(fd: i32, cols: u16, rows: u16) -> io::Result<()> {
    set_winsize(fd, cols, rows)
}

pub fn write_pty_all(
    fd: i32,
    bytes: &[u8],
    timeout: Duration,
    should_stop: &dyn Fn() -> bool,
) -> Result<(), PtyWriteError> {
    let deadline = Instant::now() + timeout;
    let mut offset = 0usize;
    while offset < bytes.len() {
        if should_stop() {
            return Err(PtyWriteError::InputClosed);
        }
        if Instant::now() >= deadline {
            return Err(PtyWriteError::TimedOut);
        }
        let remaining = &bytes[offset..];
        // SAFETY: fd is a live PTY master; the pointer and length describe a readable slice.
        let written = unsafe {
            libc::write(
                fd,
                remaining.as_ptr().cast::<libc::c_void>(),
                remaining.len(),
            )
        };
        if written > 0 {
            offset += written as usize;
            continue;
        }
        if written == 0 {
            return Err(PtyWriteError::InputClosed);
        }
        let err = io::Error::last_os_error();
        match err.raw_os_error() {
            Some(code) if code == libc::EINTR => continue,
            Some(code) if code == libc::EAGAIN || code == libc::EWOULDBLOCK => {
                let budget = deadline.saturating_duration_since(Instant::now());
                if budget.is_zero() {
                    return Err(PtyWriteError::TimedOut);
                }
                let slice = budget.min(Duration::from_millis(50));
                let timeout_ms = i32::try_from(slice.as_millis().max(1)).unwrap_or(50);
                let mut poll_fd = libc::pollfd {
                    fd,
                    events: libc::POLLOUT,
                    revents: 0,
                };
                // SAFETY: poll reads one valid pollfd referencing our open PTY master.
                let ready = unsafe { libc::poll(&mut poll_fd, 1, timeout_ms) };
                if ready < 0 {
                    let poll_err = io::Error::last_os_error();
                    if poll_err.raw_os_error() == Some(libc::EINTR) {
                        continue;
                    }
                    return Err(PtyWriteError::Failed(poll_err.to_string()));
                }
                if ready > 0
                    && (poll_fd.revents & (libc::POLLERR | libc::POLLHUP | libc::POLLNVAL)) != 0
                {
                    return Err(PtyWriteError::InputClosed);
                }
            }
            Some(code) if code == libc::EIO || code == libc::EBADF || code == libc::EPIPE => {
                return Err(PtyWriteError::InputClosed);
            }
            _ => return Err(PtyWriteError::Failed(err.to_string())),
        }
    }
    Ok(())
}

pub fn signal_process_group(pid: i32, signal: i32) -> bool {
    if pid <= 1 {
        return false;
    }
    // SAFETY: negative pid targets our own forked PTY process group (setsid leader).
    let rc = unsafe { libc::kill(-pid, signal) };
    if rc == 0 {
        return true;
    }
    let err = io::Error::last_os_error().raw_os_error();
    if err == Some(libc::ESRCH) {
        // Fall back to the root pid if the group is already gone or not created.
        // SAFETY: positive pid targets the direct child only.
        return unsafe { libc::kill(pid, signal) == 0 };
    }
    false
}

/// Signal only the session's process group; never falls back to the root pid after reaping.
pub fn signal_process_group_only(pid: i32, signal: i32) -> bool {
    if pid <= 1 {
        return false;
    }
    // SAFETY: negative pid targets only the process group created by forkpty/setsid.
    unsafe { libc::kill(-pid, signal) == 0 }
}

pub fn map_signal_name(name: &str) -> Option<i32> {
    let upper = name.trim().to_ascii_uppercase();
    let normalized = upper.strip_prefix("SIG").unwrap_or(&upper);
    Some(match normalized {
        "HUP" => libc::SIGHUP,
        "INT" => libc::SIGINT,
        "QUIT" => libc::SIGQUIT,
        "ILL" => libc::SIGILL,
        "TRAP" => libc::SIGTRAP,
        "ABRT" | "IOT" => libc::SIGABRT,
        "BUS" => libc::SIGBUS,
        "FPE" => libc::SIGFPE,
        "KILL" => libc::SIGKILL,
        "USR1" => libc::SIGUSR1,
        "SEGV" => libc::SIGSEGV,
        "USR2" => libc::SIGUSR2,
        "PIPE" => libc::SIGPIPE,
        "ALRM" => libc::SIGALRM,
        "TERM" => libc::SIGTERM,
        "CHLD" => libc::SIGCHLD,
        "CONT" => libc::SIGCONT,
        "STOP" => libc::SIGSTOP,
        "TSTP" => libc::SIGTSTP,
        "TTIN" => libc::SIGTTIN,
        "TTOU" => libc::SIGTTOU,
        "URG" => libc::SIGURG,
        "WINCH" => libc::SIGWINCH,
        _ => normalized.parse::<i32>().ok()?,
    })
}

pub fn decode_utf8_incremental(pending: &mut Vec<u8>, bytes: &[u8]) -> String {
    pending.extend_from_slice(bytes);
    let end = last_complete_utf8_end(pending);
    if end == 0 {
        return String::new();
    }
    let complete: Vec<u8> = pending.drain(..end).collect();
    String::from_utf8_lossy(&complete).into_owned()
}

pub fn decode_wait_status(status: i32) -> ProcessExit {
    let low = status & 0x7f;
    if low == 0 {
        ProcessExit::Exited((status >> 8) & 0xff)
    } else if low == 0x7f {
        ProcessExit::Exited(0)
    } else {
        ProcessExit::Signaled(low)
    }
}

pub fn reap_child_blocking(pid: i32) -> ProcessExit {
    let mut status = 0i32;
    loop {
        // SAFETY: pid is our direct child; status points to a valid stack int.
        let rc = unsafe { libc::waitpid(pid, &mut status, 0) };
        if rc == pid {
            return decode_wait_status(status);
        }
        if rc < 0 {
            let err = io::Error::last_os_error().raw_os_error();
            if err == Some(libc::EINTR) {
                continue;
            }
            return ProcessExit::Exited(-1);
        }
        if rc == 0 {
            std::thread::sleep(Duration::from_millis(5));
        }
    }
}

fn set_cloexec(fd: i32) {
    // SAFETY: fcntl reads/sets descriptor flags on a valid fd.
    let flags = unsafe { libc::fcntl(fd, libc::F_GETFD) };
    if flags >= 0 {
        // SAFETY: fcntl updates descriptor flags on a valid fd.
        unsafe { libc::fcntl(fd, libc::F_SETFD, flags | libc::FD_CLOEXEC) };
    }
}

fn set_master_nonblocking(fd: i32) {
    // SAFETY: fcntl reads/updates status flags on a valid PTY master fd.
    let flags = unsafe { libc::fcntl(fd, libc::F_GETFL) };
    if flags >= 0 {
        // SAFETY: fcntl sets O_NONBLOCK on a valid PTY master fd.
        unsafe { libc::fcntl(fd, libc::F_SETFL, flags | libc::O_NONBLOCK) };
    }
}

struct PtyOpen {
    master_fd: i32,
    slave_fd: Option<i32>,
    slave_path: Option<String>,
}

#[cfg(target_os = "macos")]
fn open_pty_pair(cols: u16, rows: u16) -> Result<PtyOpen, String> {
    let mut master = -1i32;
    let mut slave = -1i32;
    let mut winsize = libc::winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    // SAFETY: openpty writes two valid fds and reads the valid winsize struct.
    let rc = unsafe {
        libc::openpty(
            &mut master,
            &mut slave,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut winsize,
        )
    };
    if rc != 0 {
        return Err(format!("openpty failed: {}", io::Error::last_os_error()));
    }
    set_cloexec(master);
    set_cloexec(slave);
    set_master_nonblocking(master);
    Ok(PtyOpen {
        master_fd: master,
        slave_fd: Some(slave),
        slave_path: None,
    })
}

#[cfg(not(target_os = "macos"))]
fn open_pty_pair(cols: u16, rows: u16) -> Result<PtyOpen, String> {
    let _guard = match PTY_NAME_LOCK.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    // SAFETY: posix_openpt returns a new fd or -1; O_RDWR|O_NOCTTY|O_CLOEXEC are valid flags.
    let master = unsafe { libc::posix_openpt(libc::O_RDWR | libc::O_NOCTTY | libc::O_CLOEXEC) };
    if master < 0 {
        return Err(format!(
            "posix_openpt failed: {}",
            io::Error::last_os_error()
        ));
    }
    // SAFETY: master is a valid PTY master fd.
    if unsafe { libc::grantpt(master) } != 0 || unsafe { libc::unlockpt(master) } != 0 {
        let err = io::Error::last_os_error();
        // SAFETY: master was opened above and has not been closed.
        unsafe { libc::close(master) };
        return Err(format!("grantpt/unlockpt failed: {err}"));
    }
    // SAFETY: master is a valid PTY master fd; ptsname returns a static NUL-terminated path.
    let name_ptr = unsafe { libc::ptsname(master) };
    if name_ptr.is_null() {
        let err = io::Error::last_os_error();
        // SAFETY: master was opened above and has not been closed.
        unsafe { libc::close(master) };
        return Err(format!("ptsname failed: {err}"));
    }
    // SAFETY: ptsname returned a valid NUL-terminated string while the name lock is held.
    let name = unsafe { std::ffi::CStr::from_ptr(name_ptr) }
        .to_string_lossy()
        .into_owned();
    let _ = set_winsize(master, cols, rows);
    set_cloexec(master);
    set_master_nonblocking(master);
    Ok(PtyOpen {
        master_fd: master,
        slave_fd: None,
        slave_path: Some(name),
    })
}

/// Poll the child without blocking; returns Some once reaped so callers can serialize with signaling.
pub fn try_reap_child(pid: i32) -> Option<ProcessExit> {
    let mut status = 0i32;
    loop {
        // SAFETY: pid is our direct child; status points to a valid stack int; WNOHANG never blocks.
        let rc = unsafe { libc::waitpid(pid, &mut status, libc::WNOHANG) };
        if rc == pid {
            return Some(decode_wait_status(status));
        }
        if rc == 0 {
            return None;
        }
        if rc < 0 {
            let err = io::Error::last_os_error().raw_os_error();
            if err == Some(libc::EINTR) {
                continue;
            }
            return Some(ProcessExit::Exited(-1));
        }
    }
}

pub fn spawn_pty(spec: &PtySpawnSpec) -> Result<SpawnedPty, String> {
    let opened = open_pty_pair(spec.cols, spec.rows)?;
    let master_fd = opened.master_fd;

    let file_c = match cstring(&spec.shell_path, "shell path") {
        Ok(value) => value,
        Err(err) => {
            // SAFETY: master_fd was opened above.
            unsafe { libc::close(master_fd) };
            if let Some(slave) = opened.slave_fd {
                // SAFETY: slave fd was opened above.
                unsafe { libc::close(slave) };
            }
            return Err(err);
        }
    };
    let cwd_c = match cstring(&spec.cwd, "working directory") {
        Ok(value) => value,
        Err(err) => {
            // SAFETY: master_fd was opened above.
            unsafe { libc::close(master_fd) };
            if let Some(slave) = opened.slave_fd {
                // SAFETY: slave fd was opened above.
                unsafe { libc::close(slave) };
            }
            return Err(err);
        }
    };
    let slave_c = match opened.slave_path.as_deref() {
        Some(path) => match cstring(path, "pty slave path") {
            Ok(value) => Some(value),
            Err(err) => {
                // SAFETY: master_fd was opened above.
                unsafe { libc::close(master_fd) };
                if let Some(slave) = opened.slave_fd {
                    // SAFETY: slave fd was opened above.
                    unsafe { libc::close(slave) };
                }
                return Err(err);
            }
        },
        None => None,
    };
    let mut argv_strings = Vec::with_capacity(spec.shell_args.len() + 1);
    argv_strings.push(spec.shell_path.clone());
    argv_strings.extend(spec.shell_args.iter().cloned());
    let mut argv_c = Vec::with_capacity(argv_strings.len());
    for value in &argv_strings {
        match cstring(value, "shell argument") {
            Ok(c) => argv_c.push(c),
            Err(err) => {
                // SAFETY: master_fd was opened above.
                unsafe { libc::close(master_fd) };
                if let Some(slave) = opened.slave_fd {
                    // SAFETY: slave fd was opened above.
                    unsafe { libc::close(slave) };
                }
                return Err(err);
            }
        }
    }
    let mut env_c = Vec::with_capacity(spec.env.len());
    for (key, value) in &spec.env {
        match cstring(&format!("{key}={value}"), "environment entry") {
            Ok(c) => env_c.push(c),
            Err(err) => {
                // SAFETY: master_fd was opened above.
                unsafe { libc::close(master_fd) };
                if let Some(slave) = opened.slave_fd {
                    // SAFETY: slave fd was opened above.
                    unsafe { libc::close(slave) };
                }
                return Err(err);
            }
        }
    }

    let mut argv_ptrs: Vec<*const libc::c_char> = argv_c.iter().map(|c| c.as_ptr()).collect();
    argv_ptrs.push(std::ptr::null());
    let mut env_ptrs: Vec<*const libc::c_char> = env_c.iter().map(|c| c.as_ptr()).collect();
    env_ptrs.push(std::ptr::null());

    // SAFETY: fork duplicates the daemon process. The child touches only async-signal-safe APIs
    // and pre-allocated CStrings before execve; all owned collections stay untouched until exit.
    let pid = unsafe { libc::fork() };
    if pid < 0 {
        let err = io::Error::last_os_error();
        // SAFETY: master_fd was opened above.
        unsafe { libc::close(master_fd) };
        if let Some(slave) = opened.slave_fd {
            // SAFETY: slave fd was opened above.
            unsafe { libc::close(slave) };
        }
        return Err(format!("fork failed: {err}"));
    }
    if pid == 0 {
        // SAFETY: child branch; close master, become session leader, attach the slave as stdio.
        unsafe {
            libc::close(master_fd);
            libc::setsid();
            let slave = match opened.slave_fd {
                Some(fd) => fd,
                None => match slave_c.as_ref() {
                    Some(path) => libc::open(path.as_ptr(), libc::O_RDWR),
                    None => -1,
                },
            };
            if slave < 0 {
                let msg = b"tavro-rust: failed to open pty slave\n";
                libc::write(2, msg.as_ptr().cast(), msg.len());
                libc::_exit(126);
            }
            libc::ioctl(slave, libc::TIOCSCTTY as PtyIoctl, 0);
            if libc::dup2(slave, 0) < 0 || libc::dup2(slave, 1) < 0 || libc::dup2(slave, 2) < 0 {
                libc::_exit(126);
            }
            // dup2(slave, same_fd) preserves FD_CLOEXEC, so clear it on stdio explicitly.
            for target in 0..=2 {
                libc::fcntl(target, libc::F_SETFD, 0);
            }
            if slave > 2 {
                libc::close(slave);
            }
            if libc::chdir(cwd_c.as_ptr()) != 0 {
                let msg = b"tavro-rust: failed to change working directory\n";
                libc::write(2, msg.as_ptr().cast(), msg.len());
                libc::_exit(126);
            }
            for sig in [
                libc::SIGPIPE,
                libc::SIGINT,
                libc::SIGTERM,
                libc::SIGHUP,
                libc::SIGCHLD,
                libc::SIGWINCH,
                libc::SIGQUIT,
                libc::SIGTSTP,
                libc::SIGTTIN,
                libc::SIGTTOU,
            ] {
                libc::signal(sig, libc::SIG_DFL);
            }
            let mut mask: libc::sigset_t = std::mem::zeroed();
            libc::sigemptyset(&mut mask);
            libc::sigprocmask(libc::SIG_SETMASK, &mask, std::ptr::null_mut());
            libc::execve(file_c.as_ptr(), argv_ptrs.as_ptr(), env_ptrs.as_ptr());
            let error_text = b"tavro-rust: execve failed\n";
            libc::write(2, error_text.as_ptr().cast(), error_text.len());
            libc::_exit(127);
        }
    }
    if let Some(slave) = opened.slave_fd {
        // SAFETY: parent no longer uses the slave fd after fork.
        unsafe { libc::close(slave) };
    }

    Ok(SpawnedPty { master_fd, pid })
}

pub fn spawn_pty_health_probe() -> Result<(), String> {
    let cwd = std::env::current_dir()
        .ok()
        .filter(|dir| dir.is_dir())
        .or_else(|| {
            std::env::var("TAVRO_USER_DATA_PATH")
                .ok()
                .map(PathBuf::from)
        })
        .filter(|dir| dir.is_dir())
        .unwrap_or_else(|| PathBuf::from("/"));
    let env: BTreeMap<String, String> = std::env::vars().collect();
    let spawned = spawn_pty(&PtySpawnSpec {
        shell_path: "/bin/sh".to_string(),
        shell_args: vec!["-c".to_string(), "exit 0".to_string()],
        cwd: cwd.to_string_lossy().into_owned(),
        env,
        cols: 2,
        rows: 1,
    })?;
    let deadline = Instant::now() + Duration::from_secs(4);
    let mut status = 0i32;
    let mut exited = false;
    loop {
        // SAFETY: pid is our direct child; status is a valid stack int; WNOHANG never blocks.
        let rc = unsafe { libc::waitpid(spawned.pid, &mut status, libc::WNOHANG) };
        if rc == spawned.pid {
            exited = true;
            break;
        }
        if rc < 0 {
            let err = io::Error::last_os_error().raw_os_error();
            if err == Some(libc::EINTR) {
                continue;
            }
            break;
        }
        if Instant::now() >= deadline {
            break;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    if !exited {
        signal_process_group(spawned.pid, libc::SIGKILL);
        let _ = reap_child_blocking(spawned.pid);
    }
    // SAFETY: master_fd is owned by this probe.
    unsafe { libc::close(spawned.master_fd) };
    if !exited {
        return Err("PTY spawn health check timed out".to_string());
    }
    match decode_wait_status(status) {
        ProcessExit::Exited(0) => Ok(()),
        ProcessExit::Exited(code) => Err(format!("PTY spawn health check exited with code {code}")),
        ProcessExit::Signaled(signal) => {
            Err(format!("PTY spawn health check killed by signal {signal}"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_pty_all_times_out_on_blocked_nonblocking_fd() {
        let mut fds = [-1i32; 2];
        // SAFETY: pipe writes two valid descriptors into the stack array.
        assert_eq!(unsafe { libc::pipe(fds.as_mut_ptr()) }, 0);
        // SAFETY: fds[1] is a valid pipe write end.
        let flags = unsafe { libc::fcntl(fds[1], libc::F_GETFL) };
        assert!(flags >= 0);
        // SAFETY: set O_NONBLOCK on the pipe write end.
        assert_eq!(
            unsafe { libc::fcntl(fds[1], libc::F_SETFL, flags | libc::O_NONBLOCK) },
            0
        );
        let filler = [b'x'; 4096];
        loop {
            // SAFETY: write reads the filler slice into the valid pipe write end.
            let written = unsafe { libc::write(fds[1], filler.as_ptr().cast(), filler.len()) };
            if written <= 0 {
                break;
            }
        }
        let started = Instant::now();
        let result = write_pty_all(fds[1], b"blocked", Duration::from_millis(80), &|| false);
        let elapsed = started.elapsed();
        assert!(matches!(result, Err(PtyWriteError::TimedOut)));
        assert!(elapsed < Duration::from_secs(1));
        let cancelled = write_pty_all(fds[1], b"blocked", Duration::from_secs(5), &|| true);
        assert!(matches!(cancelled, Err(PtyWriteError::InputClosed)));
        // SAFETY: close both descriptors opened by the test.
        unsafe {
            libc::close(fds[0]);
            libc::close(fds[1]);
        }
    }

    #[test]
    fn open_pty_pair_sets_cloexec_on_descriptors() {
        let opened = open_pty_pair(80, 24).expect("open pty pair");
        // SAFETY: opened.master_fd is a valid PTY descriptor.
        let master_flags = unsafe { libc::fcntl(opened.master_fd, libc::F_GETFD) };
        assert_ne!(master_flags & libc::FD_CLOEXEC, 0);
        if let Some(slave) = opened.slave_fd {
            // SAFETY: slave is a valid PTY descriptor on macOS.
            let slave_flags = unsafe { libc::fcntl(slave, libc::F_GETFD) };
            assert_ne!(slave_flags & libc::FD_CLOEXEC, 0);
            // SAFETY: close the test slave descriptor.
            unsafe { libc::close(slave) };
        }
        // SAFETY: close the test master descriptor.
        unsafe { libc::close(opened.master_fd) };
    }

    #[test]
    fn size_normalization_clamps_invalid_dimensions() {
        assert_eq!(normalize_size(120, 40), (120, 40));
        assert_eq!(normalize_size(0, 40), (DEFAULT_COLS, DEFAULT_ROWS));
        assert_eq!(normalize_size(70_000, 40), (DEFAULT_COLS, DEFAULT_ROWS));
    }

    #[test]
    fn signal_names_are_strictly_mapped() {
        assert_eq!(map_signal_name("SIGTERM"), Some(libc::SIGTERM));
        assert_eq!(map_signal_name("int"), Some(libc::SIGINT));
        assert_eq!(map_signal_name("KILL"), Some(libc::SIGKILL));
        assert_eq!(map_signal_name("NOT_A_SIGNAL"), None);
    }

    #[test]
    fn incremental_utf8_decoder_preserves_split_characters() {
        let mut pending = Vec::new();
        let bytes = "hello-世界".as_bytes();
        let split = bytes.len() - 2;
        assert_eq!(
            decode_utf8_incremental(&mut pending, &bytes[..split]),
            "hello-世"
        );
        assert_eq!(decode_utf8_incremental(&mut pending, &bytes[split..]), "界");
        assert!(pending.is_empty());
    }
}
