/** Split layout as a tree: a split holds panes or further splits, side by side or stacked. */

export type SplitDirection = "row" | "column";

export interface Split {
  id: number;
  direction: SplitDirection;
  children: LayoutNode[];
  /** relative sizes, one per child */
  sizes: number[];
}

/** A number is a pane id. */
export type LayoutNode = number | Split;

/** Fractions of the whole editor area. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Divider {
  split: Split;
  /** sits between children `index - 1` and `index` */
  index: number;
  /** area of the whole split */
  area: Rect;
  /** fraction of that area before the divider */
  offset: number;
}

/** Halves a pane: the new one goes right of or below it, or `before`: left of or above. */
export function splitPane(
  node: LayoutNode,
  pane: number,
  newPane: number,
  direction: SplitDirection,
  splitId: number,
  before = false
): LayoutNode {
  if (typeof node === "number") {
    if (node !== pane) return node;
    return { id: splitId, direction, children: before ? [newPane, pane] : [pane, newPane], sizes: [1, 1] };
  }
  const at = node.children.indexOf(pane);
  if (at >= 0 && node.direction === direction) {
    const children = [...node.children];
    const sizes = [...node.sizes];
    children.splice(before ? at : at + 1, 0, newPane);
    sizes.splice(at, 1, sizes[at] / 2, sizes[at] / 2);
    return { ...node, children, sizes };
  }
  return {
    ...node,
    children: node.children.map((child) => splitPane(child, pane, newPane, direction, splitId, before)),
  };
}

/** Removes a pane, dissolving any split left with a single child. */
export function removePane(node: LayoutNode, pane: number): LayoutNode | null {
  if (typeof node === "number") return node === pane ? null : node;
  const children: LayoutNode[] = [];
  const sizes: number[] = [];
  node.children.forEach((child, i) => {
    const kept = removePane(child, pane);
    if (kept === null) return;
    // A split that collapsed into our own direction is absorbed into this one.
    if (typeof kept !== "number" && kept.direction === node.direction) {
      const total = kept.sizes.reduce((a, b) => a + b, 0);
      children.push(...kept.children);
      sizes.push(...kept.sizes.map((size) => (size / total) * node.sizes[i]));
    } else {
      children.push(kept);
      sizes.push(node.sizes[i]);
    }
  });
  if (children.length === 0) return null;
  return children.length === 1 ? children[0] : { ...node, children, sizes };
}

export function resizeSplit(node: LayoutNode, splitId: number, sizes: number[]): LayoutNode {
  if (typeof node === "number") return node;
  if (node.id === splitId) return { ...node, sizes };
  return { ...node, children: node.children.map((child) => resizeSplit(child, splitId, sizes)) };
}

export function computeLayout(root: LayoutNode) {
  const panes = new Map<number, Rect>();
  const dividers: Divider[] = [];

  const visit = (node: LayoutNode, area: Rect) => {
    if (typeof node === "number") {
      panes.set(node, area);
      return;
    }
    const total = node.sizes.reduce((a, b) => a + b, 0);
    let offset = 0;
    node.children.forEach((child, index) => {
      const share = node.sizes[index] / total;
      if (index > 0) dividers.push({ split: node, index, area, offset });
      visit(
        child,
        node.direction === "row"
          ? { x: area.x + offset * area.w, y: area.y, w: share * area.w, h: area.h }
          : { x: area.x, y: area.y + offset * area.h, w: area.w, h: share * area.h }
      );
      offset += share;
    });
  };

  visit(root, { x: 0, y: 0, w: 1, h: 1 });
  return { panes, dividers };
}
