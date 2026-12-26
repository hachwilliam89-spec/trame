import { LastSpace } from './last-space';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe('LastSpace (US-021)', () => {
  it('retient un seul mot, et ignore une valeur inconnue', () => {
    const storage = memoryStorage();
    const lastSpace = new LastSpace(() => storage);
    expect(lastSpace.read()).toBeUndefined();

    lastSpace.remember('compte');
    expect([...storage.values]).toEqual([['trame.espace', 'compte']]);
    expect(lastSpace.read()).toBe('compte');

    storage.setItem('trame.espace', 'https://ailleurs.example');
    expect(lastSpace.read()).toBeUndefined();
  });

  it('laisse l’application fonctionner quand le navigateur refuse le stockage', () => {
    const lastSpace = new LastSpace(() => {
      throw new DOMException('refusé', 'SecurityError');
    });

    expect(() => lastSpace.remember('demo')).not.toThrow();
    expect(lastSpace.read()).toBeUndefined();
  });
});
