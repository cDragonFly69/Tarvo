use std::{
    io::{self, BufRead, BufReader, Read, Write},
    path::Path,
    process::{Child, Command, Stdio},
    sync::mpsc::{self, RecvTimeoutError, SyncSender},
    thread,
    time::{Duration, Instant},
};

const LOGIN_TIMEOUT: Duration = Duration::from_secs(15 * 60);
const STATUS_INTERVAL: Duration = Duration::from_millis(100);
const MAX_GH_LINE: u64 = 4096;

enum Event {
    Code(String),
    OutputClosed,
    Cancel,
}

pub fn run(executable: &Path, output: &mut impl Write) -> io::Result<()> {
    if !executable.is_absolute() {
        return Err(io::Error::other(
            "GitHub CLI requires a verified absolute path",
        ));
    }
    let mut command = Command::new(executable);
    command
        .args([
            "auth",
            "login",
            "--hostname",
            "github.com",
            "--web",
            "--skip-ssh-key",
            "--clipboard=false",
        ])
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_TELEMETRY", "0")
        .env("NO_COLOR", "1")
        .env_remove("CLICOLOR_FORCE")
        .env_remove("GH_FORCE_TTY")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command.spawn()?;
    let stderr = child.stderr.take().expect("stderr was piped");
    let (sender, events) = mpsc::sync_channel(3);
    let control = sender.clone();
    thread::spawn(move || {
        // The parent keeps this pipe open only while it owns the attempt.
        let _ = io::stdin().read(&mut [0]);
        let _ = control.send(Event::Cancel);
    });
    thread::spawn(move || read_gh_output(BufReader::new(stderr), sender));

    let result = await_login(&mut child, events, output);
    if result.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    result
}

fn read_gh_output(mut reader: impl BufRead, sender: SyncSender<Event>) {
    let mut line = Vec::new();
    let mut code_sent = false;
    while let Ok(size) = reader
        .by_ref()
        .take(MAX_GH_LINE)
        .read_until(b'\n', &mut line)
    {
        if size == 0 || size as u64 == MAX_GH_LINE && !line.ends_with(b"\n") {
            break;
        }
        if !code_sent && let Some(code) = std::str::from_utf8(&line).ok().and_then(device_code) {
            if sender.send(Event::Code(code.to_owned())).is_err() {
                return;
            }
            code_sent = true;
        }
        line.clear();
    }
    let _ = sender.send(Event::OutputClosed);
}

fn device_code(line: &str) -> Option<&str> {
    let code = line
        .trim_end_matches(['\r', '\n'])
        .strip_prefix("! First copy your one-time code: ")?;
    let (first, second) = code.split_once('-')?;
    let valid = |part: &str| {
        part.len() == 4
            && part
                .bytes()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
    };
    (valid(first) && valid(second)).then_some(code)
}

fn await_login(
    child: &mut Child,
    events: mpsc::Receiver<Event>,
    output: &mut impl Write,
) -> io::Result<()> {
    let deadline = Instant::now() + LOGIN_TIMEOUT;
    let mut code_sent = false;
    let mut output_closed = false;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                "GitHub login expired",
            ));
        }
        if output_closed && let Some(status) = child.try_wait()? {
            return if status.success() && code_sent {
                Ok(())
            } else {
                Err(io::Error::other(
                    "GitHub CLI device authorization did not complete",
                ))
            };
        }
        match events.recv_timeout(remaining.min(STATUS_INTERVAL)) {
            Ok(Event::Code(code)) => {
                writeln!(output, "{code}")?;
                output.flush()?;
                code_sent = true;
            }
            Ok(Event::OutputClosed) => output_closed = true,
            Ok(Event::Cancel) | Err(RecvTimeoutError::Disconnected) => {
                return Err(io::Error::new(
                    io::ErrorKind::Interrupted,
                    "GitHub login cancelled",
                ));
            }
            Err(RecvTimeoutError::Timeout) => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emits_only_the_first_valid_device_code_and_never_other_gh_output() {
        let (sender, events) = mpsc::sync_channel(3);
        read_gh_output(
            &b"error with secret\n! First copy your one-time code: HTTP://X\n! First copy your one-time code: ABCD-0123\r\n! First copy your one-time code: EFGH-4567\n"[..],
            sender,
        );
        assert!(matches!(events.recv().unwrap(), Event::Code(code) if code == "ABCD-0123"));
        assert!(matches!(events.recv().unwrap(), Event::OutputClosed));
    }
}
