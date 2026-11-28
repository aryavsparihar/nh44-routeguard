// The version of the privacy notice (/privacy). Every consent we record
// (location sharing, identity checks) stores the version the person agreed
// to (BUILD_PROMPT section 10.8). Change it whenever the notice's meaning
// changes.
export const PRIVACY_VERSION = "2026-11-29";

// The version of the terms of use (/terms). A new account sends it back when
// the person ticks "I agree" at onboarding, and the database keeps it with
// the time (20261129010000_terms_acceptance.sql). Change it whenever the
// terms' meaning changes.
export const TERMS_VERSION = "2026-11-29";
