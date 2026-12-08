import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Drawer,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import { Link } from 'react-router';
import type { AdminCountryDTO, AdminEditionDTO, EditionStatus } from '@tennis/contracts';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { ApiError } from '../lib/api-error';
import { createEdition, listEditions, updateEdition } from '../lib/editions-api';
import { listCountries, moveCountryEdition } from '../lib/geo-api';
import { filterCountries } from '../lib/country-filter';
import { formatPriceCents } from '../lib/edition-price';
import {
  STRIPE_PRICE_ID_PATTERN,
  buildEditionPatch,
  editionDetailToFormValues,
  type EditionFormValues,
} from '../lib/edition-patch';
import { FREE_COURT_TAG_COLOR, FREE_COURT_TAG_TOOLTIP, freeCourtTagKind, freeCourtTagLabel } from '../lib/edition-free-count';
import { slugify, URL_SAFE_SLUG_PATTERN } from '../lib/slugify';
import { useDocumentTitle } from '../lib/use-document-title';

const STATUS_OPTIONS: { value: EditionStatus; label: string }[] = [
  { value: 'live', label: 'Live' },
  { value: 'coming_soon', label: 'Coming soon' },
];

/**
 * Maps page (TASK_91): one map per regional edition the client sells, each
 * grouping a set of countries (and so their courts). Operators see every
 * map's status/price/Stripe id/counts, edit those fields, create new maps,
 * and move countries between maps.
 */
export function EditionsPage() {
  useDocumentTitle('Maps');

  const [editions, setEditions] = useState<AdminEditionDTO[]>([]);
  const [editionsLoading, setEditionsLoading] = useState(true);
  const [editionsError, setEditionsError] = useState<unknown>(null);

  const [countries, setCountries] = useState<AdminCountryDTO[]>([]);
  const [countriesLoading, setCountriesLoading] = useState(true);
  const [countriesError, setCountriesError] = useState<unknown>(null);

  const [editingEdition, setEditingEdition] = useState<AdminEditionDTO | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [countrySearch, setCountrySearch] = useState('');
  const [countryEditionFilter, setCountryEditionFilter] = useState<string | 'all'>('all');
  const [movingCountryId, setMovingCountryId] = useState<string | null>(null);

  const refreshEditions = useCallback(() => {
    setEditionsLoading(true);
    return listEditions()
      .then((rows) => {
        setEditions(rows);
        setEditionsError(null);
      })
      .catch((err) => setEditionsError(err))
      .finally(() => setEditionsLoading(false));
  }, []);

  const refreshCountries = useCallback(() => {
    setCountriesLoading(true);
    return listCountries()
      .then((rows) => {
        setCountries(rows);
        setCountriesError(null);
      })
      .catch((err) => setCountriesError(err))
      .finally(() => setCountriesLoading(false));
  }, []);

  useEffect(() => {
    void refreshEditions();
    void refreshCountries();
  }, [refreshEditions, refreshCountries]);

  function handleMoveCountry(country: AdminCountryDTO, nextEditionId: string): void {
    if (nextEditionId === country.editionId) return;
    const nextEdition = editions.find((e) => e.id === nextEditionId);
    if (!nextEdition) return;

    Modal.confirm({
      title: `Move ${country.name} to ${nextEdition.name}?`,
      content:
        'Its courts now belong to that map. Premium courts here will change map — buyers of the previous map may lose access to them.',
      okText: 'Move',
      onOk: async () => {
        const previous = country;
        setMovingCountryId(country.id);
        setCountries((prev) =>
          prev.map((c) => (c.id === country.id ? { ...c, editionId: nextEdition.id, editionName: nextEdition.name } : c)),
        );
        try {
          await moveCountryEdition(country.id, nextEdition.id);
          message.success(`Moved ${country.name} to ${nextEdition.name}. Its courts now belong to that map.`);
          void refreshEditions();
        } catch (err) {
          setCountries((prev) => prev.map((c) => (c.id === country.id ? previous : c)));
          message.error(err instanceof ApiError ? err.message : 'Could not move this country.');
        } finally {
          setMovingCountryId(null);
        }
      },
    });
  }

  const filteredCountries = filterCountries(countries, { search: countrySearch, editionId: countryEditionFilter });

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <Typography.Title level={3} style={{ margin: 0 }}>
          Maps
        </Typography.Title>
        <Button type="primary" onClick={() => setCreateOpen(true)}>
          Create map
        </Button>
      </div>

      <p style={{ color: '#888', marginTop: -8, marginBottom: 16 }}>
        New and imported courts are premium by default. Mark 2–3 courts per map as free in the court editor.
      </p>

      {editionsError ? <ApiErrorAlert error={editionsError} /> : null}

      <Table<AdminEditionDTO>
        rowKey="id"
        loading={editionsLoading}
        dataSource={editions}
        pagination={false}
        style={{ marginBottom: 32 }}
        columns={[
          {
            title: 'Name',
            key: 'name',
            render: (_, row) => <Link to={`/courts?editionId=${row.id}`}>{row.name}</Link>,
          },
          { title: 'Slug', dataIndex: 'slug', key: 'slug' },
          {
            title: 'Status',
            key: 'status',
            render: (_, row) => <Tag color={row.status === 'live' ? 'green' : 'default'}>{row.status === 'live' ? 'Live' : 'Coming soon'}</Tag>,
          },
          {
            title: 'Price',
            key: 'price',
            render: (_, row) => formatPriceCents(row.priceCents, row.currency),
          },
          {
            title: 'Stripe price id',
            key: 'stripePriceId',
            render: (_, row) =>
              row.stripePriceId ? (
                <Tooltip title={row.stripePriceId}>
                  <span style={{ fontFamily: 'monospace' }}>
                    {row.stripePriceId.length > 18 ? `${row.stripePriceId.slice(0, 18)}…` : row.stripePriceId}
                  </span>
                </Tooltip>
              ) : (
                '—'
              ),
          },
          { title: 'Countries', dataIndex: 'countryCount', key: 'countryCount' },
          { title: 'Courts published', dataIndex: 'publishedCourtCount', key: 'publishedCourtCount' },
          { title: 'Draft', dataIndex: 'draftCourtCount', key: 'draftCourtCount' },
          {
            title: 'Free',
            key: 'free',
            render: (_, row) => {
              const kind = freeCourtTagKind(row.status, row.freeCourtCount);
              return (
                <Tooltip title={FREE_COURT_TAG_TOOLTIP}>
                  <Tag color={FREE_COURT_TAG_COLOR[kind]}>{freeCourtTagLabel(kind, row.freeCourtCount)}</Tag>
                </Tooltip>
              );
            },
          },
          { title: 'Premium', dataIndex: 'lockedCourtCount', key: 'lockedCourtCount' },
          {
            title: 'Waiting',
            key: 'waitlistCount',
            render: (_, row) => <Link to={`/waitlist?editionId=${row.id}`}>{row.waitlistCount}</Link>,
          },
          { title: 'Sort order', dataIndex: 'sortOrder', key: 'sortOrder' },
          {
            title: '',
            key: 'actions',
            render: (_, row) => <Button onClick={() => setEditingEdition(row)}>Edit</Button>,
          },
        ]}
      />

      <Typography.Title level={4}>Countries by map</Typography.Title>

      {countriesError ? <ApiErrorAlert error={countriesError} /> : null}

      <Space style={{ marginBottom: 16 }}>
        <Input.Search
          placeholder="Search countries"
          allowClear
          value={countrySearch}
          onChange={(e) => setCountrySearch(e.target.value)}
          style={{ width: 240 }}
        />
        <Select
          value={countryEditionFilter}
          onChange={setCountryEditionFilter}
          style={{ width: 200 }}
          options={[{ value: 'all', label: 'All maps' }, ...editions.map((e) => ({ value: e.id, label: e.name }))]}
        />
      </Space>

      <Table<AdminCountryDTO>
        rowKey="id"
        loading={countriesLoading}
        dataSource={filteredCountries}
        pagination={{ pageSize: 20 }}
        columns={[
          { title: 'Country', dataIndex: 'name', key: 'name' },
          { title: 'Continent', dataIndex: 'continent', key: 'continent' },
          {
            title: 'Map',
            key: 'edition',
            render: (_, country) => (
              <Select
                value={country.editionId}
                loading={movingCountryId === country.id}
                disabled={movingCountryId === country.id}
                style={{ width: 200 }}
                onChange={(value) => handleMoveCountry(country, value)}
                options={editions.map((e) => ({ value: e.id, label: e.name }))}
              />
            ),
          },
        ]}
      />

      {editingEdition && (
        <EditEditionDrawer
          edition={editingEdition}
          onClose={() => setEditingEdition(null)}
          onSaved={(updated) => {
            setEditions((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
            setEditingEdition(null);
          }}
        />
      )}

      <CreateEditionModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(created) => {
          setEditions((prev) => [...prev, created]);
          setCreateOpen(false);
        }}
      />
    </div>
  );
}

function EditEditionDrawer({
  edition,
  onClose,
  onSaved,
}: {
  edition: AdminEditionDTO;
  onClose: () => void;
  onSaved: (updated: AdminEditionDTO) => void;
}) {
  const [form] = Form.useForm<EditionFormValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function handleFinish(values: EditionFormValues): Promise<void> {
    const patch = buildEditionPatch(edition, values);
    if (Object.keys(patch).length === 0) {
      message.info('Nothing changed.');
      return;
    }

    if (edition.status === 'live' && values.status === 'coming_soon') {
      Modal.confirm({
        title: `Switch "${edition.name}" back to coming soon?`,
        content: 'Buyers keep access, but the map stops being purchasable.',
        okText: 'Switch to coming soon',
        onOk: () => void submit(patch),
      });
      return;
    }

    await submit(patch);
  }

  async function submit(patch: ReturnType<typeof buildEditionPatch>): Promise<void> {
    setSaving(true);
    setError(null);
    try {
      const updated = await updateEdition(edition.id, patch);
      message.success('Map saved.');
      onSaved(updated);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer title={`Edit ${edition.name}`} open onClose={onClose} width={420}>
      {error ? <ApiErrorAlert error={error} /> : null}
      <Form<EditionFormValues>
        form={form}
        layout="vertical"
        initialValues={editionDetailToFormValues(edition)}
        onFinish={handleFinish}
      >
        <Form.Item name="name" label="Name" rules={[{ required: true, min: 2, max: 60 }]}>
          <Input />
        </Form.Item>

        <Form.Item name="status" label="Status" extra="Going live requires a price and a Stripe Price ID.">
          <Select options={STATUS_OPTIONS} />
        </Form.Item>

        <Form.Item name="priceEuros" label="Price (€)">
          <InputNumber style={{ width: '100%' }} min={0} step={0.01} precision={2} placeholder="e.g. 49" />
        </Form.Item>

        <Form.Item label="Currency">
          <Input value="EUR" disabled />
        </Form.Item>

        <Form.Item
          name="stripePriceId"
          label="Stripe Price ID"
          rules={[
            {
              validator: (_rule, value: string) => {
                if (!value || value.trim().length === 0) return Promise.resolve();
                return STRIPE_PRICE_ID_PATTERN.test(value.trim())
                  ? Promise.resolve()
                  : Promise.reject(new Error('Must look like "price_...".'));
              },
            },
          ]}
        >
          <Input placeholder="price_..." />
        </Form.Item>

        <Form.Item name="sortOrder" label="Sort order" rules={[{ required: true }]}>
          <InputNumber style={{ width: '100%' }} min={0} max={10_000} precision={0} />
        </Form.Item>

        <Space>
          <Button type="primary" htmlType="submit" loading={saving}>
            Save
          </Button>
          <Button onClick={onClose}>Cancel</Button>
        </Space>
      </Form>
    </Drawer>
  );
}

const EDITION_SLUG_HINT = 'Lower-case letters, digits, and hyphens only.';

function CreateEditionModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (edition: AdminEditionDTO) => void;
}) {
  const [form] = Form.useForm<{ slug: string; name: string }>();
  const [submitting, setSubmitting] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);

  return (
    <Modal
      title="Create map"
      open={open}
      onCancel={() => {
        form.resetFields();
        setSlugTouched(false);
        onClose();
      }}
      okText="Create"
      okButtonProps={{ loading: submitting }}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={async (values: { slug: string; name: string }) => {
          setSubmitting(true);
          try {
            const created = await createEdition(values);
            form.resetFields();
            setSlugTouched(false);
            onCreated(created);
          } catch (err) {
            if (err instanceof ApiError && err.statusCode === 409) {
              form.setFields([{ name: 'slug', errors: ['That slug is taken.'] }]);
            } else {
              message.error(err instanceof ApiError ? err.message : 'Could not create map.');
            }
          } finally {
            setSubmitting(false);
          }
        }}
      >
        <Form.Item
          name="name"
          label="Name"
          rules={[{ required: true, min: 2, max: 60 }]}
        >
          <Input
            onChange={(e) => {
              if (!slugTouched) form.setFieldsValue({ slug: slugify(e.target.value) });
            }}
          />
        </Form.Item>
        <Form.Item
          name="slug"
          label="Slug"
          tooltip={EDITION_SLUG_HINT}
          rules={[{ required: true, pattern: URL_SAFE_SLUG_PATTERN, message: EDITION_SLUG_HINT }]}
        >
          <Input onChange={() => setSlugTouched(true)} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
