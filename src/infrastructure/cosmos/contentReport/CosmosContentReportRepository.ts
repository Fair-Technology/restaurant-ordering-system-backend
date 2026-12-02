import { ContentReport, ContentReportStatus } from '../../../domain/contentReport/ContentReport';
import { contentReportContainer } from '../cosmosClient';
import { stripCosmosMeta, stripCosmosMetaAll } from '../stripCosmosMeta';

export async function createContentReport(report: ContentReport): Promise<ContentReport> {
  const { resource } = await contentReportContainer.items.create<ContentReport>(report);
  return stripCosmosMeta(resource ?? report);
}

export async function findContentReportById(id: string): Promise<ContentReport | null> {
  try {
    const { resource } = await contentReportContainer.item(id, id).read<ContentReport>();
    return resource ? stripCosmosMeta(resource) : null;
  } catch (error: any) {
    if (error.code === 404) {
      return null;
    }
    throw error;
  }
}

export async function replaceContentReport(report: ContentReport): Promise<ContentReport> {
  const { resource } = await contentReportContainer
    .item(report.id, report.id)
    .replace<ContentReport>(report);
  return stripCosmosMeta(resource ?? report);
}

export async function findContentReports(
  filter: { status?: ContentReportStatus },
  page: number,
  pageSize: number,
): Promise<{ reports: ContentReport[]; total: number }> {
  const offset = (page - 1) * pageSize;
  const where = filter.status ? ' WHERE c.status = @status' : '';
  const filterParams = filter.status ? [{ name: '@status', value: filter.status }] : [];

  const countSpec = {
    query: `SELECT VALUE COUNT(1) FROM c${where}`,
    parameters: filterParams,
  };
  const { resources: countResult } = await contentReportContainer.items
    .query<number>(countSpec)
    .fetchAll();
  const total = countResult[0] ?? 0;

  const querySpec = {
    query: `SELECT * FROM c${where} ORDER BY c.receivedAt DESC OFFSET @offset LIMIT @pageSize`,
    parameters: [
      ...filterParams,
      { name: '@offset', value: offset },
      { name: '@pageSize', value: pageSize },
    ],
  };
  const { resources: reports } = await contentReportContainer.items
    .query<ContentReport>(querySpec)
    .fetchAll();

  return { reports: stripCosmosMetaAll(reports ?? []), total };
}

export async function countRecentContentReportsByIpHash(ipHash: string, sinceIso: string): Promise<number> {
  const { resources } = await contentReportContainer.items
    .query<number>({
      query: 'SELECT VALUE COUNT(1) FROM c WHERE c.ipHash = @ipHash AND c.receivedAt >= @since',
      parameters: [
        { name: '@ipHash', value: ipHash },
        { name: '@since', value: sinceIso },
      ],
    })
    .fetchAll();
  return resources[0] ?? 0;
}

export async function countRecentContentReportsByShopId(shopId: string, sinceIso: string): Promise<number> {
  const { resources } = await contentReportContainer.items
    .query<number>({
      query: 'SELECT VALUE COUNT(1) FROM c WHERE c.shopId = @shopId AND c.receivedAt >= @since',
      parameters: [
        { name: '@shopId', value: shopId },
        { name: '@since', value: sinceIso },
      ],
    })
    .fetchAll();
  return resources[0] ?? 0;
}

export async function countRecentContentReportsGlobal(sinceIso: string): Promise<number> {
  const { resources } = await contentReportContainer.items
    .query<number>({
      query: 'SELECT VALUE COUNT(1) FROM c WHERE c.receivedAt >= @since',
      parameters: [{ name: '@since', value: sinceIso }],
    })
    .fetchAll();
  return resources[0] ?? 0;
}

export async function findRecentDuplicateContentReport(
  shopId: string,
  category: string,
  reasonHash: string,
  sinceIso: string,
): Promise<ContentReport | null> {
  const { resources } = await contentReportContainer.items
    .query<ContentReport>({
      query:
        'SELECT * FROM c WHERE c.shopId = @shopId AND c.category = @category AND c.reasonHash = @reasonHash AND c.receivedAt >= @since ORDER BY c.receivedAt DESC',
      parameters: [
        { name: '@shopId', value: shopId },
        { name: '@category', value: category },
        { name: '@reasonHash', value: reasonHash },
        { name: '@since', value: sinceIso },
      ],
    })
    .fetchAll();
  return resources.length > 0 ? stripCosmosMeta(resources[0]) : null;
}
