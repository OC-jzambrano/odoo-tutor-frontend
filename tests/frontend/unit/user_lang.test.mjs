import { describe, expect, it } from "vitest";
import { detectOdooUserLang, normalizeTutorLang } from "../../../odoo_mentor/static/src/core/user_lang.js";

describe("user_lang", () => {
    it("normalizes all Spanish Odoo locales to 'es'", () => {
        for (const locale of ["es", "es_ES", "es_MX", "es_CO", "es_AR", "es_CL", "es_PE", "es-419", "ES_ES"]) {
            expect(normalizeTutorLang(locale)).toBe("es");
        }
    });

    it("normalizes English and unsupported locales to 'en' and returns null for empty input", () => {
        expect(normalizeTutorLang("en_US")).toBe("en");
        expect(normalizeTutorLang("en-GB")).toBe("en");
        expect(normalizeTutorLang("fr_FR")).toBe("en");
        expect(normalizeTutorLang("")).toBeNull();
        expect(normalizeTutorLang("   ")).toBeNull();
        expect(normalizeTutorLang(null)).toBeNull();
        expect(normalizeTutorLang(undefined)).toBeNull();
    });

    it("prefers server wsConfig language over browser session and document lang", () => {
        const lang = detectOdooUserLang({
            wsConfig: { user_lang: "es", odoo_lang: "es_CO" },
            win: { odoo: { session_info: { user_context: { lang: "en_US" } } } },
            doc: { documentElement: { lang: "en" } },
        });
        expect(lang).toBe("es");
    });

    it("falls back to Odoo session_info.user_context.lang and documentElement.lang", () => {
        expect(
            detectOdooUserLang({
                wsConfig: null,
                win: { odoo: { session_info: { user_context: { lang: "es_MX" } } } },
                doc: { documentElement: { lang: "en" } },
            })
        ).toBe("es");

        expect(
            detectOdooUserLang({
                wsConfig: null,
                win: {},
                doc: { documentElement: { lang: "es-ES" } },
            })
        ).toBe("es");

        expect(
            detectOdooUserLang({
                wsConfig: null,
                win: {},
                doc: { documentElement: { lang: "" } },
            })
        ).toBe("en");
    });
});
