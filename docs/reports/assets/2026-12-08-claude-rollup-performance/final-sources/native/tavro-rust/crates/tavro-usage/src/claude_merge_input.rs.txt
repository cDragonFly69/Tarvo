use crate::{UsageError, claude_projection_rows::*, claude_rollups::Rollups};
use std::{borrow::Cow, io::Read};

const MAX_INPUT_BYTES: usize = 256 * 1024 * 1024;
const MAX_TEXT_BYTES: usize = 8 * 1024 * 1024;
const NEW_TEXT: u32 = u32::MAX;

struct Input<R> {
    reader: R,
    bytes: usize,
    texts: Vec<String>,
    previous_tokens: Option<Tokens>,
    has_session: bool,
    locations: Vec<[u32; 4]>,
    session_text: usize,
}

impl<R: Read> Input<R> {
    fn take(&mut self, output: &mut [u8]) -> Result<(), UsageError> {
        self.bytes = self.bytes.saturating_add(output.len());
        if self.bytes > MAX_INPUT_BYTES {
            return Err(invalid("merge input exceeds 256 MiB"));
        }
        self.reader.read_exact(output)?;
        Ok(())
    }

    fn byte(&mut self) -> Result<u8, UsageError> {
        let mut bytes = [0];
        self.take(&mut bytes)?;
        Ok(bytes[0])
    }

    fn integer(&mut self) -> Result<u32, UsageError> {
        let mut value = 0u32;
        for shift in (0..=28).step_by(7) {
            let byte = self.byte()?;
            if shift == 28 && byte > 15 {
                return Err(invalid("merge integer overflow"));
            }
            value |= u32::from(byte & 127) << shift;
            if byte & 128 == 0 {
                return Ok(value);
            }
        }
        Err(invalid("merge integer overflow"))
    }

    fn number(&mut self) -> Result<f64, UsageError> {
        let mut bytes = [0; 8];
        self.take(&mut bytes)?;
        let value = f64::from_le_bytes(bytes);
        if !value.is_finite() {
            return Err(invalid("non-finite merge number"));
        }
        Ok(value)
    }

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
            let value = String::from_utf8(bytes).map_err(|_| invalid("merge text is not UTF-8"))?;
            self.texts.push(value);
            return Ok(self.texts.len() as u32);
        }
        if index as usize > self.texts.len() {
            return Err(invalid("unknown merge text reference"));
        }
        Ok(index)
    }

    fn text_into(&mut self, output: &mut Option<String>) -> Result<(), UsageError> {
        let index = self.text_index()?;
        if index == 0 {
            *output = None;
        } else {
            output
                .get_or_insert_with(String::new)
                .clone_from(&self.texts[index as usize - 1]);
        }
        Ok(())
    }

    fn required_into(&mut self, output: &mut String) -> Result<(), UsageError> {
        let index = self.text_index()?;
        if index == 0 {
            return Err(invalid("null required merge text"));
        }
        output.clone_from(&self.texts[index as usize - 1]);
        Ok(())
    }

    fn text(&mut self) -> Result<Option<String>, UsageError> {
        let mut output = None;
        self.text_into(&mut output)?;
        Ok(output)
    }

    fn required(&mut self) -> Result<String, UsageError> {
        self.text()?
            .ok_or_else(|| invalid("null required merge text"))
    }

    fn tokens(&mut self) -> Result<Tokens, UsageError> {
        match self.byte()? {
            0 => {
                return self
                    .previous_tokens
                    .ok_or_else(|| invalid("missing previous merge tokens"));
            }
            1 => {}
            _ => return Err(invalid("invalid merge tokens marker")),
        }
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

    fn long(&mut self) -> Result<Option<Tokens>, UsageError> {
        match self.byte()? {
            0 => Ok(None),
            1 => Ok(Some(self.tokens()?)),
            _ => Err(invalid("invalid merge long-context marker")),
        }
    }

    fn location(&mut self, row: &mut Location) -> Result<(), UsageError> {
        let index = self.integer()?;
        let metadata = if index == 0 {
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
            values
        } else {
            *self
                .locations
                .get(index as usize - 1)
                .ok_or_else(|| invalid("unknown merge location reference"))?
        };
        row.location_key
            .clone_from(&self.texts[metadata[0] as usize - 1]);
        row.project_label
            .clone_from(&self.texts[metadata[1] as usize - 1]);
        for (target, index) in [
            (&mut row.repo_id, metadata[2]),
            (&mut row.worktree_id, metadata[3]),
        ] {
            if index == 0 {
                *target = None;
            } else {
                target
                    .get_or_insert_with(String::new)
                    .clone_from(&self.texts[index as usize - 1]);
            }
        }
        row.turn_count = self.count()?;
        row.tokens = self.tokens()?;
        row.long_context = self.long()?;
        Ok(())
    }

    fn session(&mut self, row: &mut Session) -> Result<(), UsageError> {
        let mask = self.byte()?;
        if !self.has_session && mask != 255 {
            return Err(invalid("missing previous merge session metadata"));
        }
        self.has_session = true;
        if mask & 1 != 0 {
            self.session_text = self.text_index()? as usize;
            if self.session_text == 0 {
                return Err(invalid("null required merge text"));
            }
            row.session_id
                .clone_from(&self.texts[self.session_text - 1]);
        }
        for (index, text) in [&mut row.first_timestamp, &mut row.last_timestamp]
            .into_iter()
            .enumerate()
        {
            if mask & (1 << (index + 1)) != 0 {
                self.required_into(text)?;
            }
        }
        for (index, text) in [
            &mut row.model,
            &mut row.last_cwd,
            &mut row.last_git_branch,
            &mut row.primary_worktree_id,
            &mut row.primary_repo_id,
        ]
        .into_iter()
        .enumerate()
        {
            if mask & (1 << (index + 3)) != 0 {
                self.text_into(text)?;
            }
        }
        row.turn_count = self.count()?;
        let tokens = self.tokens()?;
        row.total_input_tokens = tokens.input_tokens;
        row.total_output_tokens = tokens.output_tokens;
        row.total_cache_read_tokens = tokens.cache_read_tokens;
        row.total_cache_write_tokens = tokens.cache_write_tokens;
        row.total_cache_write_1h_tokens = tokens.cache_write_1h_tokens;
        let count = self.integer()?;
        if count as usize > MAX_INPUT_BYTES / 65 {
            return Err(invalid("merge location count exceeds input bound"));
        }
        for index in 0..count as usize {
            if index == row.location_breakdown.len() {
                row.location_breakdown.push(Location::default());
            }
            self.location(&mut row.location_breakdown[index])?;
        }
        row.location_breakdown.truncate(count as usize);
        Ok(())
    }

    fn daily(&mut self) -> Result<Daily, UsageError> {
        Ok(Daily {
            day: self.required()?,
            model: self.text()?,
            project_key: self.required()?,
            project_label: self.required()?,
            repo_id: self.text()?,
            worktree_id: self.text()?,
            turn_count: self.count()?,
            zero_cache_read_turn_count: self.count()?,
            tokens: self.tokens()?,
            long_context: self.long()?,
        })
    }
}

pub(crate) fn merge_input(reader: impl Read) -> Result<Rollups, UsageError> {
    let mut input = Input {
        reader,
        bytes: 0,
        texts: Vec::new(),
        previous_tokens: None,
        has_session: false,
        locations: Vec::new(),
        session_text: 0,
    };
    let mut header = [0; 4];
    input.take(&mut header)?;
    if header != *b"TCM\x01" {
        return Err(invalid("unsupported Claude merge protocol"));
    }
    let mut totals = Rollups::default();
    let mut session = Session::default();
    let mut session_indexes = Vec::new();
    loop {
        let mut kind = [0];
        if input.reader.read(&mut kind)? == 0 {
            return Err(invalid("truncated merge input"));
        }
        input.bytes += 1;
        if input.bytes > MAX_INPUT_BYTES {
            return Err(invalid("merge input exceeds 256 MiB"));
        }
        match kind[0] {
            0 => {
                if input.reader.read(&mut kind)? != 0 {
                    return Err(invalid("data after merge terminator"));
                }
                return Ok(totals);
            }
            1 => {
                input.session(&mut session)?;
                session_indexes.resize(input.texts.len() + 1, None);
                let entry = &mut session_indexes[input.session_text];
                *entry = Some(totals.merge_session_row(Cow::Borrowed(&session), *entry)?);
            }
            2 => totals.merge_day(input.daily()?)?,
            _ => return Err(invalid("unknown Claude merge record")),
        }
    }
}
