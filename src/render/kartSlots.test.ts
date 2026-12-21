import { describe, expect, it } from 'vitest';
import { createKartSlots } from './kartSlots';

/** A made-up view: what it was made for, and what it shows now (null hidden). */
interface FakeView {
  made: string;
  shown: string | null;
  dropped: boolean;
}

function slots() {
  const made: FakeView[] = [];
  const kept = createKartSlots<FakeView, string>({
    make: (item) => {
      const view = { made: item[0]!, shown: null, dropped: false };
      made.push(view);
      return view;
    },
    // A view fits an item of its own colour: the item's first letter.
    fits: (view, item) => view.made === item[0],
    show: (view, item) => (view.shown = item),
    drop: (view) => (view.dropped = true),
  });
  return { kept, made };
}

describe('the kart views kept by slot (M8.7d-fixes: setKarts and setRacers)', () => {
  it('a null before a kart not made yet leaves no hole: every view listed is a view', () => {
    const { kept } = slots();
    kept.set([null, 'r1', null, 'b3']);
    const views = kept.views();
    expect(views).toHaveLength(2);
    expect(views.every((view) => view !== undefined && view !== null)).toBe(true);
    expect(views.map((view) => view.shown)).toEqual(['r1', 'b3']);
  });

  it('a null hides the view in its slot; one left out is hidden too; a later kart shows it again', () => {
    const { kept, made } = slots();
    kept.set(['r0', 'g1', 'b2']);
    kept.set([null, 'g1+']);
    expect(made.map((view) => view.shown)).toEqual([null, 'g1+', null]);
    kept.set(['r0+', null, 'b2+']);
    expect(made.map((view) => view.shown)).toEqual(['r0+', null, 'b2+']);
    // Each slot's view made once.
    expect(made).toHaveLength(3);
  });

  it('a slot whose kart changes colour gets a new view, the old one dropped', () => {
    const { kept, made } = slots();
    kept.set(['r0', 'g1']);
    kept.set(['r0', 'b1']);
    expect(made).toHaveLength(3);
    expect(made[1]!.dropped).toBe(true);
    expect(kept.views().map((view) => view.shown)).toEqual(['r0', 'b1']);
    expect(kept.views()).not.toContain(made[1]);
  });

  it('any mix of nulls and karts, in any order, across calls, never lists a hole', () => {
    const { kept } = slots();
    const colours = ['r', 'g', 'b'];
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let call = 0; call < 200; call++) {
      const length = Math.floor(next() * 9);
      const items = Array.from({ length }, (_, k) => (next() < 0.4 ? null : `${colours[Math.floor(next() * 3)]}${k}`));
      kept.set(items);
      const views = kept.views();
      expect(views.every((view) => view !== undefined && !view.dropped)).toBe(true);
      // What is shown is what was given, slot by slot; nothing beyond the list.
      const shown = views.filter((view) => view.shown !== null).map((view) => view.shown);
      expect(shown.sort()).toEqual(items.filter((item): item is string => item !== null).sort());
    }
  });

  it('an empty list hides every view', () => {
    const { kept, made } = slots();
    kept.set([null, null, 'r2', 'g3']);
    kept.set([]);
    expect(made.map((view) => view.shown)).toEqual([null, null]);
    expect(kept.views()).toHaveLength(2);
  });
});
