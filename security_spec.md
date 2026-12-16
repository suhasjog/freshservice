# FreshOps Analytics — Firestore Security Specification

## 1. Data Invariants
1. **Default Deny**: All unmatched paths are denied for read and write.
2. **Primary Owner Protection**: `sujog@cccfpd.org` (with `email_verified == true`) is the immutable primary admin with access to all departments. No Firestore document may be created, updated, or deleted at `/authorizedUsers/sujog@cccfpd.org`.
3. **Verified Identity**: Every authenticated read/write requires `request.auth != null && request.auth.token.email_verified == true && request.auth.token.email is string`.
4. **PII Isolation**: A non-admin user may only `get` their own document at `/authorizedUsers/{their_lowercase_email}` and may never `list` `/authorizedUsers` or read another user's record.
5. **Admin-Only Mutations**: Only verified admins may create, update, delete, or list `/authorizedUsers`, and only verified admins may create or update `/appConfig/settings`.
6. **Self-Lockout Guard**: Admins cannot delete their own document or downgrade their own `role` field.
7. **Strict Schema & Size Bounds**: Every create and update enforces exact allowed/required keys (`hasAll` / `hasOnly` / `affectedKeys().hasOnly()`), strict types, length limits, and bounded arrays (`departments.size() <= 50`, `hiddenViews.size() <= 6`).
8. **Department Consistency**: If `allDepartments == true`, `departments` must be empty. If `allDepartments == false`, `departments` must contain between 1 and 50 non-empty strings (first element checked in rules).
9. **Immutable Audit Fields & Server Timestamps**: `email`, `addedByEmail`, `addedByUid`, and `createdAt` cannot change on update. `createdAt == request.time` on create; `updatedAt == request.time` on create/update.
10. **Singleton Config**: `/appConfig/{configId}` only permits `configId == 'settings'`, never `list`, never `delete`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated read** of `/authorizedUsers/jane@cccfpd.org`.
2. **Unverified email spoofing**: Auth token has `email: "sujog@cccfpd.org"` with `email_verified: false` attempting `list` or `create`.
3. **Self-enrollment / privilege escalation**: Non-admin signed-in user attempting to `create` `/authorizedUsers/attacker@cccfpd.org` with `role: "admin"`.
4. **Cross-user PII read**: Authorized `user` `alice@cccfpd.org` attempting `get` on `/authorizedUsers/bob@cccfpd.org` or `list` on `/authorizedUsers`.
5. **Primary owner takeover**: Secondary `admin` attempting to `create`, `update`, or `delete` `/authorizedUsers/sujog@cccfpd.org`.
6. **Ghost / shadow field injection**: Admin creating `/authorizedUsers/new@cccfpd.org` with extra key `isSuperAdmin: true`.
7. **Audit trail spoofing**: Admin creating `/authorizedUsers/new@cccfpd.org` with `addedByUid: "other-uid"` or `addedByEmail: "sujog@cccfpd.org"`.
8. **Immutable field mutation**: Admin updating `/authorizedUsers/bob@cccfpd.org` to change `addedByEmail`, `addedByUid`, `email`, or `createdAt`.
9. **Client-forged timestamp**: Admin creating or updating with a client-supplied past/future `createdAt` / `updatedAt` instead of `request.time`.
10. **Path ID poisoning**: Admin creating `/authorizedUsers/not-an-email-or-1kb-junk...` or mismatched `email` field vs document ID.
11. **Unbounded array / invalid department state**: Admin creating a user with `allDepartments: false, departments: []` or `departments` of length 51.
12. **Unauthorized config tampering**: Non-admin `user` attempting to `update` `/appConfig/settings`, or an unapproved user attempting to `get` `/appConfig/settings`, or an admin writing to `/appConfig/other` with invalid `hiddenViews`.
