use serde::{Deserialize, Serialize};
use std::io::{BufRead, Write};

pub const DEFAULT_FALLBACK_WIDTH: f64 = 1200.0;
pub const DEFAULT_FALLBACK_HEIGHT: f64 = 800.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayWorkArea {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowSize {
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedWindowBoundsDecision {
    pub valid: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bounds: Option<WindowRect>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedWindowBounds {
    pub bounds: WindowRect,
    pub used_saved_bounds: bool,
    pub clamped: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub discarded_reason: Option<String>,
}

fn is_finite_rect(rect: &WindowRect) -> bool {
    rect.x.is_finite()
        && rect.y.is_finite()
        && rect.width.is_finite()
        && rect.height.is_finite()
}

fn is_finite_work_area(wa: &DisplayWorkArea) -> bool {
    wa.x.is_finite()
        && wa.y.is_finite()
        && wa.width.is_finite()
        && wa.height.is_finite()
        && wa.width > 0.0
        && wa.height > 0.0
}

/// Require meaningful work-area overlap on a current display so removed monitors,
/// dock coverage or one-pixel slivers cannot strand the titlebar.
pub fn rect_has_visible_area_on_any_display(
    rect: &WindowRect,
    min_visible_width: f64,
    min_visible_height: f64,
    displays: &[DisplayWorkArea],
) -> bool {
    if !is_finite_rect(rect)
        || rect.width <= 0.0
        || rect.height <= 0.0
        || !min_visible_width.is_finite()
        || !min_visible_height.is_finite()
    {
        return false;
    }

    displays.iter().any(|wa| {
        if !is_finite_work_area(wa) {
            return false;
        }
        let overlap_x =
            0.0_f64.max((rect.x + rect.width).min(wa.x + wa.width) - rect.x.max(wa.x));
        let overlap_y =
            0.0_f64.max((rect.y + rect.height).min(wa.y + wa.height) - rect.y.max(wa.y));
        overlap_x >= min_visible_width && overlap_y >= min_visible_height
    })
}

fn overlap_area(rect: &WindowRect, wa: &DisplayWorkArea) -> f64 {
    if !is_finite_work_area(wa) {
        return 0.0;
    }
    let ox = 0.0_f64.max((rect.x + rect.width).min(wa.x + wa.width) - rect.x.max(wa.x));
    let oy = 0.0_f64.max((rect.y + rect.height).min(wa.y + wa.height) - rect.y.max(wa.y));
    ox * oy
}

/// Clamp a window rectangle into the best-matching display work area while
/// respecting minimum dimensions.
pub fn clamp_rect_to_display(
    rect: &WindowRect,
    min_width: f64,
    min_height: f64,
    displays: &[DisplayWorkArea],
) -> (WindowRect, bool) {
    let valid_displays: Vec<&DisplayWorkArea> =
        displays.iter().filter(|d| is_finite_work_area(d)).collect();
    if valid_displays.is_empty() {
        let width = rect.width.max(min_width);
        let height = rect.height.max(min_height);
        let clamped = width != rect.width || height != rect.height;
        return (
            WindowRect {
                x: rect.x,
                y: rect.y,
                width,
                height,
            },
            clamped,
        );
    }

    let target = valid_displays
        .iter()
        .copied()
        .max_by(|a, b| {
            overlap_area(rect, a)
                .partial_cmp(&overlap_area(rect, b))
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .unwrap_or(valid_displays[0]);

    let max_w = target.width.max(min_width);
    let max_h = target.height.max(min_height);
    let width = rect.width.clamp(min_width, max_w);
    let height = rect.height.clamp(min_height, max_h);
    let max_x = (target.x + target.width - width).max(target.x);
    let max_y = (target.y + target.height - height).max(target.y);
    let x = rect.x.clamp(target.x, max_x);
    let y = rect.y.clamp(target.y, max_y);

    let clamped = x != rect.x || y != rect.y || width != rect.width || height != rect.height;
    (
        WindowRect {
            x,
            y,
            width,
            height,
        },
        clamped,
    )
}

/// Validate bounds captured during resize/move before persisting them to disk.
/// Mirrors `main-window-state-lifecycle.ts`: near-minimum bounds (`<= minWidth` or
/// `<= minHeight`) are rejected to prevent teardown shrink races from poisoning state.
pub fn validate_persisted_window_bounds(
    bounds: &WindowRect,
    min_width: f64,
    min_height: f64,
    strict_above_min: bool,
) -> PersistedWindowBoundsDecision {
    if !is_finite_rect(bounds) {
        return PersistedWindowBoundsDecision {
            valid: false,
            reason: Some("non_finite_bounds".to_string()),
            bounds: None,
        };
    }
    let too_small = if strict_above_min {
        bounds.width <= min_width || bounds.height <= min_height
    } else {
        bounds.width < min_width || bounds.height < min_height
    };
    if too_small {
        return PersistedWindowBoundsDecision {
            valid: false,
            reason: Some("near_minimum_bounds".to_string()),
            bounds: None,
        };
    }
    PersistedWindowBoundsDecision {
        valid: true,
        reason: None,
        bounds: Some(*bounds),
    }
}

pub struct ResolveWindowBoundsInput<'a> {
    pub saved_bounds: Option<&'a WindowRect>,
    pub displays: &'a [DisplayWorkArea],
    pub primary_work_area: Option<&'a DisplayWorkArea>,
    pub min_width: f64,
    pub min_height: f64,
    pub strict_above_min: bool,
    pub default_size: Option<WindowSize>,
    pub clamp_to_display: bool,
}

/// Resolve startup window bounds from persisted bounds, primary display work area,
/// and multi-display visibility checks.
pub fn resolve_window_bounds(input: ResolveWindowBoundsInput<'_>) -> ResolvedWindowBounds {
    let ResolveWindowBoundsInput {
        saved_bounds,
        displays,
        primary_work_area,
        min_width,
        min_height,
        strict_above_min,
        default_size,
        clamp_to_display,
    } = input;
    let mut discarded_reason: Option<String> = None;

    if let Some(saved) = saved_bounds {
        let persisted_check =
            validate_persisted_window_bounds(saved, min_width, min_height, strict_above_min);
        if !persisted_check.valid {
            discarded_reason = persisted_check.reason;
        } else if !rect_has_visible_area_on_any_display(
            saved,
            min_width / 2.0,
            min_height / 2.0,
            displays,
        ) {
            discarded_reason = Some("off_screen_or_insufficient_visible_area".to_string());
        } else if clamp_to_display {
            let (clamped_rect, clamped) = clamp_rect_to_display(saved, min_width, min_height, displays);
            return ResolvedWindowBounds {
                bounds: clamped_rect,
                used_saved_bounds: true,
                clamped,
                discarded_reason: None,
            };
        } else {
            return ResolvedWindowBounds {
                bounds: *saved,
                used_saved_bounds: true,
                clamped: false,
                discarded_reason: None,
            };
        }
    }

    let fallback_area = primary_work_area
        .filter(|wa| is_finite_work_area(wa))
        .or_else(|| displays.iter().find(|wa| is_finite_work_area(wa)));

    let (x, y, width, height) = if let Some(size) = default_size {
        let w = if size.width.is_finite() && size.width > 0.0 {
            size.width.max(min_width)
        } else {
            DEFAULT_FALLBACK_WIDTH.max(min_width)
        };
        let h = if size.height.is_finite() && size.height > 0.0 {
            size.height.max(min_height)
        } else {
            DEFAULT_FALLBACK_HEIGHT.max(min_height)
        };
        if let Some(wa) = fallback_area {
            let cw = w.min(wa.width.max(min_width));
            let ch = h.min(wa.height.max(min_height));
            let cx = wa.x + ((wa.width - cw) / 2.0).max(0.0);
            let cy = wa.y + ((wa.height - ch) / 2.0).max(0.0);
            (cx, cy, cw, ch)
        } else {
            (0.0, 0.0, w, h)
        }
    } else if let Some(wa) = fallback_area {
        (
            wa.x,
            wa.y,
            wa.width.max(min_width),
            wa.height.max(min_height),
        )
    } else {
        (
            0.0,
            0.0,
            DEFAULT_FALLBACK_WIDTH.max(min_width),
            DEFAULT_FALLBACK_HEIGHT.max(min_height),
        )
    };

    ResolvedWindowBounds {
        bounds: WindowRect {
            x,
            y,
            width,
            height,
        },
        used_saved_bounds: false,
        clamped: false,
        discarded_reason,
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum WindowBoundsRequest {
    HasVisibleArea {
        rect: WindowRect,
        #[serde(rename = "minVisibleWidth")]
        min_visible_width: f64,
        #[serde(rename = "minVisibleHeight")]
        min_visible_height: f64,
        displays: Vec<DisplayWorkArea>,
    },
    ClampRect {
        rect: WindowRect,
        #[serde(rename = "minWidth")]
        min_width: f64,
        #[serde(rename = "minHeight")]
        min_height: f64,
        displays: Vec<DisplayWorkArea>,
    },
    ValidatePersisted {
        bounds: WindowRect,
        #[serde(rename = "minWidth")]
        min_width: f64,
        #[serde(rename = "minHeight")]
        min_height: f64,
        #[serde(rename = "strictAboveMin", default = "default_true")]
        strict_above_min: bool,
    },
    ResolveBounds {
        #[serde(rename = "savedBounds")]
        saved_bounds: Option<WindowRect>,
        displays: Vec<DisplayWorkArea>,
        #[serde(rename = "primaryWorkArea")]
        primary_work_area: Option<DisplayWorkArea>,
        #[serde(rename = "minWidth")]
        min_width: f64,
        #[serde(rename = "minHeight")]
        min_height: f64,
        #[serde(rename = "strictAboveMin", default = "default_true")]
        strict_above_min: bool,
        #[serde(rename = "defaultSize")]
        default_size: Option<WindowSize>,
        #[serde(rename = "clampToDisplay", default)]
        clamp_to_display: bool,
    },
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowBoundsResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub visible: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clamped_rect: Option<WindowRect>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clamped: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub persisted: Option<PersistedWindowBoundsDecision>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolved: Option<ResolvedWindowBounds>,
}

pub fn handle_window_bounds_request(req: WindowBoundsRequest) -> WindowBoundsResponse {
    match req {
        WindowBoundsRequest::HasVisibleArea {
            rect,
            min_visible_width,
            min_visible_height,
            displays,
        } => WindowBoundsResponse {
            ok: true,
            error: None,
            visible: Some(rect_has_visible_area_on_any_display(
                &rect,
                min_visible_width,
                min_visible_height,
                &displays,
            )),
            clamped_rect: None,
            clamped: None,
            persisted: None,
            resolved: None,
        },
        WindowBoundsRequest::ClampRect {
            rect,
            min_width,
            min_height,
            displays,
        } => {
            let (clamped_rect, clamped) =
                clamp_rect_to_display(&rect, min_width, min_height, &displays);
            WindowBoundsResponse {
                ok: true,
                error: None,
                visible: None,
                clamped_rect: Some(clamped_rect),
                clamped: Some(clamped),
                persisted: None,
                resolved: None,
            }
        }
        WindowBoundsRequest::ValidatePersisted {
            bounds,
            min_width,
            min_height,
            strict_above_min,
        } => WindowBoundsResponse {
            ok: true,
            error: None,
            visible: None,
            clamped_rect: None,
            clamped: None,
            persisted: Some(validate_persisted_window_bounds(
                &bounds,
                min_width,
                min_height,
                strict_above_min,
            )),
            resolved: None,
        },
        WindowBoundsRequest::ResolveBounds {
            saved_bounds,
            displays,
            primary_work_area,
            min_width,
            min_height,
            strict_above_min,
            default_size,
            clamp_to_display,
        } => WindowBoundsResponse {
            ok: true,
            error: None,
            visible: None,
            clamped_rect: None,
            clamped: None,
            persisted: None,
            resolved: Some(resolve_window_bounds(ResolveWindowBoundsInput {
                saved_bounds: saved_bounds.as_ref(),
                displays: &displays,
                primary_work_area: primary_work_area.as_ref(),
                min_width,
                min_height,
                strict_above_min,
                default_size,
                clamp_to_display,
            })),
        },
    }
}

pub fn serve_window_bounds<R: BufRead, W: Write>(
    mut reader: R,
    mut writer: W,
) -> std::io::Result<()> {
    let mut line = String::new();
    loop {
        line.clear();
        let n = reader.read_line(&mut line)?;
        if n == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<WindowBoundsRequest>(trimmed) {
            Ok(req) => handle_window_bounds_request(req),
            Err(err) => WindowBoundsResponse {
                ok: false,
                error: Some(format!("Invalid window bounds request: {err}")),
                visible: None,
                clamped_rect: None,
                clamped: None,
                persisted: None,
                resolved: None,
            },
        };
        serde_json::to_writer(&mut writer, &response)?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn primary_display() -> DisplayWorkArea {
        DisplayWorkArea {
            x: 0.0,
            y: 25.0,
            width: 1920.0,
            height: 1055.0,
        }
    }

    fn secondary_display() -> DisplayWorkArea {
        DisplayWorkArea {
            x: 1920.0,
            y: 0.0,
            width: 2560.0,
            height: 1440.0,
        }
    }

    #[test]
    fn visible_area_rejects_one_pixel_sliver_and_offscreen_monitors() {
        let displays = vec![primary_display()];
        let sliver = WindowRect {
            x: 1919.0,
            y: 100.0,
            width: 800.0,
            height: 600.0,
        };
        assert!(!rect_has_visible_area_on_any_display(
            &sliver, 200.0, 150.0, &displays
        ));

        let disconnected_monitor = WindowRect {
            x: 2100.0,
            y: 100.0,
            width: 1000.0,
            height: 700.0,
        };
        assert!(!rect_has_visible_area_on_any_display(
            &disconnected_monitor,
            200.0,
            150.0,
            &displays
        ));
        assert!(rect_has_visible_area_on_any_display(
            &disconnected_monitor,
            200.0,
            150.0,
            &[primary_display(), secondary_display()]
        ));
    }

    #[test]
    fn clamp_rect_fits_oversized_window_inside_nearest_display() {
        let displays = vec![primary_display()];
        let oversized = WindowRect {
            x: -300.0,
            y: 0.0,
            width: 2400.0,
            height: 1200.0,
        };
        let (clamped, did_clamp) = clamp_rect_to_display(&oversized, 400.0, 300.0, &displays);
        assert!(did_clamp);
        assert_eq!(
            clamped,
            WindowRect {
                x: 0.0,
                y: 25.0,
                width: 1920.0,
                height: 1055.0,
            }
        );
    }

    #[test]
    fn persisted_bounds_reject_near_minimum_teardown_shrink() {
        let near_min = WindowRect {
            x: 100.0,
            y: 100.0,
            width: 400.0,
            height: 600.0,
        };
        let decision = validate_persisted_window_bounds(&near_min, 400.0, 300.0, true);
        assert!(!decision.valid);
        assert_eq!(decision.reason.as_deref(), Some("near_minimum_bounds"));

        let valid = WindowRect {
            x: 100.0,
            y: 100.0,
            width: 1024.0,
            height: 768.0,
        };
        assert!(validate_persisted_window_bounds(&valid, 400.0, 300.0, true).valid);
    }

    #[test]
    fn resolve_bounds_falls_back_to_primary_or_default_when_saved_invalid() {
        let displays = vec![primary_display()];
        let resolved = resolve_window_bounds(ResolveWindowBoundsInput {
            saved_bounds: Some(&WindowRect {
                x: 5000.0,
                y: 100.0,
                width: 1000.0,
                height: 700.0,
            }),
            displays: &displays,
            primary_work_area: Some(&primary_display()),
            min_width: 400.0,
            min_height: 300.0,
            strict_above_min: true,
            default_size: None,
            clamp_to_display: false,
        });
        assert!(!resolved.used_saved_bounds);
        assert_eq!(
            resolved.discarded_reason.as_deref(),
            Some("off_screen_or_insufficient_visible_area")
        );
        assert_eq!(resolved.bounds.width, 1920.0);
        assert_eq!(resolved.bounds.height, 1055.0);

        let no_displays = resolve_window_bounds(ResolveWindowBoundsInput {
            saved_bounds: None,
            displays: &[],
            primary_work_area: None,
            min_width: 400.0,
            min_height: 300.0,
            strict_above_min: true,
            default_size: None,
            clamp_to_display: false,
        });
        assert_eq!(no_displays.bounds.width, DEFAULT_FALLBACK_WIDTH);
        assert_eq!(no_displays.bounds.height, DEFAULT_FALLBACK_HEIGHT);
    }
}
