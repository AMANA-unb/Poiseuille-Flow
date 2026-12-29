# Security Specification — Poiseuille Studio (`/studies/{studyId}`)

## 1. Data Invariants
1. **Strict Ownership**: Every document in `/studies/{studyId}` must have `ownerId == request.auth.uid` on creation, and `ownerId` is strictly immutable on updates.
2. **Email Verification Mandate**: All write operations (`create`, `update`, `delete`) require `request.auth.token.email_verified == true`.
3. **Path Variable Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) validates `isValidId(studyId)` (`^[a-zA-Z0-9_\-]+$`, length `<= 128`).
4. **No Blanket List**: `allow list` explicitly evaluates `resource.data.ownerId == request.auth.uid` so queries without a matching `where('ownerId', '==', uid)` filter are rejected at the database layer.
5. **Strict Keys & Anti-Shadow Fields**: `create` enforces exact required & allowed key sets; `update` enforces action-based `affectedKeys().hasOnly(...)` combined with `isValidStudy(incoming())`.
6. **Temporal Integrity**: `createdAt == request.time` on `create` and immutable on `update`; `updatedAt == request.time` on both `create` and `update`.
7. **Bounded Arrays & String Limits**: `title` (1..120), `notes` (0..1000), `shapeType` (1..40), `outerLoop` (3..400 items, first item map), `holes` (0..4 items).
8. **Zero PII Exposure**: Study documents contain only `ownerId` (UID) and engineering geometry/metrics; no email, phone, or address fields are stored.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return `PERMISSION_DENIED`)
1. **Unauthenticated Read/List**: `get` or `list` on `/studies` with `request.auth == null`.
2. **Cross-Tenant Read (`get`)**: Authenticated user B attempts to read `/studies/{studyOwnedByA}`.
3. **Cross-Tenant List Scraping**: Authenticated user B queries `/studies` without `where('ownerId', '==', uidB)` or filtering on `uidA`.
4. **Identity Spoofing on Create**: User A attempts to create `/studies/study_1` with `ownerId: "user_B"`.
5. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to `create` or `update` a study.
6. **Shadow Field Injection**: User A creates or updates a study adding ghost field `isVerified: true` or `role: "admin"`.
7. **ID Poisoning**: User A attempts `create` at `/studies/invalid$id..with..spaces` or a 200-char document ID.
8. **Immutable Field Tampering (`ownerId` / `createdAt`)**: User A attempts to update `ownerId` or `createdAt` on an existing study.
9. **Client Timestamp Forgery**: User A sends a backdated `createdAt` or `updatedAt` instead of `serverTimestamp()`.
10. **Value Poisoning on Update**: User A updates `title` (whitelisted key) with a 500-char string or a boolean instead of a valid `1..120` string.
11. **Array Exhaustion Attack**: User A creates a study with `outerLoop` having 1000 items or `holes` having 10 items.
12. **Cross-Tenant Delete**: Authenticated user B attempts to delete `/studies/{studyOwnedByA}`.
