use std::collections::HashMap;

use serde::Serialize;
use serde_json::value::RawValue;
use uuid::Uuid;

use crate::access::ValidActor;
use crate::query::{js_trim, Pagination, PersonType};

/// JSON string containing exact JS UTF-16 slices, including escaped lone surrogates.
/// RawValue support is already enabled by sealed SQLx/axum dependency features.
#[derive(Debug, Serialize)]
#[serde(transparent)]
pub struct MaskedPhone(Box<RawValue>);

pub fn mask_phone(phone: &str) -> MaskedPhone {
    let value: Vec<u16> = js_trim(phone).encode_utf16().collect();
    let masked: Vec<u16> = if value.len() < 7 {
        vec![b'*' as u16; value.len().max(4)]
    } else {
        value[..3].iter().copied()
            .chain([b'*' as u16; 4])
            .chain(value[value.len() - 4..].iter().copied())
            .collect()
    };
    let mut json = String::from("\"");
    for unit in masked {
        use std::fmt::Write;
        // Escaping every UTF-16 unit preserves JS slicing without invalid UTF-8 or lossy repair.
        write!(json, "\\u{unit:04x}").expect("formatting into String");
    }
    json.push('"');
    MaskedPhone(RawValue::from_string(json).expect("escaped UTF-16 is valid JSON syntax"))
}

#[derive(Serialize)]
#[serde(untagged)]
enum PhoneProjection {
    Full { #[serde(rename = "primaryPhone")] primary_phone: Option<String> },
    Masked { #[serde(rename = "maskedPhone")] masked_phone: Option<MaskedPhone> },
}

/// No private-profile, pastoral-profile or phone-array field exists in the list serializer.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContactListItem {
    id: Uuid,
    display_name: String,
    person_type: PersonType,
    group_ids: Vec<Uuid>,
    #[serde(flatten)]
    phone: PhoneProjection,
}

#[derive(Serialize)]
pub struct ContactListResponse {
    pub items: Vec<ContactListItem>,
    pub pagination: Pagination,
}

pub(crate) struct PersonRow {
    pub id: Uuid,
    pub display_name: String,
    pub person_type: PersonType,
}

/// Only repository-selected rows reach this function. Row authorization is in count/page SQL;
/// projected group IDs cannot be reused for authorization (inactive-group discrepancy).
/// phones/groups are ordered exactly by the hydration SQL, as in service.ts:202-214.
pub(crate) fn project_selected(
    actor: &ValidActor<'_>,
    people: Vec<PersonRow>,
    phones: Vec<(Uuid, String)>,
    memberships: Vec<(Uuid, Uuid)>,
) -> Vec<ContactListItem> {
    let mut primary = HashMap::new();
    for (id, phone) in phones { primary.entry(id).or_insert(phone); }
    let mut groups: HashMap<Uuid, Vec<Uuid>> = HashMap::new();
    for (id, group) in memberships { groups.entry(id).or_default().push(group); }
    people.into_iter().map(|person| {
        let primary_phone = primary.remove(&person.id);
        let phone = if actor.scope.full_phone() {
            PhoneProjection::Full { primary_phone }
        } else {
            PhoneProjection::Masked {
                masked_phone: primary_phone.as_deref().filter(|p| !p.is_empty()).map(mask_phone),
            }
        };
        ContactListItem {
            id: person.id,
            display_name: person.display_name,
            person_type: person.person_type,
            group_ids: groups.remove(&person.id).unwrap_or_default(),
            phone,
        }
    }).collect()
}
