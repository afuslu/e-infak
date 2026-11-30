"""Turkish-aware ILIKE on PostgreSQL.

Postgres ILIKE does not know Turkish casing: lower('YILMAZ') is 'yilmaz', so a search for "yılmaz" misses the
upper-case names imported from STK PRO. Every `.ilike()` / `.not_ilike()` in the app is compiled as
`lower(translate(x, …)) LIKE lower(translate(pattern, …))`, with Turkish letters folded to their ASCII base on both
sides: "yılmaz", "yilmaz", "YILMAZ" and "Yılmaz" all match, and "sukru" finds "ŞÜKRÜ".
"""
from sqlalchemy.dialects.postgresql.base import PGCompiler
from sqlalchemy.sql import sqltypes

TR_PAIRS = {
    "İ": "i", "I": "i", "ı": "i", "Ş": "s", "ş": "s", "Ğ": "g", "ğ": "g", "Ü": "u", "ü": "u",
    "Ö": "o", "ö": "o", "Ç": "c", "ç": "c", "Â": "a", "â": "a", "Î": "i", "î": "i", "Û": "u", "û": "u",
}
_FROM = "".join(TR_PAIRS)
_TO = "".join(TR_PAIRS.values())


def fold_text(value: str) -> str:
    """The Python twin of the SQL fold, for comparisons done in the app."""
    return "".join(TR_PAIRS.get(ch, ch) for ch in value or "").lower()


def _fold(sql: str) -> str:
    return f"lower(translate({sql}, '{_FROM}', '{_TO}'))"


def _compile(self, binary, negate: bool, **kw) -> str:
    escape = binary.modifiers.get("escape", None)
    sql = "%s %s %s" % (
        _fold(self.process(binary.left, **kw)),
        "NOT LIKE" if negate else "LIKE",
        _fold(self.process(binary.right, **kw)),
    )
    if escape is not None:
        sql += " ESCAPE " + self.render_literal_value(escape, sqltypes.STRINGTYPE)
    return sql


def install() -> None:
    PGCompiler.visit_ilike_op_binary = lambda self, binary, operator, **kw: _compile(self, binary, False, **kw)
    PGCompiler.visit_not_ilike_op_binary = lambda self, binary, operator, **kw: _compile(self, binary, True, **kw)


install()
