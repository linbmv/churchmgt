//! Synthetic pure tests. Source references are at BASE ba64e5b; no DB/RLS execution.
use chrono::NaiveDate;
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{Arguments, Execute};
use uuid::Uuid;

use crate::access::*;
use crate::contacts::*;
use crate::query::*;
use crate::repository::*;

fn id(n: u128) -> Uuid { Uuid::from_u128(0x11111111_1111_4111_8111_000000000000 + n) }
fn day() -> NaiveDate { NaiveDate::from_ymd_opt(2026, 5, 20).unwrap() }
fn actor(roles: Vec<Role>) -> ContactActor {
    ContactActor { user_id: id(1), person_id: id(2), roles, assignments: vec![] }
}
fn assignment(role: Role, scope: Option<&str>, group: Option<Uuid>) -> RoleAssignment {
    RoleAssignment { role, scope_type: scope.map(str::to_owned), scope_id: group }
}
fn person(n: u128) -> PersonRow {
    PersonRow { id: id(n), display_name: "合成联系人".into(), person_type: PersonType::GospelFriend }
}
fn projected(actor: &ContactActor, phone: Option<&str>) -> Value {
    serde_json::to_value(project_selected(&validate_actor(Some(actor)).unwrap(), vec![person(2)],
        phone.map(|p| vec![(id(2), p.into())]).unwrap_or_default(), vec![(id(2), id(3))])).unwrap()
}

#[test]
fn request_defaults_and_empty_pagination_match_source() {
    // service.ts:122-128,232-241; shared dto/contacts.ts:6-36.
    let q: ContactListQuery = serde_json::from_value(json!({})).unwrap();
    let window = q.validate().unwrap();
    assert_eq!(window, PageWindow { page: 1, page_size: 20, offset: 0 });
    let response = ContactListResponse { items: vec![], pagination: window.pagination(0) };
    assert_eq!(serde_json::to_value(response).unwrap(), json!({
        "items": [], "pagination": {"page":1, "pageSize":20, "total":0, "totalPages":0}
    }));
}

#[test]
fn request_bounds_and_existing_enums_are_exact() {
    // router.ts:38-48; no public page maximum in source.
    for size in [1.0, 100.0] {
        let q: ContactListQuery = serde_json::from_value(json!({
            "q": "张", "group": id(3), "type":"member", "page":2, "pageSize":size
        })).unwrap();
        assert_eq!(q.group, Some(id(3)));
        assert_eq!(q.person_type, Some(PersonType::Member));
        assert_eq!(q.validate().unwrap().offset, size as i64);
    }
    for bad in [json!({"group":"invalid"}), json!({"type":"admin"}), json!({"page":"abc"})] {
        assert!(serde_json::from_value::<ContactListQuery>(bad).is_err());
    }
    assert!(serde_json::from_str::<Role>("\"unknown_role\"").is_err());
}

#[test]
fn invalid_query_bounds_fail_before_repository_acquisition() {
    for value in [0.0, -1.0, 1.5, f64::NAN, f64::INFINITY] {
        let q = ContactListQuery { page: Some(value), ..Default::default() };
        assert_eq!(q.validate(), Err(QueryError::InvalidPage));
    }
    for value in [0.0, -1.0, 1.5, 101.0, 500.0, f64::NAN] {
        let q = ContactListQuery { page_size: Some(value), ..Default::default() };
        assert_eq!(q.validate(), Err(QueryError::InvalidPageSize));
    }
    let q = ContactListQuery { q: Some("😀".repeat(160)), ..Default::default() };
    assert!(q.validate().is_ok()); // JSON-schema maxLength counts code points.
    let q = ContactListQuery { q: Some("😀".repeat(161)), ..Default::default() };
    assert_eq!(q.validate(), Err(QueryError::SearchTooLong));
    let a = actor(vec![Role::Admin]);
    assert!(matches!(ListPlan::prepare(Some(&a), &q, day()),
        Err(RepositoryError::Query(QueryError::SearchTooLong))));
}

#[test]
fn direct_service_clamping_is_distinct_from_edge_validation() {
    // service.ts:123-128 clamps/truncates; router.ts rejects these at HTTP edge.
    let q = ContactListQuery { page: Some(-3.9), page_size: Some(500.9), ..Default::default() };
    assert_eq!(q.service_window().unwrap(), PageWindow {page:1, page_size:100, offset:0});
    let q = ContactListQuery { page: Some(3.9), page_size: Some(0.9), ..Default::default() };
    assert_eq!(q.service_window().unwrap(), PageWindow {page:3, page_size:1, offset:2});
    assert!(q.validate().is_err());
}

#[test]
fn maximum_page_size_total_pages_and_past_end_are_preserved() {
    let q = ContactListQuery { page: Some(1000.0), page_size: Some(100.0), ..Default::default() };
    let window = q.validate().unwrap();
    assert_eq!(window.offset, 99900);
    for (total, expected) in [(0,0), (1,1), (100,1), (101,2), (200,2), (201,3)] {
        let p = window.pagination(total);
        assert_eq!((p.page, p.total_pages), (1000, expected));
    }
    // DB representability guard, not a new Fastify constraint.
    let huge = ContactListQuery { page: Some(9_223_372_036_854_775_808.0), ..Default::default() };
    assert_eq!(huge.validate(), Err(QueryError::OffsetOutOfRange));
    let huge_offset = ContactListQuery { page: Some(1_000_000_000_000_000_000.0), ..Default::default() };
    assert_eq!(huge_offset.validate(), Err(QueryError::OffsetOutOfRange));
}

#[test]
fn search_treats_percent_underscore_backslash_as_literals() {
    // service.ts:84-86,131-140.
    assert_eq!(escape_like(r"A%_\B"), r"A\%\_\\B");
    let q = ContactListQuery { q: Some(" \u{feff}ZHANG%_\\ \u{feff}".into()), ..Default::default() };
    assert_eq!(q.search_pattern(), Some(r"%zhang\%\_\\%".into()));
    let q = ContactListQuery { q: Some(" \u{feff}\t".into()), ..Default::default() };
    assert_eq!(q.search_pattern(), None);
    let q = ContactListQuery { q: Some("\u{0085}A\u{0085}".into()), ..Default::default() };
    assert_eq!(q.search_pattern(), Some("%\u{0085}a\u{0085}%".into()));
    let q = ContactListQuery { q: Some("  张 ΟΣ İ  ".into()), ..Default::default() };
    assert_eq!(q.search_pattern(), Some("%张 ος i\u{0307}%".into()));
}

#[test]
fn masking_matches_frozen_javascript_utf16_fixtures() {
    #[derive(Deserialize)] struct Fixture { cases: Vec<Case> }
    #[derive(Deserialize)] struct Case { input: String, expected_utf16: Vec<u16> }
    let fixture: Fixture = serde_json::from_str(include_str!("../tests/fixtures/mask.json")).unwrap();
    assert_eq!(fixture.cases.len(), 14);
    for case in fixture.cases {
        let expected = format!("\"{}\"", case.expected_utf16.iter()
            .map(|unit| format!("\\u{unit:04x}")).collect::<String>());
        assert_eq!(serde_json::to_string(&mask_phone(&case.input)).unwrap(), expected);
    }
}

#[test]
fn absent_invalid_and_insufficient_actor_are_rejected_in_actual_plan() {
    let q = ContactListQuery::default();
    assert!(matches!(ListPlan::prepare(None, &q, day()), Err(RepositoryError::Access(AccessError::MissingActor))));
    for missing_user in [true, false] {
        let mut a = actor(vec![Role::Admin]);
        if missing_user { a.user_id = Uuid::nil(); } else { a.person_id = Uuid::nil(); }
        assert!(matches!(ListPlan::prepare(Some(&a), &q, day()), Err(RepositoryError::Access(AccessError::InvalidIdentity))));
    }
    let mut a = actor(vec![]);
    a.assignments.push(assignment(Role::Admin, None, None));
    assert!(matches!(ListPlan::prepare(Some(&a), &q, day()), Err(RepositoryError::Access(AccessError::InsufficientRole))));
    // This test calls the real pre-query preparation; it does not assert HTTP status or DB denial.
}

#[test]
fn role_precedence_and_assignment_boundaries_match_access_source() {
    // access.ts:19-38; service.ts:151-157. No broadened member-self union.
    for admin in [Role::Admin, Role::SuperAdmin] {
        let a = actor(vec![Role::Member, Role::GroupLeader, admin]);
        assert_eq!(row_scope(Some(&a)).unwrap(), RowScope::Administrator);
    }
    let mut a = actor(vec![Role::Member, Role::GroupLeader]);
    assert_eq!(row_scope(Some(&a)).unwrap(), RowScope::Leader(vec![]));
    a.assignments = vec![
        assignment(Role::Member, Some("group"), Some(id(3))),
        assignment(Role::GroupLeader, Some("district"), Some(id(4))),
        assignment(Role::GroupLeader, Some("group"), None),
        assignment(Role::GroupLeader, Some("group"), Some(id(5))),
        assignment(Role::GroupLeader, Some("group"), Some(id(5))),
    ];
    assert_eq!(row_scope(Some(&a)).unwrap(), RowScope::Leader(vec![id(5)]));
}

#[test]
fn pure_service_scope_denies_wrong_group_and_nonself() {
    let scope = RowScope::Leader(vec![id(3)]);
    assert!(!scope.permits(id(2), &[id(4)]));
    assert!(scope.permits(id(2), &[id(3), id(4)]));
    assert!(!RowScope::Leader(vec![]).permits(id(2), &[]));
    assert!(RowScope::SelfOnly(id(2)).permits(id(2), &[]));
    assert!(!RowScope::SelfOnly(id(2)).permits(id(6), &[id(3)]));
    assert!(RowScope::Administrator.permits(id(6), &[]));
    // Scope is only the pure service predicate. Repository enforcement uses parameterized SQL.
}

#[test]
fn member_response_has_exact_masked_fields_and_no_raw_phone() {
    // service.ts:215-230, shared dto/contacts.ts:14-36.
    let a = actor(vec![Role::Member]);
    let response = projected(&a, Some("+00123456789"));
    assert_eq!(response, json!([{
        "id": id(2), "displayName":"合成联系人", "personType":"gospel_friend",
        "groupIds":[id(3)], "maskedPhone":"+00****6789"
    }]));
    let serialized = response.to_string();
    assert!(!serialized.contains("+00123456789"));
    for key in ["primaryPhone", "phones", "privateProfile", "pastoralProfile", "pinyinFull"] {
        assert!(response[0].get(key).is_none());
    }
}

#[test]
fn every_privileged_role_retains_leading_plus_zero_and_exact_keys() {
    for role in [Role::SuperAdmin, Role::Admin, Role::GroupLeader] {
        let mut a = actor(vec![Role::Member, role]);
        if role == Role::GroupLeader {
            a.assignments.push(assignment(Role::GroupLeader, Some("group"), Some(id(3))));
        }
        assert!(row_scope(Some(&a)).unwrap().permits(id(2), &[id(3)]));
        for phone in ["+00123456789", "00123456789", " 00123456789 "] {
            let response = projected(&a, Some(phone));
            assert_eq!(response, json!([{
                "id":id(2), "displayName":"合成联系人", "personType":"gospel_friend",
                "groupIds":[id(3)], "primaryPhone":phone
            }]));
            assert!(response[0].get("maskedPhone").is_none());
        }
    }
}

#[test]
fn null_empty_and_whitespace_phone_differences_are_preserved() {
    let member = actor(vec![Role::Member]);
    let admin = actor(vec![Role::Admin]);
    for phone in [None, Some("")] {
        assert_eq!(projected(&member, phone)[0]["maskedPhone"], Value::Null);
    }
    assert_eq!(projected(&admin, None)[0]["primaryPhone"], Value::Null);
    assert_eq!(projected(&admin, Some(""))[0]["primaryPhone"], "");
    assert_eq!(projected(&admin, Some(" "))[0]["primaryPhone"], " ");
    assert_eq!(projected(&member, Some(" "))[0]["maskedPhone"], "****");
}

#[test]
fn hydration_uses_first_ordered_phone_and_preserves_uuid_identity() {
    let a = actor(vec![Role::Admin]);
    let valid = validate_actor(Some(&a)).unwrap();
    let first = project_selected(&valid, vec![person(2), person(6)], vec![
        (id(2), "+00123456789".into()), (id(6), "+00123456789".into()), (id(2), "ignored second".into())
    ], vec![(id(2), id(3)), (id(2), id(4))]);
    let first = serde_json::to_value(first).unwrap();
    assert_eq!(first.as_array().unwrap().len(), 2);
    assert_eq!(first[0]["id"], id(2).to_string());
    assert_eq!(first[1]["id"], id(6).to_string());
    assert_eq!(first[0]["primaryPhone"], first[1]["primaryPhone"]);
    assert_eq!(first[0]["groupIds"], json!([id(3),id(4)]));
    assert_eq!(first[1]["groupIds"], json!([]));
    let changed = serde_json::to_value(project_selected(&valid, vec![person(2)],
        vec![(id(2), "0007654321".into())], vec![])).unwrap();
    assert_eq!(changed[0]["id"], first[0]["id"]);
    assert_eq!(changed[0]["primaryPhone"], "0007654321");
}

#[test]
fn actual_query_builder_binds_untrusted_search_and_pagination() {
    let a = actor(vec![Role::Member]);
    let q = ContactListQuery { q: Some("%' OR true; --_\\".into()), page:Some(2.0), page_size:Some(100.0), ..Default::default() };
    let plan = ListPlan::prepare(Some(&a), &q, day()).unwrap();
    assert_eq!(plan.pattern.as_deref(), Some(r"%\%' or true; --\_\\%"));
    let mut builder = plan.query(false);
    let mut query = builder.build();
    assert_eq!(query.sql(), "SELECT p.id, p.display_name, p.person_type FROM public.people p WHERE p.archived_at IS NULL AND p.status = 'active' AND (p.display_name ILIKE $1 OR p.pinyin_full ILIKE $2 OR p.pinyin_initials ILIKE $3) AND p.id = $4 ORDER BY p.pinyin_full ASC, p.display_name ASC, p.id ASC LIMIT $5 OFFSET $6");
    assert!(!query.sql().contains("OR true"));
    assert!(!query.sql().contains("phone"));
    assert_eq!(query.take_arguments().unwrap().unwrap().len(), 6);
    assert_eq!((plan.window.offset, plan.window.page_size), (100,100));
}

#[test]
fn wrong_group_query_keeps_two_independent_membership_intersections() {
    // Leader A and query B must use two EXISTS, not an IN union or preemptive 403.
    let mut a = actor(vec![Role::GroupLeader, Role::Member]);
    a.assignments.push(assignment(Role::GroupLeader, Some("group"), Some(id(3))));
    let q = ContactListQuery { group:Some(id(4)), person_type:Some(PersonType::Member), ..Default::default() };
    let plan = ListPlan::prepare(Some(&a), &q, day()).unwrap();
    assert_eq!(plan.actor.scope, RowScope::Leader(vec![id(3)]));
    assert_eq!(plan.group, Some(id(4)));
    let mut builder = plan.query(true);
    let mut query = builder.build();
    let sql = query.sql();
    assert_eq!(sql.matches("AND EXISTS").count(), 2);
    assert!(sql.contains("gm.valid_from <= $3 AND (gm.valid_to IS NULL OR gm.valid_to >= $4)"));
    assert!(sql.contains("gm.valid_from <= $6 AND (gm.valid_to IS NULL OR gm.valid_to >= $7)"));
    assert!(!sql.contains("public.groups"));
    assert!(!sql.contains("p.id = $"));
    assert_eq!(query.take_arguments().unwrap().unwrap().len(), 7);
}

#[test]
fn no_leader_assignment_queries_empty_scope_without_self_fallback() {
    let a = actor(vec![Role::GroupLeader, Role::Member]);
    let plan = ListPlan::prepare(Some(&a), &ContactListQuery::default(), day()).unwrap();
    let mut builder = plan.query(true);
    let mut query = builder.build();
    assert!(query.sql().ends_with("AND false"));
    assert!(!query.sql().contains("p.id ="));
    assert_eq!(query.take_arguments().unwrap().unwrap().len(), 0);
}

#[test]
fn count_and_page_share_filters_and_admin_precedes_leader() {
    for role in [Role::Admin, Role::SuperAdmin] {
        let a = actor(vec![Role::GroupLeader, role]);
        let q = ContactListQuery { q: Some("张".into()), group: Some(id(3)), ..Default::default() };
        let plan = ListPlan::prepare(Some(&a), &q, day()).unwrap();
        let mut count_builder = plan.query(true);
        let count = count_builder.build();
        let mut page_builder = plan.query(false);
        let page = page_builder.build();
        let count_filters = count.sql().split_once(" WHERE ").unwrap().1;
        let page_filters = page.sql().split_once(" WHERE ").unwrap().1.split(" ORDER BY").next().unwrap();
        assert_eq!(count_filters, page_filters);
        assert_eq!(count_filters.matches("AND EXISTS").count(),1);
        assert!(!count_filters.contains("AND false"));
    }
}

#[test]
fn hydration_queries_keep_source_order_dates_and_active_group_discrepancy() {
    assert_eq!(PHONES_SQL, "SELECT person_id, phone FROM public.person_phones\n    WHERE person_id = ANY($1::uuid[]) ORDER BY is_primary DESC, id ASC");
    assert!(GROUPS_SQL.contains("INNER JOIN public.groups g ON g.id = gm.group_id"));
    assert!(GROUPS_SQL.contains("g.status = 'active'"));
    assert!(GROUPS_SQL.contains("gm.valid_from <= $2 AND (gm.valid_to IS NULL OR gm.valid_to >= $2)"));
    assert!(GROUPS_SQL.ends_with("ORDER BY gm.group_id ASC"));
    assert!(!GROUPS_SQL.contains("current_date"));
}

#[test]
fn rls_context_names_serialization_and_app_role_are_source_compatible() {
    assert_eq!(BEGIN_SQL, "BEGIN READ ONLY");
    assert_eq!(ROLE_SQL, "SELECT set_config('role', $1, true)");
    assert_eq!(CONTEXT_SQL.matches(", true)").count(),5);
    for name in ["app.user_id", "app.person_id", "app.roles", "app.assignments", "app.auth_flow"] {
        assert!(CONTEXT_SQL.contains(name));
    }
    assert!(CONTEXT_SQL.contains("'false', true"));
    let assignment = assignment(Role::GroupLeader, Some("group"), Some(id(3)));
    assert_eq!(serde_json::to_value(assignment).unwrap(), json!({
        "role":"group_leader", "scopeType":"group", "scopeId": id(3)
    }));
    assert!(AppRole::new("pacams_app").is_ok());
    assert!(AppRole::new("App_Role2").is_ok());
    for invalid in ["", "a;RESET ROLE", "x\"", "1role", "app-role", "role name"] {
        assert!(matches!(AppRole::new(invalid), Err(RepositoryError::InvalidAppRole)));
    }
    // SQL string inspection does not prove live GUC/role/RLS or pooled-connection isolation.
}
