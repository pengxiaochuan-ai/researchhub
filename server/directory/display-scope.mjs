// Historical directory fixtures verified against the original registration
// records (docs/testing/round3-public.md). Entity keys are tenant-local.
// Do not infer fixture status from a name, a role, or an associated team.
const rehearsals = new Map([
  ['rhde-af6f5f0913104f50827d550ec384159d', 'team'],
  ['rhde-05bfbbbbd5724a17bf6ba9181f81d001', 'team'],
  ['rhde-c0357ffd7af14dcb9955a5b9d55b7c30', 'researcher'],
  ['rhde-445730ab45ba414baa3fcbbd2b26fa4a', 'researcher'],
  ['rhde-9dc1226e5bf845ca86db007c588a368c', 'organization'],
  ['rhde-e739dec1d24c47d8a5b19030a0e2563e', 'organization'],
  ['rhde-3fa1454c37ea4767a732d4af1f72d7f5', 'organization'],
]);

function originalDirectory(graph) {
  return graph.tenantId === 'rh-kb-local-b0e2af9d-tenant' && graph.hubKey === 'lingshu-xinyu';
}

export function isDirectoryRehearsal(graph, entity) {
  return originalDirectory(graph) && rehearsals.has(entity.id) && rehearsals.get(entity.id) === entity.kind;
}

// This team's current profile references a real institution. Only its old
// synthetic relevance assertion is unverified. A new, reviewed basis wins.
export function displayHubMatch(graph, entity, match) {
  if (originalDirectory(graph) && entity.kind === 'team'
      && entity.id === 'rhde-19ccf8f5caa84034b0dea6a897a0b43b'
      && match?.reason === '合成清单第5条：针灸情志主题，仅本机合成验证。') return null;
  return match;
}
