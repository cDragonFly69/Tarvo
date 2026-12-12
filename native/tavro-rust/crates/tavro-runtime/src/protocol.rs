use crate::controlled_process::{
    ControlledProcessRequest, ControlledProcessResult, ControlledProcessState, run_controlled_process,
};
use crate::process_tree::run_probe_tree_stdio;
use std::io::{self, BufRead, Read, Write};
use std::sync::mpsc;

const MAX_REQUEST_BYTES: usize = 1024 * 1024;

pub fn serve_runtime_run(
    reader: impl BufRead + Send + 'static,
    mut writer: impl Write,
) -> io::Result<()> {
    let mut line = Vec::new();
    let mut limited = reader.take((MAX_REQUEST_BYTES + 1) as u64);
    let read_len = limited.read_until(b'\n', &mut line)?;
    if read_len > MAX_REQUEST_BYTES {
        let err_res = ControlledProcessResult {
            state: ControlledProcessState::SpawnFailed,
            code: None,
            signal: None,
            stdout: String::new(),
            stderr: String::new(),
            timed_out: false,
            cancelled: false,
            output_truncated: false,
            group_quiet: true,
            error: Some("runtime-run request exceeds 1 MiB limit".to_string()),
        };
        serde_json::to_writer(&mut writer, &err_res)?;
        writeln!(writer)?;
        return writer.flush();
    }

    let req: ControlledProcessRequest = match serde_json::from_slice(&line) {
        Ok(r) => r,
        Err(err) => {
            let err_res = ControlledProcessResult {
                state: ControlledProcessState::SpawnFailed,
                code: None,
                signal: None,
                stdout: String::new(),
                stderr: String::new(),
                timed_out: false,
                cancelled: false,
                output_truncated: false,
                group_quiet: true,
                error: Some(format!("invalid runtime-run request JSON: {err}")),
            };
            serde_json::to_writer(&mut writer, &err_res)?;
            writeln!(writer)?;
            return writer.flush();
        }
    };

    let (cancel_tx, cancel_rx) = mpsc::channel::<()>();
    // Keep watching stdin: EOF or any further byte cancels the running child process group.
    let mut rest_reader = limited.into_inner();
    std::thread::spawn(move || {
        let mut buf = [0u8; 64];
        let _ = rest_reader.read(&mut buf);
        let _ = cancel_tx.send(());
    });

    let result = run_controlled_process(req, Some(cancel_rx));
    serde_json::to_writer(&mut writer, &result)?;
    writeln!(writer)?;
    writer.flush()
}

pub fn serve_runtime_probe_tree(reader: impl Read, mut writer: impl Write) -> io::Result<()> {
    let mut buf = Vec::new();
    let mut limited = reader.take((MAX_REQUEST_BYTES + 1) as u64);
    limited.read_to_end(&mut buf)?;
    let resp = run_probe_tree_stdio(&buf);
    serde_json::to_writer(&mut writer, &resp)?;
    writeln!(writer)?;
    writer.flush()
}
