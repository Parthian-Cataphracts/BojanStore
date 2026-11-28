'use client';

import { useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  FormStatus,
  Icon,
  IconButton,
  Input,
  Select,
  cn,
  formatPrice,
  normalizeDigitsInput,
  toPersianDigits,
} from '@bojan/ui';
import { DataTable } from '@/components/DataTable';
import { postJson } from '@/lib/submit';
import type { AdminSkuDto, AdminVariantAxisDto, AdminVariantOptionDto } from '@/lib/api/types';

type Kind = AdminVariantAxisDto['kind'];

interface Cell {
  price: number;
  stock: number;
  compareAt: number;
}

const blankCell = (price: number): Cell => ({ price, stock: 0, compareAt: 0 });

export function VariantMatrix({
  productId,
  axes: initial,
  skus,
  productSku,
  basePrice,
}: {
  productId: string;
  axes: AdminVariantAxisDto[];
  skus: AdminSkuDto[];
  productSku: string;
  basePrice: number;
}) {
  const [axes, setAxes] = useState<AdminVariantAxisDto[]>(initial);

  const [pricing, setPricing] = useState<Record<string, Cell>>(() =>
    Object.fromEntries(
      skus.map((sku) => [
        sku.combination,
        { price: sku.price, stock: sku.stock, compareAt: sku.compareAt ?? 0 },
      ]),
    ),
  );

  const [axisKey, setAxisKey] = useState('');
  const [axisLabel, setAxisLabel] = useState('');
  const [axisKind, setAxisKind] = useState<Kind>('chip');

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const combinations = useMemo(() => {
    const rows = axes.reduce<{ keys: string[]; labels: string[] }[]>(
      (accumulated, axis) =>
        accumulated.flatMap((prefix) =>
          axis.options
            .filter((option) => option.available)
            .map((option) => ({
              keys: [...prefix.keys, option.key],
              labels: [...prefix.labels, option.label],
            })),
        ),
      [{ keys: [], labels: [] }],
    );

    return axes.length === 0 ? [] : rows;
  }, [axes]);

  function normaliseKey(value: string): string {
    return value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50);
  }

  function addAxis() {
    const key = normaliseKey(axisKey);
    const label = axisLabel.trim();
    if (!key || !label || axes.some((axis) => axis.key === key)) return;

    setAxes((current) => [...current, { key, label, kind: axisKind, options: [] }]);
    setAxisKey('');
    setAxisLabel('');
    setSaved(false);
  }

  function addOption(axisKeyToUpdate: string, option: AdminVariantOptionDto) {
    setSaved(false);
    setAxes((current) =>
      current.map((axis) =>
        axis.key === axisKeyToUpdate ? { ...axis, options: [...axis.options, option] } : axis,
      ),
    );
  }

  function toggleOption(axisKeyToUpdate: string, optionKey: string) {
    setSaved(false);
    setAxes((current) =>
      current.map((axis) =>
        axis.key === axisKeyToUpdate
          ? {
              ...axis,
              options: axis.options.map((option) =>
                option.key === optionKey ? { ...option, available: !option.available } : option,
              ),
            }
          : axis,
      ),
    );
  }

  function removeOption(axisKeyToUpdate: string, optionKey: string) {
    setSaved(false);
    setAxes((current) =>
      current.map((axis) =>
        axis.key === axisKeyToUpdate
          ? { ...axis, options: axis.options.filter((option) => option.key !== optionKey) }
          : axis,
      ),
    );
  }

  function reorderOption(axisKeyToUpdate: string, fromKey: string, toKey: string) {
    if (fromKey === toKey) return;
    setSaved(false);
    setAxes((current) =>
      current.map((axis) => {
        if (axis.key !== axisKeyToUpdate) return axis;

        const from = axis.options.findIndex((option) => option.key === fromKey);
        const to = axis.options.findIndex((option) => option.key === toKey);
        if (from === -1 || to === -1) return axis;

        const options = [...axis.options];
        const [moved] = options.splice(from, 1);
        if (!moved) return axis;
        options.splice(to, 0, moved);
        return { ...axis, options };
      }),
    );
  }

  function cellFor(combination: string): Cell {
    return pricing[combination] ?? { price: basePrice, stock: 0, compareAt: 0 };
  }

  function setCell(combination: string, patch: Partial<Cell>) {
    setSaved(false);
    setPricing((current) => ({
      ...current,
      [combination]: { ...(current[combination] ?? blankCell(basePrice)), ...patch },
    }));
  }

  const priceErrors = new Map<string, string>();
  for (const row of combinations) {
    const key = row.keys.join('|');
    const cell = cellFor(key);

    if (cell.price === 0 && cell.compareAt === 0) {
      priceErrors.set(key, 'قیمت این ترکیب را وارد کنید.');
    } else if (cell.compareAt > 0 && cell.compareAt <= cell.price) {
      priceErrors.set(key, 'قیمت پیش از تخفیف باید بیشتر از قیمت فروش باشد.');
    }
  }

  function codeFor(keys: string[]): string {
    const stem = (productSku || 'SKU').trim().toUpperCase().replace(/\s+/g, '-');
    return [stem, ...keys.map((key) => key.toUpperCase())].join('-').slice(0, 64);
  }

  async function save() {
    if (priceErrors.size > 0) {
      setError('قیمت بعضی ترکیب‌ها کامل نیست؛ ردیف‌های مشخص‌شده را اصلاح کنید.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await postJson('/api/admin/product-variants', {
        id: productId,
        axes: axes.map((axis) => ({
          key: axis.key,
          label: axis.label,
          kind: axis.kind,
          options: axis.options.map((option) => ({
            key: option.key,
            label: option.label,
            hex: option.hex ?? null,
            available: option.available,
          })),
        })),
      });

      if (combinations.length > 0) {
        const byCombination = new Map(skus.map((sku) => [sku.combination, sku]));

        await postJson('/api/admin/product-skus', {
          id: productId,
          skus: combinations.map((row) => {
            const combination = row.keys.join('|');
            const existing = byCombination.get(combination);
            const cell = cellFor(combination);

            return {
              code: existing?.code ?? codeFor(row.keys),
              barcode: existing?.barcode ?? null,
              combination,
              price: cell.price,
              stock: cell.stock,
              compareAt: cell.compareAt,
              active: existing?.active ?? true,
            };
          }),
        });
      }

      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ذخیره ترکیب‌ها انجام نشد.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-lg">
      {/* ── Variant axes ── */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-sm">
            <Icon name="tune" size={20} className="text-primary" />
            <h3 className="font-headline text-card-title text-on-surface">محورهای تنوع</h3>
          </div>
          <span className="tabular text-caption text-on-surface-variant">
            {toPersianDigits(combinations.length)} ترکیب
          </span>
        </CardHeader>

        <CardBody className="flex flex-col gap-lg">
          {axes.length === 0 && (
            <div className="flex flex-col items-center gap-sm py-xl text-center">
              <Icon name="category" size={40} className="text-outline" />
              <p className="text-body-md text-on-surface-variant">
                هنوز محوری تعریف نشده. برای مثال «رنگ» یا «سایز» اضافه کنید.
              </p>
            </div>
          )}

          {axes.map((axis) => (
            <AxisEditor
              key={axis.key}
              axis={axis}
              onAddOption={(option) => addOption(axis.key, option)}
              onToggleOption={(optionKey) => toggleOption(axis.key, optionKey)}
              onRemoveOption={(optionKey) => removeOption(axis.key, optionKey)}
              onReorderOption={(fromKey, toKey) => reorderOption(axis.key, fromKey, toKey)}
              onRemove={() => {
                setSaved(false);
                setAxes((current) => current.filter((item) => item.key !== axis.key));
              }}
            />
          ))}

          {/* ── Add new axis ── */}
          <div className="rounded-xl border border-dashed border-outline-variant/60 bg-surface-container-lowest p-lg">
            <p className="mb-md text-label-md font-medium text-on-surface-variant">افزودن محور جدید</p>
            <div className="grid gap-md md:grid-cols-[1fr_1fr_auto_auto]">
              <Input
                name="axisLabel"
                label="نام محور"
                placeholder="مثلاً: رنگ، سایز"
                value={axisLabel}
                onChange={(event) => setAxisLabel(event.target.value)}
              />
              <Input
                name="axisKey"
                label="کلید (انگلیسی)"
                className="latin"
                dir="ltr"
                placeholder="color"
                value={axisKey}
                onChange={(event) => setAxisKey(event.target.value)}
              />
              <Select
                name="axisKind"
                label="نوع نمایش"
                value={axisKind}
                onChange={(event) => setAxisKind(event.target.value as Kind)}
              >
                <option value="chip">متنی</option>
                <option value="swatch">رنگی</option>
              </Select>
              <Button
                type="button"
                icon="add"
                variant="primary"
                onClick={addAxis}
                disabled={!axisLabel.trim() || !normaliseKey(axisKey)}
                className="self-end"
              >
                افزودن محور
              </Button>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* ── SKU pricing table ── */}
      <DataTable
        rows={combinations.map((row) => ({ id: row.keys.join('|'), labels: row.labels }))}
        rowKey={(row) => row.id}
        emptyTitle="ترکیبی ساخته نشده"
        emptyDescription="برای هر محور حداقل یک گزینه فعال لازم است."
        columns={[
          {
            key: 'combination',
            header: 'ترکیب',
            cell: (row) => (
              <span className="text-body-md font-medium text-on-surface">
                {row.labels.join(' · ')}
              </span>
            ),
          },
          {
            key: 'price',
            header: 'قیمت فروش (تومان)',
            align: 'end',
            cell: (row) => (
              <span className="flex flex-col items-end gap-2xs">
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  aria-label={`قیمت فروش ${row.labels.join(' ')}`}
                  aria-invalid={priceErrors.has(row.id) || undefined}
                  value={toPersianDigits(cellFor(row.id).price)}
                  onChange={(event) => {
                    const next = Number(normalizeDigitsInput(event.target.value));
                    setCell(row.id, { price: Number.isFinite(next) && next >= 0 ? next : 0 });
                  }}
                  title={formatPrice(cellFor(row.id).price)}
                  className={cn(
                    'tabular w-28 rounded-lg border bg-surface-container-lowest px-sm py-2 text-body-md text-on-surface transition-colors focus:outline-none focus:ring-2 focus:ring-primary/30',
                    priceErrors.has(row.id)
                      ? 'border-error focus:border-error'
                      : 'border-outline-variant focus:border-primary',
                  )}
                />
                {priceErrors.has(row.id) && (
                  <span className="text-caption text-error">{priceErrors.get(row.id)}</span>
                )}
              </span>
            ),
          },
          {
            key: 'compareAt',
            header: 'قیمت پیش از تخفیف',
            align: 'end',
            cell: (row) => {
              const cell = cellFor(row.id);
              const off =
                cell.compareAt > cell.price && cell.compareAt > 0
                  ? Math.round(((cell.compareAt - cell.price) / cell.compareAt) * 100)
                  : 0;

              return (
                <span className="flex flex-col items-end gap-2xs">
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`قیمت پیش از تخفیف ${row.labels.join(' ')}`}
                    placeholder="بدون تخفیف"
                    value={cell.compareAt === 0 ? '' : toPersianDigits(cell.compareAt)}
                    onChange={(event) => {
                      const next = Number(normalizeDigitsInput(event.target.value));
                      setCell(row.id, {
                        compareAt: Number.isFinite(next) && next >= 0 ? next : 0,
                      });
                    }}
                    className="tabular w-28 rounded-lg border border-outline-variant bg-surface-container-lowest px-sm py-2 text-body-md text-on-surface transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                  {off > 0 && (
                    <Badge tone="coral">
                      {toPersianDigits(off)}٪ تخفیف
                    </Badge>
                  )}
                </span>
              );
            },
          },
          {
            key: 'stock',
            header: 'موجودی',
            align: 'end',
            cell: (row) => (
              <input
                type="text"
                inputMode="numeric"
                aria-label={`موجودی ${row.labels.join(' ')}`}
                value={toPersianDigits(cellFor(row.id).stock)}
                onChange={(event) => {
                  const next = Number(normalizeDigitsInput(event.target.value));
                  setCell(row.id, { stock: Number.isFinite(next) && next >= 0 ? next : 0 });
                }}
                className="tabular w-20 rounded-lg border border-outline-variant bg-surface-container-lowest px-sm py-2 text-body-md text-on-surface transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            ),
          },
          {
            key: 'key',
            header: 'کلید',
            secondary: true,
            cell: (row) => (
              <span className="latin text-caption text-on-surface-variant">{row.id}</span>
            ),
          },
        ]}
      />

      <div className="flex flex-wrap items-center gap-md">
        <Button size="lg" loading={saving} onClick={save} className="self-start px-xl">
          ذخیره ترکیب‌ها
        </Button>

        <FormStatus ok={saved ? 'ترکیب‌ها ذخیره شد.' : null} />
        <FormStatus error={error} />
      </div>
    </div>
  );
}

function AxisEditor({
  axis,
  onAddOption,
  onToggleOption,
  onRemoveOption,
  onReorderOption,
  onRemove,
}: {
  axis: AdminVariantAxisDto;
  onAddOption: (option: AdminVariantOptionDto) => void;
  onToggleOption: (optionKey: string) => void;
  onRemoveOption: (optionKey: string) => void;
  onReorderOption: (fromKey: string, toKey: string) => void;
  onRemove: () => void;
}) {
  const [label, setLabel] = useState('');
  const [key, setKey] = useState('');
  const [hex, setHex] = useState('#EFE3D0');

  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);

  const normalised = key
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);

  const duplicate = axis.options.some((option) => option.key === normalised);
  const canAdd = Boolean(label.trim() && normalised && !duplicate);

  function add() {
    if (!canAdd) return;

    onAddOption({
      key: normalised,
      label: label.trim(),
      ...(axis.kind === 'swatch' ? { hex } : null),
      available: true,
    });

    setLabel('');
    setKey('');
  }

  return (
    <div className="rounded-xl border border-outline-variant/50 bg-surface-container-lowest">
      {/* ── Axis header ── */}
      <div className="flex items-center justify-between px-lg py-md">
        <div className="flex items-center gap-sm">
          <span className="text-label-md font-bold text-on-surface">{axis.label}</span>
          <span className="latin text-caption text-outline">{axis.key}</span>
          <Badge tone="neutral">{axis.kind === 'swatch' ? 'رنگی' : 'متنی'}</Badge>
        </div>
        <IconButton
          icon="delete_outline"
          label={`حذف محور ${axis.label}`}
          onClick={onRemove}
          className="text-on-surface-variant hover:bg-error-container hover:text-error"
        />
      </div>

      {/* ── Option chips ── */}
      <div className="border-t border-outline-variant/30 px-lg py-md">
        {axis.options.length === 0 ? (
          <p className="py-sm text-center text-caption text-on-surface-variant">
            گزینه‌ای اضافه نشده — از فرم زیر شروع کنید.
          </p>
        ) : (
          <div className="flex flex-wrap gap-sm">
            {axis.options.map((option, index) => (
              <span
                key={option.key}
                onDragOver={(event) => {
                  if (!dragKey || dragKey === option.key) return;
                  event.preventDefault();
                  setOverKey(option.key);
                }}
                onDragLeave={() =>
                  setOverKey((current) => (current === option.key ? null : current))
                }
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragKey) onReorderOption(dragKey, option.key);
                  setDragKey(null);
                  setOverKey(null);
                }}
                draggable
                onDragStart={(event) => {
                  setDragKey(option.key);
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', option.key);
                }}
                onDragEnd={() => {
                  setDragKey(null);
                  setOverKey(null);
                }}
                onKeyDown={(event) => {
                  const earlier = axis.options[index - 1];
                  const later = axis.options[index + 1];
                  if (event.key === 'ArrowRight' && earlier) {
                    event.preventDefault();
                    onReorderOption(option.key, earlier.key);
                  } else if (event.key === 'ArrowLeft' && later) {
                    event.preventDefault();
                    onReorderOption(option.key, later.key);
                  }
                }}
                tabIndex={0}
                role="button"
                aria-label={`${option.label} — بکشید یا با کلیدهای جهت‌دار جابه‌جا کنید`}
                className={cn(
                  'group inline-flex cursor-grab items-center gap-xs rounded-lg border px-md py-sm text-label-md font-medium transition-all duration-150 active:cursor-grabbing',
                  option.available
                    ? 'border-primary/30 bg-primary/5 text-primary hover:bg-primary/10'
                    : 'border-outline-variant bg-surface-container text-on-surface-variant hover:bg-surface-variant',
                  dragKey === option.key && 'scale-95 opacity-40',
                  overKey === option.key &&
                    dragKey !== option.key &&
                    'ring-2 ring-primary ring-offset-1',
                )}
              >
                <Icon
                  name="drag_indicator"
                  size={14}
                  className="text-outline opacity-0 transition-opacity group-hover:opacity-100"
                />

                {option.hex && (
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: option.hex }}
                    className="h-3.5 w-3.5 rounded-full border border-outline-variant/50"
                  />
                )}

                <button
                  type="button"
                  aria-pressed={option.available}
                  onClick={() => onToggleOption(option.key)}
                  className="cursor-pointer"
                >
                  {option.label}
                </button>

                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemoveOption(option.key);
                  }}
                  aria-label={`حذف ${option.label}`}
                  className="rounded-full p-0.5 text-on-surface-variant opacity-0 transition-all hover:bg-error-container hover:text-error group-hover:opacity-100"
                >
                  <Icon name="close" size={14} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* ── Add option form ── */}
      <div className="border-t border-outline-variant/30 px-lg py-md">
        <div className="grid items-end gap-sm md:grid-cols-[1fr_1fr_auto_auto]">
          <Input
            name={`${axis.key}-label`}
            label="نام گزینه"
            placeholder="مثلاً: کرمی، ۴۰×۵۰"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                add();
              }
            }}
          />
          <Input
            name={`${axis.key}-key`}
            label="کلید (انگلیسی)"
            className="latin"
            dir="ltr"
            placeholder="cream"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                add();
              }
            }}
            {...(duplicate && normalised ? { error: 'تکراری' } : null)}
          />
          {axis.kind === 'swatch' && (
            <label className="flex flex-col gap-xs">
              <span className="text-label-md text-on-surface-variant">رنگ</span>
              <input
                type="color"
                value={hex}
                onChange={(event) => setHex(event.target.value)}
                className="h-12 w-14 cursor-pointer rounded-lg border border-outline-variant bg-surface-container-lowest px-xs"
              />
            </label>
          )}
          <Button
            type="button"
            icon="add"
            variant="secondary"
            onClick={add}
            disabled={!canAdd}
          >
            افزودن گزینه
          </Button>
        </div>
      </div>
    </div>
  );
}
