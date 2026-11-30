import { PlatformTerms, PlatformTermsVersion } from '../../domain/legal/platformTerms';
import { PlatformTermsAdminDto, PlatformTermsVersionDto } from './dtos';

export function toPlatformTermsVersionDto(v: PlatformTermsVersion): PlatformTermsVersionDto {
  return { version: v.version, text: { ...v.text }, publishedAt: v.publishedAt, publishedBy: v.publishedBy };
}

export function toPlatformTermsAdminDto(t: PlatformTerms): PlatformTermsAdminDto {
  return {
    draft: { ...t.draft },
    current: t.current ? toPlatformTermsVersionDto(t.current) : null,
    history: t.history.map(toPlatformTermsVersionDto),
    updatedAt: t.updatedAt,
    updatedBy: t.updatedBy,
  };
}
