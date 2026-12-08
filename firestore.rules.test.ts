// Security rules verification cases matching security_spec.md Dirty Dozen payloads
export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Unauthenticated read/write to workspace', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified email user write', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Cross-user template list', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Identity spoofing ownerId mismatch', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Shadow field isAdmin on create', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Immutable ownerId/createdAt mutation on update', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Oversized sourceFolder > 500 chars', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Invalid path ID characters', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Client backdated updatedAt timestamp', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Unbounded relativePaths array > 250', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Invalid canvasWidth type string', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Write to unmapped catch-all path', expected: 'PERMISSION_DENIED' },
] as const;
