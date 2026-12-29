import { describe, expect, it } from 'vitest';
import { calendarFocusDate, calendarGrid } from '../src/lib/calendarControl.js';
import { isValidDateOnly } from '../src/lib/dateOnly.js';

describe('owned calendar grid boundaries',()=>{
  it('preserves padded early years and the six-week grid',()=>{
    const cells=calendarGrid('0099-02');
    expect(cells).toHaveLength(42);
    expect(cells.filter(cell=>cell.inMonth).map(cell=>cell.iso)).toEqual(Array.from({length:28},(_,index)=>'0099-02-'+String(index+1).padStart(2,'0')));
    expect(cells.every(cell=>isValidDateOnly(cell.iso))).toBe(true);
    expect(calendarGrid('0004-02').filter(cell=>cell.inMonth)).toHaveLength(29);
  });
  it('retains weekday alignment but never exposes an unsupported day as selectable',()=>{
    for(const month of ['0001-01','9999-12']){
      const cells=calendarGrid(month);
      expect(cells).toHaveLength(42);
      expect(cells.filter(cell=>cell.inMonth)).toHaveLength(31);
      expect(cells.every(cell=>cell.iso===null?cell.disabled:isValidDateOnly(cell.iso))).toBe(true);
    }
    expect(calendarGrid('9999-12').some(cell=>cell.iso===null)).toBe(true);
    expect(calendarGrid('0000-12')).toEqual([]);
  });
  it('retains min/max and bounds keyboard date movement',()=>{
    const cells=calendarGrid('2026-08','2026-08-17','2026-08-18');
    expect(cells.filter(cell=>!cell.disabled).map(cell=>cell.iso)).toEqual(['2026-08-17','2026-08-18']);
    expect(calendarFocusDate('0001-01-01',-1)).toBeNull();
    expect(calendarFocusDate('9999-12-31',1)).toBeNull();
    expect(calendarFocusDate('0099-12-31',1)).toBe('0100-01-01');
    expect(calendarFocusDate('0004-02-28',1)).toBe('0004-02-29');
    expect(calendarFocusDate('2026-02-30',1)).toBeNull();
  });
});
