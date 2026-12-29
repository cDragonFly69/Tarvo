use crate::{claude_projection_rows::*, claude_record::ClaudeTurn};
use serde::{Deserialize, Serialize};
use std::io::{self, Write};

fn index(output: &mut impl Write, value: usize) -> io::Result<()> {
    let value = u32::try_from(value).map_err(|_| io::Error::other("rollup index overflow"))?;
    output.write_all(&value.to_le_bytes())
}

fn optional_index(output: &mut impl Write, value: Option<usize>) -> io::Result<()> {
    index(output, value.unwrap_or(u32::MAX as usize))
}

fn numbers(output: &mut impl Write, values: &[f64]) -> io::Result<()> {
    for value in values {
        output.write_all(&value.to_le_bytes())?;
    }
    Ok(())
}

fn long_tokens(output: &mut impl Write, value: Option<[f64; 5]>) -> io::Result<()> {
    output.write_all(&[u8::from(value.is_some())])?;
    if let Some(value) = value {
        numbers(output, &value)?;
    }
    Ok(())
}

impl LocationFrame<usize> {
    fn write(&self, output: &mut impl Write) -> io::Result<()> {
        index(output, self.0)?;
        index(output, self.1)?;
        optional_index(output, self.2)?;
        optional_index(output, self.3)?;
        numbers(output, &[self.4 as f64])?;
        numbers(output, &self.5)?;
        long_tokens(output, self.6)
    }
}

impl SessionFrame<usize> {
    pub fn write(&self, output: &mut impl Write) -> io::Result<()> {
        index(output, self.0)?;
        index(output, self.1)?;
        index(output, self.2)?;
        for value in [self.3, self.4, self.5, self.6, self.7] {
            optional_index(output, value)?;
        }
        numbers(output, &[self.8 as f64])?;
        numbers(output, &self.9)?;
        index(output, self.10.len())?;
        for location in &self.10 {
            location.write(output)?;
        }
        Ok(())
    }
}

impl DailyFrame<usize> {
    pub fn write(&self, output: &mut impl Write) -> io::Result<()> {
        index(output, self.0)?;
        optional_index(output, self.1)?;
        index(output, self.2)?;
        index(output, self.3)?;
        optional_index(output, self.4)?;
        optional_index(output, self.5)?;
        numbers(output, &[self.6 as f64, self.7 as f64])?;
        numbers(output, &self.8)?;
        long_tokens(output, self.9)
    }
}

#[derive(Serialize)]
pub(crate) struct LocationFrame<T = String>(
    T,
    T,
    Option<T>,
    Option<T>,
    u64,
    [f64; 5],
    Option<[f64; 5]>,
);

impl LocationFrame {
    fn map_text<T>(self, text: &mut impl FnMut(String) -> T) -> LocationFrame<T> {
        LocationFrame(
            text(self.0),
            text(self.1),
            self.2.map(&mut *text),
            self.3.map(text),
            self.4,
            self.5,
            self.6,
        )
    }
}

impl From<Location> for LocationFrame {
    fn from(v: Location) -> Self {
        Self(
            v.location_key,
            v.project_label,
            v.repo_id,
            v.worktree_id,
            v.turn_count,
            v.tokens.array(),
            v.long_context.map(Tokens::array),
        )
    }
}

#[derive(Serialize)]
pub(crate) struct SessionFrame<T = String>(
    T,
    T,
    T,
    Option<T>,
    Option<T>,
    Option<T>,
    Option<T>,
    Option<T>,
    u64,
    [f64; 5],
    Vec<LocationFrame<T>>,
);

impl SessionFrame {
    pub fn map_text<T>(self, text: &mut impl FnMut(String) -> T) -> SessionFrame<T> {
        SessionFrame(
            text(self.0),
            text(self.1),
            text(self.2),
            self.3.map(&mut *text),
            self.4.map(&mut *text),
            self.5.map(&mut *text),
            self.6.map(&mut *text),
            self.7.map(&mut *text),
            self.8,
            self.9,
            self.10.into_iter().map(|row| row.map_text(text)).collect(),
        )
    }
}

impl From<Session> for SessionFrame {
    fn from(v: Session) -> Self {
        let tokens = v.tokens().array();
        Self(
            v.session_id,
            v.first_timestamp,
            v.last_timestamp,
            v.model,
            v.last_cwd,
            v.last_git_branch,
            v.primary_worktree_id,
            v.primary_repo_id,
            v.turn_count,
            tokens,
            v.location_breakdown.into_iter().map(Into::into).collect(),
        )
    }
}

#[derive(Serialize)]
pub(crate) struct DailyFrame<T = String>(
    T,
    Option<T>,
    T,
    T,
    Option<T>,
    Option<T>,
    u64,
    u64,
    [f64; 5],
    Option<[f64; 5]>,
);

impl DailyFrame {
    pub fn map_text<T>(self, text: &mut impl FnMut(String) -> T) -> DailyFrame<T> {
        DailyFrame(
            text(self.0),
            self.1.map(&mut *text),
            text(self.2),
            text(self.3),
            self.4.map(&mut *text),
            self.5.map(text),
            self.6,
            self.7,
            self.8,
            self.9,
        )
    }
}

impl From<Daily> for DailyFrame {
    fn from(v: Daily) -> Self {
        Self(
            v.day,
            v.model,
            v.project_key,
            v.project_label,
            v.repo_id,
            v.worktree_id,
            v.turn_count,
            v.zero_cache_read_turn_count,
            v.tokens.array(),
            v.long_context.map(Tokens::array),
        )
    }
}

#[derive(Deserialize)]
pub(crate) struct TurnFrame(
    String,
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    String,
    String,
    String,
    Option<String>,
    Option<String>,
    [f64; 5],
);

impl From<TurnFrame> for AttributedTurn {
    fn from(v: TurnFrame) -> Self {
        Self {
            turn: ClaudeTurn {
                session_id: v.0,
                timestamp: v.1,
                model: v.2,
                cwd: v.3,
                git_branch: v.4,
                dedupe_key: v.5,
                input_tokens: v.11[0],
                output_tokens: v.11[1],
                cache_read_tokens: v.11[2],
                cache_write_tokens: v.11[3],
                cache_write_1h_tokens: v.11[4],
            },
            day: v.6,
            project_key: v.7,
            project_label: v.8,
            repo_id: v.9,
            worktree_id: v.10,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Frame {
    Turn(TurnFrame, Option<f64>, Option<String>, Option<String>),
}
