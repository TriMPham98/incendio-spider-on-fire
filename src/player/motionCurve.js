// Join unevenly spaced poses without stopping at every key. The harmonic
// mean keeps the tangent below twice either speed. At a reversal or hold,
// arrive at rest so a joint never overshoots the authored range.
function tangent(a, b) {
  return a * b > 0 ? 2 * a * b / (a + b) : 0;
}

export function poseSegment(u, span, before, start, end, after, prevSpan, nextSpan) {
  if (u <= 0 || start === end) return start;
  if (u >= 1) return end;
  const v = (end - start) / span;
  const enter = prevSpan ? tangent((start - before) / prevSpan, v) : 0;
  const leave = nextSpan ? tangent(v, (after - end) / nextSpan) : 0;
  return start + (end - start) * u * u * (3 - 2 * u)
    + span * u * (1 - u) * ((1 - u) * enter - u * leave);
}
