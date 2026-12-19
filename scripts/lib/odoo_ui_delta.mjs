import fs from "node:fs";
import { pathToFileURL } from "node:url";

const MODULE_ADDON_MAP = {
    inventory: "stock",
    stock: "stock",
    sales: "sale",
    sale: "sale",
    sale_management: "sale",
    purchase: "purchase",
    purchasing: "purchase",
    accounting: "account",
    invoicing: "account",
    account: "account",
    crm: "crm",
    manufacturing: "mrp",
    mrp: "mrp",
    project: "project",
    project_management: "project",
    contacts: "contacts",
    hr: "hr",
    employees: "hr",
};

function clean(value) {
    return String(value ?? "").replace(/\s+/g, " ").trim();
}

export function normalizeBranchVersion(version) {
    const raw = clean(version);
    const match = raw.match(/(\d+)/);
    return match ? `${match[1]}.0` : "";
}

export function resolveOdooAddonName(moduleName) {
    const key = clean(moduleName).toLowerCase();
    return MODULE_ADDON_MAP[key] || key;
}

function parseTagAttributes(attrString) {
    const attrs = {};
    const re = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m;
    while ((m = re.exec(attrString)) !== null) {
        attrs[m[1]] = clean(m[2] ?? m[3] ?? "");
    }
    return attrs;
}

export function extractXmlUiTokens(xmlText) {
    const stripped = String(xmlText ?? "").replace(/<!--[\s\S]*?-->/g, "");
    const tokens = [];
    const seen = new Set();
    const tagRe = /<(button|page|menuitem|field|filter)\b([^>]*?)\/?>/gi;
    let m;
    while ((m = tagRe.exec(stripped)) !== null) {
        const tag = m[1].toLowerCase();
        const attrs = parseTagAttributes(m[2] || "");
        const name = attrs.name || "";
        const id = attrs.id || "";
        const string = attrs.string || "";
        if (!name && !id && !string) continue;
        const key = `${tag}|${id}|${name}|${string}`;
        if (seen.has(key)) continue;
        seen.add(key);
        tokens.push({ tag, id, name, string });
    }
    return tokens;
}

function tokenKey(t) {
    return `${t.tag}|${t.id}|${t.name}|${t.string}`;
}

export function computeXmlUiDelta(sourceFiles = {}, targetFiles = {}) {
    const sourceMap = new Map();
    const targetMap = new Map();

    for (const xml of Object.values(sourceFiles || {})) {
        for (const t of extractXmlUiTokens(xml)) {
            sourceMap.set(tokenKey(t), t);
        }
    }
    for (const xml of Object.values(targetFiles || {})) {
        for (const t of extractXmlUiTokens(xml)) {
            targetMap.set(tokenKey(t), t);
        }
    }

    const removed = [];
    const added = [];
    for (const [k, t] of sourceMap.entries()) {
        if (!targetMap.has(k)) removed.push(t);
    }
    for (const [k, t] of targetMap.entries()) {
        if (!sourceMap.has(k)) added.push(t);
    }

    const byTag = (list, tag) => list.filter((t) => t.tag === tag);

    const removedButtons = byTag(removed, "button");
    const addedButtons = byTag(added, "button");
    const changedButtons = [];
    const matchedRemovedBtnKeys = new Set();
    const matchedAddedBtnKeys = new Set();

    for (const rb of removedButtons) {
        if (!rb.string) continue;
        const ab = addedButtons.find(
            (cand) =>
                cand.string &&
                cand.string.toLowerCase() === rb.string.toLowerCase() &&
                cand.name !== rb.name &&
                !matchedAddedBtnKeys.has(tokenKey(cand))
        );
        if (ab) {
            changedButtons.push({
                label: rb.string,
                from_name: rb.name || rb.id,
                to_name: ab.name || ab.id,
            });
            matchedRemovedBtnKeys.add(tokenKey(rb));
            matchedAddedBtnKeys.add(tokenKey(ab));
        }
    }

    const formatToken = (t) => {
        const ref = t.name || t.id;
        if (t.string && ref) return `${t.string} (${ref})`;
        return t.string || ref;
    };

    const dedupeSorted = (list) => [...new Set(list.filter(Boolean))].sort();

    return {
        changed_buttons: changedButtons,
        removed_buttons: dedupeSorted(
            removedButtons.filter((b) => !matchedRemovedBtnKeys.has(tokenKey(b))).map(formatToken)
        ),
        added_buttons: dedupeSorted(
            addedButtons.filter((b) => !matchedAddedBtnKeys.has(tokenKey(b))).map(formatToken)
        ),
        removed_pages: dedupeSorted(byTag(removed, "page").map(formatToken)),
        added_pages: dedupeSorted(byTag(added, "page").map(formatToken)),
        removed_menus: dedupeSorted(byTag(removed, "menuitem").map(formatToken)),
        added_menus: dedupeSorted(byTag(added, "menuitem").map(formatToken)),
        removed_fields: dedupeSorted(byTag(removed, "field").map(formatToken)),
        added_fields: dedupeSorted(byTag(added, "field").map(formatToken)),
    };
}

export function formatUiDeltaContext(
    delta,
    { moduleName = "", sourceVersion = "", targetVersion = "", maxChars = 1600 } = {}
) {
    if (!delta || typeof delta !== "object") return "";
    const lines = [];
    const header = `Odoo ${sourceVersion || "?"} -> ${targetVersion || "?"} XML UI Delta (${moduleName || "module"}):`;

    if (delta.changed_buttons?.length) {
        lines.push(
            `- Renamed/changed buttons: ${delta.changed_buttons
                .slice(0, 8)
                .map((b) => `"${b.label}" (${b.from_name} -> ${b.to_name})`)
                .join("; ")}`
        );
    }
    if (delta.added_pages?.length || delta.removed_pages?.length) {
        if (delta.added_pages?.length) {
            lines.push(`- Added tabs/pages in target: ${delta.added_pages.slice(0, 10).join(", ")}`);
        }
        if (delta.removed_pages?.length) {
            lines.push(`- Removed tabs/pages from source: ${delta.removed_pages.slice(0, 10).join(", ")}`);
        }
    }
    if (delta.added_menus?.length || delta.removed_menus?.length) {
        if (delta.added_menus?.length) {
            lines.push(`- Added menus in target: ${delta.added_menus.slice(0, 10).join(", ")}`);
        }
        if (delta.removed_menus?.length) {
            lines.push(`- Removed menus from source: ${delta.removed_menus.slice(0, 10).join(", ")}`);
        }
    }
    if (delta.added_buttons?.length) {
        lines.push(`- Added buttons in target: ${delta.added_buttons.slice(0, 10).join(", ")}`);
    }
    if (delta.removed_buttons?.length) {
        lines.push(`- Removed buttons from source: ${delta.removed_buttons.slice(0, 10).join(", ")}`);
    }
    if (delta.added_fields?.length) {
        lines.push(`- New fields in target views: ${delta.added_fields.slice(0, 12).join(", ")}`);
    }
    if (delta.removed_fields?.length) {
        lines.push(`- Fields removed from source views: ${delta.removed_fields.slice(0, 12).join(", ")}`);
    }

    if (!lines.length) return "";
    const text = [header, ...lines].join("\n");
    return text.length > maxChars ? `${text.slice(0, maxChars - 3)}...` : text;
}

async function fetchViewXmlFiles({ addon, branch, headers, fetchImpl, maxFiles = 30 }) {
    const listUrl = `https://api.github.com/repos/odoo/odoo/contents/addons/${encodeURIComponent(addon)}/views?ref=${encodeURIComponent(branch)}`;
    const listResp = await fetchImpl(listUrl, {
        headers,
        signal: AbortSignal.timeout(10000),
    });
    if (!listResp.ok) {
        throw new Error(`GitHub contents API returned HTTP ${listResp.status} for ${addon}@${branch}`);
    }
    const entries = await listResp.json();
    if (!Array.isArray(entries)) return {};
    const xmlEntries = entries
        .filter((e) => e?.type === "file" && String(e.name || "").endsWith(".xml") && e.download_url)
        .slice(0, maxFiles);

    const files = {};
    await Promise.all(
        xmlEntries.map(async (entry) => {
            const resp = await fetchImpl(entry.download_url, {
                signal: AbortSignal.timeout(10000),
            });
            if (resp.ok) {
                files[entry.name] = await resp.text();
            }
        })
    );
    return files;
}

export async function fetchModuleUiDeltaFromGitHub({
    moduleName,
    sourceVersion,
    targetVersion,
    githubToken = "",
    maxChars = 1600,
    fetchImpl = globalThis.fetch,
} = {}) {
    const addon = resolveOdooAddonName(moduleName);
    const srcBranch = normalizeBranchVersion(sourceVersion);
    const dstBranch = normalizeBranchVersion(targetVersion);
    if (!addon || !srcBranch || !dstBranch || srcBranch === dstBranch) {
        return { ok: false, skipped: true, addon, sourceVersion: srcBranch, targetVersion: dstBranch, formattedContext: "" };
    }

    const headers = {
        Accept: "application/vnd.github+json",
        "User-Agent": "odoo-tutor-migration-agent",
    };
    if (clean(githubToken)) {
        headers.Authorization = `Bearer ${clean(githubToken)}`;
    }

    try {
        const [sourceFiles, targetFiles] = await Promise.all([
            fetchViewXmlFiles({ addon, branch: srcBranch, headers, fetchImpl }),
            fetchViewXmlFiles({ addon, branch: dstBranch, headers, fetchImpl }),
        ]);
        const delta = computeXmlUiDelta(sourceFiles, targetFiles);
        const formattedContext = formatUiDeltaContext(delta, {
            moduleName: addon,
            sourceVersion: srcBranch,
            targetVersion: dstBranch,
            maxChars,
        });
        return {
            ok: true,
            addon,
            sourceVersion: srcBranch,
            targetVersion: dstBranch,
            sourceFileCount: Object.keys(sourceFiles).length,
            targetFileCount: Object.keys(targetFiles).length,
            delta,
            formattedContext,
        };
    } catch (err) {
        return {
            ok: false,
            addon,
            sourceVersion: srcBranch,
            targetVersion: dstBranch,
            error: String(err?.message || err),
            formattedContext: "",
        };
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const args = process.argv.slice(2);
    const getArg = (flag, fallback = "") => {
        const idx = args.indexOf(flag);
        return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
    };
    const from = getArg("--from", "19.0");
    const to = getArg("--to", "20.0");
    const mod = getArg("--module", "stock");
    const outPath = getArg("--out", "");
    const res = await fetchModuleUiDeltaFromGitHub({
        moduleName: mod,
        sourceVersion: from,
        targetVersion: to,
        githubToken: process.env.GITHUB_TOKEN || "",
    });
    if (outPath) {
        fs.writeFileSync(outPath, JSON.stringify(res, null, 2));
    }
    console.log(res.formattedContext || JSON.stringify(res, null, 2));
}
