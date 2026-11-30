/**
 * Search text folding, the twin of the backend's Turkish-aware ILIKE: case and Turkish letters do not matter,
 * so "yılmaz", "yilmaz" and "YILMAZ" match each other and "sukru" finds "ŞÜKRÜ".
 */
const TR: Record<string, string> = { İ: 'i', I: 'i', ı: 'i', Ş: 's', ş: 's', Ğ: 'g', ğ: 'g', Ü: 'u', ü: 'u', Ö: 'o', ö: 'o', Ç: 'c', ç: 'c' }

export function foldTr(text: string | null | undefined): string {
  return (text || '')
    .replace(/[İIıŞşĞğÜüÖöÇç]/g, (ch) => TR[ch])
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}
