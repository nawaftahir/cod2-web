export interface DiffLine {
  readonly kind: 'same' | 'added' | 'removed';
  readonly text: string;
}

/** Past this many line pairs the changed part is shown as one block. */
const MAX_PAIRS = 4_000_000;

/** Line by line changes from one text to another. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const rows = endA - start;
  const cols = endB - start;
  const width = cols + 1;
  const compare = rows * cols <= MAX_PAIRS;
  // Longest common run of lines from each pair on
  const common = new Uint32Array(compare ? (rows + 1) * width : 0);
  if (compare) {
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        common[i * width + j] =
          a[start + i] === b[start + j]
            ? common[(i + 1) * width + j + 1] + 1
            : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
      }
    }
  }

  const out: DiffLine[] = a.slice(0, start).map((text) => ({ kind: 'same', text }));
  let i = 0;
  let j = 0;
  while (i < rows || j < cols) {
    if (compare && i < rows && j < cols && a[start + i] === b[start + j]) {
      out.push({ kind: 'same', text: a[start + i] });
      i++;
      j++;
    } else if (
      i < rows &&
      (!compare || j >= cols || common[(i + 1) * width + j] >= common[i * width + j + 1])
    ) {
      out.push({ kind: 'removed', text: a[start + i++] });
    } else {
      out.push({ kind: 'added', text: b[start + j++] });
    }
  }
  for (const text of a.slice(endA)) out.push({ kind: 'same', text });
  return out;
}

/** Only the changes, with a few lines around each. Null marks a gap. */
export function diffHunks(lines: readonly DiffLine[], context = 3): (DiffLine | null)[] {
  const keep = new Uint8Array(lines.length);
  lines.forEach((line, i) => {
    if (line.kind !== 'same') keep.fill(1, Math.max(0, i - context), i + context + 1);
  });
  const out: (DiffLine | null)[] = [];
  lines.forEach((line, i) => {
    if (keep[i]) out.push(line);
    else if (out.length > 0 && out.at(-1) !== null) out.push(null);
  });
  if (out.at(-1) === null) out.pop();
  return out;
}
