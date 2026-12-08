import { useEffect, useMemo, useState } from 'react';
import { useList } from '@refinedev/core';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button, Empty, Input, Select, Table, Tag, Tooltip, Typography } from 'antd';
import type { AdminCountryDTO, AdminCourtListItemDTO, AdminEditionDTO, CourtStatus } from '@tennis/contracts';
import { resolveImageSrc } from '../lib/image-url';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { useDocumentTitle } from '../lib/use-document-title';
import { listEditions } from '../lib/editions-api';
import { listCountries } from '../lib/geo-api';
import {
  applyCourtListFilterChange,
  buildCourtListMatchLine,
  buildCourtListSummaryLine,
  courtListFiltersFromSearchParams,
  courtListFiltersToSearchParams,
  courtRowNumber,
  hasExtraCourtListFilters,
  sumEditionCourtTotals,
  type AdminCourtListSortValue,
  type CourtListFilterState,
} from '../lib/court-list-filters';

const STATUS_OPTIONS: { value: 'all' | CourtStatus; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Draft' },
  { value: 'published', label: 'Published' },
];

const SORT_OPTIONS: { value: AdminCourtListSortValue; label: string }[] = [
  { value: 'updated', label: 'Recently updated' },
  { value: 'name', label: 'Name' },
  { value: 'country', label: 'Country' },
];

const WEB_BASE_URL = import.meta.env.VITE_WEB_BASE_URL;

export function CourtListPage() {
  useDocumentTitle('Courts');
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Filters are seeded from the URL ONCE on mount (decision 5 — a bookmarked/
  // reloaded filtered view returns the same list); after that the URL is kept
  // in sync FROM this state, never read back.
  // Deliberately a one-time read, not re-derived when `searchParams` changes
  // later (this page writes the URL FROM state after that, never the other way).
  const initial = useMemo(() => courtListFiltersFromSearchParams(searchParams), [searchParams]);

  const [editionId, setEditionId] = useState<string | 'all'>(initial.editionId);
  const [countryId, setCountryId] = useState<string | 'all'>(initial.countryId);
  const [regionId, setRegionId] = useState<string | 'all'>(initial.regionId);
  const [status, setStatus] = useState<'all' | CourtStatus>(initial.status);
  const [sort, setSort] = useState<AdminCourtListSortValue>(initial.sort);
  const [search, setSearch] = useState(initial.q);
  const [debouncedSearch, setDebouncedSearch] = useState(initial.q);
  const [page, setPage] = useState(initial.page);
  const [pageSize, setPageSize] = useState(25);

  const [editions, setEditions] = useState<AdminEditionDTO[]>([]);
  const [editionsLoading, setEditionsLoading] = useState(true);
  const [countries, setCountries] = useState<AdminCountryDTO[]>([]);
  const [countriesLoading, setCountriesLoading] = useState(true);
  const [refError, setRefError] = useState<unknown>(null);

  useEffect(() => {
    Promise.all([listEditions(), listCountries()])
      .then(([e, c]) => {
        setEditions(e);
        setCountries(c);
        setRefError(null);
      })
      .catch((err) => setRefError(err))
      .finally(() => {
        setEditionsLoading(false);
        setCountriesLoading(false);
      });
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Any filter change resets to page 1 (decision 5) — but NOT an explicit
  // page change from the table's own pagination control.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, status, editionId, countryId, regionId, sort]);

  useEffect(() => {
    setSearchParams(
      courtListFiltersToSearchParams({ editionId, countryId, regionId, status, q: debouncedSearch, sort, page }),
      { replace: true },
    );
  }, [editionId, countryId, regionId, status, debouncedSearch, sort, page, setSearchParams]);

  const { query, result } = useList<AdminCourtListItemDTO>({
    resource: 'courts',
    pagination: { currentPage: page, pageSize, mode: 'server' },
    filters: [
      { field: 'q', operator: 'contains', value: debouncedSearch || undefined },
      { field: 'status', operator: 'eq', value: status === 'all' ? undefined : status },
      { field: 'editionId', operator: 'eq', value: editionId === 'all' ? undefined : editionId },
      { field: 'countryId', operator: 'eq', value: countryId === 'all' ? undefined : countryId },
      { field: 'regionId', operator: 'eq', value: regionId === 'all' ? undefined : regionId },
      { field: 'sort', operator: 'eq', value: sort === 'updated' ? undefined : sort },
    ],
  });

  function applyChange(change: Parameters<typeof applyCourtListFilterChange>[1]): void {
    const current: CourtListFilterState = { editionId, countryId, regionId };
    const next = applyCourtListFilterChange(current, change, countries);
    setEditionId(next.editionId);
    setCountryId(next.countryId);
    setRegionId(next.regionId);
  }

  const countryOptions = useMemo(() => {
    const narrowed = editionId === 'all' ? countries : countries.filter((c) => c.editionId === editionId);
    return [...narrowed].sort((a, b) => a.name.localeCompare(b.name));
  }, [countries, editionId]);

  const selectedCountry = countries.find((c) => c.id === countryId);
  const regionOptions = selectedCountry ? [...selectedCountry.regions].sort((a, b) => a.name.localeCompare(b.name)) : [];

  const summaryEdition = editionId === 'all' ? null : editions.find((e) => e.id === editionId) ?? null;
  const summaryMapName = summaryEdition ? summaryEdition.name : 'All maps';
  const summaryTotals = summaryEdition
    ? {
        total: summaryEdition.totalCourtCount,
        published: summaryEdition.publishedCourtCount,
        draft: summaryEdition.draftCourtCount,
        free: summaryEdition.freeCourtCount,
        locked: summaryEdition.lockedCourtCount,
      }
    : sumEditionCourtTotals(editions);
  const showMatchLine = hasExtraCourtListFilters({ countryId, regionId, status, q: debouncedSearch });

  function resetFilters(): void {
    setSearch('');
    setEditionId('all');
    setCountryId('all');
    setRegionId('all');
    setStatus('all');
    setSort('updated');
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <Typography.Title level={3} style={{ margin: 0 }}>
          Courts
        </Typography.Title>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link to="/courts/import">
            <Button>Import courts</Button>
          </Link>
          <Link to="/courts/create">
            <Button type="primary">New court</Button>
          </Link>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 12, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <Input.Search
          placeholder="Search by name or slug"
          allowClear
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ maxWidth: 320 }}
        />
        <Select
          value={editionId}
          allowClear
          onChange={(value) => applyChange({ field: 'editionId', value: value ?? 'all' })}
          style={{ width: 160 }}
          loading={editionsLoading}
          options={[{ value: 'all', label: 'All maps' }, ...editions.map((e) => ({ value: e.id, label: e.name }))]}
        />
        <Select
          value={countryId}
          allowClear
          showSearch
          optionFilterProp="label"
          onChange={(value) => applyChange({ field: 'countryId', value: value ?? 'all' })}
          style={{ width: 180 }}
          loading={countriesLoading}
          options={[{ value: 'all', label: 'All countries' }, ...countryOptions.map((c) => ({ value: c.id, label: c.name }))]}
        />
        <Select
          value={regionId}
          allowClear
          showSearch
          optionFilterProp="label"
          disabled={countryId === 'all'}
          onChange={(value) => applyChange({ field: 'regionId', value: value ?? 'all' })}
          style={{ width: 180 }}
          options={[{ value: 'all', label: 'All regions' }, ...regionOptions.map((r) => ({ value: r.id, label: r.name }))]}
        />
        <Select
          value={status}
          allowClear
          onChange={(value) => setStatus(value ?? 'all')}
          options={STATUS_OPTIONS}
          style={{ width: 140 }}
        />
        <Select value={sort} onChange={(value) => setSort(value)} options={SORT_OPTIONS} style={{ width: 170 }} />
        <Button type="link" onClick={resetFilters}>
          Reset
        </Button>
      </div>

      <div style={{ color: '#888', marginBottom: 16 }}>
        <Tooltip title="Per-map totals, independent of the other filters above.">
          <span>{buildCourtListSummaryLine(summaryMapName, summaryTotals)}</span>
        </Tooltip>
        {showMatchLine && <span> · {buildCourtListMatchLine(result.total ?? 0)}</span>}
      </div>

      {query.error || refError ? <ApiErrorAlert error={query.error ?? refError} /> : null}

      <Table<AdminCourtListItemDTO>
        rowKey="id"
        loading={query.isLoading}
        dataSource={result.data}
        onRow={(record) => ({
          onClick: () => navigate(`/courts/${record.id}/edit`),
          style: { cursor: 'pointer' },
        })}
        locale={{
          emptyText: (
            <Empty description="No courts yet">
              <Link to="/courts/create">
                <Button type="primary">New court</Button>
              </Link>
            </Empty>
          ),
        }}
        pagination={{
          current: page,
          pageSize,
          total: result.total,
          onChange: (nextPage, nextPageSize) => {
            setPage(nextPage);
            setPageSize(nextPageSize);
          },
          showSizeChanger: true,
        }}
        columns={[
          {
            title: (
              <Tooltip title="Row number in the current list.">
                <span>#</span>
              </Tooltip>
            ),
            key: 'rowNumber',
            width: 56,
            render: (_, _record, index) => <span style={{ color: '#888' }}>{courtRowNumber(page, pageSize, index)}</span>,
          },
          {
            title: '',
            key: 'hero',
            width: 64,
            render: (_, record) => {
              const src = record.heroImageUrl ? resolveImageSrc(record.heroImageUrl, WEB_BASE_URL) : null;
              return src ? (
                <img src={src} alt="" style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 4 }} />
              ) : (
                <div style={{ width: 48, height: 48, background: '#f0f0f0', borderRadius: 4 }} />
              );
            },
          },
          { title: 'Name', dataIndex: 'name', key: 'name' },
          {
            title: 'Country · Region',
            key: 'place',
            render: (_, record) => `${record.country.name} · ${record.region.name}`,
          },
          {
            title: 'Edition',
            key: 'edition',
            render: (_, record) => record.edition?.name ?? '—',
          },
          {
            title: 'Status',
            key: 'status',
            render: (_, record) => (
              <Tag color={record.status === 'published' ? 'green' : 'default'}>{record.status}</Tag>
            ),
          },
          {
            title: 'Flags',
            key: 'flags',
            render: (_, record) => (
              <>
                {record.isLocked && <Tag color="gold">Locked</Tag>}
                {record.isFeatured && <Tag color="blue">Featured</Tag>}
              </>
            ),
          },
          { title: 'Photos', dataIndex: 'imageCount', key: 'imageCount' },
          {
            title: 'Updated',
            key: 'updatedAt',
            render: (_, record) => new Date(record.updatedAt).toLocaleString(),
          },
        ]}
      />
    </div>
  );
}
