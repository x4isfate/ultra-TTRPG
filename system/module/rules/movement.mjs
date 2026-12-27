/**
 * Action points for movement. One point buys a run of up to `speed` hexes. The unused part of a run
 * can be walked until the fighter does something else: spending a point on any action clears it.
 */
export function chargeMove({ ap, steps = 0, moved = 0 }, hexes, speed) {
  if ( hexes <= 0 ) return { ap, steps, moved, cost: 0, lacking: 0 };
  let left = steps;
  let cost = 0;
  if ( hexes > left ) {
    cost = Math.ceil((hexes - left) / speed);
    left += cost * speed;
  }
  return {
    ap: Math.max(0, ap - cost),
    steps: left - hexes,
    moved: moved + hexes,
    cost,
    lacking: Math.max(0, cost - ap)
  };
}
