import { checkItems } from '../testing/racersCheck';

// Seed 7, the pinned race's; and 12 and 17, where racers slid off the inside of the road before they had care (`items/racerCare.ts`).
checkItems([7, 12, 17]);
