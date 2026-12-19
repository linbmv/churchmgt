use chrono::{NaiveDate, Utc};
use sqlx::{postgres::PgRow, PgPool, Postgres, QueryBuilder, Row};
use uuid::Uuid;

use crate::access::{validate_actor, AccessError, ContactActor, RowScope, ValidActor};
use crate::contacts::{project_selected, ContactListResponse, PersonRow};
use crate::query::{ContactListQuery, PageWindow, PersonType, QueryError};

#[derive(Debug)]
pub enum RepositoryError {
    Access(AccessError),
    Query(QueryError),
    InvalidAppRole,
    Database(sqlx::Error),
    InvalidStoredValue(&'static str),
    ContextEncoding(serde_json::Error),
}

impl std::fmt::Display for RepositoryError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        // Do not expose SQLx messages or bound private values to a future public response.
        f.write_str(match self {
            Self::Access(_) => "invalid contacts actor",
            Self::Query(_) => "invalid contacts query",
            Self::InvalidAppRole => "invalid database application role",
            Self::Database(_) => "contacts database operation failed",
            Self::InvalidStoredValue(_) => "invalid stored contacts value",
            Self::ContextEncoding(_) => "actor context encoding failed",
        })
    }
}
impl std::error::Error for RepositoryError {}
impl From<sqlx::Error> for RepositoryError {
    fn from(value: sqlx::Error) -> Self { Self::Database(value) }
}

/// Server-owned configuration only. Never derive this value from an actor/request.
#[derive(Clone)]
pub struct AppRole(String);
impl Default for AppRole {
    fn default() -> Self { Self("pacams_app".into()) }
}
impl AppRole {
    pub fn new(name: &str) -> Result<Self, RepositoryError> {
        // db/client.ts:38-44. Role is passed as data to set_config, never interpolated SQL.
        let mut chars = name.chars();
        if !chars.next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
            || !chars.all(|c| c.is_ascii_alphanumeric() || c == '_') {
            return Err(RepositoryError::InvalidAppRole);
        }
        Ok(Self(name.into()))
    }
}

pub(crate) const BEGIN_SQL: &str = "BEGIN READ ONLY";
// set_config('role', ..., true) is the parameterized equivalent of SET LOCAL ROLE.
pub(crate) const ROLE_SQL: &str = "SELECT set_config('role', $1, true)";
pub(crate) const CONTEXT_SQL: &str = "SELECT
    set_config('app.user_id', $1, true),
    set_config('app.person_id', $2, true),
    set_config('app.roles', $3, true),
    set_config('app.assignments', $4, true),
    set_config('app.auth_flow', 'false', true)";
pub(crate) const PHONES_SQL: &str = "SELECT person_id, phone FROM public.person_phones
    WHERE person_id = ANY($1::uuid[]) ORDER BY is_primary DESC, id ASC";
pub(crate) const GROUPS_SQL: &str = "SELECT gm.person_id, gm.group_id
    FROM public.group_memberships gm INNER JOIN public.groups g ON g.id = gm.group_id
    WHERE gm.person_id = ANY($1::uuid[]) AND g.status = 'active'
      AND gm.valid_from <= $2 AND (gm.valid_to IS NULL OR gm.valid_to >= $2)
    ORDER BY gm.group_id ASC";

pub(crate) struct ListPlan<'a> {
    pub actor: ValidActor<'a>,
    pub window: PageWindow,
    pub pattern: Option<String>,
    pub group: Option<Uuid>,
    pub person_type: Option<PersonType>,
    pub day: NaiveDate,
}

impl<'a> ListPlan<'a> {
    pub fn prepare(actor: Option<&'a ContactActor>, query: &ContactListQuery, day: NaiveDate)
        -> Result<Self, RepositoryError> {
        // Both checks happen before pool acquisition or BEGIN, even for an empty list.
        let actor = validate_actor(actor).map_err(RepositoryError::Access)?;
        let window = query.validate().map_err(RepositoryError::Query)?;
        Ok(Self { actor, window, pattern: query.search_pattern(), group: query.group,
            person_type: query.person_type, day })
    }

    pub fn query(&self, count: bool) -> QueryBuilder<'_, Postgres> {
        let mut sql = QueryBuilder::new(if count {
            "SELECT count(*)::bigint AS total FROM public.people p"
        } else {
            "SELECT p.id, p.display_name, p.person_type FROM public.people p"
        });
        sql.push(" WHERE p.archived_at IS NULL AND p.status = 'active'");
        if let Some(pattern) = &self.pattern {
            sql.push(" AND (p.display_name ILIKE ").push_bind(pattern)
                .push(" OR p.pinyin_full ILIKE ").push_bind(pattern)
                .push(" OR p.pinyin_initials ILIKE ").push_bind(pattern).push(")");
        }
        if let Some(person_type) = self.person_type {
            sql.push(" AND p.person_type = ").push_bind(person_type.as_str());
        }
        if let Some(group) = self.group { membership_filter(&mut sql, vec![group], self.day); }
        match &self.actor.scope {
            RowScope::Administrator => {},
            RowScope::Leader(groups) => membership_filter(&mut sql, groups.clone(), self.day),
            RowScope::SelfOnly(id) => { sql.push(" AND p.id = ").push_bind(*id); },
        }
        if !count {
            sql.push(" ORDER BY p.pinyin_full ASC, p.display_name ASC, p.id ASC LIMIT ")
                .push_bind(self.window.page_size).push(" OFFSET ").push_bind(self.window.offset);
        }
        sql
    }
}

fn membership_filter(sql: &mut QueryBuilder<'_, Postgres>, groups: Vec<Uuid>, day: NaiveDate) {
    if groups.is_empty() {
        sql.push(" AND false");
        return;
    }
    // Deliberately no groups.status predicate: service.ts:71-81 eligibility discrepancy.
    sql.push(" AND EXISTS (SELECT 1 FROM public.group_memberships gm WHERE gm.person_id = p.id AND gm.group_id = ANY(")
        .push_bind(groups).push("::uuid[]) AND gm.valid_from <= ").push_bind(day)
        .push(" AND (gm.valid_to IS NULL OR gm.valid_to >= ").push_bind(day).push("))");
}

/// A caller must provision the existing non-bypass-RLS app role and authenticated actor.
/// This constructor does not open connections; no environment variables/credentials are read.
pub struct ContactsRepository {
    pool: PgPool,
    role: AppRole,
}
impl ContactsRepository {
    pub fn new(pool: PgPool, role: AppRole) -> Self { Self { pool, role } }

    pub async fn list(&self, actor: Option<&ContactActor>, query: &ContactListQuery)
        -> Result<ContactListResponse, RepositoryError> {
        let plan = ListPlan::prepare(actor, query, Utc::now().date_naive())?;
        let actor = plan.actor.actor;
        let roles = serde_json::to_string(&actor.roles).map_err(RepositoryError::ContextEncoding)?;
        let assignments = serde_json::to_string(&actor.assignments).map_err(RepositoryError::ContextEncoding)?;
        let mut tx = self.pool.begin_with(BEGIN_SQL).await?;
        // Every SQL executor below is this transaction's connection. No fetch/execute on pool.
        sqlx::query(ROLE_SQL).bind(&self.role.0).execute(&mut *tx).await?;
        sqlx::query(CONTEXT_SQL)
            .bind(actor.user_id.to_string()).bind(actor.person_id.to_string())
            .bind(roles).bind(assignments).execute(&mut *tx).await?;
        let total: i64 = plan.query(true).build().fetch_one(&mut *tx).await?.try_get("total")?;
        let total = u64::try_from(total).map_err(|_| RepositoryError::InvalidStoredValue("total"))?;
        let rows = plan.query(false).build().fetch_all(&mut *tx).await?;
        let people = rows.into_iter().map(person_row).collect::<Result<Vec<_>, _>>()?;
        let ids: Vec<Uuid> = people.iter().map(|row| row.id).collect();
        let mut phones = Vec::new();
        let mut groups = Vec::new();
        if !ids.is_empty() {
            for row in sqlx::query(PHONES_SQL).bind(&ids).fetch_all(&mut *tx).await? {
                phones.push((row.try_get("person_id")?, row.try_get("phone")?));
            }
            for row in sqlx::query(GROUPS_SQL).bind(&ids).bind(plan.day).fetch_all(&mut *tx).await? {
                groups.push((row.try_get("person_id")?, row.try_get("group_id")?));
            }
        }
        let response = ContactListResponse {
            items: project_selected(&plan.actor, people, phones, groups),
            pagination: plan.window.pagination(total),
        };
        tx.commit().await?;
        Ok(response)
        // Error/cancellation before commit drops SQLx Transaction, which queues rollback.
        // Actual error recovery and pool reuse MUST be tested against real PostgreSQL.
    }
}

fn person_row(row: PgRow) -> Result<PersonRow, RepositoryError> {
    let person_type: String = row.try_get("person_type")?;
    let person_type = match person_type.as_str() {
        "member" => PersonType::Member,
        "gospel_friend" => PersonType::GospelFriend,
        _ => return Err(RepositoryError::InvalidStoredValue("person_type")),
    };
    Ok(PersonRow { id: row.try_get("id")?, display_name: row.try_get("display_name")?, person_type })
}
