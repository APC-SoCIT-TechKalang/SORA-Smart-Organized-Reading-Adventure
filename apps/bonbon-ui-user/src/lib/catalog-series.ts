import type { Volume } from '../types/library';

import { matchesVerifiedCreator } from '../../../../shared/catalog-creators.ts';

export interface CatalogSeries {
  id: string; title: string; volumes: Volume[]; cover: Volume;
  author: string; genre: string; copies: number; rating: number; distinctVolumes: number;
}

const numberedTitle = /^(.+?)(?:,?\s+(?:vol(?:ume)?\.?\s*|#)\s*|\s+)(\d+)(?:\s*[:–—-].*)?$/i;
const normalize = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
const seriesKey = (value: string) => normalize(value).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const kind = (volume: Volume) => normalize(volume.bookType ?? '');

function candidate(volume: Volume) {
  const match = volume.title.match(numberedTitle);
  const explicit = volume.seriesName?.trim() || '';
  const name = explicit || match?.[1].trim() || '';
  const number = volume.volume > 0 ? volume.volume : match ? Number(match[2]) : null;
  if (!name || (number === null && !explicit)) return null;
  return { name, number, explicit: !!explicit, base: `${seriesKey(name)}|${kind(volume)}` };
}

export function catalogVolumeNumber(volume: Volume): number | null {
  return candidate(volume)?.number ?? (volume.volume > 0 ? volume.volume : null);
}

export function groupCatalog(volumes: Volume[], mode: 'series' | 'books' = 'series'): CatalogSeries[] {
  volumes = volumes.filter(volume => !volume.archivedAt);
  if (mode === 'books') return volumes.map(volume => ({ id: `book:${volume.id}`, title: volume.title,
    volumes: [volume], cover: volume, author: volume.author, genre: volume.genre, copies: volume.copies,
    rating: volume.rating, distinctVolumes: 1 }));
  const explicit = new Map<string, Volume[]>();
  for (const volume of volumes) {
    const found = candidate(volume);
    if (found?.explicit) explicit.set(found.base, [...(explicit.get(found.base) ?? []), volume]);
  }
  const buckets = new Map<string, Volume[]>();
  const identities = new Map<string, string>();
  for (const volume of volumes) {
    const found = candidate(volume);
    if (!found) continue;
    const known = explicit.get(found.base);
    // Explicit production credits do not contradict a matching verified series.
    const verified = found.explicit || !!known?.some(item => matchesVerifiedCreator(volume.author, item.author));
    const key = verified ? `verified:${found.base}` : `inferred:${found.base}|${normalize(volume.author)}`;
    identities.set(volume.id, key);
    buckets.set(key, [...(buckets.get(key) ?? []), volume]);
  }
  const grouped = new Set([...buckets].filter(([, members]) =>
    new Set(members.map(catalogVolumeNumber).filter((value): value is number => value !== null)).size > 1).map(([key]) => key));
  const results = new Map<string, CatalogSeries>();
  for (const volume of volumes) {
    const key = identities.get(volume.id);
    const isSeries = !!key && grouped.has(key);
    const id = isSeries ? `series:${key}` : `book:${volume.id}`;
    if (results.has(id)) continue;
    const members = (isSeries ? buckets.get(key) ?? [volume] : [volume]).slice().sort((a, b) =>
      (catalogVolumeNumber(a) ?? Infinity) - (catalogVolumeNumber(b) ?? Infinity) || a.title.localeCompare(b.title));
    const cover = members.find(item => catalogVolumeNumber(item) === 1 && item.coverImage)
      ?? members.find(item => item.coverImage) ?? members[0];
    const named = members.find(item => candidate(item)?.explicit);
    results.set(id, {
      id, title: isSeries ? candidate(named ?? volume)?.name ?? volume.title : volume.title, volumes: members, cover,
      author: named?.author ?? cover.author, genre: cover.genre,
      distinctVolumes: new Set(members.map(item => catalogVolumeNumber(item) ?? `unknown:${item.id}`)).size,
      copies: members.some(item => item.copies < 0) ? -1 : members.reduce((sum, item) => sum + item.copies, 0),
      rating: members.some(item => item.rating > 0)
        ? Number((members.reduce((sum, item) => sum + item.rating, 0) / members.filter(item => item.rating > 0).length).toFixed(1)) : 0,
    });
  }
  return [...results.values()];
}

export function matchesCatalogGroup(group: CatalogSeries, query: string): boolean {
  const needle = normalize(query);
  if (!needle) return true;
  const fields = [group.title, group.author, group.genre,
    ...group.volumes.flatMap(volume => [volume.title, volume.author, volume.genre, volume.isbn ?? '',
      volume.seriesName ?? '', volume.originalTitle ?? '', volume.romanizedTitle ?? '', ...(volume.alternativeTitles ?? []), volume.themes ?? '', volume.synopsis,
      `${group.title} volume ${catalogVolumeNumber(volume) ?? ''}`, `${group.title} vol ${catalogVolumeNumber(volume) ?? ''}`])];
  return fields.some(value => normalize(value).includes(needle));
}
