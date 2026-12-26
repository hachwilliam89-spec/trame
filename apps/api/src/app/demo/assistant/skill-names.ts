/** Nom de chaque compétence de l'organisation, par identifiant. */
export type SkillNames = ReadonlyMap<string, string>;

export function skillNameOf(skillId: string, skillNames: SkillNames): string {
  const name = skillNames.get(skillId);
  if (name === undefined) {
    throw new Error('Compétence absente du catalogue de l’organisation.');
  }
  return name;
}
