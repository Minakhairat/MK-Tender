import { DynamicFieldContext } from '../types/label';

export function createDefaultFieldContext(company = 'MK Industrial Systems'): DynamicFieldContext {
  const now = new Date();
  const nextYear = new Date(now);
  nextYear.setFullYear(now.getFullYear() + 1);

  const fmtDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const fmtTime = (d: Date) =>
    `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

  return {
    serialNumber: 1001,
    serialPad: 6,
    serialPrefix: 'MK-',
    serialSuffix: '',
    lot: `LOT-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`,
    expiryDate: fmtDate(nextYear),
    printDate: fmtDate(now),
    printTime: fmtTime(now),
    company,
  };
}

export function resolveDynamicTokens(
  input: string | undefined,
  ctx: DynamicFieldContext
): string {
  if (!input) return '';
  const serialFormatted = `${ctx.serialPrefix}${String(ctx.serialNumber).padStart(
    Math.max(1, ctx.serialPad),
    '0'
  )}${ctx.serialSuffix}`;

  return input
    .replace(/\{\{SERIAL\}\}/gi, serialFormatted)
    .replace(/\{\{DATE\}\}/gi, ctx.printDate)
    .replace(/\{\{TIME\}\}/gi, ctx.printTime)
    .replace(/\{\{LOT\}\}/gi, ctx.lot)
    .replace(/\{\{EXP\}\}/gi, ctx.expiryDate)
    .replace(/\{\{COMPANY\}\}/gi, ctx.company || 'MK');
}

export const DYNAMIC_TOKENS = [
  { token: '{{SERIAL}}', label: 'رقم تسلسلي' },
  { token: '{{DATE}}', label: 'تاريخ الطباعة' },
  { token: '{{TIME}}', label: 'الوقت' },
  { token: '{{LOT}}', label: 'رقم التشغيلة' },
  { token: '{{EXP}}', label: 'تاريخ الانتهاء' },
];
