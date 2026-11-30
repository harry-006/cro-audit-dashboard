'use client';

import { useEffect, useState } from 'react';

/**
 * Whether the files route has this file, for the files the report data cannot answer for.
 * Null until the answer arrives, so that no link to a missing file is ever offered.
 * Pass a null address to ask nothing.
 */
export function useServed(url: string | null): boolean | null {
  const [answer, setAnswer] = useState<{ url: string; served: boolean } | null>(null);

  useEffect(() => {
    if (url === null) return;
    let current = true;
    const settle = (served: boolean) => current && setAnswer({ url, served });
    fetch(url, { method: 'HEAD', cache: 'no-store' }).then(
      (response) => settle(response.ok),
      () => settle(false),
    );
    return () => {
      current = false;
    };
  }, [url]);

  return answer?.url === url ? answer.served : null;
}
