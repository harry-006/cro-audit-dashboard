/** Wider than this, a screenshot is a very long page and is shown in columns. */
const TALL = 2.6;
const MAX_COLUMNS = 8;
/** A column of a phone page wider than this is larger than the phone it came from. */
const MAX_COLUMN = 62;

/**
 * How to fit a screenshot into a space, in millimetres. A full-length capture would be an unreadable
 * strip if scaled to the height, so it is cut into equal columns that are read left to right.
 * `width` and `height` are those of one column.
 */
export function slices(
  shot: { width: number; height: number },
  maxWidth: number,
  maxHeight: number,
  gap: number,
): { columns: number; width: number; height: number } {
  const ratio = shot.height / shot.width;
  if (ratio <= TALL) {
    const width = Math.min(maxWidth, maxHeight / ratio);
    return { columns: 1, width, height: width * ratio };
  }
  let columns = 2;
  const widthFor = (n: number) => Math.min(MAX_COLUMN, (maxWidth - gap * (n - 1)) / n);
  while (columns < MAX_COLUMNS && (widthFor(columns) * ratio) / columns > maxHeight) columns++;
  const width = Math.min(widthFor(columns), (maxHeight * columns) / ratio);
  return { columns, width, height: (width * ratio) / columns };
}
