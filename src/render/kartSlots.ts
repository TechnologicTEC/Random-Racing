/**
 * Kart views kept by slot (the world view's `setKarts`, M8.7b, and `setRacers`, M7.5b): the view for slot k is made the
 * first time slot k has a kart to show, and made again if its kart no longer fits it (another colour). A null, or a slot
 * left out of the list, hides that slot's view. Pure, so it is tested without a graphics card.
 */
export interface KartSlotsOptions<V, T> {
  /** A new view for an item in slot `slot` (0 the list's first). */
  make: (item: T, slot: number) => V;
  /** Whether a view made earlier can show this item (its colour the same). */
  fits: (view: V, item: T) => boolean;
  /** Shows the item in the view, or hides the view for null. */
  show: (view: V, item: T | null) => void;
  /** Lets a view go that no longer fits its slot. */
  drop: (view: V) => void;
}

export interface KartSlots<V, T> {
  /** One item a slot, in slot order; null or left out hides that slot's view. */
  set(items: readonly (T | null)[]): void;
  /** Every view made and still kept, in slot order. */
  views(): V[];
}

export function createKartSlots<V, T>(options: KartSlotsOptions<V, T>): KartSlots<V, T> {
  const { make, fits, show, drop } = options;
  // By slot, with no holes: a slot with no view yet is simply not in the map (M8.7d found a list with holes here, a
  // null before a kart not made yet, that stopped a watcher's page drawing).
  const kept = new Map<number, V>();
  return {
    set(items) {
      items.forEach((item, k) => {
        let view = kept.get(k);
        if (view !== undefined && item !== null && !fits(view, item)) {
          drop(view);
          kept.delete(k);
          view = undefined;
        }
        if (view === undefined) {
          if (item === null) return;
          view = make(item, k);
          kept.set(k, view);
        }
        show(view, item);
      });
      for (const [k, view] of kept) if (k >= items.length) show(view, null);
    },
    views: () => [...kept.entries()].sort((a, b) => a[0] - b[0]).map(([, view]) => view),
  };
}
