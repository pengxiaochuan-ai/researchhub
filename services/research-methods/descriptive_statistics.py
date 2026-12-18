"""Bounded descriptive summaries over explicit snapshot rows; no DB/LLM/network."""
from __future__ import annotations

import math
import re
import statistics

OPERATOR_VERSION = "descriptive-v1"


def rejected(code="DESCRIPTIVE_INPUT_INVALID"):
    return 400, {"ok": False, "status": "rejected",
                 "error": {"code": code, "message": "描述统计输入或数值范围无效，未发布统计。"},
                 "outputs": {}, "numericEvidence": [], "warnings": [],
                 "limitations": ["仅计算已声明列，不插补或修复输入。"]}


def execute_descriptive_statistics(payload):
    if not isinstance(payload, dict) or set(payload) != {"manifestHash", "columns", "rows"}:
        return rejected()
    manifest_hash, columns, rows = (payload[k] for k in ("manifestHash", "columns", "rows"))
    if not isinstance(manifest_hash, str) or not re.fullmatch(r"[a-f0-9]{64}", manifest_hash):
        return rejected()
    if not isinstance(columns, list) or not 1 <= len(columns) <= 64 or not isinstance(rows, list) or len(rows) > 1000:
        return rejected()
    declared = {}
    for column in columns:
        if not isinstance(column, dict) or set(column) != {"key", "type"}:
            return rejected()
        key, kind = column["key"], column["type"]
        if not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,160}", key) or key == "__proto__" or key in declared or kind not in ("number", "boolean"):
            return rejected()
        declared[key] = kind
    seen = set()
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"rowId", "values"}:
            return rejected()
        row_id, values = row["rowId"], row["values"]
        if not isinstance(row_id, str) or not row_id or len(row_id) > 160 or row_id in seen or not isinstance(values, dict) or set(values) != set(declared):
            return rejected()
        seen.add(row_id)
        for key, kind in declared.items():
            value = values[key]
            if value is None:
                continue
            if kind == "boolean" and type(value) is not bool:
                return rejected()
            if kind == "number":
                try:
                    valid = type(value) in (int, float) and math.isfinite(value)
                except (OverflowError, ValueError):
                    valid = False
                if not valid:
                    return rejected()
    summaries, evidence = {}, []
    assumptions = ["manifestHash:" + manifest_hash, "statisticalUnit:subject",
                   "Missing values excluded without imputation.", "sampleStdDev denominator:n-1"]

    def record(path, value):
        if value is not None:
            if not math.isfinite(value):
                raise ValueError("nonfinite result")
            evidence.append({"name": path, "value": value, "operator": "descriptive-summary",
                             "operatorVersion": OPERATOR_VERSION, "assumptions": assumptions})

    try:
        record("rowCount", len(rows))
        for key, kind in declared.items():
            values = [r["values"][key] for r in rows if r["values"][key] is not None]
            n = len(values)
            status = "empty" if not rows else "all_missing" if not n else "single_observation" if kind == "number" and n == 1 else "available"
            summary = {"type": kind, "total": len(rows), "observed": n, "missing": len(rows) - n}
            if kind == "boolean":
                summary.update(trueCount=sum(v is True for v in values), falseCount=sum(v is False for v in values))
            else:
                ordered = sorted(values)
                median = None if not n else ordered[n // 2] if n % 2 else statistics.mean(ordered[n // 2 - 1:n // 2 + 1])
                summary.update(min=min(values) if n else None, max=max(values) if n else None,
                               mean=statistics.mean(values) if n else None, median=median,
                               sampleStdDev=statistics.stdev(values) if n > 1 else None)
            summary["status"] = status
            for name, value in summary.items():
                if name not in ("type", "status"):
                    record("columns." + key + "." + name, value)
            summaries[key] = summary
    except (OverflowError, ValueError, statistics.StatisticsError):
        return rejected("DESCRIPTIVE_NUMERIC_RANGE_EXCEEDED")
    return 200, {"ok": True, "status": "accepted", "error": None,
                 "outputs": {"manifestHash": manifest_hash, "rowCount": len(rows), "statisticalUnit": "subject", "columns": summaries},
                 "numericEvidence": evidence, "warnings": [],
                 "limitations": ["描述统计不构成效应或因果推断。", "缺失值未插补，单有效值不定义样本标准差。"]}
