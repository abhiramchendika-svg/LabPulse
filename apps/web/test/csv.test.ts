import { describe, expect, it } from 'vitest';
import { csvCell } from '../src/pages/Report';

describe('csvCell', () => {
  it('neutralises spreadsheet formulas typed as student names', () => {
    expect(csvCell('=HYPERLINK("http://evil","x")')).toBe(`"'=HYPERLINK(""http://evil"",""x"")"`);
    expect(csvCell('+91 98765')).toBe("'+91 98765");
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
  });
  it('leaves normal values alone and quotes commas', () => {
    expect(csvCell('Ravi Kumar')).toBe('Ravi Kumar');
    expect(csvCell('Rao, Arjun')).toBe('"Rao, Arjun"');
    expect(csvCell(-3)).toBe('-3');
    expect(csvCell(12)).toBe('12');
  });
});
