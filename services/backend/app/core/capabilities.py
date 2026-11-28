"""Fine-grained staff permissions ("yetenekler"), grouped by module for e-Infak's role screen.

A module card's switch is the module's broad permission (app.api.deps.Permission); the ticks inside
are capabilities. Custom roles store both in StaffRole.permissions (a JSON list of strings):
- a capability key ("donors.phone") grants that capability and its module;
- a broad permission value ("donor_manage") stored by older roles grants every capability of the
  modules it covers, so roles written before capabilities existed keep working unchanged.
Only rules that the API enforces are listed here.
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class Capability:
    key: str
    label: str
    rule: bool = False  # widens what the staff member sees beyond their own records (shown in red)


@dataclass(frozen=True)
class CapabilityGroup:
    key: str
    label: str
    permission: str  # app.api.deps.Permission value the module needs
    capabilities: tuple[Capability, ...]


GROUPS: tuple[CapabilityGroup, ...] = (
    CapabilityGroup("donors", "Bağışçılar", "donor_manage", (
        Capability("donors.create", "Bağışçı ekleyebilsin"),
        Capability("donors.update", "Bağışçı güncelleyebilsin"),
        Capability("donors.delete", "Bağışçıları silebilsin (bağışı ve üyeliği olmayanları)"),
        Capability("donors.view_all", "Tüm bağışçıların kartına erişsin (kapalıysa yalnız temsilcisi olduğu bağışçılar)", rule=True),
        Capability("donors.update_all", "Tüm bağışçıları güncelleyebilsin (kapalıysa yalnız temsilcisi olduğu bağışçılar)", rule=True),
        Capability("donors.phone", "Cep telefonunu yıldızsız görsün"),
        Capability("donors.merge", "Mükerrer bağışçıları birleştirebilsin"),
        Capability("donors.export", "Bağışçıları Excel olarak aktarabilsin"),
        Capability("donors.import", "Bağışçıları toplu olarak yükleyebilsin"),
        Capability("donors.notes_view", "Görüşme notlarını görebilsin"),
        Capability("donors.notes_write", "Görüşme notu yazabilsin"),
    )),
    CapabilityGroup("receipts", "Makbuzlar", "finance_manage", (
        Capability("receipts.create", "Makbuz kesebilsin"),
        Capability("receipts.cancel", "Makbuz iptal edebilsin"),
        Capability("receipts.mark_paid", "Bekleyen makbuzu ödendi yapabilsin"),
        Capability("receipts.backdate", "Makbuz tarihini geriye dönük girebilsin"),
        Capability("receipts.view_all", "Tüm personelin bağış ve makbuzlarını görsün (kapalıysa yalnız kendi kestikleri)", rule=True),
        Capability("receipts.for_others", "Başka personel adına makbuz kesebilsin"),
        Capability("receipts.export", "Bağış ve makbuzları Excel olarak aktarabilsin"),
    )),
    CapabilityGroup("bank", "Banka Hareketleri", "finance_manage", (
        Capability("bank.approve", "Havaleyi bağışa dönüştürebilsin"),
        Capability("bank.unmatch", "Eşleştirmeyi kaldırabilsin"),
        Capability("bank.ignore", "Hareketi yok sayabilsin"),
        Capability("bank.totals", "Toplam tutarları görsün"),
        Capability("bank.upload", "Ekstre yükleyebilsin"),
    )),
    CapabilityGroup("kurban", "Kurban", "operations_manage", (
        Capability("kurban.manage", "Kurban ekleyebilsin ve düzenleyebilsin"),
        Capability("kurban.delete", "Kurban silebilsin"),
        Capability("kurban.slaughter", "Kesildi işaretleyip SMS gönderebilsin"),
        Capability("kurban.pdf", "Kurban PDF raporu alabilsin"),
    )),
    CapabilityGroup("sms", "SMS", "donor_manage", (
        Capability("sms.send", "Bağışçıya SMS gönderebilsin"),
        Capability("sms.bulk", "Toplu SMS gönderebilsin"),
        Capability("sms.templates", "SMS şablonlarını düzenleyebilsin"),
    )),
    CapabilityGroup("members", "Üyelik ve aidat", "donor_manage", (
        Capability("members.manage", "Üye ekleyip düzenleyebilsin"),
    )),
    CapabilityGroup("operations", "Saha (sponsorluk, su kuyusu, öğrenci, kumbara)", "operations_manage", (
        Capability("operations.manage", "Kayıt ekleyip düzenleyebilsin"),
    )),
    CapabilityGroup("finance", "Kasa ve muhasebe", "finance_manage", (
        Capability("finance.manage", "Kasa, gider ve muhasebe kaydı girebilsin"),
    )),
    CapabilityGroup("site", "Web sitesi ve kampanyalar", "content_manage", (
        Capability("site.manage", "Siteyi, kampanyaları ve içerikleri düzenleyebilsin"),
    )),
    CapabilityGroup("reports", "Raporlar", "report_read", (
        Capability("reports.view", "Raporları görebilsin"),
    )),
    CapabilityGroup("settings", "Kurum ayarları", "settings_manage", (
        Capability("settings.manage", "Ödeme, SMS ve kurum ayarlarını değiştirebilsin"),
    )),
    CapabilityGroup("users", "Personel ve roller", "user_manage", (
        Capability("users.manage", "Personel ve rolleri yönetebilsin"),
    )),
)

ALL: frozenset[str] = frozenset(c.key for g in GROUPS for c in g.capabilities)
BY_PERMISSION: dict[str, frozenset[str]] = {}
for _group in GROUPS:
    BY_PERMISSION[_group.permission] = BY_PERMISSION.get(_group.permission, frozenset()) | {c.key for c in _group.capabilities}
PERMISSION_OF: dict[str, str] = {c.key: g.permission for g in GROUPS for c in g.capabilities}


def expand(stored: list[str] | set[str]) -> set[str]:
    """Capabilities a stored role list grants: explicit keys plus everything under stored broad permissions."""
    granted = {value for value in stored if value in ALL}
    for value in stored:
        granted |= BY_PERMISSION.get(value, frozenset())
    return granted


def permissions_of(capabilities: set[str]) -> set[str]:
    """Broad permissions implied by capabilities (a module is reachable when any of its ticks is on)."""
    return {PERMISSION_OF[key] for key in capabilities if key in PERMISSION_OF}


# --- Module access for admin API paths ------------------------------------------------------------
# A staff member reaches a path when they hold at least one tick in one of the listed modules
# (endpoints then check the exact tick). ANY = every staff member. Rules are matched in order on
# the path after /api/v1; the first fragment found wins. Anything not listed needs "settings".
ANY = "*"
SENSITIVE = frozenset({"settings", "users"})  # read-only staff do not see these

ROUTE_RULES: tuple[tuple[str, frozenset | str, frozenset | str], ...] = tuple(
    (fragment, frozenset(read) if read != ANY else ANY, frozenset(write) if write != ANY else ANY)
    for fragment, read, write in (
        ("/admin-features/access", ANY, ANY),
        ("/admin-features/plan", ANY, {"settings"}),
        ("/admin-features/platform-notices", ANY, {"settings"}),
        ("/admin-features/onboarding-status", ANY, {"settings"}),
        ("/admin-features/data-export/notice", ANY, {"settings"}),
        ("/admin-features/support-tickets", ANY, ANY),
        ("/admin-features/tasks", ANY, ANY),
        # Hatırlatıcı: everyone keeps their own reminders (the donor card list checks donors.notes_view).
        ("/admin-features/reminders", ANY, ANY),
        ("/admin-features/export/", ANY, ANY),
        ("/admin-features/public-verify/", ANY, ANY),
        ("/admin-features/analytics/", ANY, {"reports"}),
        ("/admin-features/exchange-rates", ANY, {"settings", "finance"}),
        ("/admin-features/org-settings", ANY, {"settings"}),
        ("/admin-features/donation-categories", ANY, {"site"}),
        ("/admin-features/uploads", ANY, {"site", "operations", "settings", "donors", "members", "kurban"}),
        # Salaries, IBANs and national ids.
        *((f"/admin-features/acc/{part}", {"finance"}, {"finance"}) for part in ("employees", "payroll", "advances")),
        ("/admin-features/acc/", {"finance", "receipts", "bank", "reports"}, {"finance", "receipts", "bank"}),
        ("/admin-features/activity-logs", {"settings", "users"}, {"settings", "users"}),
        ("/admin-features/audit-logs", {"settings", "users"}, {"settings", "users"}),
        ("/admin-features/login-logs", {"settings", "users"}, {"settings", "users"}),
        ("/admin-features/ip-rules", {"settings", "users"}, {"settings", "users"}),
        ("/admin-features/ai/", {"reports", "donors"}, {"reports", "donors"}),
        ("/admin-features/regions", {"operations", "kurban"}, {"operations"}),
        *((f"/admin-features/{part}", {"operations"}, {"operations"}) for part in (
            "aid-", "beneficiaries", "households", "money-boxes", "water-wells", "students")),
        ("/admin-features/campaigns/", {"site"}, {"site"}),
        ("/admin-features/campaign-tabs", {"site", "receipts"}, {"site"}),
        ("/admin-features/site-donation-tabs", {"site", "receipts"}, {"site"}),
        ("/admin-features/campaign-pages", {"site"}, {"site"}),
        ("/admin-features/receipts", {"receipts", "reports", "bank"}, {"receipts"}),
        ("/admin-features/recipient-lists", {"sms", "donors"}, {"sms", "donors"}),
        ("/admin-features/presence", ANY, ANY),
        ("/admin-features/site-forms", {"site"}, {"site"}),
        ("/admin-features/active-sessions", {"settings", "users"}, {"settings", "users"}),
        ("/admin-features/representatives", {"donors", "users", "settings"}, {"users", "settings"}),
        ("/admin-features/mail/", {"sms"}, {"sms"}),
        *((f"/admin-features/{part}", {"site"}, {"site"}) for part in (
            "banners", "content-posts", "gallery", "media", "menu", "pages", "site-appearance", "site-builder", "app-builder",
            "site-domains")),
        ("/admin-features/departments", {"users"}, {"users"}),
        ("/admin-features/staff-roles", {"users"}, {"users"}),
        # Staff names are needed wherever a record is assigned to someone.
        ("/admin-features/users", {"users", "donors", "receipts", "bank", "reports", "sms", "members"}, {"users"}),
        ("/admin-features/donations", {"receipts", "reports"}, {"receipts"}),
        ("/admin-features/donors/duplicates", {"donors"}, {"donors"}),
        ("/admin-features/donors/merge", {"donors"}, {"donors"}),
        ("/admin-features/donors/import", {"donors"}, {"donors"}),
        # Receipt, SMS, member and bank screens pick donors.
        ("/admin-features/donors", {"donors", "receipts", "sms", "members", "bank", "kurban"}, {"donors", "sms"}),
        ("/admin-features/integrations", {"settings"}, {"settings"}),
        ("/admin-features/member-dues", {"members", "finance", "receipts"}, {"members", "finance", "receipts"}),
        ("/admin-features/members", {"members"}, {"members"}),
        ("/admin-features/pledges", {"operations", "donors", "receipts"}, {"operations", "donors", "receipts"}),
        ("/admin-features/receipt-books", {"receipts", "finance", "bank"}, {"receipts", "finance"}),
        ("/admin-features/reports/stk-dashboard", {"reports", "receipts", "donors", "bank"}, {"reports"}),
        ("/admin-features/reports/", {"reports"}, {"reports"}),
        # SMS endpoints check sms.send / sms.bulk / sms.templates themselves.
        ("/admin-features/sms/account", {"sms", "settings"}, {"settings"}),
        ("/admin-features/sms/", {"sms", "donors", "receipts", "bank", "kurban"}, {"sms", "donors", "receipts", "bank", "kurban"}),
        ("/admin-features/subscriptions", {"finance", "donors", "receipts"}, {"finance", "donors", "receipts"}),
        ("/admin-features/volunteers", {"site", "donors"}, {"site", "donors"}),
        ("/admin-features/zakat-settings", {"finance", "settings", "site"}, {"finance", "settings"}),
        ("/finance/derbis-export", {"finance", "receipts"}, {"finance"}),
        ("/finance/", {"finance"}, {"finance"}),
    )
)
DEFAULT_RULE = (frozenset({"settings"}), frozenset({"settings"}))


def rule_for(path: str, write: bool) -> frozenset | str:
    for fragment, read, write_groups in ROUTE_RULES:
        if fragment in path:
            return write_groups if write else read
    return DEFAULT_RULE[1] if write else DEFAULT_RULE[0]


GROUP_OF: dict[str, str] = {c.key: g.key for g in GROUPS for c in g.capabilities}


def groups_of(capabilities: set[str]) -> set[str]:
    return {GROUP_OF[key] for key in capabilities if key in GROUP_OF}


def catalog() -> list[dict]:
    return [{"key": g.key, "label": g.label, "permission": g.permission,
             "capabilities": [{"key": c.key, "label": c.label, "rule": c.rule} for c in g.capabilities]} for g in GROUPS]
