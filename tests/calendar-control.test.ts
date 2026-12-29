import { describe, expect, it } from 'vitest';
import { calendarAdjacentMonth, calendarFocusDate, calendarGrid } from '../src/lib/calendarControl.js';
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
    expect(calendarFocusDate('0001-01-01','ArrowLeft')).toBeNull();
    expect(calendarFocusDate('9999-12-31','ArrowRight')).toBeNull();
    expect(calendarFocusDate('0099-12-31','ArrowRight')).toBe('0100-01-01');
    expect(calendarFocusDate('0004-02-28','ArrowRight')).toBe('0004-02-29');
    expect(calendarFocusDate('2026-02-30','ArrowRight')).toBeNull();
  });
});

describe('calendar keyboard movement and month bounds',()=>{
  it('uses Monday/Sunday week edges, including adjacent months and supported date bounds',()=>{
    expect(calendarFocusDate('2024-01-31','Home')).toBe('2024-01-29');
    expect(calendarFocusDate('2024-01-31','End')).toBe('2024-02-04');
    expect(calendarFocusDate('9999-12-31','End')).toBe('9999-12-31');
    expect(calendarFocusDate('0001-01-01','Home')).toBe('0001-01-01');
    expect(calendarFocusDate('2024-02-15','Home',{min:'2024-02-15'})).toBe('2024-02-15');
    expect(calendarFocusDate('2024-02-15','ArrowLeft',{min:'2024-02-15'})).toBeNull();
    expect(calendarFocusDate('2024-02-15','Enter')).toBeUndefined();
  });
  it('preserves Gregorian day where possible, clamps leap/month ends, and stops outside supported years',()=>{
    expect(calendarFocusDate('2024-01-31','PageDown')).toBe('2024-02-29');
    expect(calendarFocusDate('2024-02-29','PageDown',{shiftKey:true})).toBe('2025-02-28');
    expect(calendarFocusDate('2024-03-31','PageUp')).toBe('2024-02-29');
    expect(calendarFocusDate('0099-01-31','PageDown',{shiftKey:true})).toBe('0100-01-31');
    expect(calendarFocusDate('0001-01-01','PageUp')).toBeNull();
    expect(calendarFocusDate('9999-12-31','PageDown',{shiftKey:true})).toBeNull();
  });
  it('clamps a partially available destination month but never navigates into an unavailable month',()=>{
    const bounds={min:'2024-02-15',max:'2024-03-10'};
    expect(calendarAdjacentMonth('2024-02',-1,bounds.min,bounds.max)).toBeNull();
    expect(calendarAdjacentMonth('2024-02',1,bounds.min,bounds.max)).toBe('2024-03');
    expect(calendarAdjacentMonth('2024-03',1,bounds.min,bounds.max)).toBeNull();
    expect(calendarFocusDate('2024-02-29','PageDown',bounds)).toBe('2024-03-10');
    expect(calendarFocusDate('2024-03-10','PageUp',bounds)).toBe('2024-02-15');
    expect(calendarFocusDate('2024-03-10','PageDown',bounds)).toBeNull();
    expect(calendarFocusDate('2024-02-15','PageUp',{...bounds,shiftKey:true})).toBeNull();
    expect(calendarAdjacentMonth('2024-02',1,'2024-04-01','2024-02-15')).toBeNull();
  });
});
