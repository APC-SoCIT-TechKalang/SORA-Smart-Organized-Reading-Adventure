import { standardCatalogTitle } from '../../../shared/catalog-display-title.mjs';
export { standardCatalogTitle } from '../../../shared/catalog-display-title.mjs';

export function updateCatalogIdentity<T extends {title:string;series_name:string;volume_number:string;book_type:string}>(current:T, key:keyof T, value:T[keyof T]):T {
  const next = {...current, [key]:value};
  if (key !== "series_name" && key !== "volume_number") return next;
  // A title typed independently by the librarian stays an intentional override.
  const generated = standardCatalogTitle("", current.series_name, current.volume_number, current.book_type);
  const rawSeries = current.series_name.trim();
  const suffix = current.title.toLowerCase().startsWith(rawSeries.toLowerCase()) ? current.title.slice(rawSeries.length).trim() : "override";
  const providerTitle = rawSeries && (/^[, :.-]*(?:vol(?:ume)?\.?\s*|book\s*)?\d+$/i.test(suffix) || current.title === rawSeries);
  if (!current.title || current.title === generated || providerTitle)
    next.title = standardCatalogTitle('', next.series_name, next.volume_number, next.book_type);
  return next;
}
