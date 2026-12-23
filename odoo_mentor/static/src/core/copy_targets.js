/* eslint-disable */
/** @odoo-module **/

// Split text into plain and copyable segments, matching longest targets first.
export function buildCopySegments(text, targets) {
  const raw = String(text ?? "");

  const sorted = (Array.isArray(targets) ? targets : [])
    .filter((t) => t && t.text != null && String(t.text).trim() !== "")
    .sort((a, b) => String(b.text).length - String(a.text).length);

  if (!raw || !sorted.length) {
    return [{ text: raw, isCopy: false }];
  }

  let segments = [{ text: raw, isCopy: false }];

  for (const target of sorted) {
    const needle = String(target.text);
    const needleLower = needle.toLowerCase();
    const nextSegments = [];

    for (const seg of segments) {
      if (seg.isCopy) {
        nextSegments.push(seg);
        continue;
      }

      const lower = seg.text.toLowerCase();
      const idx = lower.indexOf(needleLower);
      if (idx === -1) {
        nextSegments.push(seg);
        continue;
      }

      let before = seg.text.slice(0, idx);
      const matched = seg.text.slice(idx, idx + needle.length);
      let after = seg.text.slice(idx + needle.length);

      // Strip redundant surrounding quotes around the copyable value chip
      if (
        (before.endsWith('"') && after.startsWith('"')) ||
        (before.endsWith("'") && after.startsWith("'"))
      ) {
        before = before.slice(0, -1);
        after = after.slice(1);
      }

      if (before) nextSegments.push({ text: before, isCopy: false });
      nextSegments.push({
        text: matched,
        isCopy: true,
        target,
        copyLabel: target.field_label
          ? `Click to copy · paste into ${target.field_label}`
          : "Click to copy",
      });
      if (after) nextSegments.push({ text: after, isCopy: false });
    }

    segments = nextSegments;
  }

  const filtered = segments.filter((seg) => seg.text !== "");
  return filtered.length ? filtered : [{ text: raw, isCopy: false }];
}

// Collapse stray newlines around copy-target values so chips stay inline.
export function stripNewlinesAroundCopyTargets(text, targets) {
  let result = String(text ?? "");
  // Keep punctuation attached even without copy-target metadata.
  result = result.replace(/[ \t]*\r?\n+[ \t]*([.,;:!?])/g, "$1");

  const sorted = (Array.isArray(targets) ? targets : [])
    .filter((t) => t && t.text != null && String(t.text).trim() !== "")
    .sort((a, b) => String(b.text).length - String(a.text).length);

  // Tolerate optional Markdown emphasis or backticks around target values.
  const MD_WRAP = "(?:\\*{1,2}|_{1,2}|`)?";

  for (const target of sorted) {
    const needle = String(target.text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const wrapped = `${MD_WRAP}${needle}${MD_WRAP}`;

    // Collapse newlines immediately before a target value.
    result = result.replace(
      new RegExp(`[ \\t]*\\n+[ \\t]*(${wrapped})`, "gi"),
      " $1"
    );
    // Collapse newlines before trailing punctuation after a target value.
    result = result.replace(
      new RegExp(`(${wrapped})[ \\t]*\\n+[ \\t]*([.,;:!?])`, "gi"),
      "$1$2"
    );
    result = result.replace(
      new RegExp(`(${wrapped})[ \\t]*\\n+[ \\t]*`, "gi"),
      "$1 "
    );
  }

  return result.replace(/[ \t]{2,}/g, " ").trim();
}

// Normalize assistant text for matching registered copy targets against DOM text.
export function normalizeForCopyTargetLookup(text) {
  return String(text ?? "")
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .replace(/\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}
