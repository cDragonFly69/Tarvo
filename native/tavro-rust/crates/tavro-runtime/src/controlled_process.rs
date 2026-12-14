use crate::output_sink::{BoundedOutputSink, OutputCapture};
use crate::process_tree::{is_posix_process_group_quiet, process_group_exists};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Read;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::time::{Duration, Instant};

const DEFAULT_MAX_OUTPUT_BYTES: usize = 10 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS: u64 = 120_000;
const DEFAULT_CANCEL_GRACE_MS: u64 = 2_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ControlledProcessState {
    Completed,
    TimedOut,
    Cancelled,
    OutputLimitKilled,
    SpawnFailed,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlledProcessRequest {
    pub program: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub cwd: Option<PathBuf>,
    #[serde(default)]
    pub env: Option<HashMap<String, String>>,
    #[serde(default)]
    pub stdin_text: Option<String>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    #[serde(default)]
    pub cancel_grace_ms: Option<u64>,
    #[serde(default)]
    pub max_output_bytes: Option<usize>,
    #[serde(default)]
    pub output_capture: OutputCapture,
    #[serde(default)]
    pub kill_on_output_limit: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlledProcessResult {
    pub state: ControlledProcessState,
    pub code: Option<i32>,
    pub signal: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub timed_out: bool,
    pub cancelled: bool,
    pub output_truncated: bool,
    pub group_quiet: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn spawn_stream_reader<R: Read + Send + 'static>(
    mut stream: R,
    max_bytes: usize,
    capture: OutputCapture,
    kill_on_limit: bool,
    limit_tx: mpsc::Sender<()>,
) -> std::thread::JoinHandle<BoundedOutputSink> {
    std::thread::spawn(move || {
        let mut sink = BoundedOutputSink::new(max_bytes, capture);
        let mut buf = [0u8; 8192];
        let mut notified_limit = false;
        loop {
            match stream.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    sink.write(&buf[..n]);
                    if kill_on_limit && !notified_limit && sink.truncated() {
                        notified_limit = true;
                        let _ = limit_tx.send(());
                    }
                }
                Err(_) => break,
            }
        }
        sink
    })
}

fn terminate_group_with_grace(child: &mut std::process::Child, grace_ms: u64) -> bool {
    let pid = child.id();
    #[cfg(unix)]
    {
        if pid > 1 {
            unsafe {
                libc::kill(-(pid as libc::pid_t), libc::SIGTERM);
            }
        }
        let deadline = Instant::now() + Duration::from_millis(grace_ms);
        loop {
            if let Ok(Some(_)) = child.try_wait() {
                if !process_group_exists(pid) {
                    return true;
                }
                break;
            }
            if Instant::now() >= deadline {
                break;
            }
            std::thread::sleep(Duration::from_millis(15));
        }
        if pid > 1 {
            unsafe {
                libc::kill(-(pid as libc::pid_t), libc::SIGKILL);
            }
        }
        let _ = child.kill();
        let _ = child.wait();
        let quiet_deadline = Instant::now() + Duration::from_millis(1_500);
        while Instant::now() < quiet_deadline {
            if is_posix_process_group_quiet(pid, 500) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        is_posix_process_group_quiet(pid, 500)
    }
    #[cfg(not(unix))]
    {
        if pid > 0 {
            let _ = crate::process_host_ops::terminate_windows_process_tree(
                pid,
                Some(grace_ms.max(2_000)),
            );
        }
        let _ = child.kill();
        let _ = child.wait();
        true
    }
}

/// Executes a child process inside an isolated process group with bounded stdout/stderr sinks,
/// timeout, output-limit kill, and external cancellation (`cancel_rx`).
pub fn run_controlled_process(
    req: ControlledProcessRequest,
    cancel_rx: Option<Receiver<()>>,
) -> ControlledProcessResult {
    let max_output_bytes = req.max_output_bytes.unwrap_or(DEFAULT_MAX_OUTPUT_BYTES);
    let timeout_ms = req.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS);
    let cancel_grace_ms = req.cancel_grace_ms.unwrap_or(DEFAULT_CANCEL_GRACE_MS);

    let mut cmd = Command::new(&req.program);
    cmd.args(&req.args);
    if let Some(cwd) = &req.cwd {
        cmd.current_dir(cwd);
    }
    if let Some(env) = &req.env {
        cmd.env_clear();
        cmd.envs(env);
    }
    if req.stdin_text.is_some() {
        cmd.stdin(Stdio::piped());
    } else {
        cmd.stdin(Stdio::null());
    }
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());

    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            return ControlledProcessResult {
                state: ControlledProcessState::SpawnFailed,
                code: None,
                signal: None,
                stdout: String::new(),
                stderr: String::new(),
                timed_out: false,
                cancelled: false,
                output_truncated: false,
                group_quiet: true,
                error: Some(err.to_string()),
            };
        }
    };

    let child_pid = child.id();

    if let Some(stdin_payload) = req.stdin_text
        && let Some(mut stdin) = child.stdin.take()
    {
        use std::io::Write;
        let _ = stdin.write_all(stdin_payload.as_bytes());
        drop(stdin);
    }

    let (limit_tx, limit_rx) = mpsc::channel::<()>();
    let stdout_handle = child.stdout.take().map(|s| {
        spawn_stream_reader(
            s,
            max_output_bytes,
            req.output_capture,
            req.kill_on_output_limit,
            limit_tx.clone(),
        )
    });
    let stderr_handle = child.stderr.take().map(|s| {
        spawn_stream_reader(
            s,
            max_output_bytes,
            req.output_capture,
            req.kill_on_output_limit,
            limit_tx,
        )
    });

    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    let mut final_state = ControlledProcessState::Completed;
    let mut exit_code: Option<i32> = None;
    let mut exit_signal: Option<i32> = None;
    let mut group_quiet = true;

    loop {
        if let Some(rx) = &cancel_rx
            && rx.try_recv().is_ok()
        {
            final_state = ControlledProcessState::Cancelled;
            group_quiet = terminate_group_with_grace(&mut child, cancel_grace_ms);
            break;
        }
        if limit_rx.try_recv().is_ok() {
            final_state = ControlledProcessState::OutputLimitKilled;
            group_quiet = terminate_group_with_grace(&mut child, cancel_grace_ms);
            break;
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                exit_code = status.code();
                #[cfg(unix)]
                {
                    use std::os::unix::process::ExitStatusExt;
                    exit_signal = status.signal();
                }
                if process_group_exists(child_pid) {
                    group_quiet = is_posix_process_group_quiet(child_pid, 500);
                }
                break;
            }
            Ok(None) => {
                if Instant::now() >= deadline {
                    final_state = ControlledProcessState::TimedOut;
                    group_quiet = terminate_group_with_grace(&mut child, cancel_grace_ms);
                    break;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(err) => {
                final_state = ControlledProcessState::SpawnFailed;
                return ControlledProcessResult {
                    state: final_state,
                    code: None,
                    signal: None,
                    stdout: String::new(),
                    stderr: String::new(),
                    timed_out: false,
                    cancelled: false,
                    output_truncated: false,
                    group_quiet: false,
                    error: Some(err.to_string()),
                };
            }
        }
    }

    let stdout_sink = stdout_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_else(|| BoundedOutputSink::new(0, req.output_capture));
    let stderr_sink = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_else(|| BoundedOutputSink::new(0, req.output_capture));

    ControlledProcessResult {
        state: final_state,
        code: exit_code,
        signal: exit_signal,
        stdout: stdout_sink.to_string_lossy(),
        stderr: stderr_sink.to_string_lossy(),
        timed_out: final_state == ControlledProcessState::TimedOut,
        cancelled: final_state == ControlledProcessState::Cancelled,
        output_truncated: stdout_sink.truncated() || stderr_sink.truncated(),
        group_quiet,
        error: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn completes_and_captures_bounded_tail() {
        let req = ControlledProcessRequest {
            program: "sh".to_string(),
            args: vec!["-c".to_string(), "printf 'abcdef12345'".to_string()],
            cwd: None,
            env: None,
            stdin_text: None,
            timeout_ms: Some(5_000),
            cancel_grace_ms: Some(200),
            max_output_bytes: Some(5),
            output_capture: OutputCapture::Tail,
            kill_on_output_limit: false,
        };
        let res = run_controlled_process(req, None);
        assert_eq!(res.state, ControlledProcessState::Completed);
        assert_eq!(res.code, Some(0));
        assert_eq!(res.stdout, "12345");
        assert!(res.output_truncated);
    }

    #[test]
    fn cancels_and_reaps_process_group() {
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(80));
            let _ = tx.send(());
        });
        let req = ControlledProcessRequest {
            program: "sh".to_string(),
            args: vec!["-c".to_string(), "sleep 30 & wait".to_string()],
            cwd: None,
            env: None,
            stdin_text: None,
            timeout_ms: Some(10_000),
            cancel_grace_ms: Some(100),
            max_output_bytes: None,
            output_capture: OutputCapture::Head,
            kill_on_output_limit: false,
        };
        let res = run_controlled_process(req, Some(rx));
        assert_eq!(res.state, ControlledProcessState::Cancelled);
        assert!(res.cancelled);
        assert!(res.group_quiet);
    }

    #[test]
    fn kills_on_output_limit() {
        let req = ControlledProcessRequest {
            program: "sh".to_string(),
            args: vec![
                "-c".to_string(),
                "yes hello_world_line | head -n 500".to_string(),
            ],
            cwd: None,
            env: None,
            stdin_text: None,
            timeout_ms: Some(5_000),
            cancel_grace_ms: Some(100),
            max_output_bytes: Some(64),
            output_capture: OutputCapture::Head,
            kill_on_output_limit: true,
        };
        let res = run_controlled_process(req, None);
        assert_eq!(res.state, ControlledProcessState::OutputLimitKilled);
        assert!(res.output_truncated);
    }
}
