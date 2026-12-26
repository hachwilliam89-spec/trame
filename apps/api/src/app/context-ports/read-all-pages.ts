import type { Page, PageRequest } from '@trame/platform/pagination';

const PAGE_SIZE = 100;

/** Lit une liste paginée jusqu'au bout, dans son ordre. */
export async function readAllPages<T>(read: (page: PageRequest) => Promise<Page<T>>): Promise<T[]> {
  const items: T[] = [];
  let page: PageRequest = { limit: PAGE_SIZE };
  while (true) {
    const result = await read(page);
    items.push(...result.items);
    if (result.nextCursor === null) {
      return items;
    }
    page = { limit: PAGE_SIZE, after: result.nextCursor };
  }
}
