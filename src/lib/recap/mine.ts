import { favoriteIds, hiddenSwimmers } from "@/lib/auth/profiles";
import { inScope, swimmerScope, type Viewer } from "@/lib/auth/viewer";
import { loadAllSwimmerMeets, type SwimmerMeets } from "./data";

/** Swimmers you manage first, then your favorites. */
export async function myRecaps(viewer: Viewer): Promise<SwimmerMeets[]> {
  const scope = await swimmerScope(viewer);
  const managed = await loadAllSwimmerMeets(scope);
  if (scope === "all" || !viewer.user) return managed;
  const [followed, hidden] = await Promise.all([favoriteIds(viewer.user.id), hiddenSwimmers()]);
  const others = (followed ?? []).filter((id) => !inScope(scope, id) && !hidden.has(id));
  return [...managed, ...(await loadAllSwimmerMeets(others))];
}
