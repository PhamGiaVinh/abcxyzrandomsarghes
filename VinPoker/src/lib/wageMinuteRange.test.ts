import {describe,it,expect} from 'vitest';
import {currentMonthFinanceRange} from '@/ops/finance/financeReadAdapter';
import {wageMonthRange} from './wageMinuteRange';
describe('stable wage allocation month',()=>{
 it('survives rolling Finance refresh and reopen without changing the saved allocation key',()=>{
  const first=currentMonthFinanceRange(new Date('2026-12-01T05:09:00+07:00'));
  const reopened=currentMonthFinanceRange(new Date('2026-12-01T05:16:00+07:00'));
  expect(first.to).not.toBe(reopened.to);
  expect(wageMonthRange(first.from)).toEqual(wageMonthRange(reopened.from));
  expect(wageMonthRange(first.from)).toEqual({from:first.from,to:'2026-12-31T23:59:59.999999+07:00'});
 });
 it('keeps the business month across UTC midnight and a leap-year boundary',()=>{
  expect(wageMonthRange('2028-01-31T17:00:00.000Z').to).toBe('2028-02-29T23:59:59.999999+07:00');
 });
});
