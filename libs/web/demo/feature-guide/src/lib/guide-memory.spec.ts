import { GuideMemory } from './guide-memory';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

const progress = {
  siteId: 'site-1',
  employeeId: 'employee-1',
  day: '2026-12-29',
  hasSeenGaps: true,
  isPanelOpen: true,
  guess: 'yes' as const,
};

describe('Mémoire du guide', () => {
  it('retrouve la mission en cours après un rechargement', () => {
    const tab = memoryStorage();
    new GuideMemory(memoryStorage(), tab).saveProgress(progress);

    expect(new GuideMemory(memoryStorage(), tab).progress()).toEqual(progress);
  });

  it('retient que le guide a été fermé, dans tout le navigateur', () => {
    const browser = memoryStorage();
    new GuideMemory(browser, memoryStorage()).setDismissed(true);

    expect(new GuideMemory(browser, memoryStorage()).isDismissed()).toBe(true);
  });

  it.each(['pas du JSON', 'null', '{"siteId":3}', '[]'])(
    'ignore une valeur illisible : %s',
    (value) => {
      const tab = memoryStorage();
      tab.setItem('trame.guide.mission', value);

      expect(new GuideMemory(memoryStorage(), tab).progress()).toBeUndefined();
    },
  );

  it('continue sans stockage quand le navigateur le refuse', () => {
    const refused = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
      removeItem: () => undefined,
    };
    const memory = new GuideMemory(refused, refused);

    memory.setDismissed(true);
    memory.saveProgress(progress);

    expect(memory.isDismissed()).toBe(false);
    expect(memory.progress()).toBeUndefined();
  });
});
