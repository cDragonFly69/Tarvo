use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct TerminalDaemonArgs {
    pub socket_path: PathBuf,
    pub token_path: PathBuf,
    pub pid_record: Option<PathBuf>,
    pub launch_nonce: Option<String>,
    pub entry_path: Option<String>,
    pub app_version: Option<String>,
    pub spawner_exec_path: Option<String>,
    pub login_session_watch: bool,
    pub fresh_daemon_scope: bool,
    pub log_file: Option<PathBuf>,
    pub ready_stdout: bool,
    pub spawn_admission: Option<String>,
}

pub fn run_terminal_daemon(_args: TerminalDaemonArgs) -> Result<(), String> {
    Err(
        "terminal-daemon: Windows named-pipe transport and ConPTY spawning are not implemented in this build; use the Unix terminal daemon".to_string(),
    )
}
