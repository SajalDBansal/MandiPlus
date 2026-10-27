"""Fast JSON that understands Decimal, date and datetime (money goes out as numbers)."""

from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal

import orjson


def _default(o):
    if isinstance(o, Decimal):
        # Whole rupees go out as ints, everything else as a float with 2 decimals.
        return int(o) if o == o.to_integral_value() else float(round(o, 3))
    if isinstance(o, (datetime, date, time)):
        return o.isoformat()
    if isinstance(o, set):
        return list(o)
    raise TypeError(f"not JSON serialisable: {type(o).__name__}")


def dumps(obj) -> bytes:
    return orjson.dumps(obj, default=_default, option=orjson.OPT_NON_STR_KEYS)


def loads(data: bytes | str):
    return orjson.loads(data)
