import { afterEach, expect, it, vi } from 'vitest';
import { invoiceDto } from '../src/repositories/invoices.js';

afterEach(() => vi.useRealTimers());
const row = (paid = 0n, lifecycle = 'issued') => ({
  lifecycle,
  totalMinor: 15400n,
  subtotalMinor: 15000n,
  discountMinor: 1000n,
  taxMinor: 1400n,
  issueDate: new Date('2026-11-19T00:00:00Z'),
  dueDate: new Date('2026-12-19T00:00:00Z'),
  InvoiceItem_invoice: [],
  PaymentAllocation_invoice: paid
    ? [
        {
          amountMinor: paid,
          payment: {
            amountMinor: paid,
            paidAt: new Date('2026-12-19T00:00:00Z'),
          },
        },
      ]
    : [],
});

it.each([
  ['2026-12-19T23:59:59.999Z', 0n, 'issued'],
  ['2026-12-19T23:59:59.999Z', 5000n, 'partial'],
  ['2026-12-20T00:00:00.000Z', 0n, 'overdue'],
  ['2026-12-20T00:00:00.000Z', 5000n, 'overdue'],
  ['2026-12-20T00:00:00.000Z', 15400n, 'paid'],
  ['2026-12-20T10:59:59.999+11:00', 5000n, 'partial'],
  ['2026-12-19T16:00:00.000-08:00', 5000n, 'overdue'],
])('invoice status at %s with %s paid is %s', (instant, paid, expected) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(instant));
  expect(invoiceDto(row(paid)).status).toBe(expected);
});

it.each(['draft', 'cancelled'])(
  '%s lifecycle takes precedence over overdue date',
  (lifecycle) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T00:00:00Z'));
    expect(invoiceDto(row(0n, lifecycle)).status).toBe(lifecycle);
  },
);
