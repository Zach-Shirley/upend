/** Looks for the block. Each opens once you own `need` gems. Colours only: the rules never change. */
export interface Skin { name: string; need: number; body: number; seam: number; metal: number; rough: number; rainbow?: boolean }
export const SKINS: Skin[] = [
  { name: 'Midnight', need: 0, body: 0x0d0a0e, seam: 0xff2d55, metal: 0.92, rough: 0.16 },
  { name: 'Sunshine', need: 2, body: 0xffa812, seam: 0xfff0a0, metal: 0.55, rough: 0.25 },
  { name: 'Ocean', need: 5, body: 0x0b5ee0, seam: 0x7df0ff, metal: 0.55, rough: 0.2 },
  { name: 'Lime', need: 10, body: 0x3fc02a, seam: 0xf2ff7a, metal: 0.35, rough: 0.3 },
  { name: 'Bubblegum', need: 17, body: 0xff5fae, seam: 0xffe3f4, metal: 0.15, rough: 0.35 },
  { name: 'Lava', need: 26, body: 0x2a0c04, seam: 0xff7a12, metal: 0.7, rough: 0.45 },
  { name: 'Snow', need: 37, body: 0xe8f1ff, seam: 0x4ab8ff, metal: 0.1, rough: 0.3 },
  { name: 'Galaxy', need: 52, body: 0x3b1a96, seam: 0xff8af5, metal: 0.8, rough: 0.18 },
  { name: 'Rainbow', need: 69, body: 0x141018, seam: 0xffffff, metal: 0.9, rough: 0.15, rainbow: true },
];
/** The block that `gems` just opened, if this gem was the one that did it. */
export const openedBy = (gems: number) => SKINS.findIndex(s => s.need > 0 && s.need === gems);
/** Gems still needed for the next block, or null when every block is open. */
export const nextSkin = (gems: number) => SKINS.find(s => s.need > gems) ?? null;
