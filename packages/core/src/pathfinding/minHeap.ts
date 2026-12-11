/**
 * Lightweight binary min-heap keyed by numeric `f` score with FIFO tie-breaking
 * for deterministic O(log N) A* open-set operations.
 */
export interface ScoredNode {
  readonly f: number;
}

interface HeapEntry<T extends ScoredNode> {
  item: T;
  seq: number;
}

function isBefore<T extends ScoredNode>(a: HeapEntry<T>, b: HeapEntry<T>): boolean {
  return a.item.f < b.item.f || (a.item.f === b.item.f && a.seq < b.seq);
}

export class BinaryMinHeap<T extends ScoredNode> {
  private readonly entries: HeapEntry<T>[] = [];
  private nextSeq = 0;

  public get size(): number {
    return this.entries.length;
  }

  public push(item: T): void {
    const entries = this.entries;
    const entry: HeapEntry<T> = { item, seq: this.nextSeq++ };
    let idx = entries.length;
    entries.push(entry);
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      const parent = entries[parentIdx]!;
      if (!isBefore(entry, parent)) {
        break;
      }
      entries[idx] = parent;
      entries[parentIdx] = entry;
      idx = parentIdx;
    }
  }

  public pop(): T | undefined {
    const entries = this.entries;
    const len = entries.length;
    if (len === 0) {
      return undefined;
    }
    const top = entries[0]!.item;
    const last = entries.pop()!;
    const nextLen = len - 1;
    if (nextLen > 0) {
      entries[0] = last;
      let idx = 0;
      while (true) {
        const leftIdx = (idx << 1) + 1;
        if (leftIdx >= nextLen) {
          break;
        }
        const rightIdx = leftIdx + 1;
        let smallestIdx = leftIdx;
        if (rightIdx < nextLen && isBefore(entries[rightIdx]!, entries[leftIdx]!)) {
          smallestIdx = rightIdx;
        }
        if (!isBefore(entries[smallestIdx]!, last)) {
          break;
        }
        entries[idx] = entries[smallestIdx]!;
        entries[smallestIdx] = last;
        idx = smallestIdx;
      }
    }
    return top;
  }
}

/**
 * Exact integer key for 2D tile coordinates in [-32768, 32767] without string allocation.
 */
export function numericCoordKey(tx: number, ty: number): number {
  return (ty + 32768) * 65536 + (tx + 32768);
}
