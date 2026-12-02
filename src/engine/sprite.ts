// pygame 1.9.1 lib/sprite.py: Sprite and OrderedUpdates (the only group type the game uses).
import type { Rect } from './rect.ts';
import type { Surface } from './surface.ts';

/** A group, or a (nested) list of groups, as accepted by Sprite.add. */
export type GroupArg = OrderedUpdates | readonly GroupArg[];

export class Sprite {
  // sprite.py:112 `self.__g = {}` (insertion-ordered; kill() order does not change results).
  private readonly __g = new Map<OrderedUpdates, 0>();
  image!: Surface;
  rect!: Rect;

  /** sprite.py:111-113 `Sprite.__init__(self, *groups)`: `if groups: self.add(groups)`. */
  constructor(...groups: GroupArg[]) {
    if (groups.length) this.add(groups);
  }

  /** sprite.py:115-129. A non-group argument is treated as a sequence and recursed into. */
  add(...groups: GroupArg[]): void {
    for (const group of groups) {
      if (group instanceof OrderedUpdates) {
        if (!this.__g.has(group)) {
          group.add_internal(this);
          this.add_internal(group);
        }
      } else this.add(...group);
    }
  }

  add_internal(group: OrderedUpdates): void {
    this.__g.set(group, 0);
  }

  remove_internal(group: OrderedUpdates): void {
    this.__g.delete(group);
  }

  update(): void {}

  /** sprite.py:186-191 `alive()`: True while the sprite belongs to any group. */
  alive(): boolean {
    return this.__g.size !== 0;
  }

  /** sprite.py:165-176. */
  kill(): void {
    for (const c of [...this.__g.keys()]) c.remove_internal(this);
    this.__g.clear();
  }
}

/**
 * sprite.py OrderedUpdates(RenderUpdates(Group(AbstractGroup))).
 * pygame keeps `spritedict` plus `_spritelist` (append on add, list.remove on
 * remove). A sprite is added only when it is not yet a member, so the list is
 * always the members in insertion order: exactly the key order of an
 * insertion-ordered Map. The port keeps only the Map, so a removal is O(1)
 * instead of O(n) (Phase 5 performance: clear_sprites on a 700-tile level).
 */
export class OrderedUpdates implements Iterable<Sprite> {
  private readonly spritedict = new Map<Sprite, 0>();

  /** OrderedUpdates.sprites(): a copy of the list, in insertion order. */
  sprites(): Sprite[] {
    return [...this.spritedict.keys()];
  }

  add_internal(sprite: Sprite): void {
    // A duplicate would append a second list entry in pygame; the game never does it.
    if (this.spritedict.has(sprite)) throw new Error('OrderedUpdates: duplicate add_internal is not modelled');
    this.spritedict.set(sprite, 0);
  }

  remove_internal(sprite: Sprite): void {
    if (!this.spritedict.delete(sprite)) throw new Error('KeyError: sprite not in group');
  }

  has_internal(sprite: Sprite): boolean {
    return this.spritedict.has(sprite);
  }

  /** `for s in group` iterates over a snapshot (sprite.py:301). */
  [Symbol.iterator](): Iterator<Sprite> {
    return this.sprites()[Symbol.iterator]();
  }

  /** `len(group)`. */
  get length(): number {
    return this.spritedict.size;
  }

  /** `bool(group)` / `not group` (sprite.py __nonzero__). */
  nonzero(): boolean {
    return this.spritedict.size !== 0;
  }
}
