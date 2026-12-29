//! Runs pure `tavro-rust` subcommands inside the caller's process as WebAssembly.
//!
//! A request is `<subcommand>\n<the bytes that subcommand reads from stdin>`. The first response
//! byte is 0 for success, followed by the subcommand's stdout, or 1, followed by an error message.

use std::ptr::write_volatile;

pub fn respond(request: &[u8]) -> Vec<u8> {
    let mut output = vec![0];
    if let Err(message) = run(request, &mut output) {
        output.clear();
        output.push(1);
        output.extend_from_slice(message.as_bytes());
    }
    output
}

fn run(request: &[u8], output: &mut Vec<u8>) -> Result<(), String> {
    let split = request
        .iter()
        .position(|byte| *byte == b'\n')
        .ok_or("missing subcommand")?;
    let (command, input) = (&request[..split], &request[split + 1..]);
    let desktop = |result: std::io::Result<()>| result.map_err(|error| error.to_string());
    match command {
        b"desktop-window-bounds" => desktop(tavro_desktop::serve_window_bounds(input, output)),
        b"desktop-menu-tray" => desktop(tavro_desktop::serve_menu_tray(input, output)),
        b"desktop-notification-policy" => {
            desktop(tavro_desktop::serve_notification_policy(input, output))
        }
        b"desktop-updater-policy" => desktop(tavro_desktop::serve_updater_policy(input, output)),
        b"desktop-windows-metadata" => {
            desktop(tavro_desktop::serve_windows_metadata(input, output))
        }
        b"desktop-browser-policy" => desktop(tavro_desktop::serve_browser_policy(input, output)),
        b"desktop-password-vault" => desktop(tavro_desktop::serve_password_vault(input, output)),
        b"desktop-code-workbench" => desktop(tavro_desktop::serve_code_workbench(input, output)),
        _ => run_remote(command, input, output),
    }
}

fn run_remote(command: &[u8], input: &[u8], output: &mut Vec<u8>) -> Result<(), String> {
    match command {
        b"remote-routing" => tavro_remote::serve_remote_routing(input, output),
        b"remote-ssh-config" => tavro_remote::serve_remote_ssh_config(input, output),
        b"remote-ssh-protocol" => tavro_remote::serve_remote_ssh_protocol(input, output),
        b"remote-ssh-scheduler" => tavro_remote::serve_remote_ssh_scheduler(input, output),
        b"remote-ssh-bridge" => tavro_remote::serve_remote_ssh_bridge(input, output),
        b"remote-mobile-bridge" => tavro_remote::serve_remote_mobile_bridge(input, output),
        _ => return Err("unsupported in-process subcommand".into()),
    }
    .map_err(|error| error.to_string())
}

/// Requests carry session keys and plaintext, so wipe buffers instead of only freeing them.
fn wipe(buffer: &mut [u8]) {
    for byte in buffer {
        // SAFETY: `byte` is a valid exclusive reference.
        unsafe { write_volatile(byte, 0) };
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn tavro_alloc(length: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; length].into_boxed_slice()).cast()
}

/// # Safety
/// `pointer` and `length` must come from `tavro_alloc` or `tavro_call`, and be freed once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn tavro_free(pointer: *mut u8, length: usize) {
    let mut buffer = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, length)) };
    wipe(&mut buffer);
}

/// Returns `pointer << 32 | length` of the response, which the caller frees.
///
/// # Safety
/// `pointer` and `length` must describe a live `tavro_alloc` buffer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn tavro_call(pointer: *const u8, length: usize) -> u64 {
    let request = unsafe { std::slice::from_raw_parts(pointer, length) };
    let response = respond(request).into_boxed_slice();
    let length = response.len() as u64;
    let pointer = Box::into_raw(response).cast::<u8>() as usize as u64;
    (pointer << 32) | length
}

#[cfg(test)]
mod tests {
    use super::respond;

    #[test]
    fn reports_success_and_failure_in_the_first_byte() {
        let ok = respond(
            b"remote-mobile-bridge\n{\"op\":\"pairing_classify_hostname\",\"hostname\":\"127.0.0.1\"}\n",
        );
        assert_eq!(ok[0], 0);
        assert_eq!(&ok[1..], b"{\"endpointKind\":\"loopback\"}\n");
        assert_eq!(respond(b"remote-mobile-bridge\n{\"op\":\"nope\"}\n")[0], 1);
        assert_eq!(respond(b"desktop-unknown\n{}\n")[0], 1);
        assert_eq!(respond(b"no newline")[0], 1);
    }
}
