// For tests of the table screens' API: the cookie jar of a browser that has already typed the tables PIN
// (src/lib/boardLock.ts). The lock itself is tested in boardLock.test.ts.
export function tablesUnlockedHeaders(staffId: () => string | null | undefined) {
  process.env.STAFF_SESSION_SECRET ??= "test-secret-not-real";
  return {
    cookies: async () => {
      const { BOARD_COOKIE, makeBoardUnlock } = await import("../../src/lib/boardLock");
      const id = staffId();
      return { get: (name: string) => (name === BOARD_COOKIE && id ? { value: makeBoardUnlock(id) } : undefined) };
    },
  };
}
