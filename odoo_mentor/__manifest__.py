{
    "name": "Odoo Tutor",
    "version": "19.0.1.0.0",
    "category": "Extra Tools",
    "summary": "AI adoption companion for Odoo 19: 40 bilingual exercises, proactive friction detection, read-only open-record support, AI exercise creator, and team metrics.",
    "description": """
Odoo Tutor — All-in-One AI Adoption Companion for Odoo 19
=========================================================

Learn & master Odoo 19 while you work with:
- Proactive exercise intent & UI error/friction detection
- Ad-hoc open-record diagnosis (read-only ORM respecting user ACLs)
- Advanced company SOP recording with AI polish, Dry-Run & RBAC review
- Autonomous AI Exercise Creator with Visual Check & Student Visual Fallback
- Track Progress (student tab, in-chat ``track progress`` card & Admin Go-Live metrics)
- 40 verified bilingual (EN + ES) exercises across Sales, CRM, Inventory, Purchase & Project

Try it out by sending the chatbot a message like this:
------------------------------------------------------
- Sales: Create a B2B sales quotation / Apply a 5% discount / Configure a VIP pricelist / Separate delivery & invoice addresses
- CRM: Create an opportunity / Configure pipeline stages / Sales Teams / Custom Activity Types
- Inventory: Create a storable product / Adjust stock / Scrap order / Min-Max reordering rule / Internal transfer
- Purchase: Blanket orders / Compare vendor RFQs / Merge two RFQs / Group RFQ by week / International FOB Incoterms / Product warnings
- Project: Configure task dependencies (Blocked By) / Filter & group tasks / Enable Timesheets

Watch the full 1080p HD demo video: https://youtu.be/Ki0tSjDGM0k
""",
    "author": "Juan Zambrano <juanzamdev@gmail.com>, Odoo Concept",
    "support": "juanzamdev@gmail.com",
    "website": "https://odooconcept.com",
    "live_test_url": "https://demo.iapps.bond/demo/start",
    "depends": ["base", "web"],
    "data": [
        "security/odoo_tutor_security.xml",
        "security/ir.model.access.csv",
        "views/ai_exercise_completion_views.xml",
        "views/odoo_tutor_menus.xml",
        "views/res_config_settings_views.xml",
    ],
    "assets": {
        "web.assets_backend": [
            "odoo_mentor/static/lib/nlux/theme/nova.css",
            "odoo_mentor/static/lib/nlux/umd/nlux-core.js",
            "odoo_mentor/static/src/**/*",
        ],
    },
    "i18n": [
        "i18n/es.po",
    ],
    "images": [
        "static/description/banner.png",
        "static/description/demo_sales_quotation.gif",
        "static/description/adhoc_record_diagnosis.png",
        "static/description/track_progress_student.jpg",
        "static/description/track_progress_admin.jpg",
        "static/description/tutor_crm_exercise.png",
        "static/description/tutor_welcome_preview.png",
    ],
    "installable": True,
    "application": True,
    "auto_install": False,
    "license": "OPL-1",
}
