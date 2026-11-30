export function isNonphysicalEditionFormat(value: string) {
  const label = value.toLowerCase().replace(/[^a-z0-9]/g, "");
  return /^(?:digital|ebook|electronic(?:resource|book)?|epub[23]?|pdf|kindle|nook|kobo|mobi|azw3?|audiobook|audio|audible|mp3)(?:edition|format|file|ebook|audiobook)?$/.test(label);
}
