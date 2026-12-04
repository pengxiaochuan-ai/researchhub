#!/usr/bin/env bash
set -Eeuo pipefail
test -n "${ALIBABA_CLOUD_ACCESS_KEY_ID:-}"
test -n "${ALIBABA_CLOUD_ACCESS_KEY_SECRET:-}"
[[ "${ALIYUN_ECS_INSTANCE_ID:-}" =~ ^i-[A-Za-z0-9]+$ ]]
[[ "${ALIYUN_REGION_ID:-}" =~ ^[a-z0-9-]+$ ]]
export ALIBABA_CLOUD_IGNORE_PROFILE=TRUE
task_dir="$(mktemp -d)"
trap 'rm -rf -- "${task_dir}"' EXIT
curl -fsSL --connect-timeout 15 --max-time 90 https://github.com/aliyun/aliyun-cli/releases/download/v3.3.18/aliyun-cli-linux-3.3.18-amd64.tgz -o "${task_dir}/cli.tgz"
printf '%s  %s\n' 0823286604dbd8beb8d65dd0694d23c913e7c5d5a02b20a3593a4f8a6517f1d4 "${task_dir}/cli.tgz" | sha256sum -c -
tar -xzf "${task_dir}/cli.tgz" -C "${task_dir}" aliyun
python3 - <<'PYCODE' > "${task_dir}/payload"
import base64,pathlib,zlib
source=pathlib.Path('scripts/account-quota-apply-20261204.py').read_bytes()
body="import zlib,base64;exec(compile(zlib.decompress(base64.b64decode("+repr(base64.b64encode(zlib.compress(source)).decode())+")),'account-quota-apply.py','exec'))"
command="python3 - <<'HUB_APPROVED_QUOTA_SQL'\n"+body+"\nHUB_APPROVED_QUOTA_SQL\n"
encoded=base64.b64encode(command.encode()).decode()
assert len(encoded)<24000
print(encoded,end='')
PYCODE
"${task_dir}/aliyun" ecs RunCommand --RegionId "${ALIYUN_REGION_ID}" --Type RunShellScript --ContentEncoding Base64 --CommandContent "$(cat "${task_dir}/payload")" --InstanceId.1 "${ALIYUN_ECS_INSTANCE_ID}" --Username root --Timeout 400 --TerminationMode ProcessTree --RepeatMode Once --KeepCommand false --ClientToken "hub-readonly-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}" --Name hub-account-quota-approved-migration > "${task_dir}/invocation.json"
invocation="$(jq -er .InvokeId "${task_dir}/invocation.json")"
for attempt in $(seq 1 130); do
  "${task_dir}/aliyun" ecs DescribeInvocationResults --RegionId "${ALIYUN_REGION_ID}" --InvokeId "${invocation}" --InstanceId "${ALIYUN_ECS_INSTANCE_ID}" --ContentEncoding Base64 > "${task_dir}/result.json"
  status="$(jq -r '.Invocation.InvocationResults.InvocationResult[0].InvocationStatus // "Pending"' "${task_dir}/result.json")"
  case "${status}" in
    Success|Failed|Error|Timeout|Stopped|Terminated|Cancelled|Invalid)
      if [[ "${HUB_READONLY_PROFILE:-catalog}" = rds-demo ]]; then
        jq -r '.Invocation.InvocationResults.InvocationResult[0].Output // ""' "${task_dir}/result.json" | base64 --decode > "${task_dir}/metadata.json"
        jq 'del(.capacityRef)' "${task_dir}/metadata.json"
        test "${status}" = Success
        test "$(jq -r '.Invocation.InvocationResults.InvocationResult[0].ExitCode' "${task_dir}/result.json")" = 0
        rds_ref="$(jq -er '.capacityRef' "${task_dir}/metadata.json")"
        [[ "${rds_ref}" =~ ^pgm-[a-z0-9]+$ ]]
        if ! "${task_dir}/aliyun" rds DescribeDBInstanceAttribute --region "${ALIYUN_REGION_ID}" --DBInstanceId "${rds_ref}" > "${task_dir}/capacity.json" 2> "${task_dir}/capacity-error"; then
          echo 'RDS_CAPACITY_API_UNAVAILABLE' >&2
          exit 1
        fi
        node scripts/rds-demo-capacity.mjs "${task_dir}/capacity.json" "${rds_ref}" "${task_dir}/metadata.json"
        exit $?
      fi
      jq -r '.Invocation.InvocationResults.InvocationResult[0].Output // ""' "${task_dir}/result.json" | base64 --decode
      test "${status}" = Success
      test "$(jq -r '.Invocation.InvocationResults.InvocationResult[0].ExitCode' "${task_dir}/result.json")" = 0
      exit 0 ;;
  esac
  sleep 2
done
echo 'READONLY_INVOCATION_NOT_COMPLETED' >&2
exit 1
