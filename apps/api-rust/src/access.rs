use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Existing roles only: packages/shared/src/constants/role.ts:1-8.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    SuperAdmin,
    Admin,
    GroupLeader,
    Member,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoleAssignment {
    pub role: Role,
    pub scope_type: Option<String>,
    pub scope_id: Option<Uuid>,
}

/// Trusted in-process seam, deliberately not Deserialize. Construction is NOT authentication.
/// A future caller must use the existing authenticated ContactActor, never client JSON/headers.
#[derive(Clone)]
pub struct ContactActor {
    pub user_id: Uuid,
    pub person_id: Uuid,
    pub roles: Vec<Role>,
    pub assignments: Vec<RoleAssignment>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AccessError {
    MissingActor,
    InvalidIdentity,
    InsufficientRole,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RowScope {
    Administrator,
    Leader(Vec<Uuid>),
    SelfOnly(Uuid),
}

impl RowScope {
    /// Pure service predicate only, NOT RLS. Membership IDs must already be date-effective.
    /// Do not supply projected active-group IDs: eligibility also includes inactive groups.
    pub fn permits(&self, person_id: Uuid, effective_group_ids: &[Uuid]) -> bool {
        match self {
            Self::Administrator => true,
            Self::Leader(groups) => groups.iter().any(|id| effective_group_ids.contains(id)),
            Self::SelfOnly(id) => *id == person_id,
        }
    }

    pub(crate) fn full_phone(&self) -> bool {
        !matches!(self, Self::SelfOnly(_))
    }
}

pub(crate) struct ValidActor<'a> {
    pub actor: &'a ContactActor,
    pub scope: RowScope,
}

pub(crate) fn validate_actor(actor: Option<&ContactActor>) -> Result<ValidActor<'_>, AccessError> {
    let actor = actor.ok_or(AccessError::MissingActor)?;
    // UUID syntax is enforced by the type; nil identifiers cannot identify an authenticated actor.
    if actor.user_id.is_nil() || actor.person_id.is_nil() {
        return Err(AccessError::InvalidIdentity);
    }
    let scope = if actor.roles.contains(&Role::SuperAdmin) || actor.roles.contains(&Role::Admin) {
        RowScope::Administrator
    } else if actor.roles.contains(&Role::GroupLeader) {
        let mut groups = Vec::new();
        for assignment in &actor.assignments {
            if assignment.role == Role::GroupLeader && assignment.scope_type.as_deref() == Some("group") {
                if let Some(id) = assignment.scope_id {
                    if !groups.contains(&id) {
                        groups.push(id);
                    }
                }
            }
        }
        // Empty leader assignments are an empty scope, never member/self fallback.
        RowScope::Leader(groups)
    } else if actor.roles.contains(&Role::Member) {
        RowScope::SelfOnly(actor.person_id)
    } else {
        return Err(AccessError::InsufficientRole);
    };
    Ok(ValidActor { actor, scope })
}

pub fn row_scope(actor: Option<&ContactActor>) -> Result<RowScope, AccessError> {
    Ok(validate_actor(actor)?.scope)
}
