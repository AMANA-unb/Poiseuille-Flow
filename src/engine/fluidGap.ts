import type { Point2D, HoleLoop } from '../types/duct';

// All rings are oriented with the fluid on the left. Coordinates are local
// so translations of the drawing do not contaminate area and normal tests.
interface Vertex extends Point2D {
  ring: number;
  ix: number; iy: number; // unit tangent into the vertex
  ox: number; oy: number; // unit tangent out of the vertex
  turn: number;
}
interface Edge {
  a: Vertex; b: Vertex; len: number;
}
interface Tree {
  x0: number; y0: number; x1: number; y1: number;
  ring: number;
  edges?: Edge[];
  left?: Tree; right?: Tree;
}

function build(edges: Edge[]): Tree {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let ring = edges[0].a.ring;
  for (const {a, b} of edges) {
    x0 = Math.min(x0, a.x, b.x);
    y0 = Math.min(y0, a.y, b.y);
    x1 = Math.max(x1, a.x, b.x);
    y1 = Math.max(y1, a.y, b.y);
    if (ring !== a.ring) ring = -1;
  }
  const node: Tree = { x0, y0, x1, y1, ring };
  if (edges.length <= 8) node.edges = edges;
  else {
    const axis = x1 - x0 >= y1 - y0 ? 'x' : 'y';
    edges.sort((u, v) => (u.a[axis] + u.b[axis]) - (v.a[axis] + v.b[axis]));
    const mid = edges.length >> 1;
    node.left = build(edges.slice(0, mid));
    node.right = build(edges.slice(mid));
  }
  return node;
}

// Minimum support width of a CCW convex polygon. The antipodal index
// advances monotonically, including across collinear subdivisions.
function convexWidth(v: Vertex[]): number {
  const n = v.length;
  let best = Infinity, j = 1;
  for (let i = 0; i < n; ++i) {
    const a = v[i];
    const height = (k: number) => {
      const b = v[k % n];
      return a.ox * (b.y - a.y) - a.oy * (b.x - a.x);
    };
    j = Math.max(i + 1, j);
    while (j + 1 < i + n && height(j + 1) >= height(j)) ++j;
    best = Math.min(best, height(j));
  }
  return best;
}

function lowerBound2(p: Vertex, t: Tree): number {
  const x = Math.max(0, t.x0 - p.x, p.x - t.x1);
  const y = Math.max(0, t.y0 - p.y, p.y - t.y1);
  return x * x + y * y;
}

// The open chord must not enter another solid or exit a nonconvex outer
// ring. Test only candidates shorter than the current bound.
function obstructed(t: Tree, p: Vertex, dx: number, dy: number, end: Edge,
                    q: Vertex | undefined, eps: number): boolean {
  const x = p.x + dx, y = p.y + dy;
  if (t.x0 > Math.max(p.x, x) || t.x1 < Math.min(p.x, x) ||
      t.y0 > Math.max(p.y, y) || t.y1 < Math.min(p.y, y)) return false;
  if (!t.edges) return obstructed(t.left!, p, dx, dy, end, q, eps) ||
                       obstructed(t.right!, p, dx, dy, end, q, eps);
  for (const e of t.edges) {
    const {a,b} = e;
    if (e === end || a === p || b === p || a === q || b === q) continue;
    // Distances from endpoints of the chord to the edge support.
    const f = a.ox * (p.y - a.y) - a.oy * (p.x - a.x);
    const g = a.ox * (y - a.y) - a.oy * (x - a.x);
    if ((f > eps && g > eps) || (f < -eps && g < -eps)) continue;
    const u = dx * (a.y - p.y) - dy * (a.x - p.x);
    const v = dx * (b.y - p.y) - dy * (b.x - p.x);
    if ((u > 0 && v > 0) || (u < 0 && v < 0)) continue;
    // Also handle a collinear but disjoint segment.
    const sa = dx * (a.x - p.x) + dy * (a.y - p.y);
    const sb = dx * (b.x - p.x) + dy * (b.y - p.y);
    if (Math.max(sa, sb) > 0 && Math.min(sa, sb) < dx * dx + dy * dy) return true;
  }
  return false;
}

/**
 * Geometric resolution indicator in mm for validated simple polygon rings.
 * For a convex, unperforated section use minimum support width. Otherwise
 * seek positive local minima of boundary-to-boundary distance through fluid.
 * A minimum between line segments has a vertex endpoint (also for parallel
 * segments), necessarily a reflex fluid vertex at a genuine constriction.
 * A narrowing into an isolated convex tip is deliberately not treated as a
 * zero gap. This is not a bound on field or quadrature error.
 */
export function minimumFluidGap(outer: Point2D[], holes: HoleLoop[]): number | undefined {
  if (outer.length < 3) return undefined;
  // A deterministic origin avoids dependence on which vertex was listed
  // first, especially when the gap is exactly at a resolution threshold.
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (const {x,y} of outer) {
    xmin = Math.min(xmin,x); xmax = Math.max(xmax,x);
    ymin = Math.min(ymin,y); ymax = Math.max(ymax,y);
  }
  const cx = xmin + (xmax-xmin)/2, cy = ymin + (ymax-ymin)/2;
  const loops = [outer, ...holes.map(h => h.points)];
  const rings: Vertex[][] = [];
  const obstacles: boolean[] = [];
  const edges: Edge[] = [];
  const angleTol = 64 * Number.EPSILON;
  let scale = 0;
  for (let ring = 0; ring < loops.length; ++ring) {
    const v = loops[ring].map(({x,y}) =>
      ({x: x-cx, y: y-cy, ring, ix: 0, iy: 0, ox: 0, oy: 0, turn: 0}));
    const n = v.length;
    if (n < 3) return undefined;
    let area2 = 0;
    for (let i = 0; i < n; ++i) {
      const a = v[i], b = v[(i+1)%n];
      // Subtract a point of this ring before summing, even for a small
      // obstacle far from the origin of the section.
      area2 += (a.x-v[0].x)*(b.y-v[0].y) - (a.y-v[0].y)*(b.x-v[0].x);
      scale = Math.max(scale, Math.abs(a.x), Math.abs(a.y));
    }
    if (!Number.isFinite(area2) || area2 === 0) return undefined;
    if ((area2 > 0) !== (ring === 0)) v.reverse();
    for (let i = 0; i < n; ++i) {
      const a = v[i], b = v[(i+1)%n];
      const len = Math.hypot(b.x-a.x, b.y-a.y);
      if (!(len > 0)) return undefined;
      a.ox = b.ix = (b.x-a.x)/len;
      a.oy = b.iy = (b.y-a.y)/len;
      edges.push({a,b,len});
    }
    for (const p of v) p.turn = p.ix * p.oy - p.iy * p.ox;
    obstacles.push(ring > 0 && v.every(p => p.turn <= angleTol));
    rings.push(v);
  }
  if (rings.length === 1 && rings[0].every(p => p.turn >= -angleTol)) {
    const width = convexWidth(rings[0]);
    return width > 0 ? width : undefined;
  }
  const tree = build(edges);
  const eps = 64 * Number.EPSILON * scale;
  let best2 = Infinity;
  function visit(t: Tree, p: Vertex): void {
    if (t.ring === p.ring && obstacles[p.ring]) return;
    if (lowerBound2(p,t) >= best2) return;
    // First variation at p. Both adjacent boundary segments must run
    // away from the opposite wall. Prune boxes outside that normal cone.
    const x0 = t.x0 - p.x, x1 = t.x1 - p.x, y0 = t.y0 - p.y, y1 = t.y1 - p.y;
    if (p.ix * (p.ix > 0 ? x1 : x0) + p.iy * (p.iy > 0 ? y1 : y0) < -eps ||
        p.ox * (p.ox > 0 ? x0 : x1) + p.oy * (p.oy > 0 ? y0 : y1) > eps) return;
    if (!t.edges) {
      const a = t.left!, b = t.right!;
      if (lowerBound2(p,a) < lowerBound2(p,b)) { visit(a,p); visit(b,p); }
      else { visit(b,p); visit(a,p); }
      return;
    }
    for (const e of t.edges) {
      const {a,b,len} = e;
      if (a === p || b === p || (a.ring === p.ring && obstacles[p.ring])) continue;
      const s = (p.x - a.x) * a.ox + (p.y - a.y) * a.oy;
      const q = s <= eps ? a : s >= len - eps ? b : undefined;
      const dx = q ? q.x - p.x : (a.x - p.x) + s * a.ox;
      const dy = q ? q.y - p.y : (a.y - p.y) + s * a.oy;
      const d2 = dx*dx + dy*dy;
      if (d2 >= best2 || d2 <= 0) continue;
      if (p.ix*dx + p.iy*dy < -eps || p.ox*dx + p.oy*dy > eps) continue;
      if (q) {
        if (q.turn > angleTol || q.ix*dx + q.iy*dy > eps || q.ox*dx + q.oy*dy < -eps) continue;
        if (Math.abs(q.turn) <= angleTol && q.oy*dx - q.ox*dy <= 0) continue;
      } else if (a.oy*dx - a.ox*dy <= 0) continue;
      if (!obstructed(tree,p,dx,dy,e,q,eps)) best2 = d2;
    }
  }
  for (const v of rings) for (const p of v) if (p.turn < -angleTol) visit(tree,p);
  return Number.isFinite(best2) ? Math.sqrt(best2) : undefined;
}
