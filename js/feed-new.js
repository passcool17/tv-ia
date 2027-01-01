// Only small, genuinely recent approved batches get the "Nouveau" badge.
export function newVideoIds(list, now = Date.now()) {
  const batches = new Map();
  for (const v of list) {
    const at = Date.parse(v.addedAt || v.added || "");
    if (!Number.isFinite(at)) continue;
    if (!batches.has(at)) batches.set(at, []);
    batches.get(at).push(v);
  }
  const out = [];
  for (const at of [...batches.keys()].sort((a, b) => b - a)) {
    const batch = batches.get(at);
    if (at > now) continue;
    if (now - at > 24 * 3600 * 1000) break;
    // A large import is not a set of individually new videos.
    // The reviewed 14h and 15:25 selections are exceptions: only their newest 12 are marked.
    const reviewedSelection = ["2027-01-01-14h", "2027-01-01-1525"].some((name) => batch.every((v) => v.newBatch === name));
    if (batch.length > 12 && !reviewedSelection) break;
    batch.sort((a, b) => (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0));
    for (const v of batch) {
      if (out.length >= 12) return new Set(out);
      out.push(String(v.id));
    }
    if (out.length >= 12) break;
  }
  return new Set(out);
}
