/** Une réponse de l'adresse publique, et le temps qu'elle prend (instantanée par défaut). */
export type PublicResponse =
  | { status: number; contentType: string; body?: string; seconds?: number }
  | { connectionError: string; seconds?: number };

/** La réponse telle que le faux curl du banc de déploiement la lit dans son dossier d'état. */
export function responseText(response: PublicResponse): string {
  const duration = `${Math.round((response.seconds ?? 0) * 1000)}\n`;
  if ('connectionError' in response) {
    return `${duration}erreur ${response.connectionError}\n`;
  }
  return `${duration}${response.status} ${response.contentType}\n${response.body ?? ''}`;
}
