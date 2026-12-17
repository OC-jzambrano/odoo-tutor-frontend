const MODULE_APP_MAP = {
    inventory: { required_module: "stock", app_menu_xmlid: "stock.menu_stock_root", app_name: "Inventory" },
    stock: { required_module: "stock", app_menu_xmlid: "stock.menu_stock_root", app_name: "Inventory" },
    sales: { required_module: "sale_management", app_menu_xmlid: "sale.sale_menu_root", app_name: "Sales" },
    sale: { required_module: "sale_management", app_menu_xmlid: "sale.sale_menu_root", app_name: "Sales" },
    sale_management: { required_module: "sale_management", app_menu_xmlid: "sale.sale_menu_root", app_name: "Sales" },
    purchase: { required_module: "purchase", app_menu_xmlid: "purchase.menu_purchase_root", app_name: "Purchase" },
    purchasing: { required_module: "purchase", app_menu_xmlid: "purchase.menu_purchase_root", app_name: "Purchase" },
    accounting: { required_module: "account", app_menu_xmlid: "account.menu_finance", app_name: "Invoicing" },
    invoicing: { required_module: "account", app_menu_xmlid: "account.menu_finance", app_name: "Invoicing" },
    account: { required_module: "account", app_menu_xmlid: "account.menu_finance", app_name: "Invoicing" },
    crm: { required_module: "crm", app_menu_xmlid: "crm.crm_menu_root", app_name: "CRM" },
    manufacturing: { required_module: "mrp", app_menu_xmlid: "mrp.menu_mrp_root", app_name: "Manufacturing" },
    mrp: { required_module: "mrp", app_menu_xmlid: "mrp.menu_mrp_root", app_name: "Manufacturing" },
    project: { required_module: "project", app_menu_xmlid: "project.menu_main_pm", app_name: "Project" },
    project_management: { required_module: "project", app_menu_xmlid: "project.menu_main_pm", app_name: "Project" },
    contacts: { required_module: "contacts", app_menu_xmlid: "contacts.menu_contacts", app_name: "Contacts" },
    hr: { required_module: "hr", app_menu_xmlid: "hr.menu_hr_root", app_name: "Employees" },
    employees: { required_module: "hr", app_menu_xmlid: "hr.menu_hr_root", app_name: "Employees" },
};

function clean(value) {
    return String(value ?? "").replace(/\s+/g, " ").trim();
}

export function resolveModuleAppMeta(moduleRaw) {
    const key = clean(moduleRaw).toLowerCase();
    if (key && MODULE_APP_MAP[key]) {
        return { ...MODULE_APP_MAP[key] };
    }
    return {
        required_module: key || "stock",
        app_menu_xmlid: "",
        app_name: key ? key.charAt(0).toUpperCase() + key.slice(1) : "",
    };
}

export function normalizeMcpExerciseDoc(doc, { exerciseId, sourceOdooVersion = "19" } = {}) {
    if (!doc || typeof doc !== "object") {
        throw new Error("Invalid exercise document returned by MCP");
    }
    const resolvedId = clean(doc.exercise_id || doc.id || exerciseId);
    const appMeta = resolveModuleAppMeta(doc.required_module || doc.module);
    const rawSteps = Array.isArray(doc.steps) ? doc.steps : [];
    const steps = rawSteps
        .map((step, i) => {
            if (!step || typeof step !== "object") return null;
            const instruction = clean(
                step.instruction || step.prompt || step.description || step.title || ""
            );
            if (!instruction) return null;
            const hints = [];
            if (Array.isArray(step.hints)) {
                for (const h of step.hints) {
                    const text = clean(h);
                    if (text) hints.push(text);
                }
            } else if (typeof step.hint === "string" && clean(step.hint)) {
                hints.push(clean(step.hint));
            }
            return {
                index: Number(step.step_order || step.step_number || step.index || i + 1),
                instruction,
                hints,
                is_optional: Boolean(step.is_optional),
            };
        })
        .filter(Boolean);

    if (!steps.length) {
        throw new Error(`Exercise '${resolvedId}' has no usable steps`);
    }

    return {
        exercise_id: resolvedId,
        source_odoo_version: clean(doc.odoo_version || sourceOdooVersion || "19"),
        required_module: clean(doc.required_module) || appMeta.required_module,
        app_menu_xmlid: clean(doc.app_menu_xmlid || doc.module_root_xmlid) || appMeta.app_menu_xmlid,
        app_name: clean(doc.app_name) || appMeta.app_name,
        goal: clean(doc.goal || doc.title || doc.description || resolvedId),
        steps,
    };
}

export function applyOptionalFlagsToDraftSteps(steps = [], optionalStepIds = new Set()) {
    const list = Array.isArray(steps) ? steps : [];
    const idSet = optionalStepIds instanceof Set ? optionalStepIds : new Set(optionalStepIds || []);
    const result = list.map((step) => {
        const isOptional = step?.is_optional === true || (Boolean(step?.id) && idSet.has(step.id));
        return {
            ...step,
            is_optional: isOptional,
            optional_group: null,
        };
    });

    let groupCounter = 0;
    let i = 0;
    while (i < result.length) {
        if (!result[i].is_optional) {
            i += 1;
            continue;
        }
        let j = i;
        while (j + 1 < result.length && result[j + 1].is_optional) {
            j += 1;
        }
        if (j > i) {
            groupCounter += 1;
            const groupId = `opt_group_${groupCounter}`;
            for (let k = i; k <= j; k += 1) {
                result[k].optional_group = groupId;
            }
        }
        i = j + 1;
    }

    return result;
}

export async function fetchExerciseViaMcp({
    backendUrl,
    backendApiKey,
    exerciseId,
    sourceOdooVersion = "19",
    lang = "en",
    fetchImpl = globalThis.fetch,
}) {
    const baseUrl = clean(backendUrl).replace(/\/+$/, "");
    const apiKey = clean(backendApiKey);
    const id = clean(exerciseId);
    if (!baseUrl || !apiKey) {
        throw new Error("BACKEND_URL and BACKEND_API_KEY are required when EXERCISE_ID is set");
    }
    if (!id) {
        throw new Error("exerciseId is required");
    }

    const resp = await fetchImpl(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
        },
        body: JSON.stringify({
            jsonrpc: "2.0",
            id: `get-exercise-${id}`,
            method: "tools/call",
            params: {
                name: "get_exercise",
                arguments: {
                    exercise_id: id,
                    lang: clean(lang || "en").toLowerCase(),
                    odoo_version: clean(sourceOdooVersion || "19"),
                },
            },
        }),
        signal: AbortSignal.timeout(12000),
    });

    if (!resp.ok) {
        throw new Error(`MCP get_exercise failed with HTTP ${resp.status}`);
    }
    const rpc = await resp.json();
    if (rpc?.error) {
        throw new Error(`MCP JSON-RPC error ${rpc.error.code}: ${rpc.error.message}`);
    }
    const result = rpc?.result || {};
    let payload = result.structuredContent;
    if (!payload && Array.isArray(result.content) && result.content[0]?.text) {
        try {
            payload = JSON.parse(result.content[0].text);
        } catch {
            payload = null;
        }
    }
    if (result.isError || !payload?.found || !payload?.exercise) {
        throw new Error(
            `Exercise '${id}' (v${clean(sourceOdooVersion || "19")}) not found via MCP`
        );
    }

    return normalizeMcpExerciseDoc(payload.exercise, {
        exerciseId: id,
        sourceOdooVersion,
    });
}
