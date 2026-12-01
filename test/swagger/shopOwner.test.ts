import { describe, expect, it } from 'vitest';
import { swaggerSpec } from '../../src/swagger/swaggerSpec';

const schemas = swaggerSpec.components.schemas as any;

describe('swagger shop owner info', () => {
  it('ShopSummaryDto carries ownerId', () => {
    expect(schemas.ShopSummaryDto.properties.ownerId).toBeDefined();
  });

  it('GetShopResultDto carries ownerName and ownerEmail', () => {
    const props = schemas.GetShopResultDto.properties;
    expect(props.ownerName).toBeDefined();
    expect(props.ownerEmail).toBeDefined();
  });
});
