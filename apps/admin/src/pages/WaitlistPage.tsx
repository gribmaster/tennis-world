import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button, Empty, Input, Popconfirm, Select, Table, Typography, message } from 'antd';
import type { AdminWaitlistEntryDTO, AdminEditionDTO } from '@tennis/contracts';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { ApiError } from '../lib/api-error';
import { listEditions } from '../lib/editions-api';
import { deleteWaitlistEntry, downloadWaitlistCsv, listWaitlist } from '../lib/waitlist-api';
import { useDocumentTitle } from '../lib/use-document-title';

/**
 * Waiting list (TASK_96): every "notify me" sign-up for a `coming_soon`
 * edition, with the filter/search/pagination/delete/export an operator needs
 * to see demand per map and hand emails to whatever mailing tool is chosen
 * later — this app sends nothing itself.
 */
export function WaitlistPage() {
  useDocumentTitle('Waiting list');
  const [searchParams] = useSearchParams();
  const initialEditionId = searchParams.get('editionId') ?? 'all';

  const [editions, setEditions] = useState<AdminEditionDTO[]>([]);

  const [items, setItems] = useState<AdminWaitlistEntryDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [editionId, setEditionId] = useState<string>(initialEditionId);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    listEditions()
      .then(setEditions)
      .catch(() => setEditions([]));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, editionId]);

  const refresh = useCallback(() => {
    setLoading(true);
    return listWaitlist({
      editionId: editionId === 'all' ? undefined : editionId,
      q: debouncedSearch || undefined,
      page,
      pageSize,
    })
      .then((response) => {
        setItems(response.items);
        setTotal(response.total);
        setError(null);
      })
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }, [editionId, debouncedSearch, page, pageSize]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleDelete(entry: AdminWaitlistEntryDTO): Promise<void> {
    setDeletingId(entry.id);
    try {
      await deleteWaitlistEntry(entry.id);
      message.success(`Removed ${entry.email}.`);
      void refresh();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Could not remove this entry.');
    } finally {
      setDeletingId(null);
    }
  }

  const editionOptions = [
    { value: 'all', label: 'All maps' },
    ...editions.map((edition) => ({
      value: edition.id,
      label: `${edition.name} (${edition.waitlistCount})`,
    })),
  ];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <Typography.Title level={3} style={{ margin: 0 }}>
          Waiting list
        </Typography.Title>
        <Button
          onClick={() =>
            downloadWaitlistCsv({
              editionId: editionId === 'all' ? undefined : editionId,
              q: debouncedSearch || undefined,
            })
          }
        >
          Export CSV
        </Button>
      </div>

      {error ? <ApiErrorAlert error={error} /> : null}

      <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
        <Input.Search
          placeholder="Search by email"
          allowClear
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ maxWidth: 320 }}
        />
        <Select value={editionId} onChange={setEditionId} options={editionOptions} style={{ width: 240 }} />
      </div>

      <Table<AdminWaitlistEntryDTO>
        rowKey="id"
        loading={loading}
        dataSource={items}
        locale={{ emptyText: <Empty description="Nobody is waiting yet." /> }}
        pagination={{
          current: page,
          pageSize,
          total,
          onChange: (nextPage, nextPageSize) => {
            setPage(nextPage);
            setPageSize(nextPageSize);
          },
          showSizeChanger: true,
        }}
        columns={[
          { title: 'Email', dataIndex: 'email', key: 'email' },
          { title: 'Map', key: 'edition', render: (_, row) => `${row.edition.name} Map` },
          {
            title: 'Account',
            key: 'hasAccount',
            render: (_, row) => (row.hasAccount ? 'Yes' : '—'),
          },
          {
            title: 'Joined',
            key: 'createdAt',
            render: (_, row) => new Date(row.createdAt).toLocaleString(),
          },
          {
            title: '',
            key: 'actions',
            render: (_, row) => (
              <Popconfirm
                title={`Remove ${row.email} from the ${row.edition.name} Map waiting list?`}
                okText="Remove"
                okButtonProps={{ danger: true }}
                onConfirm={() => void handleDelete(row)}
              >
                <Button danger loading={deletingId === row.id}>
                  Delete
                </Button>
              </Popconfirm>
            ),
          },
        ]}
      />
    </div>
  );
}
