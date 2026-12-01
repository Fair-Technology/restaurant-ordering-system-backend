import { describe, expect, it } from 'vitest';
import { swaggerSpec } from '../../src/swagger/swaggerSpec';

const schemas = swaggerSpec.components.schemas as any;

describe('swagger shop list legal-overdue takedown', () => {
  it('ShopSummaryDto carries offlineLegalOverdue and offlineLegalOverdueAt', () => {
    const props = schemas.ShopSummaryDto.properties;
    expect(props.offlineLegalOverdue).toBeDefined();
    expect(props.offlineLegalOverdueAt).toBeDefined();
  });
});
