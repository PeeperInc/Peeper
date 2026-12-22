declare const __GIFT_PREVIEWS__: Record<string, string>;
const previews = __GIFT_PREVIEWS__;

export function giftPreview(source: string): string {
  if (!source.startsWith('/gifts/')) return source;
  const name = source.slice(7).split('?')[0];
  return Object.prototype.hasOwnProperty.call(previews, name) ? '/previews/' + previews[name] : source;
}
