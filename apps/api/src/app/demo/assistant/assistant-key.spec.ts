import { assistantKeyHashOf, issueAssistantKey } from './assistant-key';
import { employeeReference } from './employee-reference';

describe('clé d’un assistant', () => {
  it('se retrouve par son empreinte, et ne se répète pas', () => {
    const key = issueAssistantKey();

    expect(key.value).toMatch(/^trame_[A-Za-z0-9_-]{43}$/);
    expect(key.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(assistantKeyHashOf(`Bearer ${key.value}`)).toBe(key.hash);
    expect(assistantKeyHashOf(`bearer ${key.value}`)).toBe(key.hash);
    expect(issueAssistantKey().value).not.toBe(key.value);
  });

  it('ignore tout autre en-tête, et une clé tronquée ou suivie d’autre chose', () => {
    const { value } = issueAssistantKey();

    for (const header of [
      undefined,
      '',
      value,
      `Basic ${value}`,
      `Bearer ${value.slice(0, -1)}`,
      `Bearer ${value}x`,
      `Bearer ${value} suite`,
      `Bearer ${value.replace('trame_', '')}`,
    ]) {
      expect(assistantKeyHashOf(header)).toBeUndefined();
    }
  });
});

describe('repère d’un salarié', () => {
  it('compte à partir de S01, sur deux chiffres au moins', () => {
    expect([0, 8, 9, 99].map(employeeReference)).toEqual(['S01', 'S09', 'S10', 'S100']);
  });
});
