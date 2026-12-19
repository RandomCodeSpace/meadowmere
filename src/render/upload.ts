// Sending part of an instance buffer to the graphics card without creating
// anything: three.js keeps a list of ranges to upload and empties it after
// each upload, and its own helper allocates a new range object every call.
// These buffers are refilled every frame, so one reusable range each is kept.

import type * as THREE from 'three';

interface Range {
  start: number;
  count: number;
}

const ranges = new WeakMap<THREE.BufferAttribute, Range>();

/** Marks the first `items` entries (each `size` numbers long) of an attribute for upload. */
export function uploadFirst(attribute: THREE.BufferAttribute, items: number, size: number): void {
  let range = ranges.get(attribute);
  if (!range) {
    range = { start: 0, count: 0 };
    ranges.set(attribute, range);
  }
  range.start = 0;
  range.count = items * size;
  const list = attribute.updateRanges;
  list.length = 0;
  list.push(range);
  attribute.needsUpdate = true;
}
