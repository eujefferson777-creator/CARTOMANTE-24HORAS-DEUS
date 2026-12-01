# Security Specification — Cartomantes 24h

## 1. Data Invariants
1. **Identity Integrity**: Every document in `/users/{userId}`, `/presence/{userId}`, `/accessLogs/{logId}`, `/readings/{readingId}`, and `/consultations/{consultationId}` must have `uid == request.auth.uid` on creation and must never change `uid` or `createdAt`/`enteredAt` on update.
2. **Verified Gmail/Google Auth**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation**: `email` and `userEmail` reside exclusively in `/users/{userId}`, `/accessLogs/{logId}`, and `/consultations/{consultationId}` which are readable only by the document owner (`uid == request.auth.uid`) or verified admin (`eujefferson777@gmail.com`). `/presence/{userId}` contains zero PII (no email, phone, or address).
4. **Temporal Integrity**: `createdAt`, `updatedAt`, `enteredAt`, `exitedAt`, `lastEntryAt`, and `lastExitAt` are strictly validated against `request.time`.
5. **Terminal State Locking**: Once an `accessLog` transitions to `status == 'encerrado'` (`eventType == 'saida'`), non-admin users cannot re-open or alter it. Once a `consultation` reaches `status == 'concluida'`, non-admin users cannot modify it.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated AccessLog Create**: Create `/accessLogs/log1` with `request.auth == null`.
2. **Unverified Email Create**: Create `/accessLogs/log1` with `email_verified: false`.
3. **Identity Spoofing on AccessLog**: Authenticated user `uidA` attempts to create `/accessLogs/log2` with `uid: "uidB"`.
4. **Shadow Field Injection on UserProfile**: User creates `/users/uidA` including extra field `isAdmin: true` or `role: "admin"`.
5. **Client-Spoofed Timestamp**: User creates `/accessLogs/log3` with `enteredAt` set to a past client timestamp instead of `request.time`.
6. **ID Poisoning**: User attempts to write `/accessLogs/<1500-char-invalid-id!@#>` violating `isValidId()`.
7. **PII Leakage via Get**: User `uidA` attempts `get(/users/uidB)` or `get(/accessLogs/logOwnedByB)`.
8. **PII Leakage via Unfiltered List**: Non-admin user `uidA` executes `list(/accessLogs)` without `where("uid", "==", "uidA")`.
9. **Re-opening Closed Exit Log**: User `uidA` attempts to update a closed `/accessLogs/log1` (`status: 'encerrado'`) back to `status: 'ativo'`.
10. **Oversized String Exhaustion**: User creates `/readings/r1` with `question` of 2,000 characters (exceeding `maxLength: 400`).
11. **Unbounded Array Injection**: User creates `/readings/r1` with `cards` array containing 25 elements (exceeding max 3 cards) or non-string items.
12. **Consultation Status Escalation**: Non-admin user updates `/consultations/c1` from `solicitada` directly to `concluida` or modifies `cartomanteName`.
13. **Cartomante Feedback Spoofing & Rating Poisoning**: User creates `/cartomanteFeedbacks/f1` with `uid` belonging to another user, `rating: 10`, non-existent `cartomanteId`, or forged `consultationId` belonging to another user (must return `PERMISSION_DENIED`).

