/**
 * Returns the Cosmos container names listed in main.bicep's `containers` array
 * that are not yet recorded in infra/live-containers.json.
 * Pure: callers read the files (see test/architecture/containerManifest.test.ts).
 */
export function findUnrecordedContainers(bicepSource: string, manifest: string[]): string[] {
  const start = bicepSource.search(/var\s+containers\s*=\s*\[/);
  if (start === -1) {
    throw new Error("Could not find the 'var containers = [' array in the bicep source.");
  }
  const rest = bicepSource.slice(start);
  const end = rest.search(/^\]/m);
  const block = end === -1 ? rest : rest.slice(0, end);
  const recorded = new Set(manifest);
  const names = [...block.matchAll(/\{\s*name:\s*'([a-zA-Z0-9_]+)'/g)].map((m) => m[1]);
  return names.filter((n) => !recorded.has(n));
}
