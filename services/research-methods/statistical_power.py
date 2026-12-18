"""Closed-form sample-size operators. No numpy, scipy, network, DB, or LLM."""

from __future__ import annotations

import math
from typing import Any

OPERATOR_VERSION = "t13-1"
EFFECT_SOURCES = ("clinical_mid", "prior_study", "pilot", "assumption")
DESIGNS = (
    "two_means",
    "two_proportions",
    "correlation",
    "cluster_means",
)
GOALS = ("sample_size", "mde")
SENSITIVITY_FACTORS = (0.7, 0.85, 1.0, 1.15, 1.3)


def ndtri(p: float) -> float:
    """Acklam inverse standard normal CDF. p in (0, 1)."""
    if p <= 0.0 or p >= 1.0:
        raise ValueError("p must be in (0, 1)")
    a = (
        -3.969683028665376e01,
        2.209460984245205e02,
        -2.759285104469687e02,
        1.383577509590705e02,
        -3.066479806614716e01,
        2.506628277459239e00,
    )
    b = (
        -5.447609879822406e01,
        1.615858368580409e02,
        -1.556989798598866e02,
        6.680131188771972e01,
        -1.328068155288572e01,
    )
    c = (
        -7.784894002430293e-03,
        -3.223964580411365e-01,
        -2.400758277161838e00,
        -2.549732539343734e00,
        4.374664141464858e00,
        2.938163982698783e00,
    )
    d = (
        7.784695709041462e-03,
        3.224671290700398e-01,
        2.445134137142996e00,
        3.754408661907416e00,
    )
    p_low = 0.02425
    p_high = 1.0 - p_low
    if p < p_low:
        q = math.sqrt(-2.0 * math.log(p))
        return (
            ((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]
        ) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0)
    if p <= p_high:
        q = p - 0.5
        r = q * q
        return (
            (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5])
            * q
            / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1.0)
        )
    q = math.sqrt(-2.0 * math.log(1.0 - p))
    return -(
        ((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]
    ) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0)


def z_alpha(alpha: float, tails: int) -> float:
    if tails == 2:
        return ndtri(1.0 - alpha / 2.0)
    return ndtri(1.0 - alpha)


def z_beta(power: float) -> float:
    return ndtri(power)


def ceil_n(value: float) -> int:
    if value <= 0 or not math.isfinite(value):
        raise ValueError("sample size is not finite")
    return int(math.ceil(value - 1e-12))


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


def as_float(payload: dict[str, Any], key: str) -> float | None:
    raw = payload.get(key)
    if raw is None or raw is False:
        return None
    try:
        return float(raw)
    except (TypeError, ValueError):
        return None


def as_int(payload: dict[str, Any], key: str, default: int) -> int:
    raw = payload.get(key, default)
    try:
        return int(raw)
    except (TypeError, ValueError):
        return default


def n_two_means(delta: float, sd: float, za: float, zb: float, ratio: float) -> tuple[int, int]:
    d = delta / sd
    n1 = ceil_n((1.0 + 1.0 / ratio) * ((za + zb) ** 2) / (d**2))
    n2 = ceil_n(n1 * ratio)
    return n1, n2


def n_two_proportions(p1: float, p2: float, za: float, zb: float, ratio: float) -> tuple[int, int]:
    diff = p2 - p1
    pbar = (p1 + ratio * p2) / (1.0 + ratio)
    term = za * math.sqrt((1.0 + 1.0 / ratio) * pbar * (1.0 - pbar)) + zb * math.sqrt(
        p1 * (1.0 - p1) + p2 * (1.0 - p2) / ratio
    )
    n1 = ceil_n((term**2) / (diff**2))
    n2 = ceil_n(n1 * ratio)
    return n1, n2


def n_correlation(rho: float, za: float, zb: float) -> int:
    fisher = 0.5 * math.log((1.0 + rho) / (1.0 - rho))
    return ceil_n(3.0 + ((za + zb) ** 2) / (fisher**2))


def inflate_dropout(n: int, dropout: float) -> int:
    if dropout <= 0:
        return n
    return ceil_n(n / (1.0 - dropout))


def mde_two_means(n1: int, ratio: float, sd: float, za: float, zb: float) -> float:
    return abs((za + zb) * sd * math.sqrt((1.0 + 1.0 / ratio) / n1))


def validate(payload: dict[str, Any]) -> str | None:
    design = payload.get("design")
    if design == "repeated_measures":
        return "DESIGN_NOT_SUPPORTED"
    if design not in DESIGNS:
        return "未知研究设计"
    goal = payload.get("analysisGoal") or "sample_size"
    if payload.get("analysisGoal") == "post_hoc_power" or payload.get("postHocPower") is True:
        return "POST_HOC_POWER_FORBIDDEN"
    if payload.get("completedStudy") is True and goal == "sample_size":
        return "COMPLETED_STUDY_USE_MDE"
    if goal not in GOALS:
        return "未知分析目标"
    if payload.get("effectSource") not in EFFECT_SOURCES:
        return "效应量必须注明来源（临床重要差异/先验研究/预实验/假设）"
    alpha = as_float(payload, "alpha")
    power = as_float(payload, "power")
    if alpha is None or not 0.0 < alpha < 1.0:
        return "alpha 必须在 (0, 1)"
    if power is None or not 0.0 < power < 1.0:
        return "目标效能必须在 (0, 1)"
    tails = as_int(payload, "tails", 2)
    if tails not in (1, 2):
        return "tails 只能是 1 或 2"
    dropout = as_float(payload, "dropoutRate") or 0.0
    if not 0.0 <= dropout < 1.0:
        return "脱落率必须在 [0, 1)"
    ratio = as_float(payload, "allocationRatio") or 1.0
    if ratio <= 0:
        return "分配比例必须为正"
    return None


def execute_statistical_power(payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    raw_input = payload.get("input") if isinstance(payload.get("input"), dict) else payload
    if not isinstance(raw_input, dict):
        raw_input = {}
    reason = validate(raw_input)
    code = "ASSUMPTION_REJECTED"
    if reason == "POST_HOC_POWER_FORBIDDEN":
        code = reason
        reason = "已完成研究不得输出事后观察效能，请改用最小可检测效应"
    elif reason == "COMPLETED_STUDY_USE_MDE":
        code = reason
        reason = "已完成研究请改用 MDE，而不是样本量或事后效能"
    elif reason == "DESIGN_NOT_SUPPORTED":
        code = reason
        reason = "重复测量尚未配置经验证的混合模型或模拟算子，本次未计算样本量"
    if reason:
        return 400, {
            "ok": False,
            "status": "rejected",
            "error": {"code": code, "message": reason},
            "outputs": {},
            "numericEvidence": [],
            "warnings": [{"code": code, "message": reason}],
            "limitations": [
                "非法假设已拒绝，未编造样本量",
                "聚类设计使用设计效应；重复测量需要独立验证的混合模型或模拟算子",
            ],
        }

    design = str(raw_input["design"])
    goal = str(raw_input.get("analysisGoal") or "sample_size")
    alpha = float(raw_input["alpha"])
    power = float(raw_input["power"])
    tails = as_int(raw_input, "tails", 2)
    dropout = as_float(raw_input, "dropoutRate") or 0.0
    ratio = as_float(raw_input, "allocationRatio") or 1.0
    za = z_alpha(alpha, tails)
    zb = z_beta(power)
    seed = as_int(raw_input, "seed", 20260910)
    assumptions = [
        f"effectSource={raw_input['effectSource']}",
        "闭式正态近似，不是 t 分布迭代，也不是 LLM",
        f"alpha={alpha}",
        f"power={power}",
        f"tails={tails}",
    ]
    numeric: list[dict[str, Any]] = []
    warnings: list[dict[str, str]] = []
    outputs: dict[str, Any] = {
        "design": design,
        "analysisGoal": goal,
        "alpha": alpha,
        "power": power,
        "tails": tails,
        "allocationRatio": ratio,
        "dropoutRate": dropout,
        "effectSource": raw_input["effectSource"],
        "seed": seed,
        "operatorVersion": OPERATOR_VERSION,
        "simulation": False,
    }

    try:
        if design == "two_means":
            delta = as_float(raw_input, "meanDifference")
            sd = as_float(raw_input, "sd")
            if delta is None or sd is None or sd <= 0 or delta == 0:
                raise ValueError("两组均数需要非零均差和正标准差")
            operator = "two-means-z"
            if goal == "mde":
                n1 = as_int(raw_input, "nPerGroup", 0)
                if n1 < 2:
                    raise ValueError("MDE 需要 nPerGroup ≥ 2")
                mde = mde_two_means(n1, ratio, sd, za, zb)
                numeric.append(evidence("mde", mde, operator, assumptions))
                outputs.update({"nPerGroup": n1, "mde": mde, "formula": "mde=(z_a+z_b)*sd*sqrt((1+1/k)/n1)"})
            else:
                n1, n2 = n_two_means(abs(delta), sd, za, zb, ratio)
                numeric.append(evidence("n_group_1", n1, operator, assumptions))
                numeric.append(evidence("n_group_2", n2, operator, assumptions))
                outputs.update(
                    {
                        "nGroup1": n1,
                        "nGroup2": n2,
                        "meanDifference": delta,
                        "sd": sd,
                        "formula": "n1=(1+1/k)*(z_a+z_b)^2/(delta/sd)^2",
                    }
                )
        elif design == "two_proportions":
            p1 = as_float(raw_input, "p1")
            p2 = as_float(raw_input, "p2")
            if p1 is None or p2 is None or not 0.0 < p1 < 1.0 or not 0.0 < p2 < 1.0 or p1 == p2:
                raise ValueError("两组率必须在 (0,1) 且不相等")
            n1, n2 = n_two_proportions(p1, p2, za, zb, ratio)
            operator = "two-proportions-z"
            numeric.append(evidence("n_group_1", n1, operator, assumptions))
            numeric.append(evidence("n_group_2", n2, operator, assumptions))
            outputs.update(
                {
                    "nGroup1": n1,
                    "nGroup2": n2,
                    "p1": p1,
                    "p2": p2,
                    "formula": "Pocock/Fleiss 两独立比例正态近似",
                }
            )
        elif design == "correlation":
            rho = as_float(raw_input, "rho")
            if rho is None or not -0.999 < rho < 0.999 or rho == 0:
                raise ValueError("相关系数必须在 (-1,1) 且非零")
            n = n_correlation(abs(rho), za, zb)
            operator = "correlation-fisher-z"
            numeric.append(evidence("n_total", n, operator, assumptions))
            outputs.update({"nTotal": n, "rho": rho, "formula": "n=3+((z_a+z_b)/atanh(r))^2"})
        else:
            delta = as_float(raw_input, "meanDifference")
            sd = as_float(raw_input, "sd")
            m = as_float(raw_input, "clusterSize")
            icc = as_float(raw_input, "icc")
            if delta is None or sd is None or m is None or icc is None:
                raise ValueError("聚类设计需要均差、标准差、簇大小和 ICC")
            if sd <= 0 or m < 1 or not 0.0 <= icc < 1.0 or delta == 0:
                raise ValueError("聚类参数越界")
            n1, n2 = n_two_means(abs(delta), sd, za, zb, ratio)
            de = 1.0 + (m - 1.0) * icc
            n1_c = ceil_n(n1 * de)
            n2_c = ceil_n(n2 * de)
            clusters1 = ceil_n(n1_c / m)
            clusters2 = ceil_n(n2_c / m)
            operator = "cluster-design-effect"
            extra = assumptions + [f"designEffect=1+(m-1)*ICC={de}", f"seed={seed} recorded, simulation=false"]
            numeric.append(evidence("design_effect", de, operator, extra))
            numeric.append(evidence("n_group_1", n1_c, operator, extra))
            numeric.append(evidence("n_group_2", n2_c, operator, extra))
            numeric.append(evidence("clusters_group_1", clusters1, operator, extra))
            outputs.update(
                {
                    "nGroup1": n1_c,
                    "nGroup2": n2_c,
                    "clustersGroup1": clusters1,
                    "clustersGroup2": clusters2,
                    "designEffect": de,
                    "clusterSize": m,
                    "icc": icc,
                    "formula": "n_clustered = n_ind * (1+(m-1)ICC)",
                }
            )
            warnings.append(
                {
                    "code": "DESIGN_EFFECT_NOT_MIXED_MODEL",
                    "message": "聚类设计使用设计效应闭式校正，不是混合模型或生存模拟",
                }
            )
    except ValueError as error:
        return 400, {
            "ok": False,
            "status": "rejected",
            "error": {"code": "ASSUMPTION_REJECTED", "message": str(error)},
            "outputs": {},
            "numericEvidence": [],
            "warnings": [{"code": "ASSUMPTION_REJECTED", "message": str(error)}],
            "limitations": ["非法假设已拒绝，未编造样本量"],
        }

    if goal == "sample_size" and "nGroup1" in outputs:
        enrolled1 = inflate_dropout(int(outputs["nGroup1"]), dropout)
        enrolled2 = inflate_dropout(int(outputs.get("nGroup2", outputs["nGroup1"])), dropout)
        numeric.append(
            evidence(
                "n_enrolled_1",
                enrolled1,
                "dropout-inflation",
                assumptions + [f"n_enroll=n/(1-dropout), dropout={dropout}"],
            )
        )
        outputs["nEnrolled1"] = enrolled1
        outputs["nEnrolled2"] = enrolled2
        outputs["nEnrolledTotal"] = enrolled1 + enrolled2
        outputs["nTotal"] = int(outputs["nGroup1"]) + int(outputs.get("nGroup2", 0))

    sensitivity: list[dict[str, Any]] = []
    if goal == "sample_size" and design in DESIGNS:
        for factor in SENSITIVITY_FACTORS:
            try:
                if design == "two_means":
                    scaled = abs(float(raw_input["meanDifference"])) * factor
                    s1, s2 = n_two_means(scaled, float(raw_input["sd"]), za, zb, ratio)
                    sensitivity.append({"factor": factor, "effect": scaled, "nGroup1": s1, "nGroup2": s2})
                elif design == "two_proportions":
                    p1 = float(raw_input["p1"])
                    p2 = float(raw_input["p2"])
                    scaled = min(0.999, max(0.001, p1 + (p2 - p1) * factor))
                    if scaled == p1:
                        continue
                    s1, s2 = n_two_proportions(p1, scaled, za, zb, ratio)
                    sensitivity.append({"factor": factor, "p2": scaled, "nGroup1": s1, "nGroup2": s2})
                elif design == "correlation":
                    scaled = min(0.95, max(0.05, abs(float(raw_input["rho"])) * factor))
                    sensitivity.append({"factor": factor, "rho": scaled, "nTotal": n_correlation(scaled, za, zb)})
                else:
                    scaled = abs(float(raw_input["meanDifference"])) * factor
                    m = float(raw_input["clusterSize"])
                    icc = float(raw_input["icc"])
                    s1, s2 = n_two_means(scaled, float(raw_input["sd"]), za, zb, ratio)
                    de = 1.0 + (m - 1.0) * icc
                    sensitivity.append(
                        {
                            "factor": factor,
                            "effect": scaled,
                            "nGroup1": ceil_n(s1 * de),
                            "nGroup2": ceil_n(s2 * de),
                        }
                    )
            except (TypeError, ValueError, ZeroDivisionError):
                continue
        outputs["sensitivity"] = sensitivity
        if sensitivity:
            numeric.append(
                evidence(
                    "sensitivity_points",
                    len(sensitivity),
                    "sensitivity-grid",
                    assumptions + ["网格只重算闭式 n，不调用 LLM"],
                )
            )

    return 200, {
        "ok": True,
        "status": "accepted",
        "error": None,
        "outputs": outputs,
        "numericEvidence": numeric,
        "warnings": warnings,
        "limitations": [
            "正态近似闭式公式；未做 t 校正、连续性校正或混合模型 MCMC",
            "聚类设计仅使用设计效应，不是随机效应模拟",
            "结果须统计/方法学人员确认后才能标为方案采用",
            "禁止把确认动作理解成改写公式",
        ],
    }
