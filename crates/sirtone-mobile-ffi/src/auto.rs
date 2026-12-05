//! Deterministic vehicle-mode decision core (D-187, FR-AUTO-001…005).
//!
//! This module deliberately has no iOS imports and no storage. Swift normalizes an
//! `AVAudioSession` route into `AutoInput`; this reducer then returns a plan that the
//! app applies on its main actor. It is therefore safe to test route races without an
//! iPhone and cannot accidentally touch the real-time audio callback.

/// Auto lifecycle, intentionally separate from Playback's playing/paused/interrupted state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, uniffi::Enum)]
pub enum AutoState {
    Normal,
    CarCandidate,
    AwaitConfirmation,
    AutoActive,
    AutoSuspended,
}

/// The only state Auto owns. Playback state stays in the native player.
#[derive(Debug, Clone, Copy, PartialEq, Eq, uniffi::Record)]
pub struct AutoSession {
    pub state: AutoState,
    /// Monotonic native route generation. Earlier callbacks are ignored.
    pub route_generation: u64,
    pub user_paused: bool,
}

impl Default for AutoSession {
    fn default() -> Self {
        Self {
            state: AutoState::Normal,
            route_generation: 0,
            user_paused: false,
        }
    }
}

/// Normalized facts from the platform adapter. No Bluetooth discovery data belongs here.
#[derive(Debug, Clone, Copy, PartialEq, Eq, uniffi::Record)]
pub struct AutoInput {
    pub generation: u64,
    pub actual_output: bool,
    pub known_car: bool,
    pub supported_output: bool,
    pub car_evidence: bool,
    pub conflicting_output: bool,
    pub manual_on: bool,
    pub user_rejected: bool,
    pub user_paused: bool,
}

/// The native app may apply at most one of these plans per input generation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, uniffi::Enum)]
pub enum AutoAction {
    IgnoreStale,
    NoChange,
    EnterKnown,
    OfferUnknown,
    SuppressOffer,
    Exit,
    PauseForUnsafeRoute,
}

#[derive(Debug, Clone, PartialEq, Eq, uniffi::Record)]
pub struct AutoDecision {
    pub state: AutoState,
    pub action: AutoAction,
    /// A stable machine reason; UI owns all human text.
    pub reason: String,
}

/// A value-only FFI result: Swift owns actor serialization and persists the next session state.
#[derive(Debug, Clone, PartialEq, Eq, uniffi::Record)]
pub struct AutoReduction {
    pub session: AutoSession,
    pub decision: AutoDecision,
}

/// FFI boundary for the mobile actor. No platform callback or database work happens here.
#[uniffi::export]
pub fn auto_reduce(mut session: AutoSession, input: AutoInput) -> AutoReduction {
    let decision = reduce_auto(&mut session, input);
    AutoReduction { session, decision }
}

/// Reduces a stable route snapshot. The adapter is responsible for debounce before calling it.
pub fn reduce_auto(session: &mut AutoSession, input: AutoInput) -> AutoDecision {
    if input.generation < session.route_generation {
        return decision(session.state, AutoAction::IgnoreStale, "stale_route");
    }
    session.route_generation = input.generation;
    session.user_paused = input.user_paused;

    if !input.actual_output {
        session.state = AutoState::Normal;
        return decision(
            session.state,
            AutoAction::PauseForUnsafeRoute,
            "no_output_available",
        );
    }
    if input.manual_on {
        session.state = AutoState::AutoActive;
        return decision(session.state, AutoAction::EnterKnown, "manual_on");
    }
    // An explicit «Not now» outranks even a stored profile for this route session.
    // A new relevant session is normalized by Swift with `user_rejected = false`.
    if input.user_rejected {
        session.state = AutoState::AutoSuspended;
        return decision(
            session.state,
            AutoAction::SuppressOffer,
            "rejected_in_session",
        );
    }
    if input.known_car && input.supported_output && !input.conflicting_output {
        session.state = AutoState::AutoActive;
        return decision(session.state, AutoAction::EnterKnown, "known_car_route");
    }
    if input.supported_output && input.car_evidence && !input.conflicting_output {
        session.state = AutoState::AwaitConfirmation;
        return decision(
            session.state,
            AutoAction::OfferUnknown,
            "unknown_car_candidate",
        );
    }
    if matches!(
        session.state,
        AutoState::AutoActive | AutoState::AwaitConfirmation
    ) {
        session.state = AutoState::Normal;
        return decision(session.state, AutoAction::Exit, "route_no_longer_auto");
    }
    decision(session.state, AutoAction::NoChange, "insufficient_evidence")
}

fn decision(state: AutoState, action: AutoAction, reason: &'static str) -> AutoDecision {
    AutoDecision {
        state,
        action,
        reason: reason.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(generation: u64) -> AutoInput {
        AutoInput {
            generation,
            actual_output: true,
            known_car: false,
            supported_output: false,
            car_evidence: false,
            conflicting_output: false,
            manual_on: false,
            user_rejected: false,
            user_paused: false,
        }
    }

    #[test]
    fn known_route_enters_but_unknown_speaker_does_not() {
        let mut session = AutoSession::default();
        let speaker = input(1);
        assert_eq!(
            reduce_auto(&mut session, speaker).action,
            AutoAction::NoChange
        );

        let mut known = input(2);
        known.known_car = true;
        known.supported_output = true;
        assert_eq!(
            reduce_auto(&mut session, known).action,
            AutoAction::EnterKnown
        );
        assert_eq!(session.state, AutoState::AutoActive);
    }

    #[test]
    fn ambiguous_route_requires_one_confirmation_and_rejection_suppresses_it() {
        let mut session = AutoSession::default();
        let mut candidate = input(1);
        candidate.supported_output = true;
        candidate.car_evidence = true;
        assert_eq!(
            reduce_auto(&mut session, candidate).action,
            AutoAction::OfferUnknown
        );

        let mut rejected = candidate;
        rejected.generation = 2;
        rejected.user_rejected = true;
        assert_eq!(
            reduce_auto(&mut session, rejected).action,
            AutoAction::SuppressOffer
        );
        assert_eq!(session.state, AutoState::AutoSuspended);
    }

    #[test]
    fn rejection_survives_a_short_route_loss_for_the_same_session() {
        let mut session = AutoSession::default();
        let mut candidate = input(1);
        candidate.supported_output = true;
        candidate.car_evidence = true;
        assert_eq!(
            reduce_auto(&mut session, candidate).action,
            AutoAction::OfferUnknown
        );

        let mut rejected = candidate;
        rejected.generation = 2;
        rejected.user_rejected = true;
        assert_eq!(
            reduce_auto(&mut session, rejected).action,
            AutoAction::SuppressOffer
        );

        let mut lost = input(3);
        lost.actual_output = false;
        assert_eq!(
            reduce_auto(&mut session, lost).action,
            AutoAction::PauseForUnsafeRoute
        );

        let mut reconnected = candidate;
        reconnected.generation = 4;
        reconnected.user_rejected = true;
        assert_eq!(
            reduce_auto(&mut session, reconnected).action,
            AutoAction::SuppressOffer
        );
    }

    #[test]
    fn lost_output_pauses_and_late_route_cannot_reenter() {
        let mut session = AutoSession::default();
        let mut known = input(4);
        known.known_car = true;
        known.supported_output = true;
        assert_eq!(
            reduce_auto(&mut session, known).action,
            AutoAction::EnterKnown
        );

        let mut lost = input(5);
        lost.actual_output = false;
        assert_eq!(
            reduce_auto(&mut session, lost).action,
            AutoAction::PauseForUnsafeRoute
        );

        assert_eq!(
            reduce_auto(&mut session, known).action,
            AutoAction::IgnoreStale
        );
        assert_eq!(session.state, AutoState::Normal);
    }

    #[test]
    fn manual_entry_wins_over_weak_or_conflicting_evidence() {
        let mut session = AutoSession::default();
        let mut forced = input(1);
        forced.manual_on = true;
        forced.conflicting_output = true;
        assert_eq!(
            reduce_auto(&mut session, forced).action,
            AutoAction::EnterKnown
        );
    }

    #[test]
    fn not_now_suppresses_a_known_route_until_the_next_session() {
        let mut session = AutoSession::default();
        let mut route = input(1);
        route.known_car = true;
        route.supported_output = true;
        route.user_rejected = true;

        assert_eq!(
            reduce_auto(&mut session, route).action,
            AutoAction::SuppressOffer
        );
        assert_eq!(session.state, AutoState::AutoSuspended);
    }
}
