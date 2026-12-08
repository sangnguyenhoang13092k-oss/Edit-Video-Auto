# Security Specification (Phase 0)

## 1. Data Invariants
- Every document under `/users/{userId}/workspaces/{workspaceId}` and `/users/{userId}/templates/{templateId}` must belong exclusively to `request.auth.uid == userId` with a verified email (`request.auth.token.email_verified == true`).
- `ownerId` must always equal `request.auth.uid` on create and remain immutable on update.
- `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time` on both create and update.
- All document IDs (`userId`, `workspaceId`, `templateId`) must pass `isValidId()` (`^[a-zA-Z0-9_\-]+$`, length <= 128).
- All arrays (`relativePaths`, `mediaSlots`, `textNodes`, `compoundClips`, `missingAssets`) are strictly bounded (`<= 250` or `<= 50`) to prevent unbounded payload attacks.

## 2. Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read or write to `/users/u1/workspaces/default`.
2. Unverified email user (`email_verified: false`) attempting create/update.
3. Cross-user access: user `u2` reading or listing `/users/u1/templates`.
4. Identity spoofing: user `u1` creating workspace with `ownerId: "u2"`.
5. Shadow field injection on create: extra field `isAdmin: true`.
6. Shadow field injection on update: modifying `ownerId` or `createdAt`.
7. Oversized `sourceFolder` string (> 500 chars).
8. Malicious path ID (`workspaceId` containing 300 characters or invalid symbols).
9. Backdated timestamp (`updatedAt` set to client timestamp instead of `request.time`).
10. Unbounded array attack (`relativePaths` with 300+ entries).
11. Type mismatch (`canvasWidth` passed as string instead of number).
12. Write to catch-all unmapped collection (`/admin/secrets`).
