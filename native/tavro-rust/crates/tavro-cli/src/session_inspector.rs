use std::io::{Read, Write};

use tavro_usage::{SessionInspectorRequest, inspect_session};

pub fn serve(
    mut stdin: impl Read,
    mut stdout: impl Write,
) -> Result<(), Box<dyn std::error::Error>> {
    let mut body = Vec::new();
    stdin.read_to_end(&mut body)?;
    let request: SessionInspectorRequest = serde_json::from_slice(&body)?;
    serde_json::to_writer(&mut stdout, &inspect_session(request))?;
    stdout.write_all(b"\n")?;
    Ok(())
}
