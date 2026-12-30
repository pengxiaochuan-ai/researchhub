// Only for these explicitly idempotent reads. Never retry a login, renewal,
// logout, mutation, receipt or a user's explicitly cancelled operation.
const temporary = new Set([502, 503, 504]);
const eligible = /^\/api\/(?:auth\/(?:me|reader)|hubs\/lingshu-xinyu\/admission|research-studies\/[A-Za-z0-9_-]+\/(?:configuration|protocols\/[A-Za-z0-9_-]+\/release))$/;

export async function recoverableRead(fetchImpl, path, options, timeoutMs) {
  if (options.method !== 'GET' || !eligible.test(path)) throw Error('Unexpected read');
  const budget = AbortSignal.timeout(timeoutMs);
  const lifecycle = options.signal;
  const deadline = lifecycle ? AbortSignal.any([budget, lifecycle]) : budget;
  for (let i = 0; i < 2; i++) {
    deadline.throwIfAborted();
    const signal = i ? deadline : AbortSignal.any([deadline, AbortSignal.timeout(Math.ceil(timeoutMs * 0.6))]);
    try {
      const response = await fetchImpl(path, {...options, signal});
      if (!response.ok) {
        if (i || !temporary.has(response.status) || response.headers?.has?.('retry-after')) return response;
        response.body?.cancel?.().catch(()=>{});
      } else {
        // A connection reset can also happen between HTTP headers and body.
        let data;
        try { data = await response.json(); }
        catch (error) {
          if (error instanceof SyntaxError) return {ok:true,status:response.status,json:async()=>{throw error;}};
          throw error;
        }
        signal.throwIfAborted();
        return {ok:true, status:response.status, json:async()=>data};
      }
    } catch (error) {
      if (deadline.aborted || i || !['TypeError','TimeoutError','NetworkError'].includes(error?.name)) throw error;
    }
    await new Promise(resolve=>setTimeout(resolve, 200 + Math.floor(Math.random()*150)));
  }
}
