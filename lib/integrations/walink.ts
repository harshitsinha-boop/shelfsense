/** wa.me share link: no API, opens WhatsApp on the viewer's own phone. */
export function waLink(text: string, phone?: string): string {
  const digits = phone?.replace(/\D/g, '');
  return `https://wa.me/${digits ?? ''}?text=${encodeURIComponent(text)}`;
}
