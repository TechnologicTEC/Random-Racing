import { ITEM_ICONS, type ActingKind, type ItemCard } from './itemCard';

/** The item card's place in the page's markup, the bottom left corner (M9.9): what `createItemCardView` fills in. */
export const ITEM_CARD_MARKUP = `
    <div class="world-card world-item" data-ref="item" data-testid="item-card" hidden>
      <p class="world-item-alert" data-part="alert" data-testid="item-alert" role="status" hidden></p>
      <div class="world-item-held" data-part="held" hidden>
        <span class="world-item-icon" data-part="icon" data-testid="item-icon" aria-hidden="true"></span>
        <div class="world-item-words">
          <p class="world-item-line"><span class="world-item-name" data-part="name" data-testid="item-name"></span><kbd class="world-item-key" data-part="key" data-testid="item-key"></kbd></p>
          <p class="world-item-hint" data-part="hint" data-testid="item-hint" hidden></p>
        </div>
      </div>
      ${(['gale', 'gust', 'bubble'] satisfies ActingKind[])
        .map((kind) => `<p class="world-item-acting" data-acting="${kind}" data-testid="item-acting" hidden><span></span><span class="world-item-bar"><span></span></span></p>`)
        .join('')}
    </div>`;

/** Writes an item card out, each part only when it changes; hides it for null. */
export interface ItemCardView {
  show(card: ItemCard | null): void;
  /** Fetches the items' pictures, all ten, so the first roll has each at once. */
  loadIcons(): void;
}

/** @param base the game's own address, which `public/` is served under */
export function createItemCardView(box: HTMLElement, base: string): ItemCardView {
  const part = (name: string): HTMLElement => box.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
  const [alert, held, icon, name, key, hint] = ['alert', 'held', 'icon', 'name', 'key', 'hint'].map(part) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const acting = [...box.querySelectorAll<HTMLElement>('[data-acting]')];
  const address = (file: string): string => `${base}items/icons/${file}`;
  /** A line of text, out of the way when there is none. */
  const write = (element: HTMLElement, text: string): void => {
    if (element.textContent !== text) element.textContent = text;
    element.hidden = text === '';
  };
  let iconShown = '';
  /** Which picture of a roll was shown last, 0 for none. */
  let countShown = 0;
  /** Kept, so the browser keeps the pictures ready to draw: one that came late would leave a gap in the roll. */
  const pictures: HTMLImageElement[] = [];
  /**
   * The picture's small movement (M9.16), its look in the style sheet: a step for each new one of a roll, two of a kind
   * in turn since a movement named again does not start again; a bounce as it lands. None for a card that was away
   * meanwhile, nor left behind for the next item.
   */
  const move = (card: ItemCard): void => {
    const count = card.rolling?.count ?? 0;
    if (count > 0) {
      if (count !== countShown) icon.dataset.move = icon.dataset.move === 'step' ? 'step-again' : 'step';
    } else if (!card.held) delete icon.dataset.move;
    else if (countShown > 0) icon.dataset.move = 'land';
    countShown = count;
  };
  return {
    show(card) {
      box.hidden = !card?.shown;
      if (!card?.shown) {
        delete icon.dataset.move;
        countShown = 0;
        return;
      }
      write(alert, card.alert);
      const picture = card.rolling ?? card.held;
      held.hidden = picture === null;
      held.toggleAttribute('data-rolling', card.rolling !== null);
      if (picture) {
        // The pictures are white on a black square: used as a mask by their brightness, in the card's own teal.
        if (iconShown !== picture.icon) icon.style.maskImage = `url("${address(picture.icon)}")`;
        iconShown = picture.icon;
        write(name, card.held?.name ?? '');
        write(key, card.held?.key ?? '');
        write(hint, card.held?.hint ?? '');
      }
      move(card);
      for (const row of acting) {
        const now = card.acting.find((item) => item.kind === row.dataset.acting);
        row.hidden = !now;
        if (!now) continue;
        const [label, bar] = row.children as unknown as [HTMLElement, HTMLElement];
        if (label.textContent !== now.name) label.textContent = now.name;
        (bar.firstElementChild as HTMLElement).style.transform = `scaleX(${now.left.toFixed(3)})`;
      }
    },
    loadIcons() {
      if (pictures.length > 0) return;
      for (const file of Object.values(ITEM_ICONS)) {
        const picture = new Image();
        // As a mask is fetched, so the browser keeps the one copy for both.
        picture.crossOrigin = 'anonymous';
        picture.src = address(file);
        pictures.push(picture);
      }
    },
  };
}
