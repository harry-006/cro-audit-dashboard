import type { ReactNode } from 'react';

type Props = {
  title: string;
  /** Heading level, so that levels step one at a time where the panel sits. */
  level?: 2 | 3;
  /** `error` is announced and has an error-coloured title. */
  tone?: 'plain' | 'error';
  children?: ReactNode;
  actions?: ReactNode;
};

/** Shared empty and error panel. */
export function StatePanel({ title, level = 3, tone = 'plain', children, actions }: Props) {
  const Heading = `h${level}` as const;
  return (
    <div className={tone === 'error' ? 'state state--error' : 'state'} role={tone === 'error' ? 'alert' : undefined}>
      <Heading>{title}</Heading>
      {children}
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}
