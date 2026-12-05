//! Local persistent profiles for known vehicle audio routes (D-180).

use rusqlite::{Connection, OptionalExtension, params};

use crate::{LibraryError, db::now_ms};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CarRouteMatcher {
    pub transport: String,
    pub port_id: String,
    pub port_name: Option<String>,
    pub confidence: u8,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CarProfile {
    pub id: String,
    pub kind: String,
    pub display_name: Option<String>,
    pub autostart_policy: String,
    pub ui_preset: Option<String>,
    pub audio_preset_id: Option<String>,
    pub wave_preferences_json: String,
    pub allow_autotune_suggestion: bool,
    pub screen_policy: String,
    pub updated_at: i64,
    pub matchers: Vec<CarRouteMatcher>,
}

fn valid_kind(kind: &str) -> bool {
    matches!(kind, "personal" | "remembered" | "generic")
}

fn valid_autostart(policy: &str) -> bool {
    matches!(policy, "auto" | "manual")
}

fn valid_screen(policy: &str) -> bool {
    matches!(policy, "foreground" | "off")
}

fn valid_transport(transport: &str) -> bool {
    matches!(transport, "bluetooth" | "usb" | "carPlay")
}

pub fn save(conn: &mut Connection, profile: &CarProfile) -> Result<(), LibraryError> {
    if profile.id.is_empty()
        || !valid_kind(&profile.kind)
        || !valid_autostart(&profile.autostart_policy)
        || !valid_screen(&profile.screen_policy)
        || profile
            .matchers
            .iter()
            .any(|m| m.port_id.is_empty() || !valid_transport(&m.transport) || m.confidence > 100)
    {
        return Err(LibraryError::Invalid("invalid car profile".into()));
    }
    let tx = conn.transaction()?;
    let at = now_ms();
    tx.execute(
        "INSERT INTO car_profile(id,kind,display_name,autostart_policy,ui_preset,audio_preset_id,wave_preferences_json,allow_autotune_suggestion,screen_policy,updated_at)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
         ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,display_name=excluded.display_name,autostart_policy=excluded.autostart_policy,ui_preset=excluded.ui_preset,audio_preset_id=excluded.audio_preset_id,wave_preferences_json=excluded.wave_preferences_json,allow_autotune_suggestion=excluded.allow_autotune_suggestion,screen_policy=excluded.screen_policy,updated_at=excluded.updated_at",
        params![profile.id, profile.kind, profile.display_name, profile.autostart_policy, profile.ui_preset, profile.audio_preset_id, profile.wave_preferences_json, i64::from(profile.allow_autotune_suggestion), profile.screen_policy, at],
    )?;
    tx.execute(
        "DELETE FROM car_route_matcher WHERE profile_id=?1",
        [&profile.id],
    )?;
    for matcher in &profile.matchers {
        tx.execute("INSERT INTO car_route_matcher(profile_id,transport,port_id,port_name,confidence,created_at) VALUES(?1,?2,?3,?4,?5,?6)", params![profile.id, matcher.transport, matcher.port_id, matcher.port_name, i64::from(matcher.confidence), at])?;
    }
    tx.commit()?;
    Ok(())
}

pub fn list(conn: &Connection) -> Result<Vec<CarProfile>, LibraryError> {
    let mut st = conn.prepare("SELECT id,kind,display_name,autostart_policy,ui_preset,audio_preset_id,wave_preferences_json,allow_autotune_suggestion,screen_policy,updated_at FROM car_profile ORDER BY updated_at DESC,id")?;
    let rows = st
        .query_map([], |r| {
            Ok(CarProfile {
                id: r.get(0)?,
                kind: r.get(1)?,
                display_name: r.get(2)?,
                autostart_policy: r.get(3)?,
                ui_preset: r.get(4)?,
                audio_preset_id: r.get(5)?,
                wave_preferences_json: r.get(6)?,
                allow_autotune_suggestion: r.get::<_, i64>(7)? != 0,
                screen_policy: r.get(8)?,
                updated_at: r.get(9)?,
                matchers: Vec::new(),
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    rows.into_iter().map(|mut p| { let mut ms=conn.prepare("SELECT transport,port_id,port_name,confidence FROM car_route_matcher WHERE profile_id=?1 ORDER BY id")?; p.matchers=ms.query_map([&p.id], |r| Ok(CarRouteMatcher {transport:r.get(0)?,port_id:r.get(1)?,port_name:r.get(2)?,confidence:r.get(3)?}))?.collect::<Result<Vec<_>,_>>()?; Ok(p) }).collect()
}

pub fn find_by_route(
    conn: &Connection,
    transport: &str,
    port_id: &str,
) -> Result<Option<CarProfile>, LibraryError> {
    let id: Option<String> = conn.query_row("SELECT profile_id FROM car_route_matcher WHERE transport=?1 AND port_id=?2 ORDER BY confidence DESC LIMIT 1", params![transport,port_id], |r| r.get(0)).optional()?;
    Ok(id.and_then(|id| list(conn).ok()?.into_iter().find(|p| p.id == id)))
}

pub fn delete(conn: &Connection, id: &str) -> Result<bool, LibraryError> {
    Ok(conn.execute("DELETE FROM car_profile WHERE id=?1", [id])? != 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn profiles_match_uid_not_display_name_and_delete_cascades() {
        let mut c = crate::open_in_memory().unwrap();
        let p = CarProfile {
            id: "p1".into(),
            kind: "personal".into(),
            display_name: Some("Моя".into()),
            autostart_policy: "auto".into(),
            ui_preset: None,
            audio_preset_id: Some("bass_booster".into()),
            wave_preferences_json: "{}".into(),
            allow_autotune_suggestion: true,
            screen_policy: "foreground".into(),
            updated_at: 0,
            matchers: vec![CarRouteMatcher {
                transport: "bluetooth".into(),
                port_id: "route-a".into(),
                port_name: Some("BT AUDIO".into()),
                confidence: 80,
            }],
        };
        save(&mut c, &p).unwrap();
        assert_eq!(
            find_by_route(&c, "bluetooth", "route-a")
                .unwrap()
                .and_then(|profile| profile.audio_preset_id),
            Some("bass_booster".into())
        );
        assert!(
            find_by_route(&c, "bluetooth", "BT AUDIO")
                .unwrap()
                .is_none()
        );
        assert!(delete(&c, "p1").unwrap());
        assert!(find_by_route(&c, "bluetooth", "route-a").unwrap().is_none());
    }

    #[test]
    fn one_route_cannot_belong_to_two_profiles() {
        let mut c = crate::open_in_memory().unwrap();
        let profile = |id: &str| CarProfile {
            id: id.into(),
            kind: "personal".into(),
            display_name: None,
            autostart_policy: "auto".into(),
            ui_preset: None,
            audio_preset_id: None,
            wave_preferences_json: "{}".into(),
            allow_autotune_suggestion: true,
            screen_policy: "foreground".into(),
            updated_at: 0,
            matchers: vec![CarRouteMatcher {
                transport: "bluetooth".into(),
                port_id: "same-route".into(),
                port_name: Some("BT AUDIO".into()),
                confidence: 80,
            }],
        };
        save(&mut c, &profile("first")).unwrap();
        assert!(save(&mut c, &profile("second")).is_err());
    }

    #[test]
    fn invalid_policy_or_matcher_is_rejected() {
        let mut c = crate::open_in_memory().unwrap();
        let invalid = CarProfile {
            id: "p2".into(),
            kind: "personal".into(),
            display_name: None,
            autostart_policy: "always".into(),
            ui_preset: None,
            audio_preset_id: None,
            wave_preferences_json: "{}".into(),
            allow_autotune_suggestion: false,
            screen_policy: "foreground".into(),
            updated_at: 0,
            matchers: vec![CarRouteMatcher {
                transport: "bluetooth".into(),
                port_id: "route-b".into(),
                port_name: None,
                confidence: 80,
            }],
        };
        assert!(save(&mut c, &invalid).is_err());
    }
}
