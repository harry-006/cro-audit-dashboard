/** Runs once when the server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { recoverStale } = await import('./lib/jobs');
    const { sendEmail } = await import('./lib/email');
    const { enqueue } = await import('./lib/queue');
    for (const id of await recoverStale()) await sendEmail(id, 'failed');
    enqueue();
  }
}
