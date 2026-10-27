"""Money helpers. Rupees are Decimals; rounding matches JavaScript's Math.round (half up)."""

from __future__ import annotations

from decimal import ROUND_FLOOR, Decimal

D0 = Decimal(0)


def dec(v) -> Decimal:
    if v is None or v == "":
        return D0
    if isinstance(v, Decimal):
        return v
    return Decimal(str(v))


def js_round(v) -> Decimal:
    """Exactly JavaScript's Math.round: floor(x + 0.5), so the server and the web app agree to the rupee."""
    return (dec(v) + Decimal("0.5")).to_integral_value(rounding=ROUND_FLOOR)


def inr(v) -> str:
    """₹1,01,420 — Indian digit grouping."""
    d = js_round(v)
    neg = d < 0
    s = str(abs(int(d)))
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        s = ",".join(parts) + "," + tail
    return ("-" if neg else "") + "₹" + s


def num(v) -> str:
    """Quantities for speech/text: 40, 8.8, 5.6."""
    d = dec(v).normalize()
    return format(d, "f")
