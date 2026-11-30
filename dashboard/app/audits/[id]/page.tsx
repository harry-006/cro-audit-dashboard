import { AuditScreen } from '@/components/AuditScreen';

export default async function AuditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Keyed, so that moving to another audit starts from an empty state.
  return <AuditScreen key={id} id={id} />;
}
