import { PRIORITIES, sentenceCase } from './report-logic';

/** Priority or severity as a word, so colour is never the only signal. */
export function Tag({ word }: { word: string }) {
  const known = PRIORITIES.find((name) => name.toLowerCase() === word.toLowerCase());
  return (
    <span className={known ? `tag tag--${known.toLowerCase()}` : 'tag'}>{sentenceCase(word) || 'Unrated'}</span>
  );
}
