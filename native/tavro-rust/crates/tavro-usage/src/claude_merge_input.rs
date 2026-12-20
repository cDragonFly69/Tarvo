use crate::{
    UsageError,
    aggregation::create_collator,
    claude_projection_rows::*,
    claude_rollup_frames::{DailyFrame, LocationFrame, SessionFrame},
};
use std::{
    collections::HashMap,
    hash::{BuildHasher, Hasher},
    io::{BufRead, Write},
};

const MAX_INPUT_BYTES: usize = 256 * 1024 * 1024;
const MAX_TEXT_BYTES: usize = 8 * 1024 * 1024;
const NEW_TEXT: u32 = u32::MAX;

#[derive(Default)]
struct FxHasher(u64);

impl Hasher for FxHasher {
    #[inline]
    fn finish(&self) -> u64 {
        self.0
    }

    #[inline]
    fn write(&mut self, mut bytes: &[u8]) {
        const K: u64 = 0x517cc1b727220a95;
        let mut h = self.0;
        while bytes.len() >= 8 {
            let v = u64::from_ne_bytes(bytes[..8].try_into().unwrap());
            h = (h.rotate_left(5) ^ v).wrapping_mul(K);
            bytes = &bytes[8..];
        }
        if bytes.len() >= 4 {
            let v = u64::from(u32::from_ne_bytes(bytes[..4].try_into().unwrap()));
            h = (h.rotate_left(5) ^ v).wrapping_mul(K);
            bytes = &bytes[4..];
        }
        for &b in bytes {
            h = (h.rotate_left(5) ^ u64::from(b)).wrapping_mul(K);
        }
        self.0 = h;
    }
}

#[derive(Default, Clone)]
struct FxBuildHasher;

impl BuildHasher for FxBuildHasher {
    type Hasher = FxHasher;
    #[inline]
    fn build_hasher(&self) -> FxHasher {
        FxHasher(0)
    }
}

#[inline]
fn earlier(a: &str, b: &str) -> bool {
    if a == b {
        return false;
    }
    if a.is_ascii() && b.is_ascii() {
        return a < b;
    }
    a.encode_utf16().cmp(b.encode_utf16()).is_lt()
}

#[inline]
fn add_count(left: u64, right: u64) -> Result<u64, UsageError> {
    left.checked_add(right)
        .filter(|&value| value < (1u64 << 53))
        .ok_or_else(|| invalid("turn count exceeds JavaScript safe integer range"))
}

struct IndexedLocation {
    location_key: u32,
    project_label: u32,
    repo_id: u32,
    worktree_id: u32,
    turn_count: u64,
    tokens: Tokens,
    long_context: Option<Tokens>,
}

struct IndexedSession {
    session_id: String,
    first_ts: u32,
    last_ts: u32,
    model: u32,
    last_cwd: u32,
    last_git_branch: u32,
    primary_worktree_id: u32,
    primary_repo_id: u32,
    turn_count: u64,
    tokens: Tokens,
    locations: Vec<IndexedLocation>,
}

struct IndexedDaily {
    day: u32,
    model: u32,
    project_key: u32,
    project_label: u32,
    repo_id: u32,
    worktree_id: u32,
    turn_count: u64,
    zero_cache_read_turn_count: u64,
    tokens: Tokens,
    long_context: Option<Tokens>,
}

pub(crate) struct IndexedMergeRollups {
    texts: Vec<String>,
    sessions: Vec<IndexedSession>,
    daily: Vec<IndexedDaily>,
}

impl IndexedMergeRollups {
    fn text(&self, id: u32) -> &str {
        &self.texts[id as usize - 1]
    }

    fn opt_text(&self, id: u32) -> Option<String> {
        if id == 0 {
            None
        } else {
            Some(self.texts[id as usize - 1].clone())
        }
    }

    pub fn sort(&mut self, locale: &str) -> Result<(), UsageError> {
        let collator = create_collator(locale)?;
        for session in &mut self.sessions {
            if session.locations.len() > 1 {
                session.locations.sort_by(|a, b| {
                    (b.tokens.input_tokens + b.tokens.output_tokens)
                        .partial_cmp(&(a.tokens.input_tokens + a.tokens.output_tokens))
                        .unwrap_or(std::cmp::Ordering::Equal)
                });
            }
            if let Some(first) = session.locations.first() {
                session.primary_repo_id = first.repo_id;
                session.primary_worktree_id = first.worktree_id;
            }
        }
        if self.sessions.len() > 1 {
            let mut seen = vec![false; self.texts.len() + 1];
            let mut unique_ts = Vec::new();
            for session in &self.sessions {
                let id = session.last_ts as usize;
                if !seen[id] {
                    seen[id] = true;
                    unique_ts.push(session.last_ts);
                }
            }
            unique_ts.sort_by(|&a, &b| {
                collator.compare(
                    &self.texts[b as usize - 1],
                    &self.texts[a as usize - 1],
                )
            });
            let mut rank = vec![0u32; self.texts.len() + 1];
            let mut current_rank = 0u32;
            for (idx, &id) in unique_ts.iter().enumerate() {
                if idx > 0 {
                    let prev = unique_ts[idx - 1];
                    if collator.compare(
                        &self.texts[prev as usize - 1],
                        &self.texts[id as usize - 1],
                    ) != std::cmp::Ordering::Equal
                    {
                        current_rank += 1;
                    }
                }
                rank[id as usize] = current_rank;
            }
            self.sessions.sort_by_key(|s| rank[s.last_ts as usize]);
        }
        let texts = &self.texts;
        self.daily.sort_by(|a, b| {
            let a_day = &texts[a.day as usize - 1];
            let b_day = &texts[b.day as usize - 1];
            if a_day == b_day {
                collator.compare(
                    &texts[a.project_label as usize - 1],
                    &texts[b.project_label as usize - 1],
                )
            } else {
                collator.compare(a_day, b_day)
            }
        });
        Ok(())
    }

    pub fn write_tco(&self, output: &mut impl Write) -> Result<(), UsageError> {
        let mut remap = vec![u32::MAX; self.texts.len() + 1];
        let mut out_texts: Vec<&str> = Vec::with_capacity(self.sessions.len() + 64);

        #[inline]
        fn mark<'a>(remap: &mut [u32], out: &mut Vec<&'a str>, texts: &'a [String], id: u32) {
            if id != 0 {
                let slot = &mut remap[id as usize];
                if *slot == u32::MAX {
                    *slot = out.len() as u32;
                    out.push(&texts[id as usize - 1]);
                }
            }
        }

        let mut session_id_indices = Vec::with_capacity(self.sessions.len());
        let mut total_locations = 0usize;
        let mut long_count = 0usize;
        for s in &self.sessions {
            let sid_idx = out_texts.len() as u32;
            out_texts.push(&s.session_id);
            session_id_indices.push(sid_idx);
            mark(&mut remap, &mut out_texts, &self.texts, s.first_ts);
            mark(&mut remap, &mut out_texts, &self.texts, s.last_ts);
            mark(&mut remap, &mut out_texts, &self.texts, s.model);
            mark(&mut remap, &mut out_texts, &self.texts, s.last_cwd);
            mark(&mut remap, &mut out_texts, &self.texts, s.last_git_branch);
            mark(
                &mut remap,
                &mut out_texts,
                &self.texts,
                s.primary_worktree_id,
            );
            mark(&mut remap, &mut out_texts, &self.texts, s.primary_repo_id);
            total_locations += s.locations.len();
            for l in &s.locations {
                mark(&mut remap, &mut out_texts, &self.texts, l.location_key);
                mark(&mut remap, &mut out_texts, &self.texts, l.project_label);
                mark(&mut remap, &mut out_texts, &self.texts, l.repo_id);
                mark(&mut remap, &mut out_texts, &self.texts, l.worktree_id);
                if l.long_context.is_some() {
                    long_count += 1;
                }
            }
        }
        for d in &self.daily {
            mark(&mut remap, &mut out_texts, &self.texts, d.day);
            mark(&mut remap, &mut out_texts, &self.texts, d.model);
            mark(&mut remap, &mut out_texts, &self.texts, d.project_key);
            mark(&mut remap, &mut out_texts, &self.texts, d.project_label);
            mark(&mut remap, &mut out_texts, &self.texts, d.repo_id);
            mark(&mut remap, &mut out_texts, &self.texts, d.worktree_id);
            if d.long_context.is_some() {
                long_count += 1;
            }
        }

        let texts_json =
            serde_json::to_vec(&out_texts).map_err(|error| invalid(&error.to_string()))?;

        let body_len = 4
            + self.sessions.len() * 84
            + total_locations * 65
            + 4
            + self.daily.len() * 81
            + 4
            + long_count * 40;
        let mut buf = Vec::with_capacity(8 + texts_json.len() + body_len);
        buf.extend_from_slice(b"TCO\x01");
        buf.extend_from_slice(&(texts_json.len() as u32).to_le_bytes());
        buf.extend_from_slice(&texts_json);

        #[inline]
        fn push_u32(buf: &mut Vec<u8>, v: u32) {
            buf.extend_from_slice(&v.to_le_bytes());
        }
        #[inline]
        fn push_f64(buf: &mut Vec<u8>, v: f64) {
            buf.extend_from_slice(&v.to_le_bytes());
        }
        #[inline]
        fn push_tokens(buf: &mut Vec<u8>, t: Tokens) {
            push_f64(buf, t.input_tokens);
            push_f64(buf, t.output_tokens);
            push_f64(buf, t.cache_read_tokens);
            push_f64(buf, t.cache_write_tokens);
            push_f64(buf, t.cache_write_1h_tokens);
        }
        #[inline]
        fn push_long(buf: &mut Vec<u8>, long: Option<Tokens>) {
            match long {
                Some(t) => {
                    buf.push(1);
                    push_tokens(buf, t);
                }
                None => buf.push(0),
            }
        }
        #[inline]
        fn lookup(remap: &[u32], id: u32) -> u32 {
            if id == 0 {
                u32::MAX
            } else {
                remap[id as usize]
            }
        }

        push_u32(&mut buf, self.sessions.len() as u32);
        for (idx, s) in self.sessions.iter().enumerate() {
            push_u32(&mut buf, session_id_indices[idx]);
            push_u32(&mut buf, remap[s.first_ts as usize]);
            push_u32(&mut buf, remap[s.last_ts as usize]);
            push_u32(&mut buf, lookup(&remap, s.model));
            push_u32(&mut buf, lookup(&remap, s.last_cwd));
            push_u32(&mut buf, lookup(&remap, s.last_git_branch));
            push_u32(&mut buf, lookup(&remap, s.primary_worktree_id));
            push_u32(&mut buf, lookup(&remap, s.primary_repo_id));
            push_f64(&mut buf, s.turn_count as f64);
            push_tokens(&mut buf, s.tokens);
            push_u32(&mut buf, s.locations.len() as u32);
            for l in &s.locations {
                push_u32(&mut buf, remap[l.location_key as usize]);
                push_u32(&mut buf, remap[l.project_label as usize]);
                push_u32(&mut buf, lookup(&remap, l.repo_id));
                push_u32(&mut buf, lookup(&remap, l.worktree_id));
                push_f64(&mut buf, l.turn_count as f64);
                push_tokens(&mut buf, l.tokens);
                push_long(&mut buf, l.long_context);
            }
        }

        push_u32(&mut buf, self.daily.len() as u32);
        for d in &self.daily {
            push_u32(&mut buf, remap[d.day as usize]);
            push_u32(&mut buf, lookup(&remap, d.model));
            push_u32(&mut buf, remap[d.project_key as usize]);
            push_u32(&mut buf, remap[d.project_label as usize]);
            push_u32(&mut buf, lookup(&remap, d.repo_id));
            push_u32(&mut buf, lookup(&remap, d.worktree_id));
            push_f64(&mut buf, d.turn_count as f64);
            push_f64(&mut buf, d.zero_cache_read_turn_count as f64);
            push_tokens(&mut buf, d.tokens);
            push_long(&mut buf, d.long_context);
        }

        // hourly_aggregates is always empty for merge
        push_u32(&mut buf, 0);
        output.write_all(&buf)?;
        Ok(())
    }

    pub fn to_frames(&self) -> (Vec<SessionFrame<String>>, Vec<DailyFrame<String>>) {
        let sessions = self
            .sessions
            .iter()
            .map(|s| {
                SessionFrame::from(Session {
                    session_id: s.session_id.clone(),
                    first_timestamp: self.text(s.first_ts).to_owned(),
                    last_timestamp: self.text(s.last_ts).to_owned(),
                    model: self.opt_text(s.model),
                    last_cwd: self.opt_text(s.last_cwd),
                    last_git_branch: self.opt_text(s.last_git_branch),
                    primary_worktree_id: self.opt_text(s.primary_worktree_id),
                    primary_repo_id: self.opt_text(s.primary_repo_id),
                    turn_count: s.turn_count,
                    total_input_tokens: s.tokens.input_tokens,
                    total_output_tokens: s.tokens.output_tokens,
                    total_cache_read_tokens: s.tokens.cache_read_tokens,
                    total_cache_write_tokens: s.tokens.cache_write_tokens,
                    total_cache_write_1h_tokens: s.tokens.cache_write_1h_tokens,
                    location_breakdown: s
                        .locations
                        .iter()
                        .map(|l| Location {
                            location_key: self.text(l.location_key).to_owned(),
                            project_label: self.text(l.project_label).to_owned(),
                            repo_id: self.opt_text(l.repo_id),
                            worktree_id: self.opt_text(l.worktree_id),
                            turn_count: l.turn_count,
                            tokens: l.tokens,
                            long_context: l.long_context,
                        })
                        .collect(),
                    usage_events: None,
                })
            })
            .collect();
        let daily = self
            .daily
            .iter()
            .map(|d| {
                DailyFrame::from(Daily {
                    day: self.text(d.day).to_owned(),
                    model: self.opt_text(d.model),
                    project_key: self.text(d.project_key).to_owned(),
                    project_label: self.text(d.project_label).to_owned(),
                    repo_id: self.opt_text(d.repo_id),
                    worktree_id: self.opt_text(d.worktree_id),
                    turn_count: d.turn_count,
                    zero_cache_read_turn_count: d.zero_cache_read_turn_count,
                    tokens: d.tokens,
                    long_context: d.long_context,
                })
            })
            .collect();
        let _: fn(Location) -> LocationFrame = LocationFrame::from;
        (sessions, daily)
    }
}

struct Input<R> {
    reader: R,
    version: u8,
    bytes: usize,
    texts: Vec<String>,
    previous_tokens: Option<Tokens>,
    has_session: bool,
    locations: Vec<[u32; 4]>,
    cur_session_text: u32,
    cur_first_ts: u32,
    cur_last_ts: u32,
    cur_model: u32,
    cur_last_cwd: u32,
    cur_last_git_branch: u32,
    cur_primary_worktree_id: u32,
    cur_primary_repo_id: u32,
    sid_buf: Vec<u8>,
}

impl<R: BufRead> Input<R> {
    #[inline]
    fn account(&mut self, len: usize) -> Result<(), UsageError> {
        self.bytes = self.bytes.saturating_add(len);
        if self.bytes > MAX_INPUT_BYTES {
            return Err(invalid("merge input exceeds 256 MiB"));
        }
        Ok(())
    }

    #[inline]
    fn take(&mut self, output: &mut [u8]) -> Result<(), UsageError> {
        self.account(output.len())?;
        let avail = self.reader.fill_buf()?;
        if avail.len() >= output.len() {
            output.copy_from_slice(&avail[..output.len()]);
            self.reader.consume(output.len());
            return Ok(());
        }
        self.reader.read_exact(output)?;
        Ok(())
    }

    #[inline]
    fn byte(&mut self) -> Result<u8, UsageError> {
        self.account(1)?;
        let avail = self.reader.fill_buf()?;
        if !avail.is_empty() {
            let b = avail[0];
            self.reader.consume(1);
            return Ok(b);
        }
        Err(std::io::Error::new(
            std::io::ErrorKind::UnexpectedEof,
            "failed to fill whole buffer",
        )
        .into())
    }

    #[inline]
    fn integer(&mut self) -> Result<u32, UsageError> {
        let b0 = self.byte()?;
        if b0 < 128 {
            return Ok(u32::from(b0));
        }
        let mut value = u32::from(b0 & 127);
        for shift in [7, 14, 21, 28] {
            let byte = self.byte()?;
            if shift == 28 && byte > 15 {
                return Err(invalid("merge integer overflow"));
            }
            value |= u32::from(byte & 127) << shift;
            if byte < 128 {
                return Ok(value);
            }
        }
        Err(invalid("merge integer overflow"))
    }

    #[inline]
    fn number(&mut self) -> Result<f64, UsageError> {
        let mut bytes = [0; 8];
        self.take(&mut bytes)?;
        let value = f64::from_le_bytes(bytes);
        if !value.is_finite() {
            return Err(invalid("non-finite merge number"));
        }
        Ok(value)
    }

    #[inline]
    fn count(&mut self) -> Result<u64, UsageError> {
        let small = self.integer()?;
        if small != NEW_TEXT {
            return Ok(u64::from(small));
        }
        let value = self.number()?;
        if value < 0.0 || value >= (1u64 << 53) as f64 || value.fract() != 0.0 {
            return Err(invalid("merge count outside safe integer range"));
        }
        Ok(value as u64)
    }

    #[inline]
    fn text_index(&mut self) -> Result<u32, UsageError> {
        let index = self.integer()?;
        if index == 0 {
            return Ok(0);
        }
        if index == NEW_TEXT {
            let size = self.integer()? as usize;
            if size > MAX_TEXT_BYTES {
                return Err(invalid("merge text exceeds 8 MiB"));
            }
            let mut bytes = vec![0; size];
            self.take(&mut bytes)?;
            let value =
                String::from_utf8(bytes).map_err(|_| invalid("merge text is not UTF-8"))?;
            self.texts.push(value);
            return Ok(self.texts.len() as u32);
        }
        if index as usize > self.texts.len() {
            return Err(invalid("unknown merge text reference"));
        }
        Ok(index)
    }

    #[inline]
    fn required_text_index(&mut self) -> Result<u32, UsageError> {
        let index = self.text_index()?;
        if index == 0 {
            return Err(invalid("null required merge text"));
        }
        Ok(index)
    }

    #[inline]
    fn read_raw_sid(&mut self) -> Result<(), UsageError> {
        let size = self.integer()? as usize;
        if size > MAX_TEXT_BYTES {
            return Err(invalid("merge text exceeds 8 MiB"));
        }
        self.sid_buf.resize(size, 0);
        if size > 0 {
            let mut tmp = std::mem::take(&mut self.sid_buf);
            let res = self.take(&mut tmp);
            self.sid_buf = tmp;
            res?;
        }
        if std::str::from_utf8(&self.sid_buf).is_err() {
            return Err(invalid("merge text is not UTF-8"));
        }
        Ok(())
    }

    #[inline]
    fn tokens(&mut self) -> Result<Tokens, UsageError> {
        match self.byte()? {
            0 => self
                .previous_tokens
                .ok_or_else(|| invalid("missing previous merge tokens")),
            1 => {
                let mut bytes = [0u8; 40];
                self.take(&mut bytes)?;
                let values = std::array::from_fn(|i| {
                    f64::from_le_bytes(bytes[i * 8..(i + 1) * 8].try_into().unwrap())
                });
                if values.iter().any(|value| !value.is_finite()) {
                    return Err(invalid("non-finite merge number"));
                }
                let tokens = Tokens::from_array(values);
                self.previous_tokens = Some(tokens);
                Ok(tokens)
            }
            2 if self.version == 2 => {
                let mut bytes = [0u8; 20];
                self.take(&mut bytes)?;
                let values = std::array::from_fn(|i| {
                    f64::from(u32::from_le_bytes(
                        bytes[i * 4..(i + 1) * 4].try_into().unwrap(),
                    ))
                });
                let tokens = Tokens::from_array(values);
                self.previous_tokens = Some(tokens);
                Ok(tokens)
            }
            _ => Err(invalid("invalid merge tokens marker")),
        }
    }

    #[inline]
    fn long(&mut self) -> Result<Option<Tokens>, UsageError> {
        match self.byte()? {
            0 => Ok(None),
            1 => Ok(Some(self.tokens()?)),
            _ => Err(invalid("invalid merge long-context marker")),
        }
    }

    #[inline]
    fn read_location_meta(&mut self) -> Result<[u32; 4], UsageError> {
        let index = self.integer()?;
        if index == 0 {
            let values = [
                self.text_index()?,
                self.text_index()?,
                self.text_index()?,
                self.text_index()?,
            ];
            if values[0] == 0 || values[1] == 0 {
                return Err(invalid("null required merge location text"));
            }
            self.locations.push(values);
            Ok(values)
        } else {
            self.locations
                .get(index as usize - 1)
                .copied()
                .ok_or_else(|| invalid("unknown merge location reference"))
        }
    }

    fn read_session_into(
        &mut self,
        sessions: &mut Vec<IndexedSession>,
        session_index: &mut HashMap<String, usize, FxBuildHasher>,
        v1_session_indexes: &mut Vec<Option<usize>>,
        loc_scratch: &mut Vec<IndexedLocation>,
    ) -> Result<(), UsageError> {
        if self.version == 2 {
            self.read_raw_sid()?;
            let mask = self.byte()?;
            if !self.has_session && mask != 0xfb && mask != 0xfe {
                return Err(invalid("missing previous merge session metadata"));
            }
            self.has_session = true;
            let same_ts = mask & 1 != 0;
            if mask & 2 != 0 {
                self.cur_first_ts = self.required_text_index()?;
            }
            if same_ts {
                self.cur_last_ts = self.cur_first_ts;
            } else if mask & 4 != 0 {
                self.cur_last_ts = self.required_text_index()?;
            }
            if mask & 8 != 0 {
                self.cur_model = self.text_index()?;
            }
            if mask & 16 != 0 {
                self.cur_last_cwd = self.text_index()?;
            }
            if mask & 32 != 0 {
                self.cur_last_git_branch = self.text_index()?;
            }
            if mask & 64 != 0 {
                self.cur_primary_worktree_id = self.text_index()?;
            }
            if mask & 128 != 0 {
                self.cur_primary_repo_id = self.text_index()?;
            }
        } else {
            let mask = self.byte()?;
            if !self.has_session && mask != 255 {
                return Err(invalid("missing previous merge session metadata"));
            }
            self.has_session = true;
            if mask & 1 != 0 {
                self.cur_session_text = self.required_text_index()?;
            }
            if mask & 2 != 0 {
                self.cur_first_ts = self.required_text_index()?;
            }
            if mask & 4 != 0 {
                self.cur_last_ts = self.required_text_index()?;
            }
            if mask & 8 != 0 {
                self.cur_model = self.text_index()?;
            }
            if mask & 16 != 0 {
                self.cur_last_cwd = self.text_index()?;
            }
            if mask & 32 != 0 {
                self.cur_last_git_branch = self.text_index()?;
            }
            if mask & 64 != 0 {
                self.cur_primary_worktree_id = self.text_index()?;
            }
            if mask & 128 != 0 {
                self.cur_primary_repo_id = self.text_index()?;
            }
        }

        let turn_count = self.count()?;
        add_count(0, turn_count)?;
        let tokens = self.tokens()?;
        let loc_count = self.integer()? as usize;
        if loc_count > MAX_INPUT_BYTES / 65 {
            return Err(invalid("merge location count exceeds input bound"));
        }
        loc_scratch.clear();
        for _ in 0..loc_count {
            let meta = self.read_location_meta()?;
            let (loc_turns, loc_tokens, loc_long) = if self.version == 2 {
                match self.byte()? {
                    0 => (turn_count, tokens, None),
                    1 => {
                        let c = self.count()?;
                        add_count(0, c)?;
                        let t = self.tokens()?;
                        let l = self.long()?;
                        (c, t, l)
                    }
                    _ => return Err(invalid("invalid merge location marker")),
                }
            } else {
                let c = self.count()?;
                add_count(0, c)?;
                let t = self.tokens()?;
                let l = self.long()?;
                (c, t, l)
            };
            loc_scratch.push(IndexedLocation {
                location_key: meta[0],
                project_label: meta[1],
                repo_id: meta[2],
                worktree_id: meta[3],
                turn_count: loc_turns,
                tokens: loc_tokens,
                long_context: loc_long,
            });
        }

        let existing_idx = if self.version == 2 {
            let sid = std::str::from_utf8(&self.sid_buf).unwrap();
            session_index.get(sid).copied()
        } else {
            v1_session_indexes.resize(self.texts.len() + 1, None);
            let known = v1_session_indexes[self.cur_session_text as usize];
            known.or_else(|| {
                let sid = &self.texts[self.cur_session_text as usize - 1];
                session_index.get(sid.as_str()).copied()
            })
        };

        let Some(index) = existing_idx else {
            let index = sessions.len();
            let sid_owned = if self.version == 2 {
                std::str::from_utf8(&self.sid_buf).unwrap().to_owned()
            } else {
                v1_session_indexes[self.cur_session_text as usize] = Some(index);
                self.texts[self.cur_session_text as usize - 1].clone()
            };
            session_index.insert(sid_owned.clone(), index);
            sessions.push(IndexedSession {
                session_id: sid_owned,
                first_ts: self.cur_first_ts,
                last_ts: self.cur_last_ts,
                model: self.cur_model,
                last_cwd: self.cur_last_cwd,
                last_git_branch: self.cur_last_git_branch,
                primary_worktree_id: self.cur_primary_worktree_id,
                primary_repo_id: self.cur_primary_repo_id,
                turn_count,
                tokens,
                locations: std::mem::take(loc_scratch),
            });
            return Ok(());
        };

        if self.version == 1 {
            v1_session_indexes[self.cur_session_text as usize] = Some(index);
        }

        let existing = &mut sessions[index];
        existing.tokens.add(tokens, 1.0)?;
        if existing.first_ts != self.cur_first_ts
            && earlier(
                &self.texts[self.cur_first_ts as usize - 1],
                &self.texts[existing.first_ts as usize - 1],
            )
        {
            existing.first_ts = self.cur_first_ts;
        }
        if existing.last_ts != self.cur_last_ts
            && earlier(
                &self.texts[existing.last_ts as usize - 1],
                &self.texts[self.cur_last_ts as usize - 1],
            )
        {
            existing.last_ts = self.cur_last_ts;
            existing.last_cwd = self.cur_last_cwd;
            existing.last_git_branch = self.cur_last_git_branch;
        }
        if self.cur_model != 0 {
            existing.model = self.cur_model;
        }
        existing.turn_count = add_count(existing.turn_count, turn_count)?;
        for loc in loc_scratch.drain(..) {
            if let Some(target) = existing.locations.iter_mut().find(|v| {
                v.location_key == loc.location_key
                    || self.texts[v.location_key as usize - 1]
                        == self.texts[loc.location_key as usize - 1]
            }) {
                target.turn_count = add_count(target.turn_count, loc.turn_count)?;
                target.tokens.add(loc.tokens, 1.0)?;
                add_long(&mut target.long_context, loc.long_context, 1.0)?;
            } else {
                existing.locations.push(loc);
            }
        }
        Ok(())
    }

    fn read_daily_into(
        &mut self,
        daily: &mut Vec<IndexedDaily>,
        daily_index: &mut HashMap<String, usize, FxBuildHasher>,
    ) -> Result<(), UsageError> {
        let day = self.required_text_index()?;
        let model = self.text_index()?;
        let project_key = self.required_text_index()?;
        let project_label = self.required_text_index()?;
        let repo_id = self.text_index()?;
        let worktree_id = self.text_index()?;
        let turn_count = self.count()?;
        let zero_cache_read_turn_count = self.count()?;
        let tokens = self.tokens()?;
        let long_context = self.long()?;

        let model_str = if model == 0 {
            None
        } else {
            Some(self.texts[model as usize - 1].as_str())
        };
        let key = daily_key(
            &self.texts[day as usize - 1],
            model_str,
            &self.texts[project_key as usize - 1],
        );
        if let Some(&index) = daily_index.get(&key) {
            let existing = &mut daily[index];
            existing.turn_count = add_count(existing.turn_count, turn_count)?;
            existing.zero_cache_read_turn_count =
                add_count(existing.zero_cache_read_turn_count, zero_cache_read_turn_count)?;
            existing.tokens.add(tokens, 1.0)?;
            add_long(&mut existing.long_context, long_context, 1.0)?;
        } else {
            add_count(0, turn_count)?;
            add_count(0, zero_cache_read_turn_count)?;
            daily_index.insert(key, daily.len());
            daily.push(IndexedDaily {
                day,
                model,
                project_key,
                project_label,
                repo_id,
                worktree_id,
                turn_count,
                zero_cache_read_turn_count,
                tokens,
                long_context,
            });
        }
        Ok(())
    }
}

pub(crate) fn merge_input(reader: impl BufRead) -> Result<IndexedMergeRollups, UsageError> {
    let mut input = Input {
        reader,
        version: 1,
        bytes: 0,
        texts: Vec::with_capacity(64),
        previous_tokens: None,
        has_session: false,
        locations: Vec::with_capacity(16),
        cur_session_text: 0,
        cur_first_ts: 0,
        cur_last_ts: 0,
        cur_model: 0,
        cur_last_cwd: 0,
        cur_last_git_branch: 0,
        cur_primary_worktree_id: 0,
        cur_primary_repo_id: 0,
        sid_buf: Vec::with_capacity(64),
    };
    let mut header = [0; 4];
    input.take(&mut header)?;
    input.version = match &header {
        b"TCM\x01" => 1,
        b"TCM\x02" => 2,
        _ => return Err(invalid("unsupported Claude merge protocol")),
    };
    let mut sessions = Vec::new();
    let mut daily = Vec::new();
    let mut session_index: HashMap<String, usize, FxBuildHasher> =
        HashMap::with_hasher(FxBuildHasher);
    let mut daily_index: HashMap<String, usize, FxBuildHasher> =
        HashMap::with_hasher(FxBuildHasher);
    let mut v1_session_indexes = Vec::new();
    let mut loc_scratch = Vec::with_capacity(4);
    loop {
        let avail = input.reader.fill_buf()?;
        if avail.is_empty() {
            return Err(invalid("truncated merge input"));
        }
        let kind = avail[0];
        input.reader.consume(1);
        input.account(1)?;
        match kind {
            0 => {
                if !input.reader.fill_buf()?.is_empty() {
                    return Err(invalid("data after merge terminator"));
                }
                return Ok(IndexedMergeRollups {
                    texts: input.texts,
                    sessions,
                    daily,
                });
            }
            1 => input.read_session_into(
                &mut sessions,
                &mut session_index,
                &mut v1_session_indexes,
                &mut loc_scratch,
            )?,
            2 => input.read_daily_into(&mut daily, &mut daily_index)?,
            _ => return Err(invalid("unknown Claude merge record")),
        }
    }
}
