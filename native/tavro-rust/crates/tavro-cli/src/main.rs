use clap::{Parser, Subcommand, ValueEnum};
use std::{
    fs::File,
    io::{self, BufReader, Write},
    path::PathBuf,
};
use tavro_usage::{Projection, Provider};
mod mcp;
mod memory_sources;
mod rpc;

#[derive(Parser)]
#[command(
    version,
    about = "Tavro Rust migration runtime (not yet a complete desktop replacement)"
)]
struct Arguments {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Aggregate normalized usage JSONL without loading the input corpus into memory.
    Usage {
        #[arg(long)]
        input: PathBuf,
        #[arg(long, value_enum)]
        provider: ProviderArg,
        #[arg(long, value_enum, default_value = "sessions")]
        projection: ProjectionArg,
        #[arg(long)]
        now_ms: i64,
        #[arg(long, default_value = "en-US")]
        locale: String,
    },
    /// Display implemented capabilities and explicit migration limits.
    Capabilities,
    /// Serve the local parent over bounded JSON lines; database selection is explicit.
    Serve {
        #[arg(long)]
        database: PathBuf,
    },
    /// Expose read-only knowledge and explicitly granted local memory through MCP stdio.
    Mcp {
        #[arg(long)]
        database: PathBuf,
        #[arg(long, requires = "workspace")]
        memory_manifest: Option<PathBuf>,
        #[arg(long, requires = "memory_manifest")]
        workspace: Option<String>,
    },
}

#[derive(Clone, Copy, ValueEnum)]
enum ProviderArg {
    Codex,
    Opencode,
    Muse,
}
#[derive(Clone, Copy, ValueEnum)]
enum ProjectionArg {
    Retained,
    Sessions,
    Daily,
}

fn main() {
    if let Err(error) = run(Arguments::parse()) {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn run(arguments: Arguments) -> Result<(), Box<dyn std::error::Error>> {
    match &arguments.command {
        Command::Serve { database } => return rpc::serve(database),
        Command::Mcp {
            database,
            memory_manifest,
            workspace,
        } => {
            return mcp::serve(database, memory_manifest.as_deref(), workspace.as_deref());
        }
        _ => {}
    }
    let mut stdout = io::BufWriter::with_capacity(64 * 1024, io::stdout().lock());
    match arguments.command {
        Command::Capabilities => serde_json::to_writer(
            &mut stdout,
            &serde_json::json!({
                "name": "tavro-rust", "version": env!("CARGO_PKG_VERSION"),
                "desktopReplacementComplete": false,
                "implemented": ["usage.aggregate.codex", "usage.aggregate.opencode", "usage.aggregate.muse", "knowledge.search", "knowledge.read", "knowledge.save", "knowledge.source", "knowledge.revision", "knowledge.import", "mcp.stdio", "memory.explicit-text-read"],
                "limits": ["normalized attributed events only", "no provider raw-log scanning", "desktop integration not validated", "MCP knowledge search covers the recent 60 cards", "external memories require an explicit workspace and text-file allowlist; no session database decoding"]
            }),
        )?,
        Command::Usage {
            input,
            provider,
            projection,
            now_ms,
            locale,
        } => {
            let provider = match provider {
                ProviderArg::Codex => Provider::Codex,
                ProviderArg::Opencode => Provider::Opencode,
                ProviderArg::Muse => Provider::Muse,
            };
            let projection = match projection {
                ProjectionArg::Retained => Projection::Retained,
                ProjectionArg::Sessions => Projection::Sessions,
                ProjectionArg::Daily => Projection::Daily,
            };
            let aggregated = if input.as_os_str() == "-" {
                let events = tavro_usage::read_events(BufReader::with_capacity(
                    64 * 1024,
                    io::stdin().lock(),
                ));
                tavro_usage::aggregate(events, provider, projection, now_ms, &locale)?
            } else {
                let events = tavro_usage::read_events(BufReader::with_capacity(
                    64 * 1024,
                    File::open(input)?,
                ));
                tavro_usage::aggregate(events, provider, projection, now_ms, &locale)?
            };
            serde_json::to_writer(&mut stdout, &aggregated)?
        }
        Command::Serve { .. } | Command::Mcp { .. } => {
            unreachable!("services are handled before output serialization")
        }
    };
    writeln!(stdout)?;
    stdout.flush()?;
    Ok(())
}
