"""Deterministic research-methods worker. No DB, no LLM, no outbound network."""

from __future__ import annotations

import json
import os
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from data_quality import execute_data_quality
from statistical_power import execute_statistical_power
from descriptive_statistics import execute_descriptive_statistics, OPERATOR_VERSION as DESCRIPTIVE_VERSION

SCHEMA_PATH = Path(__file__).resolve().parent / "schema" / "v1.json"
SCHEMA = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
SCHEMA_VERSION = str(SCHEMA["schemaVersion"])
WORKER_VERSION = str(SCHEMA["workerVersion"])
EXECUTOR_KEYS = set(SCHEMA["executorKeys"])
IMPLEMENTED_KEYS = set(SCHEMA["implementedExecutorKeys"])
FORBIDDEN_KEYS = set(SCHEMA["forbiddenInputKeys"])
MAX_BODY_BYTES = int(
    os.environ.get("RESEARCH_METHODS_WORKER_MAX_BODY_BYTES", SCHEMA["maxBodyBytes"])
)
AUTH_HEADER = "x-research-methods-worker-token"
DEFAULT_HOST = "127.0.0.1"
LIMITATIONS = [
    "statistical-power 使用闭式正态近似，不调用 LLM",
    "research-data-quality 只检查安全汇总，不修复原数据，不调用 LLM",
]


def worker_token() -> str:
    return os.environ.get("RESEARCH_METHODS_WORKER_TOKEN", "").strip()


def token_matches(provided: str, expected: str) -> bool:
    if not provided or not expected:
        return False
    try:
        return hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8"))
    except (TypeError, ValueError):
        return False


def find_forbidden_key(value: Any, path: str = "input") -> str | None:
    if isinstance(value, list):
        for index, item in enumerate(value):
            nested = find_forbidden_key(item, f"{path}[{index}]")
            if nested:
                return nested
        return None
    if isinstance(value, dict):
        for key, nested in value.items():
            if key in FORBIDDEN_KEYS:
                return f"{path}.{key}"
            child = find_forbidden_key(nested, f"{path}.{key}")
            if child:
                return child
    return None


def error_payload(code: str, message: str, executor_key: str = "") -> dict[str, Any]:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "ok": False,
        "status": "rejected",
        "executorKey": executor_key,
        "executorVersion": WORKER_VERSION,
        "workerVersion": WORKER_VERSION,
        "error": {"code": code, "message": message},
        "outputs": {},
        "numericEvidence": [],
        "warnings": [],
        "limitations": LIMITATIONS,
    }


def execute_job(payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    schema_version = payload.get("schemaVersion")
    executor_key = payload.get("executorKey")
    request_id = payload.get("requestId")
    raw_input = payload.get("input", {})
    if schema_version != SCHEMA_VERSION:
        return 400, error_payload("WORKER_VERSION_MISMATCH", "请求 schema 与 Worker 不一致")
    if not isinstance(executor_key, str) or executor_key not in EXECUTOR_KEYS:
        return 400, error_payload("UNKNOWN_EXECUTOR", "未知执行器，已拒绝")
    if not isinstance(request_id, str) or not request_id.strip():
        return 400, error_payload("INVALID_WORKER_REQUEST", "缺少 requestId", executor_key)
    if raw_input is None:
        raw_input = {}
    if not isinstance(raw_input, dict):
        return 400, error_payload("INVALID_WORKER_REQUEST", "input 必须是对象", executor_key)
    forbidden = find_forbidden_key(raw_input)
    if forbidden:
        return 400, error_payload(
            "HIDDEN_CHAIN_REJECTED" if "thinking" in forbidden or "chain" in forbidden.lower() else "UNSAFE_WORKER_INPUT",
            f"输入包含禁止字段 {forbidden}",
            executor_key,
        )
    if executor_key not in IMPLEMENTED_KEYS:
        return 200, {
            "schemaVersion": SCHEMA_VERSION,
            "ok": False,
            "status": "operator_not_implemented",
            "executorKey": executor_key,
            "executorVersion": WORKER_VERSION,
            "workerVersion": WORKER_VERSION,
            "error": {
                "code": "OPERATOR_NOT_IMPLEMENTED",
                "message": "算子尚未接入，计算服务未编造数值",
            },
            "outputs": {"implemented": False, "requestId": request_id},
            "numericEvidence": [],
            "warnings": [],
            "limitations": LIMITATIONS,
        }
    if executor_key == "descriptive-statistics":
        status, result = execute_descriptive_statistics(raw_input)
        result.update(schemaVersion=SCHEMA_VERSION, executorKey=executor_key,
                      executorVersion=DESCRIPTIVE_VERSION, workerVersion=WORKER_VERSION)
        return status, result
    if executor_key == "statistical-power":
        status, result = execute_statistical_power(raw_input)
        result["schemaVersion"] = SCHEMA_VERSION
        result["executorKey"] = executor_key
        result["executorVersion"] = WORKER_VERSION
        result["workerVersion"] = WORKER_VERSION
        if "outputs" in result and isinstance(result["outputs"], dict):
            result["outputs"] = {**result["outputs"], "requestId": request_id, "database": False, "llm": False}
        return status, result
    if executor_key == "research-data-quality":
        status, result = execute_data_quality(raw_input)
        result["schemaVersion"] = SCHEMA_VERSION
        result["executorKey"] = executor_key
        result["executorVersion"] = WORKER_VERSION
        result["workerVersion"] = WORKER_VERSION
        if "outputs" in result and isinstance(result["outputs"], dict):
            result["outputs"] = {
                **result["outputs"],
                "requestId": request_id,
                "database": False,
                "llm": False,
                "autoRepaired": False,
            }
        return status, result
    return 200, {
        "schemaVersion": SCHEMA_VERSION,
        "ok": True,
        "status": "accepted",
        "executorKey": executor_key,
        "executorVersion": WORKER_VERSION,
        "workerVersion": WORKER_VERSION,
        "error": None,
        "outputs": {
            "handshake": True,
            "requestId": request_id,
            "python": "3.12",
            "database": False,
            "llm": False,
        },
        "numericEvidence": [],
        "warnings": [],
        "limitations": LIMITATIONS,
    }


def health_payload() -> dict[str, Any]:
    return {
        "status": "ok",
        "releaseTag": os.environ.get("APP_RELEASE_TAG", "local").strip() or "local",
        "schemaVersion": SCHEMA_VERSION,
        "workerVersion": WORKER_VERSION,
        "executors": sorted(EXECUTOR_KEYS),
        "implemented": sorted(IMPLEMENTED_KEYS),
    }


def ready_payload() -> tuple[int, dict[str, Any]]:
    if not worker_token():
        return 503, {
            "status": "not_ready",
            "reason": "RESEARCH_METHODS_WORKER_TOKEN 未配置",
            "schemaVersion": SCHEMA_VERSION,
            "workerVersion": WORKER_VERSION,
        }
    return 200, {
        "status": "ready",
        "releaseTag": os.environ.get("APP_RELEASE_TAG", "local").strip() or "local",
        "schemaVersion": SCHEMA_VERSION,
        "workerVersion": WORKER_VERSION,
        "maxBodyBytes": MAX_BODY_BYTES,
    }


class WorkerHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A003
        return

    def _send(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self) -> bool:
        expected = worker_token()
        provided = self.headers.get(AUTH_HEADER, "").strip()
        return token_matches(provided, expected)

    def do_GET(self) -> None:  # noqa: N802
        if self.path.split("?", 1)[0] == "/health":
            self._send(200, health_payload())
            return
        if self.path.split("?", 1)[0] == "/ready":
            status, payload = ready_payload()
            self._send(status, payload)
            return
        self._send(404, error_payload("NOT_FOUND", "未知路径"))

    def do_POST(self) -> None:  # noqa: N802
        if self.path.split("?", 1)[0] != "/v1/execute":
            self._send(404, error_payload("NOT_FOUND", "未知路径"))
            return
        if not self._authorized():
            self._send(401, error_payload("COMPUTE_SERVICE_UNAUTHORIZED", "Worker 认证失败"))
            return
        length = self.headers.get("Content-Length", "")
        try:
            size = int(length)
        except ValueError:
            self._send(400, error_payload("INVALID_WORKER_REQUEST", "缺少 Content-Length"))
            return
        if size < 0 or size > MAX_BODY_BYTES:
            self._send(413, error_payload("WORKER_BODY_TOO_LARGE", "请求超过资源上限"))
            return
        raw = self.rfile.read(size)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send(400, error_payload("INVALID_WORKER_REQUEST", "请求不是 JSON"))
            return
        if not isinstance(payload, dict):
            self._send(400, error_payload("INVALID_WORKER_REQUEST", "请求必须是对象"))
            return
        status, result = execute_job(payload)
        self._send(status, result)


def serve(host: str | None = None, port: int | None = None) -> None:
    bind_host = host or os.environ.get("RESEARCH_METHODS_WORKER_HOST", DEFAULT_HOST)
    bind_port = port or int(os.environ.get("RESEARCH_METHODS_WORKER_PORT", "8210"))
    server = ThreadingHTTPServer((bind_host, bind_port), WorkerHandler)
    server.serve_forever()


if __name__ == "__main__":
    serve()
