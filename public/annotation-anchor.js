export function findAnnotationOffset(text, { quote, prefix, suffix }) {
  if (!quote) return -1;
  const first = text.indexOf(quote);
  if (first < 0 || text.indexOf(quote, first + 1) < 0) return first;
  if (!prefix && !suffix) return -1;
  let match = -1;
  for (let offset = first; offset >= 0; offset = text.indexOf(quote, offset + 1)) {
    const end = offset + quote.length;
    if ((prefix && text.slice(Math.max(0, offset - prefix.length), offset) !== prefix)
        || (suffix && text.slice(end, end + suffix.length) !== suffix)) continue;
    if (match >= 0) return -1;
    match = offset;
  }
  return match;
}
