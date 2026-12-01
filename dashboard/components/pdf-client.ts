/** Browser-side request for the client PDF. */
export async function requestPdf(auditId: string, onSignedOut: () => void): Promise<{ blob: Blob; filename: string }> {
  let response: Response;
  try {
    response = await fetch(`/api/audits/${encodeURIComponent(auditId)}/pdf`, { cache: 'no-store' });
  } catch {
    throw new Error('The app is not responding. Check that it is still running.');
  }
  if (response.status === 401) onSignedOut();
  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/pdf')) {
    const answer = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(answer?.error || 'The PDF could not be made. Check the server terminal.');
  }
  const named = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '');
  return { blob: await response.blob(), filename: named?.[1] ?? 'audit.pdf' };
}
