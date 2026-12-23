#!/usr/bin/env node
import { changeIdentity } from '../server/platform/auth-store.mjs';

try {
  if (process.argv.length !== 2 || process.stdin.isTTY) throw Error();
  process.stdin.setEncoding('utf8');
  let data = '';
  for await (const chunk of process.stdin) {
    data += chunk;
    if (Buffer.byteLength(data) > 65536) throw Error();
  }
  const result = await changeIdentity(JSON.parse(data));
  console.log(JSON.stringify(result));
} catch (error) {
  // JSON parser errors may contain input, never echo them.
  console.error(error.code?.startsWith('PLATFORM_') ? error.message : '请通过受控标准输入提供一份平台身份申请。');
  process.exitCode = 1;
}
