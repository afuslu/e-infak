import { adminSend, apiErrorMessage } from '../../../lib/admin-access'
import { confirmDialog, toast } from '../ui'

/**
 * Asks, then deletes a donor card; true when it is gone. When only cancelled receipts hold the card,
 * staff who may cancel receipts are asked once more and the receipts are deleted with it.
 */
export async function deleteDonor(id: string, name: string, text: string): Promise<boolean> {
  if (!(await confirmDialog({ title: `"${name}" silinsin mi?`, text, danger: true, confirmLabel: 'Sil' }))) return false
  try {
    try {
      await adminSend('delete', `/donors/${id}`)
    } catch (err) {
      const detail = (err as { response?: { data?: { detail?: { code?: string; count?: number; can_purge?: boolean } } } })?.response?.data?.detail
      if (detail?.code !== 'cancelled_receipts' || !detail.can_purge) throw err
      const ok = await confirmDialog({
        title: `Bu kartta ${detail.count} iptal edilmiş makbuz var. Makbuzla birlikte kalıcı olarak silinsin mi?`,
        text: 'Geri getirilemez. Makbuz numarası bir daha kullanılmaz; kimin sildiği kayıtlarda kalır.',
        danger: true, confirmLabel: 'Hepsini sil',
      })
      if (!ok) return false
      await adminSend('delete', `/donors/${id}?with_cancelled_receipts=true`)
    }
    toast.ok('Bağışçı silindi')
    return true
  } catch (err) {
    toast.error(apiErrorMessage(err, 'Bağışçı silinemedi'))
    return false
  }
}
