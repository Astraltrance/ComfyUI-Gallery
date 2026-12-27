// Word-by-word comparison of two prompts.
// Returns { a, b, onlyA, onlyB, tooLong }: a and b are [{ text, diff }] covering each full text,
// onlyA and onlyB count the words that exist on one side only.
// tooLong means the texts were too long to compare word by word.
function comparePrompts(textA, textB) {
  const split = t => t.match(/\s+|[\p{L}\p{N}\p{M}_'’-]+|[^\s]/gu) || [];
  const A = split(textA), B = split(textB);
  const solid = list => list.map((t, i) => i).filter(i => /\S/.test(list[i]));
  const ia = solid(A), ib = solid(B);
  const same = (x, y) => A[ia[x]] === B[ib[y]];
  const keptA = new Set(), keptB = new Set();
  const keep = (x, y) => { keptA.add(ia[x]); keptB.add(ib[y]); };

  // Shared start and end are cheap to find and usually cover most of the text
  let start = 0, endA = ia.length, endB = ib.length;
  while (start < endA && start < endB && same(start, start)) { keep(start, start); start++; }
  while (endA > start && endB > start && same(endA - 1, endB - 1)) keep(--endA, --endB);

  // Longest common subsequence of what is left
  const n = endA - start, m = endB - start, w = m + 1, tooLong = n * m > 3e7;
  if (n && m && !tooLong) {
    const len = new Uint16Array((n + 1) * w);
    for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) {
      len[x * w + y] = same(start + x, start + y) ? len[(x + 1) * w + y + 1] + 1 : Math.max(len[(x + 1) * w + y], len[x * w + y + 1]);
    }
    for (let x = 0, y = 0; x < n && y < m;) {
      if (same(start + x, start + y)) keep(start + x++, start + y++);
      else if (len[(x + 1) * w + y] >= len[x * w + y + 1]) x++;
      else y++;
    }
  }

  const runs = (list, kept) => {
    const out = [];
    list.forEach((text, i) => {
      // A space belongs to a difference only when both its neighbours do
      const diff = /\S/.test(text) ? !kept.has(i) : i > 0 && i < list.length - 1 && !kept.has(i - 1) && !kept.has(i + 1);
      if (out.length && out.at(-1).diff === diff) out.at(-1).text += text; else out.push({ text, diff });
    });
    return out;
  };
  const words = (list, kept) => list.filter((t, i) => /[\p{L}\p{N}]/u.test(t) && !kept.has(i)).length;
  return { a: runs(A, keptA), b: runs(B, keptB), onlyA: words(A, keptA), onlyB: words(B, keptB), tooLong };
}
if (typeof module !== 'undefined') module.exports = comparePrompts;
