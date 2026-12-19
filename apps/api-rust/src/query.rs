use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PersonType {
    Member,
    GospelFriend,
}

impl PersonType {
    pub(crate) fn as_str(self) -> &'static str {
        match self { Self::Member => "member", Self::GospelFriend => "gospel_friend" }
    }
}

/// Internal DTO, after the existing Fastify edge has validated/coerced query strings.
/// This is not a replacement parser for HTTP unknown keys, duplicates or null coercion.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContactListQuery {
    pub q: Option<String>,
    pub group: Option<Uuid>,
    #[serde(rename = "type")]
    pub person_type: Option<PersonType>,
    pub page: Option<f64>,
    pub page_size: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum QueryError {
    SearchTooLong,
    InvalidPage,
    InvalidPageSize,
    OffsetOutOfRange,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PageWindow {
    pub page: i64,
    pub page_size: i64,
    pub offset: i64,
}

impl ContactListQuery {
    /// router.ts:38-48. No page upper bound is invented; PostgreSQL bigint overflow is explicit.
    pub fn validate(&self) -> Result<PageWindow, QueryError> {
        if self.q.as_ref().is_some_and(|q| q.chars().count() > 160) {
            return Err(QueryError::SearchTooLong);
        }
        if self.page.is_some_and(|p| !p.is_finite() || p.fract() != 0.0 || p < 1.0) {
            return Err(QueryError::InvalidPage);
        }
        if self.page_size.is_some_and(|p| !p.is_finite() || p.fract() != 0.0 || !(1.0..=100.0).contains(&p)) {
            return Err(QueryError::InvalidPageSize);
        }
        self.service_window()
    }

    /// service.ts:123-128: truncate/clamp even for direct callers bypassing the public schema.
    /// Repository entry uses validate(), so invalid public bounds are never silently accepted.
    pub fn service_window(&self) -> Result<PageWindow, QueryError> {
        let page = self.page.unwrap_or(1.0);
        let size = self.page_size.unwrap_or(20.0);
        if !page.is_finite() { return Err(QueryError::InvalidPage); }
        if !size.is_finite() { return Err(QueryError::InvalidPageSize); }
        let page = page.trunc().max(1.0);
        if page >= 9_223_372_036_854_775_808.0 { return Err(QueryError::OffsetOutOfRange); }
        let page = page as i64;
        let page_size = size.trunc().clamp(1.0, 100.0) as i64;
        let offset = (page - 1).checked_mul(page_size).ok_or(QueryError::OffsetOutOfRange)?;
        Ok(PageWindow { page, page_size, offset })
    }

    pub fn search_pattern(&self) -> Option<String> {
        let value = js_trim(self.q.as_deref()?);
        if value.is_empty() { return None; }
        Some(format!("%{}%", escape_like(&value.to_lowercase())))
    }
}

/// ECMAScript WhiteSpace + LineTerminator, unlike Rust trim (notably FEFF and 0085).
pub(crate) fn js_trim(value: &str) -> &str {
    value.trim_matches(|c| matches!(c,
        '\u{0009}'..='\u{000d}' | '\u{0020}' | '\u{00a0}' | '\u{1680}' |
        '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' |
        '\u{205f}' | '\u{3000}' | '\u{feff}'))
}

/// service.ts:84-86. Backslash must be escaped before percent/underscore.
pub fn escape_like(value: &str) -> String {
    value.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pagination {
    pub page: i64,
    pub page_size: i64,
    pub total: u64,
    pub total_pages: u64,
}

impl PageWindow {
    pub fn pagination(&self, total: u64) -> Pagination {
        Pagination {
            page: self.page,
            page_size: self.page_size,
            total,
            total_pages: total.div_ceil(self.page_size as u64),
        }
    }
}
