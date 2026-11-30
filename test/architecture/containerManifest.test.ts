import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { findUnrecordedContainers } from '../../scripts/checkContainerManifest';

const root = path.join(__dirname, '../..');

describe('Cosmos container manifest', () => {
  it('every container in infra/main.bicep is recorded in infra/live-containers.json', () => {
    const bicep = fs.readFileSync(path.join(root, 'infra/main.bicep'), 'utf8');
    const manifest: string[] = JSON.parse(fs.readFileSync(path.join(root, 'infra/live-containers.json'), 'utf8'));
    const missing = findUnrecordedContainers(bicep, manifest);
    if (missing.length > 0) {
      throw new Error(
        `Container(s) ${missing.join(', ')} are in infra/main.bicep but not in infra/live-containers.json. ` +
          `Create the container by hand first — see infra/README.md 'Adding a container: container first, always' — ` +
          `then add its name to infra/live-containers.json.`,
      );
    }
    expect(missing).toEqual([]);
  });

  it('the real bicep array is actually being parsed', () => {
    const bicep = fs.readFileSync(path.join(root, 'infra/main.bicep'), 'utf8');
    expect(findUnrecordedContainers(bicep, [])).toHaveLength(17);
  });

  it('flags a container that is in bicep but not in the manifest', () => {
    const bicep = `var containers = [\n  { name: 'shops', pk: '/id', uniqueKeys: [] }\n  { name: 'brand_new', pk: '/id', uniqueKeys: [] }\n]\nvar other = [ { name: 'ignored' } ]\n`;
    expect(findUnrecordedContainers(bicep, ['shops'])).toEqual(['brand_new']);
    expect(findUnrecordedContainers(bicep, ['shops', 'brand_new'])).toEqual([]);
  });
});
