import Link from 'next/link';

/** Home, then the current page as plain text. */
export function Crumbs({ current }: { current: string }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="crumbs">
        <li>
          <Link href="/">All audits</Link>
        </li>
        <li aria-current="page">{current}</li>
      </ol>
    </nav>
  );
}
