// Who may open which of a season's screens, by what the device is unlocked for.

/**
 * Which of a season's screens a device may open (`page` is the path after the season's own).
 * Admins: all. Full stats: everything but Admin and Track Stats. Stats entry: Track Stats and the games.
 */
export function mayOpen(page: string, can: { canAdmin: boolean; canRecord: boolean; canSeeAll: boolean }) {
  if (can.canAdmin) return true;
  const first = page.split("/")[0];
  if (first === "admin") return false;
  if (first === "record") return can.canRecord;
  if (first === "games") return can.canRecord || can.canSeeAll;
  return can.canSeeAll;
}
