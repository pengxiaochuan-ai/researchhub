"""Deterministic data-quality operators on a compact, de-identified manifest.

No numpy, scipy, network, DB, LLM, or automatic repair.
"""

from __future__ import annotations

from typing import Any

OPERATOR_VERSION = "t19-1"
MANIFEST_VERSION = "t19-1"
OPERATORS = (
    "missing-rate",
    "duplicate-key",
    "range-check",
    "group-imbalance",
    "time-order",
    "leakage-risk",
    "repeated-measure",
    "file-hash-presence",
    "file-device-meta",
    "file-sampling-meta",
    "file-lineage",
    "completeness-count",
)
PHI_KEYS = {
    "subjectId",
    "subject_id",
    "patientName",
    "patient_name",
    "patient",
    "fullName",
    "full_name",
    "idCard",
    "id_card",
    "phone",
    "rows",
    "records",
    "itemScores",
    "item_scores",
    "rawValues",
    "rawRows",
    "filename",
    "storageKey",
    "storage_key",
}
DEFAULT_LOCATORS = {
    "missing-rate": "/data/standard",
    "duplicate-key": "/workbench/study",
    "range-check": "/data/standard",
    "group-imbalance": "/data/standard",
    "time-order": "/workbench/study",
    "leakage-risk": "/data/standard",
    "repeated-measure": "/data/standard",
    "file-hash-presence": "/data/raw",
    "file-device-meta": "/data/raw",
    "file-sampling-meta": "/data/raw",
    "file-lineage": "/data/raw",
    "completeness-count": "/workbench/data-quality",
}
SIGNAL_MODALITIES = {"fnirs", "eeg", "audio", "video", "eye", "eye_tracking"}


def evidence(
    name: str,
    value: float | int,
    operator: str,
    assumptions: list[str],
) -> dict[str, Any]:
    return {
        "name": name,
        "value": value,
        "operator": operator,
        "operatorVersion": OPERATOR_VERSION,
        "assumptions": assumptions,
    }


def finding(
    code: str,
    severity: str,
    operator: str,
    message: str,
    locator: str,
    count: int,
    anchors: dict[str, Any] | None = None,
) -> dict[str, Any]:
    result = {
        "code": code,
        "severity": severity,
        "operator": operator,
        "message": message,
        "locator": locator,
        "n": count,
    }
    if anchors:
        result["anchors"] = anchors
    return result


def find_phi_key(value: Any, path: str = "input") -> str | None:
    if isinstance(value, list):
        for index, item in enumerate(value):
            nested = find_phi_key(item, f"{path}[{index}]")
            if nested:
                return nested
        return None
    if isinstance(value, dict):
        for key, nested in value.items():
            if key in PHI_KEYS:
                return f"{path}.{key}"
            child = find_phi_key(nested, f"{path}.{key}")
            if child:
                return child
    return None


def as_int(value: Any, default: int = 0) -> int:
    if value is None or value is False:
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def as_float(value: Any) -> float | None:
    if value is None or value is False:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def ratio(part: int, whole: int) -> float:
    if whole <= 0:
        return 0.0
    return round(part / whole, 6)


def locator_for(hints: dict[str, Any], operator: str) -> str:
    hint = hints.get(operator)
    if isinstance(hint, str) and hint.startswith("/"):
        return hint
    return DEFAULT_LOCATORS[operator]


def rejected(code: str, message: str) -> tuple[int, dict[str, Any]]:
    return 400, {
        "ok": False,
        "status": "rejected",
        "error": {"code": code, "message": message},
        "outputs": {"autoRepaired": False, "llm": False, "implemented": True},
        "numericEvidence": [],
        "warnings": [{"code": code, "message": message}],
        "limitations": ["质控拒绝不安全输入，未编造数值，未修复原数据"],
    }


def execute_data_quality(raw_input: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    phi = find_phi_key(raw_input)
    if phi:
        return rejected("QUALITY_PHI_REJECTED", f"质控输入包含禁止的标识或整行字段 {phi}")

    auto_requested = raw_input.get("autoRepairRequested")
    if auto_requested is True or raw_input.get("autoRepair") is True or raw_input.get("autoFix") is True:
        return rejected("AUTO_REPAIR_FORBIDDEN", "质控不得自动修复、填补或截断原数据")
    for key in ("impute", "winsorize", "deleteOutliers"):
        if raw_input.get(key):
            return rejected("AUTO_REPAIR_FORBIDDEN", "质控不得自动修复、填补或截断原数据")

    manifest_version = str(raw_input.get("manifestVersion") or "")
    if manifest_version and manifest_version != MANIFEST_VERSION:
        return rejected("WORKER_VERSION_MISMATCH", "质控 manifest 版本与算子不一致")

    scope = raw_input.get("scope")
    if not isinstance(scope, dict):
        scope = {}
    variables = raw_input.get("variables")
    if not isinstance(variables, list):
        variables = []
    repeated = raw_input.get("repeatedMeasures")
    if not isinstance(repeated, list):
        repeated = []
    time_order = raw_input.get("timeOrder")
    if not isinstance(time_order, dict):
        time_order = {}
    leakage = raw_input.get("leakage")
    if not isinstance(leakage, dict):
        leakage = {}
    files = raw_input.get("files")
    if not isinstance(files, list):
        files = []
    hints = raw_input.get("locatorHints")
    if not isinstance(hints, dict):
        hints = {}

    n_subjects = as_int(scope.get("nSubjects"))
    n_enrollments = as_int(scope.get("nEnrollments"))
    n_visits = as_int(scope.get("nVisits"))
    n_scale_results = as_int(scope.get("nScaleResults"))
    n_files = as_int(scope.get("nFiles"))
    n_photos = as_int(scope.get("nPhotos"))

    numeric: list[dict[str, Any]] = [
        evidence("n_subjects", n_subjects, "completeness-count", ["只统计当前项目假名被试，不含姓名"]),
        evidence("n_enrollments", n_enrollments, "completeness-count", ["入组计数"]),
        evidence("n_visits", n_visits, "completeness-count", ["访视实例计数"]),
        evidence("n_scale_results", n_scale_results, "completeness-count", ["量表结果计数，不含题项原文"]),
        evidence("n_files", n_files, "completeness-count", ["多模态文件计数"]),
        evidence("n_photos", n_photos, "completeness-count", ["舌面等照片计数"]),
    ]
    findings: list[dict[str, Any]] = []
    warnings: list[dict[str, str]] = []
    blocking: list[dict[str, Any]] = []
    warning_items: list[dict[str, Any]] = []

    empty = (
        n_subjects == 0
        and n_enrollments == 0
        and n_visits == 0
        and n_scale_results == 0
        and n_files == 0
        and n_photos == 0
        and not variables
        and not files
    )
    if empty:
        warnings.append(
            {
                "code": "EMPTY_MANIFEST",
                "message": "当前项目没有可汇总的数据，未编造质量问题",
            }
        )

    for variable in variables:
        if not isinstance(variable, dict):
            continue
        name = str(variable.get("name") or "variable")
        n = as_int(variable.get("n"))
        n_missing = as_int(variable.get("nMissing"))
        missing_rate = ratio(n_missing, n)
        numeric.append(
            evidence(
                f"missing_rate:{name}",
                missing_rate,
                "missing-rate",
                [f"nMissing/n for {name}", "不填补缺失"],
            )
        )
        if n > 0 and missing_rate >= 0.5:
            item = finding(
                "MISSING_RATE_BLOCKING",
                "blocking",
                "missing-rate",
                f"{name} 缺失率 {missing_rate:.0%}，阻断分析集锁定",
                locator_for(hints, "missing-rate"),
                n_missing,
                {"fieldKey": name},
            )
            findings.append(item)
            blocking.append(item)
        elif n > 0 and missing_rate >= 0.2:
            item = finding(
                "MISSING_RATE_WARNING",
                "warning",
                "missing-rate",
                f"{name} 缺失率 {missing_rate:.0%}，建议人工核查",
                locator_for(hints, "missing-rate"),
                n_missing,
                {"fieldKey": name},
            )
            findings.append(item)
            warning_items.append(item)

        vmin = as_float(variable.get("min"))
        vmax = as_float(variable.get("max"))
        expected_min = as_float(variable.get("expectedMin"))
        expected_max = as_float(variable.get("expectedMax"))
        if vmin is not None and expected_min is not None and vmin < expected_min:
            item = finding(
                "RANGE_BELOW_MIN",
                "blocking",
                "range-check",
                f"{name} 最小值 {vmin} 低于允许下界 {expected_min}",
                locator_for(hints, "range-check"),
                1,
                {"fieldKey": name, "expectedMin": expected_min},
            )
            findings.append(item)
            blocking.append(item)
            numeric.append(evidence(f"range_min:{name}", vmin, "range-check", ["未截断、未 winsorize"]))
        if vmax is not None and expected_max is not None and vmax > expected_max:
            item = finding(
                "RANGE_ABOVE_MAX",
                "blocking",
                "range-check",
                f"{name} 最大值 {vmax} 高于允许上界 {expected_max}",
                locator_for(hints, "range-check"),
                1,
                {"fieldKey": name, "expectedMax": expected_max},
            )
            findings.append(item)
            blocking.append(item)
            numeric.append(evidence(f"range_max:{name}", vmax, "range-check", ["未截断、未 winsorize"]))

        counts = variable.get("counts")
        if isinstance(counts, list) and n >= 10:
            max_n = 0
            for row in counts:
                if isinstance(row, dict):
                    max_n = max(max_n, as_int(row.get("n")))
            imbalance = ratio(max_n, n)
            numeric.append(
                evidence(
                    f"group_share:{name}",
                    imbalance,
                    "group-imbalance",
                    ["最大组占比，分组码已哈希"],
                )
            )
            if imbalance >= 0.8 and len(counts) >= 2:
                item = finding(
                    "GROUP_IMBALANCE",
                    "warning",
                    "group-imbalance",
                    f"{name} 最大组占比 {imbalance:.0%}，可能失衡",
                    locator_for(hints, "group-imbalance"),
                    max_n,
                )
                findings.append(item)
                warning_items.append(item)

    duplicate_total = 0
    max_repeats = 0
    for row in repeated:
        if not isinstance(row, dict):
            continue
        duplicate_total += as_int(row.get("nDuplicatesSameTimestamp"))
        max_repeats = max(max_repeats, as_int(row.get("maxRepeats")))
    numeric.append(
        evidence("duplicate_same_timestamp", duplicate_total, "duplicate-key", ["同键同时戳计数，不含被试编号"])
    )
    numeric.append(evidence("max_repeats", max_repeats, "repeated-measure", ["重复测量最大次数"]))
    if duplicate_total > 0:
        item = finding(
            "DUPLICATE_KEY",
            "warning",
            "duplicate-key",
            f"发现 {duplicate_total} 条同时戳重复测量，未自动去重",
            locator_for(hints, "duplicate-key"),
            duplicate_total,
        )
        findings.append(item)
        warning_items.append(item)
    if max_repeats > 1:
        item = finding(
            "REPEATED_MEASURE",
            "info",
            "repeated-measure",
            f"存在重复测量，最大次数 {max_repeats}",
            locator_for(hints, "repeated-measure"),
            max_repeats,
        )
        findings.append(item)

    n_out_of_order = as_int(time_order.get("nVisitsOutOfOrder"))
    n_future = as_int(time_order.get("nFutureCompletedAt"))
    numeric.append(evidence("visits_out_of_order", n_out_of_order, "time-order", ["按访视序号比较完成时间"]))
    numeric.append(evidence("visits_future_completed", n_future, "time-order", ["完成时间晚于当前时钟"]))
    if n_out_of_order > 0:
        item = finding(
            "TIME_ORDER_BLOCKING",
            "blocking",
            "time-order",
            f"{n_out_of_order} 条访视完成时间早于前序访视",
            locator_for(hints, "time-order"),
            n_out_of_order,
        )
        findings.append(item)
        blocking.append(item)
    if n_future > 0:
        item = finding(
            "TIME_FUTURE_WARNING",
            "warning",
            "time-order",
            f"{n_future} 条访视完成时间在未来",
            locator_for(hints, "time-order"),
            n_future,
        )
        findings.append(item)
        warning_items.append(item)

    n_multi_group = as_int(leakage.get("nSubjectsInMultipleGroups"))
    n_overlap = as_int(leakage.get("nTrainValOverlapHint"))
    split_declared = leakage.get("splitDeclared") is True
    numeric.append(evidence("multi_group_subjects", n_multi_group, "leakage-risk", ["分组冲突计数，被试已去标识"]))
    numeric.append(evidence("train_val_overlap_hint", n_overlap, "leakage-risk", ["切分重叠提示"]))
    if n_multi_group > 0:
        item = finding(
            "LEAKAGE_MULTI_GROUP",
            "blocking",
            "leakage-risk",
            f"{n_multi_group} 名被试出现分组冲突",
            locator_for(hints, "leakage-risk"),
            n_multi_group,
        )
        findings.append(item)
        blocking.append(item)
    if n_overlap > 0:
        item = finding(
            "LEAKAGE_SPLIT_OVERLAP",
            "blocking",
            "leakage-risk",
            f"{n_overlap} 条训练/验证切分重叠提示",
            locator_for(hints, "leakage-risk"),
            n_overlap,
        )
        findings.append(item)
        blocking.append(item)
    if n_subjects > 0 and not split_declared:
        item = finding(
            "LEAKAGE_SPLIT_UNDECLARED",
            "warning",
            "leakage-risk",
            "未声明训练/验证切分，无法排除泄漏",
            locator_for(hints, "leakage-risk"),
            n_subjects,
        )
        findings.append(item)
        warning_items.append(item)

    missing_hash = 0
    missing_device = 0
    missing_sampling = 0
    missing_lineage = 0
    file_total = 0
    for row in files:
        if not isinstance(row, dict):
            continue
        n = as_int(row.get("n"))
        file_total += n
        missing_hash += as_int(row.get("nMissingHash"))
        modality = str(row.get("modality") or "")
        n_missing_device = as_int(row.get("nMissingDevice"))
        n_missing_sampling = as_int(row.get("nMissingSampling"))
        n_with_lineage = as_int(row.get("nWithLineage"))
        if modality in SIGNAL_MODALITIES or modality in {"face", "photo", "tongue"}:
            missing_device += n_missing_device
            missing_sampling += n_missing_sampling
        if n > 0 and n_with_lineage == 0:
            missing_lineage += n

    numeric.append(evidence("files_missing_hash", missing_hash, "file-hash-presence", ["只计有无哈希，不回传文件名"]))
    numeric.append(evidence("files_missing_device", missing_device, "file-device-meta", ["设备元数据缺失计数"]))
    numeric.append(evidence("files_missing_sampling", missing_sampling, "file-sampling-meta", ["采样率元数据缺失计数"]))
    numeric.append(evidence("files_missing_lineage", missing_lineage, "file-lineage", ["无处理任务/派生标记的文件组"]))
    if missing_hash > 0:
        item = finding(
            "FILE_HASH_MISSING",
            "warning",
            "file-hash-presence",
            f"{missing_hash} 个文件缺少原始哈希",
            locator_for(hints, "file-hash-presence"),
            missing_hash,
        )
        findings.append(item)
        warning_items.append(item)
    if missing_device > 0:
        item = finding(
            "FILE_DEVICE_MISSING",
            "warning",
            "file-device-meta",
            f"{missing_device} 个信号/影像文件缺少设备元数据",
            locator_for(hints, "file-device-meta"),
            missing_device,
        )
        findings.append(item)
        warning_items.append(item)
    if missing_sampling > 0:
        item = finding(
            "FILE_SAMPLING_MISSING",
            "warning",
            "file-sampling-meta",
            f"{missing_sampling} 个信号文件缺少采样率",
            locator_for(hints, "file-sampling-meta"),
            missing_sampling,
        )
        findings.append(item)
        warning_items.append(item)
    if missing_lineage > 0:
        item = finding(
            "FILE_LINEAGE_MISSING",
            "warning",
            "file-lineage",
            f"{missing_lineage} 组文件缺少原始—处理派生记录",
            locator_for(hints, "file-lineage"),
            missing_lineage,
        )
        findings.append(item)
        warning_items.append(item)

    suggested = []
    if blocking:
        suggested.append("先处理阻断项（值域、时序、分组冲突），不要锁定分析集")
    if warning_items:
        suggested.append("再按缺失率、重复、文件哈希/设备/采样补齐元数据")
    suggested.append("修复必须另做预览并人工确认；本次运行不会改原数据")

    outputs = {
        "implemented": True,
        "autoRepaired": False,
        "llm": False,
        "simulation": False,
        "manifestVersion": MANIFEST_VERSION,
        "blockingCount": len(blocking),
        "warningCount": len(warning_items),
        "findingCount": len(findings),
        "findings": findings,
        "blocking": blocking,
        "warningItems": warning_items,
        "suggestedOrder": suggested,
        "scope": {
            "nSubjects": n_subjects,
            "nEnrollments": n_enrollments,
            "nVisits": n_visits,
            "nScaleResults": n_scale_results,
            "nFiles": n_files,
            "nPhotos": n_photos,
        },
        "multimodal": {
            "nFiles": n_files if n_files else file_total,
            "nPhotos": n_photos,
            "nMissingHash": missing_hash,
            "nMissingDevice": missing_device,
            "nMissingSampling": missing_sampling,
            "nMissingLineage": missing_lineage,
        },
    }
    return 200, {
        "ok": True,
        "status": "accepted",
        "error": None,
        "outputs": outputs,
        "numericEvidence": numeric,
        "warnings": warnings,
        "limitations": [
            "只检查安全汇总，不读取整行患者数据",
            "不自动删除、填补、截断或 winsorize",
            "确认检查结果不等于修复原数据",
            "不做高级 EEG/fNIRS/语音信号处理",
        ],
    }
