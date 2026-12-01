import { describe, expect, it } from 'vitest';
import { swaggerSpec } from '../../src/swagger/swaggerSpec';

const schemas = swaggerSpec.components.schemas as any;

describe('swagger subscription override operator labels', () => {
  it('ShopSubscription carries a nullable overriddenByLabel that is not required', () => {
    const schema = schemas.ShopSubscription;
    expect(schema.properties.overriddenByLabel).toMatchObject({ type: 'string', nullable: true });
    expect(schema.required ?? []).not.toContain('overriddenByLabel');
  });

  it('LimitOverride carries a nullable setByLabel that is not required', () => {
    const schema = schemas.LimitOverride;
    expect(schema.properties.setByLabel).toMatchObject({ type: 'string', nullable: true });
    expect(schema.required ?? []).not.toContain('setByLabel');
  });
});
